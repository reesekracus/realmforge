import { describe, expect, it } from 'vitest';
import { tierOf } from '../src/game/catalog';
import { stepMonth } from '../src/game/sim';
import { newGame, UndoStep } from '../src/game/state';
import { play } from './bot';

describe('a living town', () => {
  it('grows from Hamlet to Town on its own rules', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    let townAt = -1;
    const log: string[] = [];
    for (let i = 0; i < 360 && townAt < 0; i++) {
      if (i % 2 === 0) play(s, undo);
      const r = stepMonth(s);
      if (tierOf(s.people) === 'Town') townAt = s.month;
      if (i % 12 === 11) log.push(`y${s.month / 12} p${s.people} (k${s.kids} e${s.elders}) g${s.gold} mood${s.mood} fed${r.food.fed.toFixed(2)} b${s.map.buildings.length}`);
    }
    if ((globalThis as { process?: { env: Record<string, string> } }).process?.env.SHOW) console.log(log.join('\n'));
    expect(townAt).toBeGreaterThan(0);
    expect(townAt).toBeLessThan(25 * 12);
  });

  it('children grow up and elders pass on', () => {
    const s = newGame();
    const kids0 = s.kids;
    for (let i = 0; i < 120; i++) stepMonth(s);
    expect(s.kids + s.elders).toBeLessThan(s.people);
    expect(s.report!.people.adults).toBeGreaterThan(0);
    expect(s.kids).not.toBe(kids0);
  });
});
