/**
 * The Realmforge save service. A player's login is a name plus a 4-digit code; there is no
 * email. The service holds each player's cities so one realm can be played on any phone or
 * browser. Everything else (the game itself) is served from the static build in dist/.
 *
 *   POST   /api/join            { mode: 'create' | 'signin', name, code } -> { token, name }
 *   POST   /api/signout
 *   POST   /api/code            { old, code } -> { ok }: a new code for this login; every other device is signed out
 *   GET    /api/saves           -> { saves: [{ slot, rev, updated, meta }] }
 *   GET    /api/saves/:slot     -> { slot, rev, updated, meta, data }
 *   PUT    /api/saves/:slot     { base, meta, data } -> { rev, updated }, or 409 with the newer copy's meta
 *   DELETE /api/saves/:slot
 *
 * A name has only 10,000 codes, so 5 wrong tries lock that name for a few minutes, longer
 * after each lockout. Making a login with a pair that is taken counts as a wrong try too,
 * since it would otherwise tell a guesser that the code is right. Names are never listed.
 * Every try is counted before its code is checked, in one step, so guesses sent all at once
 * cannot slip past the limit; only the right code on sign-in clears a name's count.
 */

import { LOCK_MAX, TRIES, lockFor, nameKey, validCode, validName } from './rules';

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  DB: D1Database;
  /**
   * A secret mixed into each stored login, so a copy of the database alone can't reveal anyone's code.
   * Set once as a Worker secret and never change or remove it: logins stored with it need it to sign in.
   * Without it, logins are stored the older way; each one moves to the new way at its next sign-in.
   */
  PEPPER?: string;
}

const IP_TRIES = 40, IP_WINDOW = 3600_000;
/** New logins one address may make in a day, so strangers cannot fill the database with junk logins. */
const IP_CREATES = 5, DAY = 24 * 3600_000;
/** A 40-year city packs to about 130 KB (400 KB on browsers that can't compress), so these leave plenty of room. */
const MAX_SLOTS = 20, MAX_DATA = 1_000_000, MAX_META = 24_000, MAX_TOTAL = 6_000_000;
const SLOT = /^[a-z0-9][a-z0-9.-]{0,39}$/;
/** A device left unused this long is signed out. */
const IDLE = 90 * DAY;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, pair TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, player TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, locks INTEGER NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS saves (player TEXT NOT NULL, slot TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, meta TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (player, slot))',
];
let ready: Promise<unknown> | null = null;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => json({ error, ...extra }, status);

