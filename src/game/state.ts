import { BUILD, CLEAR_COST, tierOf, tierRank } from './catalog';
import { Building, BuildingType, GameMap, Tile, generateHumanMap, tileAt } from './map';
import { ThreatState, newThreats } from './threats';
import { Race, RULES } from './races';

export type Tool = BuildingType | 'road';

export interface GameState {
  version: 1;
  map: GameMap;
  gold: number;
  people: number;
  /** Of the people: children (not yet working) and elders (past working). The rest are adults. */
  kids: number;
  elders: number;
  /** Food in the granary, in people-months. */
  stores: number;
  mood: number;
  /** Tithe rate, percent. */
  tithe: number;
  /** Months since founding. 0 = first month of spring, year 1. */
  month: number;
  speed: 1 | 2 | 3;
  paused: boolean;
  /** Guided start step; -1 when finished or skipped. */
  guide: number;
  /** The last month's report, for the breakdown sheets and the demand meter. */
  report: MonthReport | null;
  /** What the town crier has announced, newest last. */
  log?: News[];
  /** Fire, flood, hard winters, wolves and raids: warned, then struck, then reported. */
  threats?: ThreatState;
  /** The people who founded the realm. Older saves are human. */
  race?: Race;
  /** Orcs only: captives who work and eat but do not breed. Not counted in people. */
  captives?: number;
  /** Forest tiles cleared for building since the founding (elves mourn them). */
  felled?: number;
}

export interface News { m: number; text: string; x?: number; y?: number; kind?: '' | 'danger' | 'omen' }

export interface MonthReport {
  homes: number; workers: number; jobs: number; staffing: number;
  food: { grown: number; eaten: number; fed: number; farms: number; soil: number; millBonus: number; toolBonus: number; season: number };
  gold: { tithe: number; fees: number; upkeep: number; roads: number; firewood: number; net: number };
  people: { births: number; settlers: number; deaths: number; leaving: number; grownUp: number; kids: number; adults: number; elders: number; families: number; cold?: number; captives?: number; taken?: number; escaped?: number; revolt?: [number, number] | null };
  /** Share of homes within reach of a market, the Watch, and a chapel or shrine. */
  reach: { trade: number; safety: number; faith: number };
  mood: [string, number][];
  demand: { homes: number; markets: number; workshops: number };
}

export function newGame(seed = 7, race: Race = 'humans'): GameState {
  const map = generateHumanMap(seed);
  const st = RULES[race].start;
  return {
    version: 1, map, gold: 1000, people: st.people, kids: st.kids, elders: st.elders, stores: 260, mood: 70, tithe: 10, month: 0, speed: 1, paused: false, guide: 0, report: null, threats: newThreats(),
    race, ...(race === 'orcs' ? { captives: 0 } : {}), felled: 0,
  };
}

export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const season = (s: GameState) => Math.floor((s.month % 12) / 3);
export const year = (s: GameState) => Math.floor(s.month / 12) + 1;

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const isRoad = (t?: Tile) => !!t && (t.g === 'road' || t.g === 'bridge');

/** Gold needed to place `tool` at x,y (including clearing trees), or Infinity off the map. */
export function costAt(s: GameState, tool: Tool, x: number, y: number) {
  const t = tileAt(s.map, x, y);
  if (!t) return Infinity;
  return BUILD[tool].cost + (t.g === 'forest' ? CLEAR_COST : 0);
}

/** Why `tool` can't go at x,y, in plain words, or '' when it can. */
export function whyNot(s: GameState, tool: Tool, x: number, y: number): string {
  const m = s.map, t = tileAt(m, x, y);
  if (!t) return 'Off the map';
  const d = BUILD[tool];
  if (d.tier && tierRank(tierOf(s.people)) < tierRank(d.tier)) return `Unlocks at ${d.tier}`;
  if (t.g === 'water') return 'On water';
  if (t.b >= 0) return 'Already built here';
  if (tool === 'road') {
    if (t.g === 'road' || t.g === 'bridge') return 'Already a road';
    if (t.g === 'field') return 'On farmland';
  } else {
    if (t.g === 'road' || t.g === 'bridge') return 'On a road';
    if (t.g === 'field') return 'On farmland';
    if (x <= 0 || y <= 0 || x >= m.size - 1 || y >= m.size - 1) return 'Too close to the edge';
    const nb = N4.map(([dx, dy]) => tileAt(m, x + dx, y + dy));
    if (!nb.some(isRoad)) return 'Needs a road next to it';
    if (d.bank && !nb.some((n) => n?.g === 'water')) return 'Needs a riverbank';
  }
  if (s.gold < costAt(s, tool, x, y)) return 'Not enough gold';
  return '';
}

/** Rebuilds every tile's building index from the building list. */
export function reindex(m: GameMap) {
  for (const t of m.tiles) t.b = -1;
  m.buildings.forEach((b, i) => { const t = tileAt(m, b.x, b.y); if (t) t.b = i; });
}

/**
 * One undoable action: the tiles it touched as they were, the building list before, and the gold it
 * spent (negative for a refund). Undo gives back only that gold, so months that passed since keep their income.
 */
export interface UndoStep { tiles: [number, Tile][]; buildings: Building[]; gold: number; label: string }

export interface Change { tiles: number[]; label: string }

function snapshot(s: GameState, idx: number[], label: string, spent: number): UndoStep {
  return { tiles: idx.map((i) => [i, { ...s.map.tiles[i] }]), buildings: s.map.buildings.map((b) => ({ ...b })), gold: spent, label };
}

