import { describe, expect, it } from 'vitest';
import { WONDER_COST, builds } from '../src/game/catalog';
import { BuildingType } from '../src/game/map';
import { farmYield } from '../src/game/reach';
import { AETHER, RITES, holdRite, riteBlock, riteOn, setStanding } from '../src/game/rites';
import { SHADOW_GOLD, WARGS, fearBand, stepMonth } from '../src/game/sim';
import { GameState, newGame, nextStageCost, placeBuilding, raiseWonder, undoLast, whyNot, wonderStage, UndoStep } from '../src/game/state';
import { CHAMPION, WARG_FIGHTERS, defenceAt, leadTime, resolve, stepThreats } from '../src/game/threats';
import type { Race } from '../src/game/races';

function land(race: Race = 'humans', people = 200) {
  const s = newGame(7, race);
  const c = Math.floor(s.map.size / 2);
  s.map.buildings = [{ type: 'keep', x: c - 6, y: c - 6 }, { type: 'cottage', x: c, y: c }];
  s.people = people; s.kids = Math.round(people * 0.3); s.elders = race === 'elves' ? 0 : Math.round(people * 0.1);
  s.stores = 5000; s.gold = 5000; s.mood = 70;
  return { s, c };
}
const add = (s: GameState, type: BuildingType, x: number, y: number, extra: object = {}) => { s.map.buildings.push({ type, x, y, ...extra }); };

describe('each race builds its own', () => {
  it('race buildings belong to one race only', () => {
    expect(builds('humans', 'guildhall')).toBe(true);
    expect(builds('elves', 'guildhall')).toBe(false);
    expect(builds('elves', 'treeloft')).toBe(true);
    expect(builds('dwarves', 'runeforge')).toBe(true);
    expect(builds('orcs', 'shadowforge')).toBe(true);
    expect(builds('humans', 'shadowforge')).toBe(false);
    for (const r of ['humans', 'elves', 'dwarves', 'orcs'] as Race[]) expect(builds(r, 'wonder')).toBe(true);
  });
});

describe('Wonders', () => {
  it('rise in three stages and cost 2,000, 5,000 and 12,000', () => {
    const { s, c } = land('humans', 2600);
    s.gold = 30000;
    add(s, 'wonder', c + 3, c, { stage: 1 });
    expect(wonderStage(s)).toBe(1);
    expect(nextStageCost(s)).toBe(WONDER_COST[1]);
    expect(raiseWonder(s)).toBe('');
    expect(s.gold).toBe(30000 - WONDER_COST[1]);
    expect(raiseWonder(s)).toBe('');
    expect(wonderStage(s)).toBe(3);
    expect(raiseWonder(s)).toBe('It is finished');
  });

  it('only one per city, and only at City tier', () => {
    const { s } = land('humans', 300);
    const any = s.map.tiles.findIndex((_t, i) => !whyNot(s, 'cottage', i % s.map.size, (i / s.map.size) | 0));
    const x = any % s.map.size, y = (any / s.map.size) | 0;
    expect(whyNot(s, 'wonder', x, y)).not.toBe('');
    s.people = 2600;
    add(s, 'wonder', 1, 1, { stage: 1 });
    expect(whyNot(s, 'wonder', x, y)).toBe('Only one Wonder in a city');
  });

  it('the finished Cathedral gives a month more warning', () => {
    const { s, c } = land('humans', 2600);
    expect(leadTime(s)).toBe(0);
    add(s, 'wonder', c + 3, c, { stage: 3 });
    expect(leadTime(s)).toBe(1);
  });

  it('the Dread Spire widens the obedient band and sends a champion', () => {
    const { s, c } = land('orcs', 2600);
    const [lo, hi] = fearBand(s);
    add(s, 'wonder', c + 3, c, { stage: 2 });
    expect(fearBand(s)).toEqual([lo - 10, hi + 10]);
    const before = defenceAt(s, c, c).fighters;
    s.map.buildings.find((b) => b.type === 'wonder')!.stage = 3;
    expect(defenceAt(s, c, c).fighters - before).toBe(CHAMPION);
  });

  it('the Starbloom Tree keeps elven mood at 50 or more', () => {
    const { s, c } = land('elves', 2600);
    add(s, 'wonder', c + 3, c, { stage: 3 });
    s.tithe = 20; s.mood = 20;
    for (let k = 0; k < 6; k++) stepMonth(s);
    expect(s.mood).toBeGreaterThanOrEqual(50);
  });
});