async function sha(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function hmac(secret: string, text: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const d = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** How a name and code are stored: with the secret when there is one, and the older way it may still be stored. */
async function pairsOf(env: Env, key: string, code: string) {
  const text = `realmforge|${key}|${code}`, old = await sha(text);
  return { pair: env.PEPPER ? 'p:' + (await hmac(env.PEPPER, text)) : old, old };
}
type Player = { id: string; name: string; pair: string };
/** Finds the login for a name and code, moving it to the stored-with-secret form if it was stored the older way. */
async function findPlayer(env: Env, p: { pair: string; old: string }): Promise<Player | null> {
  const r = await env.DB.prepare('SELECT id, name, pair FROM players WHERE pair IN (?, ?)').bind(p.pair, p.old).first<Player>();
  if (r && r.pair !== p.pair) { await env.DB.prepare('UPDATE players SET pair = ? WHERE id = ?').bind(p.pair, r.id).run(); r.pair = p.pair; }
  return r;
}

const randomId = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

type Tries = { fails: number; locks: number; until: number; at: number };
/** A name's tries are forgiven once a full day has passed since its last lock ended and its last wrong try. */
const FORGIVEN = `?2 - at > ${LOCK_MAX} AND ?2 > until + ${LOCK_MAX}`;
async function triesOf(env: Env, key: string, now: number): Promise<Tries> {
  const r = await env.DB.prepare('SELECT fails, locks, until, at FROM tries WHERE key = ?').bind(key).first<Tries>();
  if (!r || (now - r.at > LOCK_MAX && now > r.until + LOCK_MAX)) return { fails: 0, locks: 0, until: 0, at: now };
  return r;
}
/** Counts a try on a name before its code is checked, in one step (not while it is locked). Returns the count, with this try in it. */
async function claimTry(env: Env, key: string, now: number): Promise<Tries> {
  return (await env.DB.prepare(
    `INSERT INTO tries (key, fails, locks, until, at) VALUES (?1, 1, 0, 0, ?2)
     ON CONFLICT(key) DO UPDATE SET fails = CASE WHEN ${FORGIVEN} THEN 1 WHEN until > ?2 THEN fails ELSE fails + 1 END,
       locks = CASE WHEN ${FORGIVEN} THEN 0 ELSE locks END, until = CASE WHEN ${FORGIVEN} THEN 0 ELSE until END, at = ?2
     RETURNING fails, locks, until, at`,
  ).bind(key, now).first<Tries>())!;
}
/** Gives back a try that turned out not to be a guess (a new login made with a free pair). */
async function returnTry(env: Env, key: string) {
  await env.DB.prepare('UPDATE tries SET fails = MAX(fails - 1, 0) WHERE key = ?').bind(key).run();
}
/** After a wrong try: the fifth locks the name, longer after each lockout. Only one of several at once sets the lock. */
async function lockIfDue(env: Env, key: string, now: number) {
  await env.DB.prepare(
    `UPDATE tries SET locks = locks + 1, fails = 0, until = ?2 + MIN(${LOCK_MAX}, ${lockFor(1)} * (1 << MIN(locks, 20))) WHERE key = ?1 AND fails >= ${TRIES}`,
  ).bind(key, now).run();
  return triesOf(env, key, now);
}
/** A count of events per address in a rolling window (wrong tries per hour, new logins per day). Returns the count with this one in it. */
async function bump(env: Env, key: string, now: number, window: number, by = 1): Promise<{ n: number; at: number }> {
  return (await env.DB.prepare(
    `INSERT INTO tries (key, fails, locks, until, at) VALUES (?1, MAX(?3, 0), 0, 0, ?2)
     ON CONFLICT(key) DO UPDATE SET fails = CASE WHEN ?2 - at > ?4 THEN MAX(?3, 0) ELSE MAX(fails + ?3, 0) END, at = CASE WHEN ?2 - at > ?4 THEN ?2 ELSE at END
     RETURNING fails AS n, at`,
  ).bind(key, now, by, window).first<{ n: number; at: number }>())!;
}

async function join(req: Request, env: Env, now: number) {
  const body = (await req.json().catch(() => null)) as { mode?: string; name?: unknown; code?: unknown } | null;
  if (!body || (body.mode !== 'create' && body.mode !== 'signin')) return fail(400, 'bad-request');
  if (!validName(body.name)) return fail(400, 'bad-name');
  if (!validCode(body.code)) return fail(400, 'bad-code');
  const key = nameKey(body.name);
  const lockKey = 'n:' + (await sha(key));
  const ip = req.headers.get('cf-connecting-ip') ?? 'local', ipHash = await sha(ip);
  const ipKey = 'ipw:' + ipHash, makeKey = 'ipc:' + ipHash;
  const waitFor = (until: number) => Math.ceil((until - now) / 1000);

  // One address guessing at many names is slowed down too.
  const ipT = await env.DB.prepare('SELECT fails, at FROM tries WHERE key = ?').bind(ipKey).first<{ fails: number; at: number }>();
  if (ipT && now - ipT.at <= IP_WINDOW && ipT.fails >= IP_TRIES) return fail(429, 'too-many', { wait: waitFor(ipT.at + IP_WINDOW) });
  if (body.mode === 'create') {
    const m = await env.DB.prepare('SELECT fails, at FROM tries WHERE key = ?').bind(makeKey).first<{ fails: number; at: number }>();
    if (m && now - m.at <= DAY && m.fails >= IP_CREATES) return fail(429, 'too-many-logins', { wait: waitFor(m.at + DAY) });
  }
  const t0 = await triesOf(env, lockKey, now);
  if (t0.until > now) return fail(423, 'locked', { wait: waitFor(t0.until) });

  // The try is counted before the code is looked at, so a burst of guesses gets no more than five checked.
  const t = await claimTry(env, lockKey, now);
  if (t.until > now || t.fails > TRIES) {
    const l = await lockIfDue(env, lockKey, now);
    return fail(423, 'locked', { wait: waitFor(Math.max(l.until, now + 1000)) });
  }

  const pairs = await pairsOf(env, key, body.code);
  const player = await findPlayer(env, pairs);
  const wrong = async (status: number, error: string) => {
    const w = await lockIfDue(env, lockKey, now);
    await bump(env, ipKey, now, IP_WINDOW);
    return w.until > now ? fail(423, 'locked', { wait: waitFor(w.until) }) : fail(status, error, { left: Math.max(0, TRIES - w.fails) });
  };

  let id: string, name: string;
  if (body.mode === 'create') {
    if (player) return wrong(409, 'taken');
    const made = await bump(env, makeKey, now, DAY);
    if (made.n > IP_CREATES) { await returnTry(env, lockKey); return fail(429, 'too-many-logins', { wait: waitFor(made.at + DAY) }); }
    // Making a new login is not a guess, so the try is given back. It never clears the name's earlier wrong tries.
    await returnTry(env, lockKey);
    id = randomId(); name = body.name.normalize('NFKC').trim().replace(/\s+/g, ' ');
    await env.DB.prepare('INSERT INTO players (id, pair, name, created) VALUES (?, ?, ?, ?)').bind(id, pairs.pair, name, now).run();
  } else {
    if (!player) return wrong(401, 'wrong');
    ({ id, name } = player);
    // The right code on sign-in is the only thing that clears a name's tries.
    await env.DB.prepare('DELETE FROM tries WHERE key = ?').bind(lockKey).run();
  }
  const token = randomId();
  await env.DB.prepare('INSERT INTO sessions (token, player, created, seen) VALUES (?, ?, ?, ?)').bind(await sha(token), id, now, now).run();
  return json({ token, name }, body.mode === 'create' ? 201 : 200);
}

async function playerOf(req: Request, env: Env, now: number): Promise<{ id: string; token: string } | null> {
  const m = /^Bearer ([0-9a-f]{48})$/.exec(req.headers.get('authorization') ?? '');
  if (!m) return null;
  const token = await sha(m[1]);
  const r = await env.DB.prepare('SELECT player, seen FROM sessions WHERE token = ?').bind(token).first<{ player: string; seen: number }>();
  if (!r) return null;
  if (now - r.seen > IDLE) { await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run(); return null; }
  if (now - r.seen > 3600_000) await env.DB.prepare('UPDATE sessions SET seen = ? WHERE token = ?').bind(now, token).run();
  return { id: r.player, token };
}

/** A new code for this login. The old code is asked for, and a wrong one counts against the name like any wrong try. */
async function changeCode(req: Request, env: Env, who: { id: string; token: string }, now: number) {
  const body = (await req.json().catch(() => null)) as { old?: unknown; code?: unknown } | null;
  if (!body || !validCode(body.old) || !validCode(body.code)) return fail(400, 'bad-code');
  const me = await env.DB.prepare('SELECT id, name, pair FROM players WHERE id = ?').bind(who.id).first<Player>();
  if (!me) return fail(401, 'signed-out');
  const key = nameKey(me.name), lockKey = 'n:' + (await sha(key));
  const t0 = await triesOf(env, lockKey, now);
  if (t0.until > now) return fail(423, 'locked', { wait: Math.ceil((t0.until - now) / 1000) });
  const t = await claimTry(env, lockKey, now);
  if (t.until > now || t.fails > TRIES) { const l = await lockIfDue(env, lockKey, now); return fail(423, 'locked', { wait: Math.ceil((Math.max(l.until, now + 1000) - now) / 1000) }); }
  const wrong = async (status: number, error: string) => {
    const w = await lockIfDue(env, lockKey, now);
    return w.until > now ? fail(423, 'locked', { wait: Math.ceil((w.until - now) / 1000) }) : fail(status, error, { left: Math.max(0, TRIES - w.fails) });
  };
  const was = await pairsOf(env, key, body.old);
  if (me.pair !== was.pair && me.pair !== was.old) return wrong(401, 'wrong');
  const next = await pairsOf(env, key, body.code);
  if (body.code !== body.old && (await env.DB.prepare('SELECT 1 FROM players WHERE pair IN (?, ?)').bind(next.pair, next.old).first())) return wrong(409, 'taken');
  await env.DB.prepare('UPDATE players SET pair = ? WHERE id = ?').bind(next.pair, me.id).run();
  await env.DB.prepare('DELETE FROM tries WHERE key = ?').bind(lockKey).run();
  // Anyone who knew the old code is shut out: every other device signs in again with the new one.
  await env.DB.prepare('DELETE FROM sessions WHERE player = ? AND token != ?').bind(me.id, who.token).run();
  return json({ ok: true });
}

async function saves(req: Request, env: Env, url: URL, now: number) {
  const who = await playerOf(req, env, now);
  if (!who) return fail(401, 'signed-out');
  const p = url.pathname.split('/').filter(Boolean); // api, saves, slot?
  if (p[1] === 'code' && p.length === 2 && req.method === 'POST') return changeCode(req, env, who, now);
  if (p[1] === 'signout' && req.method === 'POST') {
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(who.token).run();
    return json({ ok: true });
  }
  if (p[1] !== 'saves' || p.length > 3) return fail(404, 'not-found');
  if (p.length === 2) {
    if (req.method !== 'GET') return fail(405, 'method');
    const r = await env.DB.prepare('SELECT slot, rev, updated, meta FROM saves WHERE player = ? ORDER BY updated DESC').bind(who.id).all<{ slot: string; rev: number; updated: number; meta: string }>();
    return json({ saves: r.results.map((x) => ({ ...x, meta: JSON.parse(x.meta) })) });
  }
  const slot = decodeURIComponent(p[2]);
  if (!SLOT.test(slot)) return fail(400, 'bad-slot');
  const row = await env.DB.prepare('SELECT rev, updated, meta FROM saves WHERE player = ? AND slot = ?').bind(who.id, slot).first<{ rev: number; updated: number; meta: string }>();
  if (req.method === 'GET') {
    if (!row) return fail(404, 'not-found');
    const d = await env.DB.prepare('SELECT data FROM saves WHERE player = ? AND slot = ?').bind(who.id, slot).first<{ data: string }>();
    return json({ slot, rev: row.rev, updated: row.updated, meta: JSON.parse(row.meta), data: d?.data });
  }
  if (req.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM saves WHERE player = ? AND slot = ?').bind(who.id, slot).run();
    return json({ ok: true });
  }
  if (req.method !== 'PUT') return fail(405, 'method');
  const body = (await req.json().catch(() => null)) as { base?: number | null; meta?: unknown; data?: unknown } | null;
  if (!body || typeof body.data !== 'string' || body.data.length > MAX_DATA || typeof body.meta !== 'object' || !body.meta) return fail(400, 'bad-save');
  const meta = JSON.stringify(body.meta);
  // A save's details are shown on the player's other devices, so they may not carry markup.
  if (meta.length > MAX_META || /[<>]/.test(meta)) return fail(400, 'bad-save');
  // Never overwrite a copy saved elsewhere since this device last saw it.
  if (row && row.rev !== body.base) return fail(409, 'newer', { rev: row.rev, updated: row.updated, meta: JSON.parse(row.meta) });
  if (!row) {
    if (body.base) return fail(409, 'gone');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM saves WHERE player = ?').bind(who.id).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_SLOTS) return fail(400, 'too-many-slots');
  }
  const used = await env.DB.prepare('SELECT COALESCE(SUM(LENGTH(data) + LENGTH(meta)), 0) AS n FROM saves WHERE player = ? AND slot != ?').bind(who.id, slot).first<{ n: number }>();
  if ((used?.n ?? 0) + body.data.length + meta.length > MAX_TOTAL) return fail(400, 'archive-full');
  const rev = (row?.rev ?? 0) + 1;
  // The rev check is repeated in the write itself, so two devices saving at once cannot both win.
  const r = await env.DB.prepare(
    `INSERT INTO saves (player, slot, rev, updated, meta, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(player, slot) DO UPDATE SET rev = ?3, updated = ?4, meta = ?5, data = ?6 WHERE saves.rev = ?3 - 1`,
  ).bind(who.id, slot, rev, now, meta, body.data).run();
  if (!r.meta.changes) return fail(409, 'newer');
  await env.DB.prepare('UPDATE sessions SET seen = ? WHERE token = ?').bind(now, who.token).run();
  return json({ rev, updated: now });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    ready ??= env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))).catch((e) => { ready = null; throw e; });
    try {
      await ready;
      const now = Date.now();
      if (url.pathname === '/api/join' && req.method === 'POST') return await join(req, env, now);
      return await saves(req, env, url, now);
    } catch (e) {
      console.error(e);
      return fail(500, 'server');
    }
  },
};