/** Places one building. Returns the tiles that changed, or null if it can't go there. */
export function placeBuilding(s: GameState, type: BuildingType, x: number, y: number, undo: UndoStep[]): Change | null {
  if (whyNot(s, type, x, y)) return null;
  const m = s.map, i = y * m.size + x, t = m.tiles[i];
  // A farmstead ploughs up to three open neighbours.
  const fields: number[] = [];
  if (type === 'farm') {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const n = tileAt(m, x + dx, y + dy);
      if (n && n.g === 'grass' && n.b < 0 && fields.length < 3 && !N4.some(([ex, ey]) => isRoad(tileAt(m, x + dx + ex, y + dy + ey)))) fields.push((y + dy) * m.size + x + dx);
    }
  }
  const cost = costAt(s, type, x, y);
  undo.push(snapshot(s, [i, ...fields], BUILD[type].name, cost));
  s.gold -= cost;
  if (t.g === 'forest') { t.g = 'grass'; s.felled = (s.felled ?? 0) + 1; }
  t.b = m.buildings.length;
  m.buildings.push({ type, x, y });
  for (const f of fields) m.tiles[f].g = 'field';
  return { tiles: [i, ...fields], label: BUILD[type].name };
}

/** Tiles on an L-shaped path from a to b: along x first, then y. */
export function roadPath(a: { x: number; y: number }, b: { x: number; y: number }) {
  const out: { x: number; y: number }[] = [];
  const sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
  for (let x = a.x; ; x += sx) { out.push({ x, y: a.y }); if (x === b.x) break; }
  if (sy) for (let y = a.y + sy; ; y += sy) { out.push({ x: b.x, y }); if (y === b.y) break; }
  return out;
}

/** Lays road on every buildable tile of a path, as one undo step. Bridges are not built by the player yet. */
export function placeRoad(s: GameState, path: { x: number; y: number }[], undo: UndoStep[]): Change | null {
  const m = s.map;
  const ok = path.filter((p) => whyNotRoadIgnoringGold(s, p.x, p.y) === '');
  let total = 0;
  const take: number[] = [];
  for (const p of ok) { const c = costAt(s, 'road', p.x, p.y); if (total + c > s.gold) break; total += c; take.push(p.y * m.size + p.x); }
  if (!take.length) return null;
  undo.push(snapshot(s, take, take.length > 1 ? `${take.length} roads` : 'Road', total));
  s.gold -= total;
  for (const i of take) { if (m.tiles[i].g === 'forest') s.felled = (s.felled ?? 0) + 1; m.tiles[i].g = 'road'; }
  return { tiles: take, label: 'Road' };
}

function whyNotRoadIgnoringGold(s: GameState, x: number, y: number) {
  const why = whyNot(s, 'road', x, y);
  return why === 'Not enough gold' ? '' : why;
}

/** Gold back when demolishing: half the cost. */
export const refund = (type: Tool) => Math.floor(BUILD[type].cost / 2);

export function demolish(s: GameState, x: number, y: number, undo: UndoStep[]): Change | null {
  const m = s.map, i = y * m.size + x, t = m.tiles[i];
  if (!t || x < 0 || y < 0 || x >= m.size || y >= m.size) return null;
  if (t.b >= 0) {
    const b = m.buildings[t.b];
    if (b.type === 'keep') return null;
    const back = b.ruin ? 0 : refund(b.type);
    undo.push(snapshot(s, [i], b.ruin ? 'Clear ruins' : `Demolish ${BUILD[b.type].name}`, -back));
    m.buildings.splice(t.b, 1);
    reindex(m);
    s.gold += back;
    return { tiles: [i], label: b.ruin ? 'Ruins' : BUILD[b.type].name };
  }
  if (t.g === 'road') {
    undo.push(snapshot(s, [i], 'Remove road', -refund('road')));
    t.g = 'grass';
    s.gold += refund('road');
    return { tiles: [i], label: 'Road' };
  }
  return null;
}

/** Gold to rebuild a burned building: half what it cost new. */
export const rebuildCost = (type: BuildingType) => Math.ceil(BUILD[type].cost / 2);

/** Rebuilds a ruin where it stands. */
export function rebuild(s: GameState, x: number, y: number, undo: UndoStep[]): Change | null {
  const t = tileAt(s.map, x, y);
  if (!t || t.b < 0) return null;
  const b = s.map.buildings[t.b];
  if (!b.ruin || s.gold < rebuildCost(b.type)) return null;
  const cost = rebuildCost(b.type);
  undo.push(snapshot(s, [y * s.map.size + x], `Rebuild ${BUILD[b.type].name}`, cost));
  s.gold -= cost;
  b.ruin = false;
  return { tiles: [y * s.map.size + x], label: BUILD[b.type].name };
}

export function undoLast(s: GameState, undo: UndoStep[]): Change | null {
  const u = undo.pop();
  if (!u) return null;
  for (const [i, t] of u.tiles) {
    if (t.g === 'forest' && s.map.tiles[i].g !== 'forest') s.felled = Math.max(0, (s.felled ?? 0) - 1);
    s.map.tiles[i] = { ...t };
  }
  s.map.buildings = u.buildings;
  reindex(s.map);
  s.gold += u.gold;
  return { tiles: u.tiles.map(([i]) => i), label: u.label };
}

export const countOf = (s: GameState, type: BuildingType) => s.map.buildings.reduce((n, b) => n + (b.type === type && !b.ruin ? 1 : 0), 0);
