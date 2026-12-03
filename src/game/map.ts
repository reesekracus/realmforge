import { Rng, valueNoise } from './rng';

/** Ground kinds. Buildings sit on top of a tile and are listed separately. */
export type Ground = 'grass' | 'water' | 'road' | 'bridge' | 'field' | 'forest' | 'rock';

export interface Tile {
  g: Ground;
  /** A stable random value per tile, used for tree size and texture variation. */
  v: number;
  /** Index into GameMap.buildings, or -1. */
  b: number;
  /** Still water (the elves' sacred spring), as opposed to the river. */
  pool?: 1;
  /** The Deep: rock the miners have seen. Unseen rock stays dark. */
  lit?: 1;
  /** The Deep: the vault behind the Sealed Door, which no pick can cut until the door is opened. */
  seal?: 1;
  /** Orc lands only: poisoned by a shadow-forge. Blighted fields grow nothing and trees die. */
  blight?: 1;
}

export type BuildingType =
  | 'keep' | 'cottage' | 'farm' | 'market' | 'smithy' | 'mill' | 'watch'
  | 'chapel' | 'tower' | 'shrine'
  /** Homes and services: wells, greens, healers, inns, schools and granaries. */
  | 'well' | 'green' | 'healer' | 'inn' | 'school' | 'granary'
  /** Food, crafts and defense: forest and water food, orchards, bakeries, timber and stone, caravans, walls and the garrison. */
  | 'hunt' | 'fishery' | 'orchard' | 'bakery' | 'timber' | 'quarry' | 'post' | 'barracks' | 'wall' | 'gate'
  /** Each race's own buildings, and its Wonder. */
  | 'tollbridge' | 'harbour' | 'guildhall' | 'tourney'
  | 'treeloft' | 'windfall' | 'wardens' | 'leygrove' | 'quay'
  | 'grudge' | 'runeforge' | 'vault'
  | 'pikes' | 'kennels' | 'warcamp' | 'shadowforge'
  | 'wonder'
  /** The dwarves' Deep: what they build, and what they find. */
  | 'mshaft' | 'mhall' | 'ore' | 'gems' | 'sdoor';

/** Found in the rock, not built. */
export const FOUND: BuildingType[] = ['ore', 'gems', 'sdoor'];

export interface Building {
  type: BuildingType;
  x: number;
  y: number;
  /** Burned by fire or raiders: stands as a ruin, doing nothing, until rebuilt or cleared. */
  ruin?: boolean;
  /** Seams only: gold still in the rock (unset: untouched, a full seam). */
  left?: number;
  /** Seams behind the Sealed Door: they hold twice the gold. */
  rich?: 1;
  /** Homes only: level 2 or 3, grown in place once the services they need are in reach. */
  lvl?: 2 | 3;
  /** The month it was built (orchards bear from their third year). */
  at?: number;
  /** A Wonder only: how far it has risen, 1 to 3 (3 is finished). */
  stage?: 1 | 2 | 3;
}

export interface GameMap {
  size: number;
  seed: number;
  tiles: Tile[];
  buildings: Building[];
  /** How rich the land is overall: foothills and ash grow less than a river valley. */
  soil?: number;
  /** The Deep only: the Sealed Door has been opened. */
  opened?: number;
  /** The Deep only: the month the last horror came up from below. */
  horror?: number;
}

export const MAP_SIZE = 64;

export const tileAt = (m: GameMap, x: number, y: number): Tile | undefined =>
  x >= 0 && y >= 0 && x < m.size && y < m.size ? m.tiles[y * m.size + x] : undefined;

/** River centre line: crosses the map diagonally with a gentle meander. */
export function riverY(x: number, size: number, amp = 1.6): number {
  const mid = Math.floor(size / 2);
  return Math.round(mid - 7 + (x - mid) * 0.5 + amp * Math.sin(x / 2.6));
}

