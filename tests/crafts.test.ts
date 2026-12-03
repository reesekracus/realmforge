import { describe, expect, it } from 'vitest';
import { CARAVAN, FISH, ORCHARD, ORCHARD_BEARS, roadToEdge, stepMonth } from '../src/game/sim';
import { BuildingType } from '../src/game/map';
import { fertility } from '../src/game/reach';
import { GameState, costAt, newGame, placeWall, whyNot, UndoStep } from '../src/game/state';
import { defenceAt, stone, wallBetween } from '../src/game/threats';
import type { Race } from '../src/game/races';

/** An empty patch of land around the middle of the map (the rules read only the buildings and tiles). */
function land(race: Race = 'humans', people = 200) {
  const s = newGame(7, race);
  const c = Math.floor(s.map.size / 2);
  s.map.buildings = [{ type: 'keep', x: c - 6, y: c - 6 }, { type: 'cottage', x: c, y: c }];
  s.people = people; s.kids = Math.round(people * 0.3); s.elders = race === 'elves' ? 0 : Math.round(people * 0.1);
  s.stores = 5000; s.gold = 5000; s.mood = 70;
  return { s, c };
}
const add = (s: GameState, type: BuildingType, x: number, y: number, at?: number) => { s.map.buildings.push({ type, x, y, at }); };
/** Steps to a month of a given season (0 spring ... 3 winter) and returns its report. */
const stepTo = (s: GameState, season: number) => { while (Math.floor((s.month % 12) / 3) !== season) stepMonth(s); return stepMonth(s); };

describe('food from the wild', () => {
  it('hunters need forest, and stay home in winter', () => {
    const { s, c } = land();
    const n = s.map.size;
    for (let y = c - 4; y <= c + 4; y++) for (let x = c + 6; x <= c + 14; x++) s.map.tiles[y * n + x].g = 'forest';
    add(s, 'hunt', c + 10, c);
    expect(stepTo(s, 0).food.hunted).toBeGreaterThan(10);
    expect(stepTo(s, 3).food.hunted ?? 0).toBe(0);
  });

  it('a fishery catches half as much in winter', () => {
    const { s, c } = land();
    add(s, 'fishery', c + 2, c);
    expect(stepTo(s, 1).food.fished).toBe(FISH);
    expect(stepTo(s, 3).food.fished).toBe(FISH / 2);
  });

  it('an orchard bears only from its third year, in summer and autumn', () => {
    const { s, c } = land();
    add(s, 'orchard', c + 2, c, 0);
    expect(stepTo(s, 1).food.fruit ?? 0).toBe(0);
    while (s.month < ORCHARD_BEARS) stepMonth(s);
    expect(stepTo(s, 1).food.fruit).toBe(ORCHARD);
    expect(stepTo(s, 3).food.fruit ?? 0).toBe(0);
  });

  it('a bakery beside a mill makes the grain go further', () => {
    const { s, c } = land();
    for (let k = 0; k < 4; k++) add(s, 'farm', c + 3 + k * 2, c + 3);
    add(s, 'mill', c + 4, c + 6);
    const before = stepTo(s, 1).food.bakeBonus ?? 0;
    add(s, 'bakery', c + 5, c + 7);
    expect(before).toBe(0);
    expect(stepTo(s, 1).food.bakeBonus).toBeCloseTo(0.6);
  });
});

describe('crafts and trade', () => {
  it('a timber yard makes building near it 15% cheaper', () => {
    const { s, c } = land();
    const far = costAt(s, 'market', c + 2, c);
    add(s, 'timber', c + 3, c);
    expect(costAt(s, 'market', c + 2, c)).toBe(Math.round(far * 0.85));
  });

  it('elves never build a timber yard; orcs never build barracks', () => {
    expect(whyNot(land('elves').s, 'timber', 20, 20)).toMatch(/never/);
    expect(whyNot(land('orcs', 2000).s, 'barracks', 20, 20)).toMatch(/never/);
  });

  it('a quarry needs stony ground, and its homes cannot burn', () => {
    const { s, c } = land('humans', 600);
    const f = fertility(s.map);
    const rich = f.findIndex((v, i) => v >= 0.9 && s.map.tiles[i].g === 'grass');
    expect(rich).toBeGreaterThanOrEqual(0);
    const n = s.map.size;
    const w = whyNot(s, 'quarry', rich % n, (rich / n) | 0);
    expect(w === 'Needs poor, stony ground' || w === 'Needs a road next to it').toBe(true);
    const home = s.map.buildings[1];
    expect(stone(s.map, home)).toBe(false);
    add(s, 'quarry', c + 3, c);
    expect(stone(s.map, home)).toBe(true);
  });

  it('caravans come only along a road to the edge of the map', () => {
    const { s, c } = land();
    const n = s.map.size;
    s.map.tiles.forEach((t) => { if (t.g === 'road') t.g = 'grass'; });
    add(s, 'market', c + 1, c + 1); add(s, 'post', c + 2, c);
    expect(stepMonth(s).gold.caravans ?? 0).toBe(0);
    for (let x = c + 3; x < n; x++) s.map.tiles[c * n + x].g = 'road';
    expect(roadToEdge(s.map, { x: c + 2, y: c })).toBe(true);
    expect(stepMonth(s).gold.caravans).toBe(CARAVAN);
  });
});

describe('defense', () => {
  it('a garrison meets every raid, anywhere', () => {
    const { s, c } = land('humans', 2000);
    const d0 = defenceAt(s, c, c).fighters;
    add(s, 'barracks', 2, 2);
    // Humans keep 8 in each barracks since the balance pass; the other races keep 12.
    expect(defenceAt(s, c, c).fighters).toBe(d0 + 8);
    const d = land('dwarves', 2000), e0 = defenceAt(d.s, d.c, d.c).fighters;
    add(d.s, 'barracks', 2, 2);
    expect(defenceAt(d.s, d.c, d.c).fighters).toBe(e0 + 12);
  });

  it('a wall dragged across a road makes a gate, and defenders count half again behind it', () => {
    const { s, c } = land('humans', 600);
    const n = s.map.size, undo: UndoStep[] = [];
    for (let x = 0; x < n; x++) s.map.tiles[(c + 4) * n + x].g = x === c ? 'road' : 'grass';
    add(s, 'watch', c, c - 1);
    const ch = placeWall(s, Array.from({ length: 9 }, (_, k) => ({ x: c - 4 + k, y: c + 4 })), undo);
    expect(ch?.tiles.length).toBe(9);
    expect(s.map.buildings.filter((b) => b.type === 'gate')).toHaveLength(1);
    expect(s.map.tiles[(c + 4) * n + c].g).toBe('road');
    const from = { x: c, y: c + 10 };
    expect(wallBetween(s.map, from, { x: c, y: c })).toBe(true);
    const d = defenceAt(s, c, c, from);
    expect(d.walled).toBe(true);
    expect(d.strength).toBeCloseTo(defenceAt(s, c, c).strength * 1.5);
  });
});
