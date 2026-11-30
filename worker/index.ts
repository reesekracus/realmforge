/**
 * The Realmforge save service. A player's login is a name plus a 4-digit code; there is no
 * email. The service holds each player's cities so one realm can be played on any phone or
 * browser. Everything else (the game itself) is served from the static build in dist/.
 *
 *   POST   /api/join            { mode: 'create' | 'signin', name, code } -> { token, name }
 *   POST   /api/signout
 *   GET    /api/saves           -> { saves: [{ slot, rev, updated, meta }] }
 *   GET    /api/saves/:slot     -> { slot, rev, updated, meta, data }
 *   PUT    /api/saves/:slot     { base, meta, data } -> { rev, updated }, or 409 with the newer copy's meta
 *   DELETE /api/saves/:slot
 *
 * A name has only 10,000 codes, so 5 wrong tries lock that name for a few minutes, longer
 * after each lockout. Making a login with a pair that is taken counts as a wrong try too,
 * since it would otherwise tell a guesser that the code is right. Names are never listed.
 */

import { LOCK_MAX, TRIES, lockFor, nameKey, validCode, validName } from './rules';

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  DB: D1Database;
}

const IP_TRIES = 40, IP_WINDOW = 3600_000;
const MAX_SLOTS = 20, MAX_DATA = 1_500_000, MAX_META = 24_000;
const SLOT = /^[a-z0-9][a-z0-9.-]{0,39}$/;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, pair TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, player TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, locks INTEGER NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS saves (player TEXT NOT NULL, slot TEXT NOT NULL, rev INTEGER NOT NULL, updated INTEGER NOT NULL, meta TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (player, slot))',
];
let ready: Promise<unknown> | null = null;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => json({ error, ...extra }, status);

async function sha(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomId = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

type Tries = { fails: number; locks: number; until: number; at: number };
async function triesOf(env: Env, key: string, now: number): Promise<Tries> {
  const r = await env.DB.prepare('SELECT fails, locks, until, at FROM tries WHERE key = ?').bind(key).first<Tries>();
  if (!r) return { fails: 0, locks: 0, until: 0, at: now };
  // A day without trouble forgives earlier lockouts.
  if (now - r.at > LOCK_MAX && now > r.until) return { fails: 0, locks: 0, until: 0, at: now };
  return r;
}
async function saveTries(env: Env, key: string, t: Tries) {
  await env.DB.prepare('INSERT INTO tries (key, fails, locks, until, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(key) DO UPDATE SET fails = ?2, locks = ?3, until = ?4, at = ?5')
    .bind(key, t.fails, t.locks, t.until, t.at).run();
}
/** Counts a wrong try; returns how many are left before the lock, or the lock's length. */
async function wrongTry(env: Env, key: string, now: number): Promise<{ left: number; wait: number }> {
  const t = await triesOf(env, key, now);
  t.fails += 1; t.at = now;
  if (t.fails >= TRIES) { t.locks += 1; t.fails = 0; t.until = now + lockFor(t.locks); }
  await saveTries(env, key, t);
  return { left: t.until > now ? 0 : TRIES - t.fails, wait: t.until > now ? Math.ceil((t.until - now) / 1000) : 0 };
}

async function join(req: Request, env: Env, now: number) {
  const body = (await req.json().catch(() => null)) as { mode?: string; name?: unknown; code?: unknown } | null;
  if (!body || (body.mode !== 'create' && body.mode !== 'signin')) return fail(400, 'bad-request');
  if (!validName(body.name)) return fail(400, 'bad-name');
  if (!validCode(body.code)) return fail(400, 'bad-code');
  const key = nameKey(body.name);
  const lockKey = 'n:' + (await sha(key));
  const ip = req.headers.get('cf-connecting-ip') ?? 'local', ipKey = 'ip:' + (await sha(ip));

  // One address guessing at many names is slowed down too.
  const ipT = await triesOf(env, ipKey, now);
  if (ipT.until > now) return fail(429, 'too-many', { wait: Math.ceil((ipT.until - now) / 1000) });
  const t = await triesOf(env, lockKey, now);
  if (t.until > now) return fail(423, 'locked', { wait: Math.ceil((t.until - now) / 1000) });

  const pair = await sha(`realmforge|${key}|${body.code}`);
  const player = await env.DB.prepare('SELECT id, name FROM players WHERE pair = ?').bind(pair).first<{ id: string; name: string }>();
  const wrong = async (status: number, error: string) => {
    const w = await wrongTry(env, lockKey, now);
    const ipFails = ipT.fails + 1;
    await saveTries(env, ipKey, ipFails >= IP_TRIES ? { fails: 0, locks: ipT.locks + 1, until: now + IP_WINDOW, at: now } : { ...ipT, fails: ipFails, at: now });
    return w.wait ? fail(423, 'locked', { wait: w.wait }) : fail(status, error, { left: w.left });
  };

  let id: string, name: string;
  if (body.mode === 'create') {
    if (player) return wrong(409, 'taken');
    id = randomId(); name = body.name.normalize('NFKC').trim().replace(/\s+/g, ' ');
    await env.DB.prepare('INSERT INTO players (id, pair, name, created) VALUES (?, ?, ?, ?)').bind(id, pair, name, now).run();
  } else {
    if (!player) return wrong(401, 'wrong');
    ({ id, name } = player);
  }
  if (t.fails || t.locks) await env.DB.prepare('DELETE FROM tries WHERE key = ?').bind(lockKey).run();
  const token = randomId();
  await env.DB.prepare('INSERT INTO sessions (token, player, created, seen) VALUES (?, ?, ?, ?)').bind(await sha(token), id, now, now).run();
  return json({ token, name }, body.mode === 'create' ? 201 : 200);
}

async function playerOf(req: Request, env: Env): Promise<{ id: string; token: string } | null> {
  const m = /^Bearer ([0-9a-f]{48})$/.exec(req.headers.get('authorization') ?? '');
  if (!m) return null;
  const token = await sha(m[1]);
  const r = await env.DB.prepare('SELECT player FROM sessions WHERE token = ?').bind(token).first<{ player: string }>();
  return r ? { id: r.player, token } : null;
}

async function saves(req: Request, env: Env, url: URL, now: number) {
  const who = await playerOf(req, env);
  if (!who) return fail(401, 'signed-out');
  const p = url.pathname.split('/').filter(Boolean); // api, saves, slot?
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
  if (meta.length > MAX_META) return fail(400, 'bad-save');
  // Never overwrite a copy saved elsewhere since this device last saw it.
  if (row && row.rev !== body.base) return fail(409, 'newer', { rev: row.rev, updated: row.updated, meta: JSON.parse(row.meta) });
  if (!row) {
    if (body.base) return fail(409, 'gone');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM saves WHERE player = ?').bind(who.id).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_SLOTS) return fail(400, 'too-many-slots');
  }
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