/** How each race's land is shaped. */
interface Terrain {
  /** Forest noise threshold: lower is thicker forest. */
  forest: number;
  /** River meander and whether it is a stream from a spring. */
  amp: number;
  /** How much forest presses in at the edges, and how wide the founding clearing is. */
  edge: number; clearing: number;
  /** Field clumps around the hamlet, as offsets from the crossroads. */
  fields: [number, number][];
  /** Lone trees in the open: share of open tiles. */
  soil: number;
}
const TERRAIN: Record<string, Terrain> = {
  humans: { forest: 0.56, amp: 1.6, edge: 0.42, clearing: 0.55, fields: [[-9, 2], [-8, 5], [6, -9], [7, -6], [-5, 7], [9, 6]], soil: 1 },
  // Old-growth forest presses close; a sacred spring feeds the stream; only garden plots.
  elves: { forest: 0.43, amp: 2.4, edge: 0.6, clearing: 0.7, fields: [[-9, 2], [7, -7]], soil: 1 },
  // Stony foothills: scattered pines, thin soil, a cold mountain stream.
  dwarves: { forest: 0.66, amp: 1.2, edge: 0.3, clearing: 0.5, fields: [[-9, 2], [6, -9]], soil: 0.72 },
  // Ash wastes: a few dead trees, a sluggish black river, trampled pens.
  orcs: { forest: 0.7, amp: 2, edge: 0.2, clearing: 0.5, fields: [[-9, 2], [-8, 5], [7, -6], [9, 6]], soil: 0.85 },
};

/** The human river-valley start map (kept for older saves and tests). */
export const generateHumanMap = (seed = 7, size = MAP_SIZE, start: Start = 'hamlet') => generateMap('humans', seed, size, start);

/**
 * How a realm begins. 'founding' (every new realm): only the race's fortress, its gate road joined
 * to the main road. 'hamlet': the older start with a village, fields and a mill already built,
 * kept for older tests and scripted checks.
 */
export type Start = 'founding' | 'hamlet';

/**
 * Generates a race's start map. Deterministic for a given race, seed, size and start.
 * Layout: a river (a spring-fed stream for elves) crosses the land, the main road runs east to west,
 * the founding hall stands just north of it, and forest fills the edges, as thick or as thin as the
 * race's land. The 'hamlet' start adds a village, fields and a mill around the crossing.
 */
