import type { RiteKind } from './rites';
import { BUILD, CLEAR_COST, WONDER_COST, builds, def, tierOf, tierRank } from './catalog';
import { Building, BuildingType, GameMap, Tile, blightTiles, generateDeep, generateMap, reveal, Start, tileAt } from './map';
import { ThreatState, newThreats } from './threats';
import { Race, RULES } from './races';
import { INFO } from './peoples';
import { fertility, inReach } from './reach';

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
  /** First-time tips already shown in this realm. */
  tips?: string[];
  /** The last month's report, for the breakdown sheets and the demand meter. */
  report: MonthReport | null;
  /** What the town crier has announced, newest last. */
  log?: News[];
  /** Fire, flood, hard winters, wolves and raids: warned, then struck, then reported. */
  threats?: ThreatState;
  /** The people who founded the realm. Older saves are human. */
  race?: Race;
  /** The city's name. Older saves are Riverhold. */
  city?: string;
  /** Orcs only: captives who work and eat but do not breed. Not counted in people. */
  captives?: number;
  /** Forest tiles cleared for building since the founding (elves mourn them). */
  felled?: number;
  /** Dwarves only: the mine level under the hold. */
  deep?: GameMap;
  /** Which level the player is looking at and building on (dwarves). Not part of the city itself. */
  layer?: 'surface' | 'deep';
  /** Orcs only: the Warlord walks the pits until this month. */
  warlord?: number;
  /** Folk of other races who have settled here, counted among the people. */
  kin?: Partial<Record<Race, number>>;
  /** A band of another race asking to settle, until the month it moves on. */
  offer?: { race: Race; n: number; until: number } | null;
  /** The month the last band asked, for spacing them out. */
  asked?: number;
  /** A feast on the green lifts mood until this month; the month the last one was held. */
  feast?: number;
  feasted?: number;
  /** Aether drawn by shrines and ley groves, spent on rites. */
  aether?: number;
  /** The rite that holds now, until a month. */
  rite?: { kind: RiteKind; until: number; standing?: boolean } | null;
  /** Orcs: the warband that marched out in spring, home again the month after. */
  warband?: { n: number; back: number } | null;
  /** Dwarves: the lost clans have come home to the Throne Hall. */
  clans?: boolean;
}

export interface News { m: number; text: string; x?: number; y?: number; kind?: '' | 'danger' | 'omen' }

export interface MonthReport {
  homes: number; workers: number; jobs: number; staffing: number;
  food: { grown: number; eaten: number; fed: number; farms: number; soil: number; millBonus: number; toolBonus: number; season: number; mushrooms?: number; bought?: number; hunted?: number; fished?: number; fruit?: number; bakeBonus?: number; wildYear?: number; wargs?: number };
  gold: { tithe: number; fees: number; upkeep: number; wages?: number; roads: number; firewood: number; net: number; mines?: number; trade?: number; travellers?: number; upgrades?: number; caravans?: number; tolls?: number; boats?: number; shadow?: number };
  /** Homes at levels 1, 2 and 3, and how many grew or slipped back this month. */
  levels?: [number, number, number]; grew?: number; slipped?: number;
  people: { births: number; settlers: number; deaths: number; leaving: number; grownUp: number; kids: number; adults: number; elders: number; families: number; cold?: number; captives?: number; taken?: number; escaped?: number; revolt?: [number, number] | null; rising?: [number, number, number, number]; horror?: [number, number, number]; warband?: { n: number; loot: number; taken: number; lost: number }; clans?: number };
  /** Share of homes within reach of a market, the Watch, and a chapel or shrine. */
  reach: { trade: number; safety: number; faith: number };
  mood: [string, number][];
  demand: { homes: number; markets: number; workshops: number };
  /** Aether gathered this month, and indexes of map tiles changed by blight or regrowth. */
  aether?: number; tiles?: number[];
}

/**
 * A new realm. The 'founding' start (every new game) is the fortress alone on the main road, with a
 * founding party of eight living in it, 1,500 gold and stored food. 'hamlet' is the older start
 * with a village already built, kept for tests and scripted checks.
 */
