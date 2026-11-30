import { tierOf } from '../src/game/catalog';
import { BuildingType } from '../src/game/map';
import { GameState, placeBuilding, placeRoad, rebuild, rebuildCost, UndoStep, whyNot } from '../src/game/state';

/** A simple player who follows the demand meter and the advisers, nothing scripted. */
export function play(s: GameState, undo: UndoStep[]) {
  const c = Math.floor(s.map.size / 2);
  // Like a sensible player, keep the ends of roads open so the town can keep growing.
  const road = (x: number, y: number) => s.map.tiles[y * s.map.size + x]?.g === 'road' && x >= 0 && x < s.map.size;
  const roadEnd = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => road(x - dx, y - dy) && road(x - 2 * dx, y - 2 * dy));
  const spot = (t: BuildingType) => {
    for (let r = 0; r < s.map.size; r++) for (let y = c - r; y <= c + r; y++) for (let x = c - r; x <= c + r; x++)
      if ((Math.abs(x - c) === r || Math.abs(y - c) === r) && !whyNot(s, t, x, y) && !roadEnd(x, y)) return { x, y };
    return null;
  };
  const build = (t: BuildingType) => {
    const p = spot(t);
    if (p) return !!placeBuilding(s, t, p.x, p.y, undo);
    if (s.gold < 60) return false;
    // No room: lay a new lane off the nearest road that leads into open land.
    const n = s.map.size, roads = s.map.tiles.map((t, i) => (t.g === 'road' ? i : -1)).filter((i) => i >= 0)
      .sort((a, b) => Math.hypot((a % n) - c, ((a / n) | 0) - c) - Math.hypot((b % n) - c, ((b / n) | 0) - c));
    for (const len of [6, 4, 2]) for (const i of roads) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const path = Array.from({ length: len }, (_, k) => ({ x: (i % n) + dx * (k + 1), y: ((i / n) | 0) + dy * (k + 1) }));
      if (path.every((p) => ['', 'Not enough gold'].includes(whyNot(s, 'road', p.x, p.y)))) { placeRoad(s, path, undo); return true; }
    }
    return false;
  };
  const r = s.report;
  if (!r) return;
  for (const b of s.map.buildings) if (b.ruin && s.gold > rebuildCost(b.type) + 100) rebuild(s, b.x, b.y, undo);
  // The Steward's advice: with full coffers, ease the tithe.
  if (s.race !== 'orcs' && s.gold > 1500 && s.tithe > 6) s.tithe--;
  const winterNeed = r.food.eaten * 1.15;
  const grows = r.food.farms * 30 * r.food.soil * 0.85;
  for (let k = 0, short = grows < winterNeed || (s.month > 36 && s.month % 12 < 9 && s.stores < r.food.eaten * 2); short && k < 3; k++) build('farm');
  if (r.demand.homes > 35) { build('cottage'); build('cottage'); }
  if (r.demand.markets > 50) build('market');
  if (tierOf(s.people) !== 'Hamlet' && (r.reach.safety < 0.8 || s.people > s.map.buildings.filter((b) => b.type === 'watch').length * 150)) build('watch');
  if (r.demand.workshops > 50) build(s.map.buildings.some((b) => b.type === 'smithy') && s.gold > 300 ? 'mill' : 'smithy');
  if (tierOf(s.people) === 'Town' && !s.map.buildings.some((b) => b.type === 'chapel')) build('chapel');
}