export function generateMap(race: string, seed = 7, size = MAP_SIZE, start: Start = 'hamlet'): GameMap {
  const hamlet = start === 'hamlet';
  const T = TERRAIN[race] ?? TERRAIN.humans;
  const rng = new Rng(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < size * size; i++) tiles.push({ g: 'grass', v: rng.next(), b: -1 });
  const m: GameMap = { size, seed, tiles, buildings: [], ...(T.soil !== 1 ? { soil: T.soil } : {}) };
  const at = (x: number, y: number) => tileAt(m, x, y);
  const c = Math.floor(size / 2) - 1; // the crossroads

  // River, two tiles wide. The seed shifts its bends a little so every realm differs.
  const phase = (seed % 7) * 0.9;
  const wiggle = race === 'humans' ? 0 : 0.8;
  // Near the hall the river keeps its distance, so the founding hamlet always has dry land.
  const ry = (x: number) => { const y = Math.round(riverY(x, size, T.amp) + Math.sin(x / 5.3 + phase) * wiggle); return Math.abs(x - c) <= 4 ? Math.min(y, c - 6) : y; };
  for (let x = 0; x < size; x++) for (const y of [ry(x), ry(x) + 1]) { const t = at(x, y); if (t) t.g = 'water'; }
  if (race === 'elves') {
    // The sacred spring: a round pool in the deep wood beyond the stream.
    const px = c - 8, py = ry(c - 8) - 5;
    for (let y = py - 3; y <= py + 3; y++) for (let x = px - 3; x <= px + 3; x++) {
      const t = at(x, y), d = Math.hypot(x - px, (y - py) * 1.1);
      if (t && d <= 2.6) { t.g = 'water'; t.pool = 1; }
    }
  }
  // Roads: the main road east to west, and the hall's gate road down to it. The hamlet start also
  // runs the gate road on south to the edge and lays a lane by the hall.
  const road = (x: number, y: number) => { const t = at(x, y); if (t && !t.pool) t.g = t.g === 'water' ? 'bridge' : 'road'; };
  for (let x = 1; x < size - 1; x++) road(x, c + 1);
  for (let y = c - 3; y < (hamlet ? size - 2 : c + 1); y++) road(c, y); // starts at the hall's gate
  if (hamlet) for (let x = c - 3; x <= c + 3; x++) { const t = at(x, c - 2); if (t && t.g === 'grass') t.g = 'road'; }

  // Forest from smooth noise, thicker toward the edges; the land near the water and the hamlet stays open.
  const n1 = valueNoise(seed, 7), n2 = valueNoise(seed + 101, 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const t = at(x, y)!;
    if (t.g !== 'grass') continue;
    const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
    const fromRiver = Math.abs(y - ry(x));
    const fromCross = Math.hypot(x - c, y - c);
    let f = n1(x, y) * 0.75 + n2(x, y) * 0.25;
    f += Math.max(0, T.edge - edge * 0.06);
    f -= Math.max(0, 0.35 - fromRiver * 0.06);
    f -= Math.max(0, T.clearing - fromCross * 0.06);
    if (f > T.forest) t.g = 'forest';
  }

  // Field strips on open ground around the hamlet.
  if (hamlet) for (const [dx, dy] of T.fields) for (let y = c + dy; y < c + dy + 2; y++) for (let x = c + dx; x < c + dx + 3; x++) {
    const t = at(x, y); if (t && t.g === 'grass') t.g = 'field';
  }

  // The founding hamlet.
  const place = (x: number, y: number, type: BuildingType) => {
    const t = at(x, y);
    if (!t || t.b >= 0 || t.g === 'water' || t.g === 'road' || t.g === 'bridge') return;
    if (t.g === 'forest' || t.g === 'field') t.g = 'grass';
    t.b = m.buildings.length;
    m.buildings.push({ type, x, y });
  };
  place(c, c - 4, 'keep');
  if (!hamlet) return m;
  ([[-1, 0, 'cottage'], [1, 0, 'market'], [-1, -1, 'cottage'], [1, -1, 'cottage'], [-1, 2, 'smithy'],
    [1, 2, 'cottage'], [-2, 0, 'cottage'], [2, 0, 'cottage'], [-1, -3, 'cottage'], [1, -3, 'cottage'],
    [2, 2, 'watch'], [-8, 2, 'farm'], [7, -7, 'farm'], [-1, 6, 'farm']] as [number, number, BuildingType][])
    .forEach(([dx, dy, type]) => place(c + dx, c + dy, type));
  // Every farmstead has its fields: open land around it that does not touch a road.
  const isRoad = (x: number, y: number) => { const t = at(x, y); return !!t && (t.g === 'road' || t.g === 'bridge'); };
  for (const b of m.buildings.filter((b) => b.type === 'farm')) {
    let have = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].filter(([dx, dy]) => at(b.x + dx, b.y + dy)?.g === 'field').length;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const x = b.x + dx, y = b.y + dy, t = at(x, y);
      if (have >= 3 || !t || t.b >= 0 || (t.g !== 'grass' && t.g !== 'forest')) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([ex, ey]) => isRoad(x + ex, y + ey))) continue;
      t.g = 'field'; have++;
    }
  }
  // A mill on the first open bank west of the crossroads.
  for (let x = c - 4; x > 2; x--) {
    const y = ry(x) + 2;
    const t = at(x, y);
    if (t && t.g === 'grass' && t.b < 0 && at(x, y - 1)?.g === 'water') { place(x, y, 'mill'); break; }
  }
  return m;
}

/** Tiles within `r` of x,y. */
const around = (m: GameMap, x: number, y: number, r: number) => {
  const out: Tile[] = [];
  for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) { const t = tileAt(m, i, j); if (t && (i - x) ** 2 + (j - y) ** 2 <= r * r + 0.5) out.push(t); }
  return out;
};

/** Lights the rock within 2 tiles of x,y; returns the found things (seams, the door) newly seen. */
export function reveal(m: GameMap, x: number, y: number): Building[] {
  const found: Building[] = [];
  for (const t of around(m, x, y, 2)) {
    if (t.lit || t.seal) continue;
    t.lit = 1;
    if (t.b >= 0) found.push(m.buildings[t.b]);
  }
  return found;
}

/**
 * The dwarves' Deep, under the hold: solid rock with seams of gold and gems, and one Sealed Door.
 * A short tunnel runs from the stair under the Mountain gate. Everything else starts dark.
 */