export function newGame(seed = 7, race: Race = 'humans', start: Start = 'hamlet'): GameState {
  const map = generateMap(race, seed, undefined, start);
  const keep = map.buildings.find((b) => b.type === 'keep')!;
  const st = start === 'founding' ? RULES[race].founders : RULES[race].start;
  return {
    version: 1, map, gold: start === 'founding' ? RULES[race].econ.gold : 1000, people: st.people, kids: st.kids, elders: st.elders, stores: 260, mood: 70, tithe: race === 'elves' || race === 'dwarves' ? 8 : 10, // elves and dwarves start at their 8% line, so the grove isn't sour from day one
    month: 0, speed: 1, paused: false, guide: 0, report: null, threats: newThreats(),
    race, city: INFO[race].city, ...(race === 'orcs' ? { captives: 0 } : {}), felled: 0,
    ...(race === 'dwarves' ? { deep: generateDeep(seed, map.size, keep) } : {}),
  };
}

export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const season = (s: GameState) => Math.floor((s.month % 12) / 3);
export const year = (s: GameState) => Math.floor(s.month / 12) + 1;

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const isRoad = (t?: Tile) => !!t && (t.g === 'road' || t.g === 'bridge');

/** The level being built on: the Deep when a dwarf player is looking at it, else the surface. */
export const inDeep = (s: GameState) => s.layer === 'deep' && !!s.deep;
export const mapOf = (s: GameState) => (inDeep(s) ? s.deep! : s.map);
/** A building or road as this realm knows it, on the level in view. */
export const defOf = (s: GameState, tool: Tool) => def(s.race, tool, inDeep(s) && tool === 'road');

/** Gold needed to place `tool` at x,y (including clearing trees), or Infinity off the map. */
export function costAt(s: GameState, tool: Tool, x: number, y: number) {
  const m = mapOf(s), t = tileAt(m, x, y);
  if (!t) return Infinity;
  const base = defOf(s, tool).cost;
  if (tool === 'wall' || tool === 'gate') return m.buildings.some((b) => b.type === 'quarry' && !b.ruin) ? Math.ceil(base * 0.75) : base;
  // A timber yard close by cuts the cost of anything built near it.
  const timber = tool !== 'road' && !inDeep(s) && m.buildings.some((b) => b.type === 'timber' && !b.ruin && inReach('timber', b.x, b.y, x, y));
  // The elves' windfall yard: fallen wood, a tenth off.
  const windfall = tool !== 'road' && !timber && !inDeep(s) && m.buildings.some((b) => b.type === 'windfall' && !b.ruin && inReach('timber', b.x, b.y, x, y));
  // A tree-loft is built into the tree: nothing to clear.
  return Math.round(base * (timber ? 0.85 : windfall ? 0.9 : 1)) + (t.g === 'forest' && tool !== 'treeloft' ? CLEAR_COST : 0);
}

/** The seam a new mine shaft at x,y would work: one beside it that no other shaft works yet. */
export function seamFor(m: GameMap, x: number, y: number): Building | null {
  for (const [dx, dy] of N4) {
    const t = tileAt(m, x + dx, y + dy);
    const b = t && t.b >= 0 ? m.buildings[t.b] : null;
    if (!b || (b.type !== 'ore' && b.type !== 'gems')) continue;
    const taken = N4.some(([ex, ey]) => { const o = tileAt(m, b.x + ex, b.y + ey); return !!o && o.b >= 0 && m.buildings[o.b].type === 'mshaft' && !(b.x + ex === x && b.y + ey === y); });
    if (!taken) return b;
  }
  return null;
}

