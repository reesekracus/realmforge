import { describe, expect, it } from 'vitest';
import { tierOf } from '../src/game/catalog';
import { BuildingType } from '../src/game/map';
import { stepMonth } from '../src/game/sim';
import { GameState, newGame, placeBuilding, placeRoad, UndoStep, whyNot } from '../src/game/state';

/** A simple player who follows the demand meter and the advisers, nothing scripted. */
function play(s: GameState, undo: UndoStep[]) {
  const c = Math.floor(s.map.size / 2);
  const spot = (t: BuildingType) => {
    for (let r = 0; r < s.map.size; r++) for (let y = c - r; y <= c + r; y++) for (let x = c - r; x <= c + r; x++)
      if ((Math.abs(x - c) === r || Math.abs(y - c) === r) && !whyNot(s, t, x, y)) return { x, y };
    return null;
  };
  const build = (t: BuildingType) => {
    const p = spot(t);
    if (p) return !!placeBuilding(s, t, p.x, p.y, undo);
    if (s.gold < 60) return false;
    // No room: lay a new lane off the nearest road that leads into open land.
    const n = s.map.size, roads = s.map.tiles.map((t, i) => (t.g === 'road' ? i : -1)).filter((i) => i >= 0)
      .sort((a, b) => Math.hypot((a % n) - c, ((a / n) | 0) - c) - Math.hypot((b % n) - c, ((b / n) | 0) - c));
    for (const i of roads) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const path = Array.from({ length: 6 }, (_, k) => ({ x: (i % n) + dx * (k + 1), y: ((i / n) | 0) + dy * (k + 1) }));
      if (path.every((p) => ['', 'Not enough gold'].includes(whyNot(s, 'road', p.x, p.y)))) { placeRoad(s, path, undo); return true; }
    }
    return false;
  };
  const r = s.report;
  if (!r) return;
  const winterNeed = s.people * 1.15;
  const grows = r.food.farms * 30 * r.food.soil * 0.85;
  if (grows < winterNeed) build('farm');
  if (r.demand.homes > 35) { build('cottage'); build('cottage'); }
  if (r.demand.markets > 50) build('market');
  if (tierOf(s.people) !== 'Hamlet' && (r.reach.safety < 0.8 || s.people > s.map.buildings.filter((b) => b.type === 'watch').length * 150)) build('watch');
  if (r.demand.workshops > 50) build(s.map.buildings.some((b) => b.type === 'smithy') && s.gold > 300 ? 'mill' : 'smithy');
  if (tierOf(s.people) === 'Town' && !s.map.buildings.some((b) => b.type === 'chapel')) build('chapel');
}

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
