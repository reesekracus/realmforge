import { describe, expect, it } from 'vitest';
import { bedsOf } from '../src/game/catalog';
import { FEAST, feastBlock, feastCost, holdFeast, stepMonth, storeCap, wagesFor } from '../src/game/sim';
import { BuildingType } from '../src/game/map';
import { GameState, newGame } from '../src/game/state';
import { resolve } from '../src/game/threats';
import type { Race } from '../src/game/races';

/** A town with one cottage in the middle, and whatever else a test stands around it (the rules read only the buildings). */
function town(race: Race = 'humans', people = 300) {
  const s = newGame(7, race);
  const c = Math.floor(s.map.size / 2);
  s.map.buildings = [{ type: 'keep', x: c - 6, y: c - 6 }, { type: 'cottage', x: c, y: c }];
  s.people = people; s.kids = Math.round(people * 0.3); s.elders = race === 'elves' ? 0 : Math.round(people * 0.1);
  s.stores = 5000; s.gold = 5000; s.mood = 70;
  return { s, c, home: s.map.buildings[1] };
}
const add = (s: GameState, type: BuildingType, x: number, y: number) => s.map.buildings.push({ type, x, y });

describe('homes grow', () => {
  it('a home holds 6, then 9, then 12', () => {
    expect([bedsOf({ type: 'cottage' }), bedsOf({ type: 'cottage', lvl: 2 }), bedsOf({ type: 'cottage', lvl: 3 })]).toEqual([6, 9, 12]);
    expect(bedsOf({ type: 'farm', lvl: 3 })).toBe(4);
  });

  it('grows to level 2 with a well and a market in reach, and pays for it', () => {
    const { s, c, home } = town('humans', 14);
    stepMonth(s);
    expect(home.lvl).toBeUndefined();
    s.people = 14;
    add(s, 'well', c + 1, c); add(s, 'market', c + 2, c);
    const gold = s.gold;
    const r = stepMonth(s);
    expect(home.lvl).toBe(2);
    expect(r.gold.upgrades).toBe(30);
    expect(r.levels).toEqual([0, 1, 0]);
    expect(s.gold).toBeLessThan(gold);
  });

  it('needs faith, an inn, a school and a town for level 3', () => {
    const { s, c, home } = town('humans', 600);
    add(s, 'well', c + 1, c); add(s, 'market', c + 2, c);
    home.lvl = 2;
    stepMonth(s);
    expect(home.lvl).toBe(2);
    add(s, 'chapel', c, c + 2); add(s, 'inn', c - 2, c); add(s, 'school', c, c - 2);
    s.people = 600; s.mood = 70;
    stepMonth(s);
    expect(home.lvl).toBe(3);
  });

  it('slips back a level when the well is gone', () => {
    const { s, c, home } = town();
    add(s, 'market', c + 2, c);
    home.lvl = 2;
    const r = stepMonth(s);
    expect(home.lvl).toBeUndefined();
    expect(r.slipped).toBe(1);
  });

  it('does not grow when the treasury cannot pay', () => {
    const { s, c, home } = town('humans', 14);
    add(s, 'well', c + 1, c); add(s, 'market', c + 2, c);
    s.gold = 10;
    stepMonth(s);
    expect(home.lvl).toBeUndefined();
  });
});

describe('the services', () => {
  it('a granary holds 400 more food', () => {
    const { s, c } = town();
    const before = storeCap(s, 100);
    add(s, 'granary', c + 3, c);
    expect(storeCap(s, 100)).toBe(before + 400);
  });

  it('healers save lives', () => {
    const deaths = (healer: boolean) => {
      const { s, c } = town('humans', 20000);
      if (healer) add(s, 'healer', c - 3, c - 3);
      let n = 0;
      for (let i = 0; i < 24; i++) { n += stepMonth(s).people.deaths; s.people = 20000; s.kids = 6000; s.elders = 2000; s.stores = 50000; s.mood = 70; }
      return n;
    };
    expect(deaths(true)).toBeLessThan(deaths(false) * 0.9);
  });

  it('travellers pay at the inn, but not at the orcs’ pits', () => {
    const h = town('humans', 600); add(h.s, 'inn', h.c + 1, h.c);
    expect(stepMonth(h.s).gold.travellers).toBe(12); // 300 townsfolk of custom, 1 gold for every 25
    const o = town('orcs', 600); add(o.s, 'inn', o.c + 1, o.c);
    expect(stepMonth(o.s).gold.travellers).toBeUndefined();
  });

  it('the green lifts mood, and holds one feast a year', () => {
    const { s, c } = town();
    expect(feastBlock(s)).toMatch(/green/);
    add(s, 'green', c + 1, c);
    expect(stepMonth(s).mood.some(([l]) => l === 'Games on the green')).toBe(true);
    const gold = s.gold, cost = feastCost(s);
    expect(holdFeast(s)).toBe(true);
    expect(s.gold).toBe(gold - cost);
    expect(holdFeast(s)).toBe(false);
    expect(stepMonth(s).mood).toContainEqual(['The feast', FEAST.mood]);
    for (let i = 0; i < FEAST.every; i++) stepMonth(s);
    expect(s.mood).toBeGreaterThan(0);
    s.gold = 5000;
    expect(feastBlock(s)).toBeNull();
  });

  it('a well stops a fire spreading', () => {
    const { s, c } = town();
    add(s, 'cottage', c + 1, c); add(s, 'cottage', c, c + 1);
    const fire = { id: 1, kind: 'fire' as const, omen: 0, strike: 1, span: 1, stage: 'strike' as const, x: c, y: c, size: 1 };
    expect(resolve(s, fire).burned.length).toBe(3);
    add(s, 'well', c - 1, c);
    const r = resolve(s, fire);
    expect(r.outcome).toBe('held');
    expect(r.burned).toEqual([[c, c]]);
  });

  it('wages per head rise with the size of the town', () => {
    expect(wagesFor(100) / 100).toBeLessThan(wagesFor(3000) / 3000);
  });
});