/** Why `tool` can't go at x,y, in plain words, or '' when it can. */
export function whyNot(s: GameState, tool: Tool, x: number, y: number): string {
  const m = mapOf(s), t = tileAt(m, x, y);
  if (!t) return 'Off the map';
  const d = defOf(s, tool);
  if (inDeep(s)) return whyNotDeep(s, m, tool, x, y);
  if (d.deep) return 'Only in the Deep';
  if (!builds(s.race ?? 'humans', tool)) return `${INFO[s.race ?? 'humans'].tag} never build one`;
  if (d.wonder && hasWonder(s)) return 'Only one Wonder in a city';
  if (d.tier && tierRank(tierOf(s.people)) < tierRank(d.tier)) return `Unlocks at ${d.tier}`;
  if (t.g === 'water') return 'On water';
  if (t.b >= 0) return 'Already built here';
  if (tool === 'road') {
    if (t.g === 'road' || t.g === 'bridge') return 'Already a road';
    if (t.g === 'field') return 'On farmland';
  } else if (d.drawn || tool === 'gate') {
    // Walls need no road beside them; across a road they become a gate.
    if (t.g === 'bridge') return 'On a bridge';
    if (t.g === 'field') return 'On farmland';
    if ((tool === 'gate') !== (t.g === 'road')) return tool === 'gate' ? 'Gates go on roads' : 'On a road';
  } else {
    if (t.g === 'road' || t.g === 'bridge') return 'On a road';
    if (t.g === 'field') return 'On farmland';
    if (x <= 0 || y <= 0 || x >= m.size - 1 || y >= m.size - 1) return 'Too close to the edge';
    const nb = N4.map(([dx, dy]) => tileAt(m, x + dx, y + dy));
    if (!nb.some(isRoad)) return 'Needs a road next to it';
    if (d.bank && !nb.some((n) => n?.g === 'water')) return 'Needs a riverbank';
    if (tool === 'quarry' && fertility(m)[y * m.size + x] >= 0.9) return 'Needs poor, stony ground';
    const around = (r: number, test: (t: Tile, b: Building | null) => boolean) => {
      let k = 0;
      for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) { const o = tileAt(m, xx, yy); if (o && (xx !== x || yy !== y) && test(o, o.b >= 0 ? m.buildings[o.b] : null)) k++; }
      return k;
    };
    if (tool === 'treeloft' && t.g !== 'forest') return 'Must stand in the forest';
    if (tool === 'windfall' && t.g === 'forest') return 'Build it in a clearing: it fells no trees';
    if (tool === 'tollbridge' && !around(1, (o) => o.g === 'bridge')) return 'Must stand beside a bridge';
    if (tool === 'leygrove' && around(3, (o) => o.g === 'forest') < 8) return 'Needs 8 forest tiles within 3';
    if (tool === 'runeforge' && !around(2, (_o, b) => !!b && b.type === 'smithy' && !b.ruin)) return `Must stand within 2 tiles of a ${def(s.race, 'smithy').name.toLowerCase()}`;
  }
  if (s.gold < costAt(s, tool, x, y)) return 'Not enough gold';
  return '';
}

