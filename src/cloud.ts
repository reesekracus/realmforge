/**
 * Saving across devices. The city being played lives on this device (it always saves here,
 * online or not) and is copied to the save service whenever there are new changes. Each copy
 * has a revision number: the service refuses a copy based on an older revision, so a city
 * played on another device is never overwritten. The player chooses what happens instead.
 *
 * Other saves (named slots, or a city kept apart after a clash) are cached on this device too,
 * so they can be loaded offline; any made offline are uploaded once the connection is back.
 */
import { RACES, Race } from './game/races';

/* ---------- login ---------- */
const ACC = 'realmforge.account';
const LOCAL_ONLY = 'realmforge.localOnly';
export interface Account { name: string; code: string; token: string }
const store = {
  get<T>(k: string): T | null { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } },
  set(k: string, v: unknown) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
export const account = () => { const a = store.get<Account>(ACC); return a?.token ? a : null; };
export const setAccount = (a: Account | null) => store.set(ACC, a);
/** The player chose to play on this device only, for now. */
export const localOnly = () => !!store.get<boolean>(LOCAL_ONLY);
export const setLocalOnly = (on: boolean) => store.set(LOCAL_ONLY, on || null);

/* ---------- what may be shown from a save ---------- */
/**
 * A city's name and a save's details travel between devices and end up in the page, so they are
 * cleaned wherever they come in: no markup characters in names, numbers that are numbers, and a
 * thumbnail that is only ever a picture the game painted itself.
 */
