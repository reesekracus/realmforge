import { Rng, valueNoise } from './rng';

/** Ground kinds. Buildings sit on top of a tile and are listed separately. */
export type Ground = 'grass' | 'water' | 'road' | 'bridge' | 'field' | 'forest';

export interface Tile {
  g: Ground;
  /** A stable random value per tile, used for tree size and texture variation. */
  v: number;
  /** Index into GameMap.buildings, or -1. */
  b: number;
}

export type BuildingType =
  | 'keep' | 'cottage' | 'farm' | 'market' | 'smithy' | 'mill' | 'watch'
  | 'chapel' | 'tower' | 'shrine';

export interface Building {
  type: BuildingType;
  x: number;
  y: number;
  /** Burned by fire or raiders: stands as a ruin, doing nothing, until rebuilt or cleared. */
  ruin?: boolean;
}

export interface GameMap {
  size: number;
  seed: number;
  tiles: Tile[];
  buildings: Building[];
}

export const MAP_SIZE = 48;

export const tileAt = (m: GameMap, x: number, y: number): Tile | undefined =>
  x >= 0 && y >= 0 && x < m.size && y < m.size ? m.tiles[y * m.size + x] : undefined;

/** River centre line: crosses the map diagonally with a gentle meander. */
export function riverY(x: number, size: number, amp = 1.6): number {
  const mid = Math.floor(size / 2);
  return Math.round(mid - 7 + (x - mid) * 0.5 + amp * Math.sin(x / 2.6));
}

/**
 * Generates the human river-valley start map. Deterministic for a given seed and size.
 * Layout: a river crosses the valley, two roads cross at the founding hall, a hamlet sits
 * at the crossing, fields lie on the near bank and forest fills the far edges.
 */
export function generateHumanMap(seed = 7, size = MAP_SIZE): GameMap {
  const rng = new Rng(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < size * size; i++) tiles.push({ g: 'grass', v: rng.next(), b: -1 });
  const m: GameMap = { size, seed, tiles, buildings: [] };
  const at = (x: number, y: number) => tileAt(m, x, y);
  const c = Math.floor(size / 2) - 1; // the crossroads

  // River, two tiles wide.
  for (let x = 0; x < size; x++) {
    const ry = riverY(x, size);
    for (const y of [ry, ry + 1]) { const t = at(x, y); if (t) t.g = 'water'; }
  }
  // Roads: one east to west through the crossroads, one from the hall's gate south across the river, and a lane by the hall.
  const road = (x: number, y: number) => { const t = at(x, y); if (t) t.g = t.g === 'water' ? 'bridge' : 'road'; };
  for (let x = 1; x < size - 1; x++) road(x, c + 1);
  for (let y = c - 3; y < size - 2; y++) road(c, y); // ends at the hall's gate
  for (let x = c - 3; x <= c + 3; x++) { const t = at(x, c - 2); if (t && t.g === 'grass') t.g = 'road'; }

  // Forest from smooth noise, thicker toward the edges; the valley floor near the river stays open.
  const n1 = valueNoise(seed, 7), n2 = valueNoise(seed + 101, 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const t = at(x, y)!;
    if (t.g !== 'grass') continue;
    const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
    const fromRiver = Math.abs(y - riverY(x, size));
    const fromCross = Math.hypot(x - c, y - c);
    let f = n1(x, y) * 0.75 + n2(x, y) * 0.25;
    f += Math.max(0, 0.42 - edge * 0.06);         // edges are wooded
    f -= Math.max(0, 0.35 - fromRiver * 0.06);    // riverbanks are open
    f -= Math.max(0, 0.55 - fromCross * 0.06);    // the hamlet clearing
    if (f > 0.56) t.g = 'forest';
  }

  // Field strips on open ground around the hamlet.
  const clumps = [[-9, 2], [-8, 5], [6, -9], [7, -6], [-5, 7], [9, 6]];
  for (const [dx, dy] of clumps) for (let y = c + dy; y < c + dy + 2; y++) for (let x = c + dx; x < c + dx + 3; x++) {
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
  // A water mill on the first open bank west of the crossroads.
  for (let x = c - 4; x > 2; x--) {
    const ry = riverY(x, size) + 2;
    const t = at(x, ry);
    if (t && t.g === 'grass' && t.b < 0) { place(x, ry, 'mill'); break; }
  }
  return m;
}