function whyNotDeep(s: GameState, m: GameMap, tool: Tool, x: number, y: number): string {
  const t = tileAt(m, x, y)!, d = defOf(s, tool);
  if (tool !== 'road' && !d.deep) return 'Only on the surface';
  if (tool !== 'road' && !builds(s.race ?? 'humans', tool)) return `${INFO[s.race ?? 'humans'].tag} never build one`;
  if (d.tier && tierRank(tierOf(s.people)) < tierRank(d.tier)) return `Unlocks at ${d.tier}`;
  if (d.wonder && hasWonder(s)) return 'Only one Wonder in a city';
  if (t.seal) return 'Bedrock: the way on is through the Sealed Door';
  if (!t.lit) return 'Unexplored rock: dig towards it';
  if (t.b >= 0) return m.buildings[t.b].type === 'sdoor' ? 'The Sealed Door' : BUILD[m.buildings[t.b].type].found ? 'A seam: build a shaft beside it' : 'Already built here';
  if (tool === 'road') {
    if (t.g === 'road') return 'Already a tunnel';
  } else if (t.g === 'road') return 'On a tunnel';
  if (x <= 0 || y <= 0 || x >= m.size - 1 || y >= m.size - 1) return 'Too close to the edge';
  if (!N4.some(([dx, dy]) => isRoad(tileAt(m, x + dx, y + dy)))) return tool === 'road' ? 'Dig from a tunnel' : 'Needs a tunnel next to it';
  if (tool === 'mshaft' && !seamFor(m, x, y)) return 'Needs a seam beside it';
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
 * spent (negative for a refund). An action can be taken back only in the month it was made: after that the
 * town has moved on (homes grew, fires burned), and pulling a building down refunds half, like any other.
 */
export interface UndoStep { tiles: [number, Tile][]; buildings: Building[]; gold: number; label: string; deep?: boolean; month?: number }

export interface Change { tiles: number[]; label: string; deep?: boolean; found?: Building[]; bridges?: number }

function snapshot(s: GameState, idx: number[], label: string, spent: number): UndoStep {
  const m = mapOf(s);
  return { tiles: idx.map((i) => [i, { ...m.tiles[i] }]), buildings: m.buildings.map((b) => ({ ...b })), gold: spent, label, month: s.month, ...(inDeep(s) ? { deep: true } : {}) };
}

/** Places one building. Returns the tiles that changed, or null if it can't go there. */
export function placeBuilding(s: GameState, type: BuildingType, x: number, y: number, undo: UndoStep[]): Change | null {
  if (whyNot(s, type, x, y)) return null;
  const m = mapOf(s), i = y * m.size + x, t = m.tiles[i];
  // A farmstead ploughs up to three open neighbours.
  const fields: number[] = [];
  if (type === 'farm') {
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const n = tileAt(m, x + dx, y + dy);
      if (n && n.g === 'grass' && n.b < 0 && fields.length < 3 && !N4.some(([ex, ey]) => isRoad(tileAt(m, x + dx + ex, y + dy + ey)))) fields.push((y + dy) * m.size + x + dx);
    }
  }
  // A shadow-forge poisons the land around it (4 tiles) the day it is lit.
  const blight = type === 'shadowforge' ? blightTiles(m, x, y, 4).filter((j) => j !== i) : [];
  const cost = costAt(s, type, x, y);
  const name = defOf(s, type).name;
  undo.push(snapshot(s, [i, ...fields, ...blight], name, cost));
  s.gold -= cost;
  if (t.g === 'forest' && type !== 'treeloft') { t.g = 'grass'; s.felled = (s.felled ?? 0) + 1; }
  t.b = m.buildings.length;
  m.buildings.push({ type, x, y, at: s.month, ...(type === 'wonder' ? { stage: 1 as const } : {}) });
  for (const f of fields) m.tiles[f].g = 'field';
  for (const j of blight) { const o = m.tiles[j]; o.blight = 1; if (o.g === 'forest') o.g = 'grass'; }
  return { tiles: [i, ...fields, ...blight], label: name, ...(inDeep(s) ? { deep: true } : {}) };
}

/** Tiles on an L-shaped path from a to b: along x first, then y. */
export function roadPath(a: { x: number; y: number }, b: { x: number; y: number }) {
  const out: { x: number; y: number }[] = [];
  const sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
  for (let x = a.x; ; x += sx) { out.push({ x, y: a.y }); if (x === b.x) break; }
  if (sy) for (let y = a.y + sy; ; y += sy) { out.push({ x: b.x, y }); if (y === b.y) break; }
  return out;
}

/** Gold for each tile of bridge, and the widest water a bridge may span. */
export const BRIDGE_COST = 25;
export const BRIDGE_SPAN = 4;

/**
 * Where a road drag crosses the river, the water tiles that become bridge, and why any can't.
 * A bridge must go straight across from bank to bank (or from a road or bridge already there),
 * at most BRIDGE_SPAN tiles of water, and never on the still pools.
 */
