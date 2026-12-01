import { describe, expect, it } from 'vitest';
import { generateHumanMap, riverY, tileAt } from '../src/game/map';

describe('human start map', () => {
  const m = generateHumanMap(7);

  it('is the same for the same seed', () => {
    expect(JSON.stringify(generateHumanMap(7))).toBe(JSON.stringify(m));
  });

  it('differs for another seed', () => {
    expect(JSON.stringify(generateHumanMap(8).tiles)).not.toBe(JSON.stringify(m.tiles));
  });

  it('has a river crossing the whole map', () => {
    // Every column has the river in it, near its centre line (it bends away from the hall).
    for (let x = 0; x < m.size; x++) {
      const y0 = riverY(x, m.size);
      const wet = Array.from({ length: 13 }, (_, k) => tileAt(m, x, y0 - 10 + k)).some((t) => t && ['water', 'bridge'].includes(t.g));
      if (y0 >= 0 && y0 < m.size) expect(wet).toBe(true);
    }
  });

  it('connects every road tile into one network', () => {
    const isRoad = (x: number, y: number) => { const t = tileAt(m, x, y); return !!t && (t.g === 'road' || t.g === 'bridge'); };
    const roads: [number, number][] = [];
    for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (isRoad(x, y)) roads.push([x, y]);
    const seen = new Set<string>([roads[0].join()]);
    const queue = [roads[0]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${x + dx},${y + dy}`;
        if (!seen.has(k) && isRoad(x + dx, y + dy)) { seen.add(k); queue.push([x + dx, y + dy]); }
      }
    }
    expect(seen.size).toBe(roads.length);
  });

  it('places the founding hall and a mill beside the river', () => {
    expect(m.buildings.filter((b) => b.type === 'keep')).toHaveLength(1);
    const mill = m.buildings.find((b) => b.type === 'mill')!;
    expect(mill).toBeDefined();
    const nearWater = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(m, mill.x + dx, mill.y + dy)?.g === 'water');
    expect(nearWater).toBe(true);
  });

  it('never puts a building on water, road or forest', () => {
    for (const b of m.buildings) expect(['grass']).toContain(tileAt(m, b.x, b.y)!.g);
  });

  it('keeps every building beside a road, except outlying farms and the mill', () => {
    const roadNear = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const g = tileAt(m, x + dx, y + dy)?.g; return g === 'road' || g === 'bridge'; });
    for (const b of m.buildings) if (b.type !== 'farm' && b.type !== 'mill') expect(roadNear(b.x, b.y), `${b.type} at ${b.x},${b.y}`).toBe(true);
  });
});