export const cleanName = (t: unknown, max = 40) => (typeof t === 'string' ? t : '').replace(/[<>"`\u0000-\u001f]/g, '').slice(0, max);
export const safeThumb = (t: unknown) => (typeof t === 'string' && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(t) ? t : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
export function cleanMeta(raw: unknown): SlotMeta {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: SlotMeta = {
    city: cleanName(m.city), race: (RACES as unknown[]).includes(m.race) ? (m.race as Race) : 'humans',
    season: num(m.season) ?? 0, year: num(m.year) ?? 1, people: num(m.people) ?? 0, tier: cleanName(m.tier), device: cleanName(m.device) || 'another device', saved: num(m.saved) ?? 0,
  };
  if (typeof m.label === 'string') out.label = cleanName(m.label, 80);
  const thumb = safeThumb(m.thumb); if (thumb) out.thumb = thumb;
  for (const k of ['gold', 'mood', 'wonder', 'seed'] as const) { const v = num(m[k]); if (v !== undefined) out[k] = v; }
  return out;
}
/** Cleans every save's details in an answer from the save service. */
function cleanAnswer<T>(j: T): T {
  if (!j || typeof j !== 'object') return j;
  const o = j as { saves?: { meta?: unknown }[]; meta?: unknown };
  if (Array.isArray(o.saves)) for (const r of o.saves) if (r && typeof r === 'object') r.meta = cleanMeta(r.meta);
  if ('meta' in o) o.meta = cleanMeta(o.meta);
  return j;
}

export class ApiError extends Error {
  constructor(public status: number, public body: { error?: string; left?: number; wait?: number; rev?: number; updated?: number; meta?: SlotMeta } | null) {
    super(body?.error ?? (status ? `HTTP ${status}` : 'offline'));
  }
}
export async function api<T>(method: string, path: string, body?: unknown, opt: { keepalive?: boolean; timeout?: number } = {}): Promise<T> {
  const a = account(), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), opt.timeout ?? 12000);
  try {
    const r = await fetch(path, {
      method, signal: ctl.signal, keepalive: opt.keepalive,
      headers: { 'content-type': 'application/json', ...(a ? { authorization: `Bearer ${a.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = cleanAnswer(await r.json().catch(() => null) as ApiError["body"]);
    if (!r.ok || !j) throw new ApiError(r.ok ? 0 : r.status, j);
    return j as T;
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, null);
  } finally { clearTimeout(t); }
}

export async function join(mode: 'create' | 'signin', name: string, code: string): Promise<Account> {
  const r = await api<{ token: string; name: string }>('POST', '/api/join', { mode, name, code });
  const a = { name: r.name, code, token: r.token };
  setAccount(a); setLocalOnly(false);
  return a;
}
/** A new code for this login; every other device signed in as this player is signed out. */
export async function changeCode(code: string): Promise<Account> {
  const a = account();
  if (!a) throw new ApiError(401, { error: 'signed-out' });
  await api('POST', '/api/code', { old: a.code, code });
  const next = { ...a, code };
  setAccount(next);
  return next;
}
/** Signs this device out and forgets the cities kept on it (they are safe in the cloud). */
export async function signOut() {
  await api('POST', '/api/signout').catch(() => undefined);
  setAccount(null);
  try {
    for (const k of Object.keys(localStorage)) if (/^realmforge\.(save\.v1|sync\.v1|slots\.v1|slotdata\.|thumb\.)/.test(k)) localStorage.removeItem(k);
  } catch { /* storage blocked */ }
}

/* ---------- packing a city for the trip ---------- */
export async function pack(text: string): Promise<string> {
  if (typeof CompressionStream === 'undefined') return text;
  const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return 'gz:' + btoa(bin);
}
export async function unpack(data: string): Promise<string> {
  if (!data.startsWith('gz:')) return data;
  const bytes = Uint8Array.from(atob(data.slice(3)), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/* ---------- what a save shows in the list ---------- */
export interface SlotMeta {
  city: string; race: Race; label?: string;
  season: number; year: number; people: number; tier: string;
  device: string; saved: number; thumb?: string;
  /** For the Hall of Realms: the treasury, mood (Fear for orcs), Wonder stage, and the land's seed that tells one realm from another. */
  gold?: number; mood?: number; wonder?: number; seed?: number;
}
export interface SlotRow { slot: string; rev: number; updated: number; meta: SlotMeta; pending?: boolean; local?: boolean }

export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Linux/.test(ua)) return 'computer';
  return 'browser';
}
/** "just now", "12 min ago", "Today, 9:14 PM", "Yesterday, 8:02 AM", "Mon 3 Dec". */
export function when(t: number, now = Date.now()) {
  const d = new Date(t), mins = Math.round((now - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(new Date(now)) - day(d)) / 86400000);
  if (days === 0) return `Today, ${clock}`;
  if (days === 1) return `Yesterday, ${clock}`;
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}
export const newSlotId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- saves kept on this device ---------- */
const INDEX = 'realmforge.slots.v1', DATA = 'realmforge.slotdata.';
type Cached = Omit<SlotRow, 'slot'>;
const index = () => store.get<Record<string, Cached>>(INDEX) ?? {};
export const local = {
  list(): SlotRow[] { return Object.entries(index()).map(([slot, r]) => ({ slot, ...r, meta: cleanMeta(r.meta), local: true })); },
  put(slot: string, row: Cached, data?: string) {
    if (data !== undefined && !store.set(DATA + slot, data)) {
      // Storage is full: make room by dropping cached copies already safe in the cloud.
      for (const [k, r] of Object.entries(index())) if (!r.pending && k !== slot) store.set(DATA + k, null);
      if (!store.set(DATA + slot, data)) return false;
    }
    const ix = index(); ix[slot] = row; return store.set(INDEX, ix);
  },
  data(slot: string) { return store.get<string>(DATA + slot); },
  remove(slot: string) { const ix = index(); delete ix[slot]; store.set(INDEX, ix); store.set(DATA + slot, null); },
};

/* ---------- the city being played ---------- */
export interface SyncState { slot: string; rev: number; dirty: boolean; label?: string; saved?: number; cloudAt?: number; sent?: number }
/** A quick fingerprint of a city, to tell whether it really differs from the copy last sent. */
export function fingerprint(text: string) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return h >>> 0; }
export type Status = 'local' | 'saving' | 'saved' | 'offline' | 'conflict';
export interface Clash { rev: number; updated: number; meta: SlotMeta }

export class Sync {
  st: SyncState;
  clash: Clash | null = null;
  status: Status = 'local';
  onClash: (c: Clash) => void = () => {};
  onStatus: (s: Status) => void = () => {};
  private busy = false;
  private again: (() => { json: string; meta: SlotMeta; print?: number }) | null = null;
  private edits = 0;
  private stateKey: string;

  constructor(race: Race, private cityKey: string) {
    const suffix = race === 'humans' ? '' : '.' + race;
    this.stateKey = 'realmforge.sync.v1' + suffix;
    this.st = store.get<SyncState>(this.stateKey) ?? { slot: 'auto' + suffix, rev: 0, dirty: true };
  }
  private keep() { store.set(this.stateKey, this.st); }
  private set(s: Status) { if (this.status !== s) { this.status = s; this.onStatus(s); } }

  /** The city changed and was saved on this device; `print` is its fingerprint. */
  touch(print?: number) {
    this.edits++; this.st.saved = Date.now();
    this.st.dirty = print === undefined || print !== this.st.sent;
    this.keep();
  }

  /** On start: is there a newer copy of this city in the cloud? Loads it if nothing here would be lost. */
  async boot(hasLocal: boolean): Promise<'same' | 'adopted' | 'clash' | 'offline' | 'none'> {
    if (!account()) return 'none';
    let rows: SlotRow[];
    try { rows = (await api<{ saves: SlotRow[] }>('GET', '/api/saves', undefined, { timeout: 4000 })).saves; } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAccount(null);
      this.set('offline'); return 'offline';
    }
    for (const r of rows) if (r.slot !== this.st.slot) this.cache(r);
    const row = rows.find((r) => r.slot === this.st.slot);
    if (!row) return 'none';
    if (row.rev === this.st.rev) { this.set(this.st.dirty ? 'local' : 'saved'); return 'same'; }
    if (row.rev > this.st.rev && (!hasLocal || !this.st.dirty)) return (await this.adopt(row)) ? 'adopted' : 'offline';
    this.clash = { rev: row.rev, updated: row.updated, meta: row.meta };
    this.set('conflict');
    return 'clash';
  }
  /** Remembers a cloud save's details on this device, without its data. */
  private cache(r: SlotRow) {
    const old = local.list().find((x) => x.slot === r.slot);
    if (old?.pending) return;
    local.put(r.slot, { rev: r.rev, updated: r.updated, meta: r.meta }, old && old.rev !== r.rev ? '' : undefined);
  }
  /** Takes the cloud copy of the city in play. */
  private async adopt(row: { rev: number }) {
    try {
      const got = await api<{ rev: number; data: string }>('GET', `/api/saves/${this.st.slot}`);
      const json = await unpack(got.data);
      JSON.parse(json);
      localStorage.setItem(this.cityKey, json);
      Object.assign(this.st, { rev: got.rev ?? row.rev, dirty: false, cloudAt: Date.now() });
      this.keep(); this.set('saved');
      return true;
    } catch { this.set('offline'); return false; }
  }

  /** Copies the city to the cloud if it has changes. */
  async push(get: () => { json: string; meta: SlotMeta; print?: number }, opt: { keepalive?: boolean } = {}): Promise<void> {
    if (!account() || this.clash) return;
    if (this.busy) { this.again = get; return; }
    if (!this.st.dirty) { await this.flush(); return; }
    this.busy = true; this.set('saving');
    const edits = this.edits;
    try {
      const { json, meta, print } = get();
      if (this.st.label) meta.label = this.st.label;
      const r = await api<{ rev: number; updated: number }>('PUT', `/api/saves/${this.st.slot}`, { base: this.st.rev || null, meta, data: await pack(json) }, opt);
      this.st.rev = r.rev; this.st.cloudAt = r.updated; this.st.sent = print;
      if (this.edits === edits) this.st.dirty = false;
      this.keep(); this.set('saved');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.body?.error === 'gone') { this.st.rev = 0; this.keep(); this.set('local'); }
      else if (e instanceof ApiError && e.status === 409) await this.clashed(e.body?.meta ? (e.body as Clash) : null);
      else if (e instanceof ApiError && e.status === 401) { setAccount(null); this.set('local'); }
      else this.set('offline');
    } finally { this.busy = false; }
    // Changes made while this copy was on its way go in the next one.
    const next = this.again; this.again = null;
    if (next && this.st.dirty && this.status !== 'offline') return this.push(next);
    if (!this.st.dirty) await this.flush();
  }
  private async clashed(c: Clash | null) {
    if (!c) {
      const row = await api<{ saves: SlotRow[] }>('GET', '/api/saves').then((r) => r.saves.find((x) => x.slot === this.st.slot)).catch(() => undefined);
      if (!row) { this.set('offline'); return; }
      c = { rev: row.rev, updated: row.updated, meta: row.meta };
    }
    this.clash = c; this.set('conflict'); this.onClash(c);
  }

  /** "Load the newer city": takes the cloud copy (this device's version is dropped). */
  async loadNewer() {
    if (!this.clash) return false;
    const ok = await this.adopt(this.clash);
    if (ok) this.clash = null;
    return ok;
  }
  /** "Keep this one as a separate save": this device's city becomes its own save; the other stays as it is. */
  keepSeparate(label: string) {
    this.st = { ...this.st, slot: newSlotId(), rev: 0, dirty: true, label };
    this.clash = null; this.keep(); this.set('local');
  }
  /** The city on this device is exactly the copy in the cloud. */
  markSent(print: number) { this.st.sent = print; this.keep(); }
  /** Switches this device to play another save (its data already written to the city key). */
  switchTo(slot: string, rev: number, label?: string) {
    this.st = { slot, rev, dirty: false, label, saved: Date.now() };
    this.keep();
  }

  /** The city was deleted: the next city of this race starts a save of its own, never the deleted one's. */
  forget() { this.st = { slot: newSlotId(), rev: 0, dirty: true }; this.keep(); }

  /** Uploads saves that were made while offline. */
  async flush() {
    if (!account()) return;
    for (const r of local.list().filter((x) => x.pending)) {
      const data = local.data(r.slot);
      if (!data) { local.remove(r.slot); continue; }
      try {
        const up = await api<{ rev: number; updated: number }>('PUT', `/api/saves/${r.slot}`, { base: r.rev || null, meta: r.meta, data });
        local.put(r.slot, { rev: up.rev, updated: up.updated, meta: r.meta }, data);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) return;
        // The cloud copy changed meanwhile: upload this one beside it rather than over it.
        local.remove(r.slot);
        local.put(newSlotId(), { rev: 0, updated: r.updated, meta: { ...r.meta, label: `${r.meta.label ?? r.meta.city} (${r.meta.device})` }, pending: true }, data);
      }
    }
  }
}

/** Every save this player has: the cloud list merged with the copies on this device. */
export async function allSaves(): Promise<{ rows: SlotRow[]; online: boolean }> {
  const mine = local.list();
  if (!account()) return { rows: mine, online: false };
  try {
    const cloud = (await api<{ saves: SlotRow[] }>('GET', '/api/saves', undefined, { timeout: 6000 })).saves;
    const by = new Map(cloud.map((r) => [r.slot, r]));
    for (const m of mine) if (m.pending && !by.has(m.slot)) by.set(m.slot, m);
    // Forget cached saves deleted on another device.
    for (const m of mine) if (!m.pending && !by.has(m.slot)) local.remove(m.slot);
    return { rows: [...by.values()], online: true };
  } catch { return { rows: mine, online: false }; }
}

/** Makes a new save of the given city: in the cloud when online, on this device always. */
export async function saveNew(json: string, meta: SlotMeta): Promise<{ slot: string; online: boolean }> {
  const slot = newSlotId(), data = await pack(json);
  if (account()) {
    try {
      const r = await api<{ rev: number; updated: number }>('PUT', `/api/saves/${slot}`, { base: null, meta, data });
      local.put(slot, { rev: r.rev, updated: r.updated, meta }, data);
      return { slot, online: true };
    } catch (e) { if (e instanceof ApiError && e.status === 400) throw e; }
  }
  if (!local.put(slot, { rev: 0, updated: Date.now(), meta, pending: true }, data)) throw new ApiError(507, { error: 'full' });
  return { slot, online: false };
}

/** Fetches a save's city, from the cloud or this device. */
export async function fetchSave(row: SlotRow): Promise<{ json: string; rev: number }> {
  const cached = local.data(row.slot);
  if (row.pending && cached) return { json: await unpack(cached), rev: row.rev };
  if (account()) {
    try {
      const r = await api<{ rev: number; data: string; meta: SlotMeta; updated: number }>('GET', `/api/saves/${row.slot}`);
      local.put(row.slot, { rev: r.rev, updated: r.updated, meta: r.meta }, r.data);
      return { json: await unpack(r.data), rev: r.rev };
    } catch { /* fall back to this device's copy */ }
  }
  if (cached) return { json: await unpack(cached), rev: row.rev };
  throw new ApiError(0, null);
}

export async function deleteSave(slot: string) {
  if (account()) await api('DELETE', `/api/saves/${slot}`);
  local.remove(slot);
}
