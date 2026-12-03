import { describe, expect, it } from 'vitest';
import { newGame } from '../src/game/state';
import { stepMonth } from '../src/game/sim';
import { bedsOf } from '../src/game/catalog';
import { tileAt } from '../src/game/map';

const RACES = ['humans', 'elves', 'dwarves', 'orcs'] as const;
const isRoad = (g?: string) => g === 'road' || g === 'bridge';

describe('a new realm starts with its fortress alone', () => {
  it('has only the fortress, its gate road joined to the main road, and no fields', () => {
    for (const r of RACES) for (let seed = 1; seed < 400; seed += 13) {
      const s = newGame(seed, r, 'founding'), m = s.map;
      expect(m.buildings.map((b) => b.type), `${r} ${seed}`).toEqual(['keep']);
      expect(m.tiles.some((t) => t.g === 'field'), `${r} ${seed}`).toBe(false);
      const k = m.buildings[0];
      // The road runs from the gate straight down to the main road, which crosses the land.
      for (let y = k.y + 1; y <= k.y + 5; y++) expect(isRoad(tileAt(m, k.x, y)?.g), `${r} ${seed} gate ${y}`).toBe(true);
      const main = k.y + 5;
      expect(m.tiles.filter((t, i) => Math.floor(i / m.size) === main && isRoad(t.g)).length).toBe(m.size - 2);
      // Nothing else is paved: no lane by the hall, no road on south of the main road.
      expect(isRoad(tileAt(m, k.x, main + 1)?.g)).toBe(false);
      expect(isRoad(tileAt(m, k.x - 1, k.y + 2)?.g)).toBe(false);
    }
  });

  it('founds with eight who all live in the fortress, the race’s starting gold and stored food', () => {
    for (const r of RACES) {
      const s = newGame(7, r, 'founding');
      expect(s.people).toBe(8);
      expect(bedsOf(s.map.buildings[0])).toBe(8);
      expect(s.gold).toBe(r === 'humans' || r === 'elves' ? 1000 : 1500);
      expect(s.tithe).toBe(r === 'elves' || r === 'dwarves' ? 8 : 10);
      expect(s.stores).toBeGreaterThan(0);
      if (r === 'elves') expect(s.elders).toBe(0);
      if (r === 'dwarves') expect(s.deep).toBeTruthy();
      if (r === 'elves') expect(s.map.tiles.some((t) => t.pool)).toBe(true);
    }
  });

  it('survives a year untouched without starving or going broke', () => {
    for (const r of RACES) {
      const s = newGame(7, r, 'founding');
      for (let i = 0; i < 12; i++) stepMonth(s);
      expect(s.people, r).toBeGreaterThanOrEqual(7);
      expect(s.stores, r).toBeGreaterThan(0);
      expect(s.gold, r).toBeGreaterThan(r === 'humans' || r === 'elves' ? 900 : 1000);
    }
  });
});
