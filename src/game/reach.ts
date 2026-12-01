import { BuildingType, GameMap } from './map';
import { valueNoise } from './rng';

/**
 * Where things reach. Markets, the Watch and places of faith serve the homes around them,
 * so where you build matters, not just how many. Farmland is richer in some places than others.
 */

/** How far, in tiles, each kind of building serves the homes around it. */
export const REACH: Partial<Record<BuildingType, number>> = { market: 7, watch: 9, chapel: 11, shrine: 7, well: 5, green: 6, healer: 9, inn: 9, school: 9, timber: 8, quarry: 8, orchard: 5, bakery: 7, hunt: 4, barracks: 7, guildhall: 10, tourney: 10, pikes: 5, wardens: 12, shadowforge: 8, leygrove: 7, kennels: 5 };

/** 1 for every tile within reach of at least one building of these types. */
export function coverage(m: GameMap, ...types: BuildingType[]): Uint8Array {
  const out = new Uint8Array(m.size * m.size);
  for (const b of m.buildings) {
    if (b.ruin || !types.includes(b.type)) continue;
    const r = REACH[b.type] ?? 0, r2 = r * r + 0.5;
    for (let y = Math.max(0, b.y - r); y <= Math.min(m.size - 1, b.y + r); y++)
      for (let x = Math.max(0, b.x - r); x <= Math.min(m.size - 1, b.x + r); x++)
        if ((x - b.x) ** 2 + (y - b.y) ** 2 <= r2) out[y * m.size + x] = 1;
  }
  return out;
}

/** True if tile x,y is within reach of a building of `type` standing at bx,by. */
export const inReach = (type: BuildingType, bx: number, by: number, x: number, y: number) => {
  const r = REACH[type] ?? 0;
  return (x - bx) ** 2 + (y - by) ** 2 <= r * r + 0.5;
};

const fertCache = new WeakMap<GameMap, Float32Array>();

/** How rich the soil is, about 0.7 to 1.3. Best on the river flats, poorer on the high ground. */
export function fertility(m: GameMap): Float32Array {
  const hit = fertCache.get(m);
  if (hit) return hit;
  const n = m.size, f = new Float32Array(n * n), noise = valueNoise(m.seed + 4049, 7);
  // Distance to the nearest water, by a breadth-first sweep.
  const dist = new Int16Array(n * n).fill(99);
  const q: number[] = [];
  m.tiles.forEach((t, i) => { if (t.g === 'water' || t.g === 'bridge') { dist[i] = 0; q.push(i); } });
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % n, y = (i / n) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * n + nx;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n || dist[j] <= dist[i] + 1) continue;
      dist[j] = dist[i] + 1; q.push(j);
    }
  }
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = (i / n) | 0;
    f[i] = (0.72 + noise(x, y) * 0.4 + Math.max(0, 5 - dist[i]) * 0.04) * (m.soil ?? 1);
  }
  fertCache.set(m, f);
  return f;
}

/** The fields that belong to a farmstead: open farmland touching it, up to three. */
export function farmFields(m: GameMap, x: number, y: number): number[] {
  const out: number[] = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= m.size || ny >= m.size) continue;
    const i = ny * m.size + nx;
    if (m.tiles[i].g === 'field' && out.length < 3) out.push(i);
  }
  return out;
}

/** A farm's yield factor: more fields and richer soil grow more. About 0.4 to 1.3. */
export function farmYield(m: GameMap, x: number, y: number) {
  const f = fertility(m), fields = farmFields(m, x, y).filter((i) => !m.tiles[i].blight);
  // Blighted fields grow nothing.
  if (m.tiles[y * m.size + x]?.blight && !fields.length) return 0;
  const soil = fields.length ? fields.reduce((n, i) => n + f[i], 0) / fields.length : f[y * m.size + x];
  return (0.55 + 0.15 * fields.length) * soil;
}