export function generateDeep(seed: number, size: number, gate: { x: number; y: number }): GameMap {
  const rng = new Rng(seed * 31 + 5);
  const tiles: Tile[] = [];
  for (let i = 0; i < size * size; i++) tiles.push({ g: 'rock', v: rng.next(), b: -1 });
  const m: GameMap = { size, seed, tiles, buildings: [] };
  const put = (x: number, y: number, type: BuildingType) => {
    const t = tileAt(m, x, y);
    if (!t || t.b >= 0 || t.g !== 'rock' || x < 2 || y < 2 || x > size - 3 || y > size - 3) return false;
    t.b = m.buildings.length; m.buildings.push({ type, x, y });
    return true;
  };
  // The stair and the first gallery: east and west of the gate, then a little south.
  const dig = (x: number, y: number) => { const t = tileAt(m, x, y); if (t) t.g = 'road'; };
  for (let x = gate.x - 3; x <= gate.x + 3; x++) dig(x, gate.y + 1);
  for (let y = gate.y; y <= gate.y + 4; y++) dig(gate.x, y);
  // Two seams close by so the first shaft is a short dig, then seams scattered wider, richer further out.
  put(gate.x - 3, gate.y + 3, 'ore');
  put(gate.x + 4, gate.y + 3, 'ore');
  const dist = (x: number, y: number) => Math.hypot(x - gate.x, y - gate.y);
  let ore = 0, gems = 0, tries = 0;
  while ((ore < 12 || gems < 5) && tries++ < 4000) {
    const x = 3 + Math.floor(rng.next() * (size - 6)), y = 3 + Math.floor(rng.next() * (size - 6)), d = dist(x, y);
    if (d < 6) continue;
    if (gems < 5 && d > 11 && rng.next() < 0.35) { if (put(x, y, 'gems')) gems++; }
    else if (ore < 12) { if (put(x, y, 'ore')) ore++; }
  }
  // The Sealed Door: found early, about eight tiles down the gallery. Behind it, the richest seams.
  const door = { x: gate.x + 1, y: Math.min(size - 6, gate.y + 9) };
  const dt = tileAt(m, door.x, door.y)!;
  if (dt.b >= 0) { m.buildings.splice(dt.b, 1); reindexMap(m); }
  put(door.x, door.y, 'sdoor');
  // The vault: everything below the door within a few tiles, sealed; its seams are the richest.
  for (let y = door.y + 1; y <= Math.min(size - 3, door.y + 9); y++) for (let x = door.x - 5; x <= door.x + 5; x++) {
    const t = tileAt(m, x, y);
    if (!t) continue;
    t.seal = 1;
    if (t.b >= 0) { m.buildings.splice(t.b, 1); reindexMap(m); }
  }
  for (const [dx, dy] of [[-2, 3], [3, 3], [0, 5], [-3, 6], [2, 7], [4, 6]]) { const t = tileAt(m, door.x + dx, door.y + dy); if (t) { delete t.seal; put(door.x + dx, door.y + dy, 'gems'); t.seal = 1; } }
  // Lit around the first gallery.
  m.tiles.forEach((t, i) => { if (t.g === 'road') reveal(m, i % size, (i / size) | 0); });
  return m;
}

/** Opens the Sealed Door: the vault can be dug, and the way in is a tunnel. Returns the tiles that changed. */
export function openDoor(m: GameMap, month: number): number[] {
  const i = m.buildings.findIndex((b) => b.type === 'sdoor');
  if (i < 0) return [];
  const d = m.buildings[i], changed: number[] = [];
  m.buildings.splice(i, 1); reindexMap(m);
  m.tiles.forEach((t, k) => {
    if (!t.seal) return;
    delete t.seal; changed.push(k);
    // The richest seams in the mountain lie beyond the door.
    const o = t.b >= 0 ? m.buildings[t.b] : null;
    if (o && (o.type === 'ore' || o.type === 'gems') && o.left === undefined) o.rich = 1;
  });
  const dt = tileAt(m, d.x, d.y)!; dt.g = 'road'; changed.push(d.y * m.size + d.x);
  reveal(m, d.x, d.y);
  m.opened = month;
  return changed;
}

function reindexMap(m: GameMap) {
  for (const t of m.tiles) t.b = -1;
  m.buildings.forEach((b, i) => { const t = tileAt(m, b.x, b.y); if (t) t.b = i; });
}

/** Land within r of x,y that a shadow-forge would blight: not yet blighted, not water. */
export function blightTiles(m: GameMap, x: number, y: number, r: number) {
  const out: number[] = [];
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
    const t = tileAt(m, xx, yy);
    if (!t || t.blight || t.g === 'water' || t.g === 'bridge' || (xx - x) ** 2 + (yy - y) ** 2 > r * r + 0.5) continue;
    out.push(yy * m.size + xx);
  }
  return out;
}