export function bridgesOn(m: GameMap, path: { x: number; y: number }[]): { ok: Set<number>; why: Map<number, string> } {
  const ok = new Set<number>(), why = new Map<number, string>();
  const water = (p: { x: number; y: number }) => tileAt(m, p.x, p.y)?.g === 'water';
  for (let i = 0; i < path.length; i++) {
    if (!water(path[i])) continue;
    let j = i;
    while (j + 1 < path.length && water(path[j + 1])) j++;
    const run = path.slice(i, j + 1), idx = run.map((p) => p.y * m.size + p.x);
    const before = path[i - 1], after = path[j + 1];
    const straight = (a?: { x: number; y: number }, b?: { x: number; y: number }) => !!a && !!b && (a.x === b.x || a.y === b.y);
    const axisX = run.length > 1 ? run[0].y === run[1].y : before ? before.y === run[0].y : after ? after.y === run[0].y : true;
    const line = run.every((p) => (axisX ? p.y === run[0].y : p.x === run[0].x)) && (!before || (axisX ? before.y === run[0].y : before.x === run[0].x)) && (!after || (axisX ? after.y === run[0].y : after.x === run[0].x));
    // The far bank: the next tile along the line (the drag may stop on the last water tile).
    const end = (p: { x: number; y: number }, d: number) => axisX ? { x: p.x + d, y: p.y } : { x: p.x, y: p.y + d };
    const dir = run.length > 1 ? (axisX ? Math.sign(run[1].x - run[0].x) : Math.sign(run[1].y - run[0].y)) : before ? (axisX ? Math.sign(run[0].x - before.x) : Math.sign(run[0].y - before.y)) : 1;
    const near = before ?? end(run[0], -dir), far = after ?? end(run[run.length - 1], dir);
    const land = (p: { x: number; y: number }) => { const t = tileAt(m, p.x, p.y); return !!t && t.g !== 'water'; };
    const reason = run.some((p) => tileAt(m, p.x, p.y)?.pool) ? 'No bridge over the sacred pool'
      : !line || !straight(near, far) ? 'Bridges go straight across'
      : run.length > BRIDGE_SPAN ? `Too wide to bridge (${BRIDGE_SPAN} tiles at most)`
      : !land(near) || !land(far) ? 'A bridge needs a bank at both ends'
      : '';
    for (const k of idx) { if (reason) why.set(k, reason); else ok.add(k); }
    i = j;
  }
  return { ok, why };
}

/** Lays road on every buildable tile of a path, as one undo step. Where it crosses the river, it builds a bridge. */
export function placeRoad(s: GameState, path: { x: number; y: number }[], undo: UndoStep[]): Change | null {
  const m = mapOf(s), deep = inDeep(s);
  let total = 0;
  const take: number[] = [];
  if (deep) {
    // Tunnels are dug one after another along the path, so each new one opens the way for the next.
    const before = m.tiles.map((t) => ({ ...t }));
    const found: Building[] = [];
    for (const p of path) {
      if (whyNotRoadIgnoringGold(s, p.x, p.y) !== '') continue;
      const c = costAt(s, 'road', p.x, p.y);
      if (total + c > s.gold) break;
      total += c; take.push(p.y * m.size + p.x); m.tiles[p.y * m.size + p.x].g = 'road';
      found.push(...reveal(m, p.x, p.y));
    }
    if (!take.length) return null;
    // Undo puts back every tile the digging lit, too.
    const touched = new Set(take);
    m.tiles.forEach((t, i) => { if (t.lit !== before[i].lit) touched.add(i); });
    const after = [...touched].map((i) => [i, { ...m.tiles[i] }] as [number, Tile]);
    for (const i of touched) m.tiles[i] = { ...before[i] };
    undo.push(snapshot(s, [...touched], take.length > 1 ? `${take.length} tunnels` : 'Tunnel', total));
    for (const [i, t] of after) m.tiles[i] = t;
    s.gold -= total;
    return { tiles: [...touched], label: 'Tunnel', deep: true, found };
  }
  const br = bridgesOn(m, path);
  const ok = path.filter((p) => br.ok.has(p.y * m.size + p.x) || whyNotRoadIgnoringGold(s, p.x, p.y) === '');
  for (const p of ok) {
    const i = p.y * m.size + p.x, c = br.ok.has(i) ? BRIDGE_COST : costAt(s, 'road', p.x, p.y);
    if (total + c > s.gold) break;
    total += c; take.push(i);
  }
  // A bridge is built whole or not at all: drop the spans the gold ran out on.
  const kept = take.filter((i) => !br.ok.has(i) || bridgeWhole(m, i, take, br.ok));
  total -= (take.length - kept.length) * BRIDGE_COST;
  if (!kept.length) return null;
  const spans = kept.filter((i) => br.ok.has(i)).length;
  undo.push(snapshot(s, kept, spans ? (spans > 1 ? `Bridge of ${spans}` : 'Bridge') : kept.length > 1 ? `${kept.length} roads` : 'Road', total));
  s.gold -= total;
  for (const i of kept) { if (m.tiles[i].g === 'forest') s.felled = (s.felled ?? 0) + 1; m.tiles[i].g = br.ok.has(i) ? 'bridge' : 'road'; }
  return { tiles: kept, label: spans ? 'Bridge' : 'Road', ...(spans ? { bridges: spans } : {}) };
}

