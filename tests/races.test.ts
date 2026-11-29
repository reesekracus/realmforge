import { describe, expect, it } from 'vitest';
import { tierOf } from '../src/game/catalog';
import { RACES, Race } from '../src/game/races';
import { stepMonth } from '../src/game/sim';
import { newGame, UndoStep } from '../src/game/state';
import { newThreats, stepThreats } from '../src/game/threats';
import { play } from './bot';

/** Plays a race for some years with the same simple player; returns the month each tier was reached. */
function run(race: Race, years = 30) {
  const s = newGame(7, race); s.threats = newThreats('standard');
  const undo: UndoStep[] = [], at: Record<string, number> = {};
  let maxElders = 0, settlers = 0, leaving = 0;
  for (let i = 0; i < years * 12; i++) {
    if (i % 2 === 0) play(s, undo);
    const r = stepMonth(s); stepThreats(s);
    at[tierOf(s.people)] ??= s.month;
    maxElders = Math.max(maxElders, s.elders); settlers += r.people.settlers; leaving += r.people.leaving;
  }
  return { s, at, maxElders, settlers, leaving };
}

describe('each race lives by its own rules', () => {
  const runs = Object.fromEntries(RACES.map((r) => [r, run(r)])) as Record<Race, ReturnType<typeof run>>;

  it('every race reaches Town in about 40 to 60 minutes of play (20 s a month)', () => {
    const minutes = (r: Race) => (runs[r].at.Town * 20) / 60;
    for (const r of RACES) expect(runs[r].at.Town, r).toBeGreaterThan(0);
    expect(minutes('humans')).toBeGreaterThan(30); expect(minutes('humans')).toBeLessThan(50);
    expect(minutes('orcs')).toBeLessThan(50);
    expect(minutes('dwarves')).toBeGreaterThan(minutes('humans')); expect(minutes('dwarves')).toBeLessThan(65);
    expect(minutes('elves')).toBeGreaterThan(minutes('dwarves')); expect(minutes('elves')).toBeLessThan(70);
  });

  it('elves never grow old, and some sail West', () => {
    expect(runs.elves.maxElders).toBe(0);
    expect(runs.elves.leaving).toBeGreaterThan(0);
  });

  it('dwarves grow old slowly; humans and dwarves draw settlers', () => {
    expect(runs.dwarves.maxElders).toBeGreaterThan(0);
    expect(runs.humans.settlers).toBeGreaterThan(0);
    expect(runs.dwarves.settlers).toBeGreaterThan(0);
  });

  it('orcs never gain settlers or leave, and take captives instead', () => {
    expect(runs.orcs.settlers).toBe(0);
    expect(runs.orcs.leaving).toBe(0);
    expect(runs.orcs.s.captives).toBeGreaterThan(0);
    expect(runs.orcs.s.captives!).toBeLessThanOrEqual(runs.orcs.s.people * 0.45);
  });

  it('orcs with too little Fear fight each other and revolt', () => {
    const s = newGame(7, 'orcs');
    const before = s.people;
    let burned = 0;
    for (let i = 0; i < 12; i++) { s.mood = 5; s.tithe = 0; const r = stepMonth(s); if (r.people.revolt) burned++; }
    expect(burned).toBeGreaterThan(0);
    expect(s.map.buildings.some((b) => b.ruin)).toBe(true);
    expect(s.people).toBeLessThan(before + 40);
  });

  it('old saves without a race play as humans, exactly as before', () => {
    const a = newGame(7), b = newGame(7);
    delete (b as { race?: Race }).race;
    for (let i = 0; i < 36; i++) { stepMonth(a); stepMonth(b); }
    expect(b.race).toBe('humans');
    expect(b.people).toBe(a.people);
    expect(b.gold).toBe(a.gold);
  });
});
