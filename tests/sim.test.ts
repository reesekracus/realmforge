import { describe, expect, it } from 'vitest';
import { stepMonth } from '../src/game/sim';
import { costAt, demolish, newGame, placeBuilding, placeRoad, roadPath, undoLast, whyNot, UndoStep, countOf } from '../src/game/state';
import { tileAt } from '../src/game/map';

/** Finds a free tile where `type` can be built, nearest the crossroads. */
function spot(s: ReturnType<typeof newGame>, type: Parameters<typeof whyNot>[1]) {
  const c = Math.floor(s.map.size / 2);
  for (let r = 0; r < s.map.size; r++) for (let y = c - r; y <= c + r; y++) for (let x = c - r; x <= c + r; x++) if (!whyNot(s, type, x, y)) return { x, y };
  throw new Error('no spot for ' + type);
}

describe('placing', () => {
  it('needs a road beside buildings and refuses water', () => {
    const s = newGame();
    const water = s.map.tiles.findIndex((t) => t.g === 'water');
    expect(whyNot(s, 'cottage', water % s.map.size, Math.floor(water / s.map.size))).toBe('On water');
    expect(whyNot(s, 'cottage', 3, 3)).toMatch(/road|edge|farmland|Already/);
  });

  it('charges gold, clears forest and can be undone exactly', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    const before = JSON.stringify(s);
    const p = spot(s, 'cottage');
    const cost = costAt(s, 'cottage', p.x, p.y);
    expect(placeBuilding(s, 'cottage', p.x, p.y, undo)).not.toBeNull();
    expect(s.gold).toBe(1000 - cost);
    expect(tileAt(s.map, p.x, p.y)!.b).toBeGreaterThanOrEqual(0);
    undoLast(s, undo);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('undo only takes back this month’s actions: later the town has moved on', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    const p = spot(s, 'cottage');
    placeBuilding(s, 'cottage', p.x, p.y, undo);
    const home = s.map.buildings.find((b) => b.type === 'cottage' && b.x !== p.x)!;
    for (let i = 0; i < 3; i++) stepMonth(s);
    home.ruin = true; // a fire since
    const gold = s.gold;
    expect(undoLast(s, undo)).toBeNull();
    expect(s.gold).toBe(gold);
    expect(tileAt(s.map, p.x, p.y)!.b).toBeGreaterThanOrEqual(0);
    expect(home.ruin).toBe(true);
    expect(undo.length).toBe(0);
  });

  it('lays a road path as one undo step and skips water', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    const c = Math.floor(s.map.size / 2) - 1;
    const path = roadPath({ x: c + 3, y: c + 4 }, { x: c + 8, y: c + 9 });
    expect(path).toHaveLength(11);
    const ch = placeRoad(s, path, undo);
    expect(ch).not.toBeNull();
    expect(undo).toHaveLength(1);
    for (const i of ch!.tiles) expect(s.map.tiles[i].g).toBe('road');
  });

  it('demolishes for half the cost but never the lord’s hall', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    const keep = s.map.buildings.find((b) => b.type === 'keep')!;
    expect(demolish(s, keep.x, keep.y, undo)).toBeNull();
    const p = spot(s, 'market');
    placeBuilding(s, 'market', p.x, p.y, undo);
    const gold = s.gold;
    demolish(s, p.x, p.y, undo);
    expect(s.gold).toBe(gold + 37);
    expect(countOf(s, 'market')).toBe(1);
  });

  it('keeps locked buildings locked until the tier is reached', () => {
    const s = newGame();
    expect(whyNot(s, 'chapel', 0, 0)).toMatch(/Off the map|Unlocks/);
    const p = spot(s, 'cottage');
    expect(whyNot(s, 'chapel', p.x, p.y)).toBe('Unlocks at Town');
  });
});

describe('simulation', () => {
  it('is deterministic', () => {
    const a = newGame(), b = newGame();
    for (let i = 0; i < 60; i++) { stepMonth(a); stepMonth(b); }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('stays sane over 20 years with no player action', () => {
    const s = newGame();
    for (let i = 0; i < 240; i++) {
      const r = stepMonth(s);
      expect(Number.isFinite(s.gold) && Number.isFinite(s.people) && Number.isFinite(s.mood)).toBe(true);
      expect(s.people).toBeLessThanOrEqual(r.homes + 5);
      expect(s.mood).toBeGreaterThanOrEqual(5);
    }
    expect(s.people).toBeGreaterThan(30);
  });

  it('grows when the player builds homes, farms and a market', () => {
    const s = newGame(); const undo: UndoStep[] = [];
    for (let year = 0; year < 6; year++) {
      for (const t of ['cottage', 'cottage', 'cottage', 'farm', 'market'] as const) {
        try { const p = spot(s, t); placeBuilding(s, t, p.x, p.y, undo); } catch { /* no room left near the centre */ }
      }
      for (let m = 0; m < 12; m++) stepMonth(s);
    }
    expect(s.people).toBeGreaterThan(100); // reached Village
    expect(s.report!.food.fed).toBeGreaterThan(0.9);
  });

  it('winter grows nothing and the granary carries the town', () => {
    const s = newGame();
    s.month = 9; // first winter month
    const r = stepMonth(s);
    expect(r.food.grown).toBe(0);
    expect(r.food.fed).toBe(1);
  });

  it('a harsh tithe makes people unhappy', () => {
    const low = newGame(), high = newGame();
    high.tithe = 20;
    for (let i = 0; i < 6; i++) { stepMonth(low); stepMonth(high); }
    expect(high.mood).toBeLessThan(low.mood - 15);
    expect(high.gold).toBeGreaterThan(low.gold);
  });
});