/** Raises a wall along a path, as one undo step: a gate where it crosses a road, wall everywhere else it can stand. */
export function placeWall(s: GameState, path: { x: number; y: number }[], undo: UndoStep[]): Change | null {
  const m = mapOf(s);
  if (inDeep(s)) return null;
  const take: { i: number; type: BuildingType; cost: number }[] = [];
  let total = 0;
  for (const p of path) {
    const t = tileAt(m, p.x, p.y);
    if (!t) continue;
    const type: BuildingType = t.g === 'road' ? 'gate' : 'wall';
    const why = whyNot(s, type, p.x, p.y);
    if (why && why !== 'Not enough gold') continue;
    const c = costAt(s, type, p.x, p.y) + (t.g === 'forest' ? CLEAR_COST : 0);
    if (total + c > s.gold) break;
    total += c; take.push({ i: p.y * m.size + p.x, type, cost: c });
  }
  if (!take.length) return null;
  undo.push(snapshot(s, take.map((k) => k.i), take.length > 1 ? `${take.length} walls` : 'Wall', total));
  s.gold -= total;
  for (const { i, type } of take) {
    const t = m.tiles[i];
    if (t.g === 'forest' && type !== 'treeloft') { t.g = 'grass'; s.felled = (s.felled ?? 0) + 1; }
    t.b = m.buildings.length;
    m.buildings.push({ type, x: i % m.size, y: (i / m.size) | 0, at: s.month });
  }
  return { tiles: take.map((k) => k.i), label: defOf(s, 'wall').name };
}

function whyNotRoadIgnoringGold(s: GameState, x: number, y: number) {
  const why = whyNot(s, 'road', x, y);
  return why === 'Not enough gold' ? '' : why;
}

/** Every water tile of the span holding i is in `take`. */
function bridgeWhole(m: GameMap, i: number, take: number[], ok: Set<number>) {
  const n = m.size, x = i % n, y = (i / n) | 0, has = new Set(take);
  for (const [dx, dy] of N4) for (let k = 1; k <= BRIDGE_SPAN; k++) {
    const j = (y + dy * k) * n + (x + dx * k);
    if (!ok.has(j)) break;
    if (!has.has(j)) return false;
  }
  return true;
}

/** Gold back when demolishing: half the cost. */
export const refund = (type: Tool, deep = false) => Math.floor(def(undefined, type, deep).cost / 2);

export function demolish(s: GameState, x: number, y: number, undo: UndoStep[]): Change | null {
  const m = mapOf(s), i = y * m.size + x, t = m.tiles[i], deep = inDeep(s);
  if (!t || x < 0 || y < 0 || x >= m.size || y >= m.size) return null;
  if (t.b >= 0) {
    const b = m.buildings[t.b], name = defOf(s, b.type).name;
    if (b.type === 'keep' || BUILD[b.type].found) return null;
    const back = b.ruin ? 0 : refund(b.type);
    undo.push(snapshot(s, [i], b.ruin ? 'Clear ruins' : `Demolish ${name}`, -back));
    m.buildings.splice(t.b, 1);
    reindex(m);
    s.gold += back;
    return { tiles: [i], label: b.ruin ? 'Ruins' : name, ...(deep ? { deep } : {}) };
  }
  if (t.g === 'bridge') {
    // The whole span comes down together, back to open water.
    const span: number[] = [i], n = m.size, x0 = i % n, y0 = (i / n) | 0;
    for (const [dx, dy] of N4) for (let k = 1; ; k++) { const j = (y0 + dy * k) * n + x0 + dx * k, o = tileAt(m, x0 + dx * k, y0 + dy * k); if (!o || o.g !== 'bridge') break; span.push(j); }
    const back = Math.floor(BRIDGE_COST / 2) * span.length;
    undo.push(snapshot(s, span, 'Remove bridge', -back));
    for (const j of span) m.tiles[j].g = 'water';
    s.gold += back;
    return { tiles: span, label: 'Bridge' };
  }
  if (t.g === 'road') {
    // A tunnel can be filled in, but not the gallery under the gate.
    const back = refund('road', deep);
    undo.push(snapshot(s, [i], deep ? 'Fill tunnel' : 'Remove road', -back));
    t.g = deep ? 'rock' : 'grass';
    s.gold += back;
    return { tiles: [i], label: deep ? 'Tunnel' : 'Road', ...(deep ? { deep } : {}) };
  }
  return null;
}