describe('aether and rites', () => {
  it('shrines and ley groves gather aether, up to the cap', () => {
    const { s, c } = land('elves');
    add(s, 'shrine', c + 2, c);
    stepMonth(s);
    expect(s.aether).toBe(AETHER.shrine);
    add(s, 'leygrove', c + 4, c);
    stepMonth(s);
    expect(s.aether).toBe(AETHER.shrine * 2 + AETHER.leygrove);
    s.aether = AETHER.cap; stepMonth(s);
    expect(s.aether).toBe(AETHER.cap);
  });

  it('a rite costs aether, holds a season, and one at a time', () => {
    const { s, c } = land();
    expect(riteBlock(s, 'harvest')).toBe('Needs a shrine');
    add(s, 'shrine', c + 2, c);
    s.aether = 10;
    expect(riteBlock(s, 'harvest')).toMatch(/aether/);
    s.aether = 60;
    expect(holdRite(s, 'harvest')).toBe('');
    expect(s.aether).toBe(60 - RITES.harvest.cost);
    expect(holdRite(s, 'fire')).not.toBe('');
    expect(riteOn(s, 'harvest')).toBe(true);
    for (let k = 0; k < 3; k++) stepMonth(s);
    expect(riteOn(s, 'harvest')).toBe(false);
  });

  it('a rite kept up is held again each season, with no gap, until the aether runs out', () => {
    const { s, c } = land();
    add(s, 'shrine', c + 2, c); s.aether = 45;
    expect(holdRite(s, 'fire', true)).toBe('');
    for (let k = 0; k < 6; k++) { stepMonth(s); expect(riteOn(s, 'fire'), `month ${k}`).toBe(true); }
    // Held at the start, again after 3 months and again after 6: 3 × 20, with 3 a month from the shrine.
    expect(s.aether).toBe(45 - 60 + 18);
    // Too little aether: it lapses and stops being kept up.
    for (let k = 0; k < 3; k++) stepMonth(s);
    expect(riteOn(s, 'fire')).toBe(false);
    expect(s.rite?.standing).toBeFalsy();
    // Stopped by hand, it simply runs out.
    s.aether = 100; holdRite(s, 'harvest', true); setStanding(s, false);
    for (let k = 0; k < 3; k++) stepMonth(s);
    expect(riteOn(s, 'harvest')).toBe(false);
  });

  it('blessing the harvest grows a fifth more', () => {
    const a = land(), b = land();
    for (const { s, c } of [a, b]) { for (let k = 0; k < 4; k++) add(s, 'farm', c + 3 + k * 2, c + 3); add(s, 'shrine', c + 2, c); s.aether = 60; }
    holdRite(b.s, 'harvest');
    const ga = stepMonth(a.s).food.grown, gb = stepMonth(b.s).food.grown;
    expect(gb / ga).toBeGreaterThan(1.15);
  });

  it('warding against fire stops fire omens; reading the omens warns a month sooner', () => {
    const { s, c } = land('humans', 400);
    add(s, 'shrine', c + 2, c); s.aether = 100;
    holdRite(s, 'fire');
    for (let k = 0; k < 3; k++) { stepMonth(s); stepThreats(s); }
    expect(s.threats!.list.some((t) => t.kind === 'fire')).toBe(false);
    s.rite = undefined; holdRite(s, 'omens');
    expect(leadTime(s)).toBe(1);
  });
});

describe('race buildings', () => {
  it('toll bridges and the shadow-forge pay gold', () => {
    const h = land('humans', 500);
    add(h.s, 'tollbridge', h.c + 2, h.c);
    expect(stepMonth(h.s).gold.tolls).toBe(10); // 1 gold a month for every 50 people
    const o = land('orcs', 500);
    add(o.s, 'shadowforge', o.c + 2, o.c);
    expect(stepMonth(o.s).gold.shadow).toBe(SHADOW_GOLD);
  });

  it('a shadow-forge blights the land, blighted fields grow nothing, and undo heals it', () => {
    const { s } = land('orcs', 2000);
    const undo: UndoStep[] = [];
    const n = s.map.size;
    let at = -1;
    for (let i = 0; i < n * n && at < 0; i++) if (!whyNot(s, 'shadowforge', i % n, (i / n) | 0)) at = i;
    const x = at % n, y = (at / n) | 0;
    const ch = placeBuilding(s, 'shadowforge', x, y, undo)!;
    expect(ch.tiles.length).toBeGreaterThan(20);
    expect(s.map.tiles[y * n + x + 2].blight).toBe(1);
    s.map.tiles[y * n + x + 1].g = 'field';
    expect(farmYield(s.map, x + 1, y + 1)).toBe(0);
    undoLast(s, undo);
    expect(s.map.tiles[y * n + x + 2].blight).toBeUndefined();
  });

  it('warg kennels hunt without forest and fight in raids', () => {
    const { s, c } = land('orcs', 300);
    const before = defenceAt(s, c, c).fighters;
    add(s, 'kennels', c + 2, c);
    expect(stepMonth(s).food.wargs).toBe(WARGS);
    expect(defenceAt(s, c, c).fighters - before).toBe(WARG_FIGHTERS);
  });

  it('a hoard vault keeps half the gold from raiders', () => {
    const { s, c } = land('dwarves', 1200);
    const t = { id: 1, kind: 'bandits' as const, omen: 0, strike: 0, span: 1, x: c, y: c, from: { x: 0, y: c }, size: 40, stage: 'strike' as const };
    const all = resolve(s, t).gold;
    expect(all).toBeGreaterThan(0);
    s.deep!.buildings.push({ type: 'vault', x: 5, y: 5 });
    expect(resolve(s, t).gold).toBe(Math.round(all / 2));
  });

  it('war camps send a warband in spring that comes home with loot', () => {
    const { s, c } = land('orcs', 1200);
    add(s, 'warcamp', c + 2, c);
    while (s.month % 12 !== 0) stepMonth(s);
    stepMonth(s);
    expect(s.warband?.n).toBeGreaterThan(0);
    const r = stepMonth(s);
    expect(s.warband).toBeFalsy();
    expect(r.people.warband?.loot).toBeGreaterThan(0);
  });

  it('elven tree-lofts stand in the forest and fell no trees', () => {
    const { s } = land('elves', 100);
    const n = s.map.size, undo: UndoStep[] = [];
    let at = -1;
    for (let i = 0; i < n * n && at < 0; i++) if (!whyNot(s, 'treeloft', i % n, (i / n) | 0)) at = i;
    expect(at).toBeGreaterThan(-1);
    placeBuilding(s, 'treeloft', at % n, (at / n) | 0, undo);
    expect(s.map.tiles[at].g).toBe('forest');
    expect(s.felled ?? 0).toBe(0);
  });
});
