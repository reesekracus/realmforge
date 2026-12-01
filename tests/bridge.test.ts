import { describe, expect, it } from 'vitest';
import { BRIDGE_COST, bridgesOn, demolish, newGame, placeRoad, undoLast, UndoStep } from '../src/game/state';
import { tileAt } from '../src/game/map';

/** A clean patch of meadow in the top-left, with a river `w` tiles wide running down column 6 onward. */
function river(w: number) {
  const s = newGame(); const m = s.map;
  for (let y = 2; y < 12; y++) for (let x = 2; x < 14; x++) { const t = m.tiles[y * m.size + x]; t.g = x >= 6 && x < 6 + w ? 'water' : 'grass'; t.b = -1; delete t.pool; }
  for (const b of m.buildings) if (b.x < 15 && b.y < 13) b.x += 100; // keep buildings out of the patch
  s.gold = 1000;
  return s;
}
const line = (x0: number, x1: number, y: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));

describe('bridges', () => {
  it('a road dragged straight across the river becomes a bridge, at its own price', () => {
    const s = river(3), undo: UndoStep[] = [], g0 = s.gold;
    const ch = placeRoad(s, line(4, 10, 5), undo)!;
    expect(ch.bridges).toBe(3);
    for (let x = 6; x < 9; x++) expect(tileAt(s.map, x, 5)!.g).toBe('bridge');
    expect(tileAt(s.map, 5, 5)!.g).toBe('road');
    expect(g0 - s.gold).toBeGreaterThanOrEqual(3 * BRIDGE_COST);
    undoLast(s, undo);
    for (let x = 6; x < 9; x++) expect(tileAt(s.map, x, 5)!.g).toBe('water');
    expect(s.gold).toBe(g0);
  });

  it('refuses a bridge too wide, one without a far bank, and one over the sacred pool', () => {
    const wide = river(5);
    expect([...bridgesOn(wide.map, line(5, 11, 5)).why.values()][0]).toMatch(/Too wide/);
    const half = river(3);
    expect([...bridgesOn(half.map, line(5, 8, 5)).ok]).toHaveLength(3); // the drag may stop on the last water tile
    expect([...bridgesOn(half.map, line(5, 7, 5)).why.values()][0]).toMatch(/bank at both ends/);
    const pool = river(2); pool.map.tiles[5 * pool.map.size + 6].pool = 1;
    expect([...bridgesOn(pool.map, line(5, 8, 5)).why.values()][0]).toMatch(/sacred pool/);
  });

  it('a bridge with too little gold is not built half way', () => {
    const s = river(3), undo: UndoStep[] = [];
    s.gold = BRIDGE_COST * 2;
    const ch = placeRoad(s, line(6, 8, 5), undo);
    expect(ch).toBeNull();
    for (let x = 6; x < 9; x++) expect(tileAt(s.map, x, 5)!.g).toBe('water');
  });

  it('taking down a bridge returns the whole span to water and half its price', () => {
    const s = river(3), undo: UndoStep[] = [];
    placeRoad(s, line(5, 9, 5), undo);
    const g = s.gold;
    const ch = demolish(s, 7, 5, undo)!;
    expect(ch.tiles).toHaveLength(3);
    for (let x = 6; x < 9; x++) expect(tileAt(s.map, x, 5)!.g).toBe('water');
    expect(s.gold - g).toBe(3 * Math.floor(BRIDGE_COST / 2));
  });
});
