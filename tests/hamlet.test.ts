import { test, expect } from 'vitest';
import { newGame } from '../src/game/state';
test('every race and many seeds found a full hamlet', () => {
  for (const r of ['humans','elves','dwarves','orcs'] as const) for (let seed = 1; seed < 400; seed += 7) {
    const s = newGame(seed, r);
    const n = s.map.buildings.length;
    expect(n, `${r} ${seed}`).toBe(16);
  }
});