/** Gold to rebuild a burned building: half what it cost new. */
export const rebuildCost = (type: BuildingType) => Math.ceil(BUILD[type].cost / 2);
void BUILD;

/** Rebuilds a ruin where it stands. */
export function rebuild(s: GameState, x: number, y: number, undo: UndoStep[]): Change | null {
  const m = mapOf(s), t = tileAt(m, x, y);
  if (!t || t.b < 0) return null;
  const b = m.buildings[t.b];
  if (!b.ruin || s.gold < rebuildCost(b.type)) return null;
  const cost = rebuildCost(b.type);
  undo.push(snapshot(s, [y * m.size + x], `Rebuild ${def(s.race, b.type).name}`, cost));
  s.gold -= cost;
  b.ruin = false;
  return { tiles: [y * m.size + x], label: def(s.race, b.type).name, ...(inDeep(s) ? { deep: true } : {}) };
}

export function undoLast(s: GameState, undo: UndoStep[]): Change | null {
  // Only this month's actions: anything older is dropped, never rewound.
  if (undo.length && undo[undo.length - 1].month !== undefined && undo[undo.length - 1].month !== s.month) undo.length = 0;
  const u = undo.pop();
  if (!u) return null;
  const m = u.deep && s.deep ? s.deep : s.map;
  for (const [i, t] of u.tiles) {
    if (t.g === 'forest' && m.tiles[i].g !== 'forest') s.felled = Math.max(0, (s.felled ?? 0) - 1);
    m.tiles[i] = { ...t };
  }
  m.buildings = u.buildings;
  reindex(m);
  s.gold += u.gold;
  return { tiles: u.tiles.map(([i]) => i), label: u.label, ...(u.deep ? { deep: true } : {}) };
}

export const countOf = (s: GameState, type: BuildingType) => [...s.map.buildings, ...(s.deep?.buildings ?? [])].reduce((n, b) => n + (b.type === type && !b.ruin ? 1 : 0), 0);

/** The city's Wonder, on the surface or in the Deep, if one has been begun. */
export function wonderOf(s: GameState): Building | null {
  return [...s.map.buildings, ...(s.deep?.buildings ?? [])].find((b) => b.type === 'wonder') ?? null;
}
export const hasWonder = (s: GameState) => !!wonderOf(s);

/** Gold for the Wonder's next stage, or null when it is finished (or not begun). */
export function nextStageCost(s: GameState): number | null {
  const w = wonderOf(s);
  if (!w || w.ruin || (w.stage ?? 1) >= 3) return null;
  return WONDER_COST[(w.stage ?? 1) as 1 | 2];
}

/** Raises the Wonder one stage. Returns why not, or '' when it is done. Not undoable: a Wonder's stone is set. */
export function raiseWonder(s: GameState): string {
  const w = wonderOf(s), cost = nextStageCost(s);
  if (!w || cost === null) return w ? 'It is finished' : 'No Wonder begun';
  if (s.gold < cost) return `Needs ${cost.toLocaleString('en')} gold`;
  s.gold -= cost;
  w.stage = ((w.stage ?? 1) + 1) as 2 | 3;
  return '';
}

/** How far the Wonder has risen: 0 if none, 3 when finished. Ruined, it does nothing. */
export const wonderStage = (s: GameState) => { const w = wonderOf(s); return w && !w.ruin ? w.stage ?? 1 : 0; };
