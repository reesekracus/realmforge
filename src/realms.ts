/**
 * The realms kept on this device: each race has one city in play, under its own key, and any
 * number of other saves (on this device and in the cloud). Shared by the game and the Hall of Realms.
 */
import { tierOf } from './game/catalog';
import { INFO } from './game/peoples';
import { RACES, Race } from './game/races';
import { GameState, season, wonderStage, year } from './game/state';
import { SlotMeta, SlotRow, Sync, deviceName, fetchSave, local, newSlotId, pack } from './cloud';

export const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* blocked */ } },
};
export const session = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* blocked */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* blocked */ } },
};
/** Each race keeps one city in play on this device; the pointer says which one opened last. */
export const saveKeyFor = (r: Race) => 'realmforge.save.v1' + (r === 'humans' ? '' : '.' + r);
/** The last painting of each race's city in play, for its card in the Hall. */
export const thumbKeyFor = (r: Race) => 'realmforge.thumb.' + r;
export const POINTER = 'realmforge.race', FOUND = 'realmforge.found', SEED = 'realmforge.seed';
/** Set by the game when it reloads into a city on purpose, so the Hall is not shown in between. */
export const DIRECT = 'realmforge.direct';
export const isRace = (r: string | null | undefined): r is Race => !!r && (RACES as string[]).includes(r);

export const metaFor = (o: GameState, race: Race, label?: string): SlotMeta => ({
  city: o.city ?? INFO[race].city, race, season: season(o), year: year(o), people: o.people, tier: tierOf(o.people), device: deviceName(), saved: Date.now(),
  gold: Math.round(o.gold), mood: Math.round(o.mood), wonder: wonderStage(o), seed: o.map?.seed, ...(label ? { label } : {}),
});

/** Keeps a race's city in play safe in Saves and frees its place, so a new realm of that race can be founded. */
export async function retire(r: Race) {
  const key = saveKeyFor(r), old = store.get(key), sy = new Sync(r, key);
  if (old && sy.st.dirty) {
    const thumb = store.get(thumbKeyFor(r)) ?? undefined;
    local.put(sy.st.slot, { rev: sy.st.rev, updated: Date.now(), pending: true, meta: { ...metaFor(JSON.parse(old) as GameState, r, sy.st.label), ...(thumb ? { thumb } : {}) } }, await pack(old));
  }
  store.del(key); store.del(thumbKeyFor(r));
  // The first city of a race keeps the autosave slot; a new realm after it gets a slot of its own.
  if (old) { sy.switchTo(newSlotId(), 0); sy.touch(); }
}

/**
 * Makes a save the city in play for its race (written to that race's key), keeping that race's
 * unsaved city safe first. Returns the race, for the page to open.
 */
export async function adoptRow(row: SlotRow): Promise<Race> {
  const { json, rev } = await fetchSave(row);
  const race = row.meta.race ?? 'humans', key = saveKeyFor(race), target = new Sync(race, key);
  const old = store.get(key);
  if (old && target.st.dirty && target.st.slot !== row.slot) {
    const thumb = store.get(thumbKeyFor(race)) ?? undefined;
    local.put(target.st.slot, { rev: target.st.rev, updated: Date.now(), pending: true, meta: { ...metaFor(JSON.parse(old) as GameState, race, target.st.label), ...(thumb ? { thumb } : {}) } }, await pack(old));
  }
  if (!store.set(key, json)) throw new Error('full');
  if (row.meta.thumb) store.set(thumbKeyFor(race), row.meta.thumb); else store.del(thumbKeyFor(race));
  target.switchTo(row.slot, row.pending ? 0 : rev, row.meta.label);
  if (row.pending) { local.remove(row.slot); target.touch(); }
  return race;
}
