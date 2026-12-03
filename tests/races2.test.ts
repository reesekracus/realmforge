import { describe, expect, it } from 'vitest';
import { newGame, placeBuilding, placeRoad, undoLast, whyNot, UndoStep, mapOf } from '../src/game/state';
import { mineGold, stepMonth, welcome, WARLORD, CAPTIVES, captivesHeld, warlordCost } from '../src/game/sim';
import { openDoor, tileAt } from '../src/game/map';
import { voice, INFO } from '../src/game/peoples';
import { def, MINE, SEAM_GOLD, seamLeft } from '../src/game/catalog';
import { fertility } from '../src/game/reach';
import { RACES } from '../src/game/races';

describe('four races, four lands', () => {
  it('each race founds on its own land: thick forest for elves, thin soil for dwarves, a spring', () => {
    const forest = (r: typeof RACES[number]) => newGame(5, r).map.tiles.filter((t) => t.g === 'forest').length;
    expect(forest('elves')).toBeGreaterThan(forest('humans') * 1.4);
    expect(forest('orcs')).toBeLessThan(forest('humans'));
    expect(newGame(5, 'elves').map.tiles.some((t) => t.pool)).toBe(true);
    const avg = (r: typeof RACES[number]) => { const f = fertility(newGame(5, r).map); return f.reduce((a, b) => a + b, 0) / f.length; };
    expect(avg('dwarves')).toBeLessThan(avg('humans') * 0.8);
    for (const r of RACES) expect(newGame(9, r).map.buildings.some((b) => b.type === 'keep')).toBe(true);
  });

  it('buildings carry each race’s names, and orcs need no river for the slag pit', () => {
    expect(def('elves', 'cottage').name).toBe('Leaf-house');
    expect(def('dwarves', 'keep').name).toBe('Mountain gate');
    expect(def('orcs', 'mill').bank).toBe(false);
    expect(def('humans', 'mill').bank).toBe(true);
  });

  it('the crier speaks in each race’s voice', () => {
    expect(voice('elves', 'The Watch put it out. Raise a Watch house near the bandits.')).toBe('The Wardens put it out. Raise a Watch spire near the loggers.');
    expect(voice('orcs', 'Fire! The Watch is running with buckets.')).toBe('Fire! The Overseers are running with buckets.');
    expect(voice('dwarves', 'Spring returns to Riverhold.')).toBe(`Spring returns to ${INFO.dwarves.city}.`);
  });
});

describe('the dwarves’ Deep', () => {
  const dwarves = () => { const s = newGame(3, 'dwarves'); s.gold = 5000; s.layer = 'deep'; return s; };
  it('starts mostly dark, with a gallery under the gate and seams to find', () => {
    const s = dwarves(), d = s.deep!;
    expect(d.tiles.filter((t) => t.lit).length).toBeLessThan(d.tiles.length * 0.1);
    expect(d.tiles.some((t) => t.g === 'road')).toBe(true);
    expect(d.buildings.filter((b) => b.type === 'ore').length).toBeGreaterThan(5);
    expect(d.buildings.filter((b) => b.type === 'sdoor').length).toBe(1);
  });

  it('tunnels are dug from tunnels, light the rock around them, and undo cleanly', () => {
    const s = dwarves(), d = s.deep!, u: UndoStep[] = [];
    const i = d.tiles.findIndex((t) => t.g === 'road');
    const x = i % d.size, y = (i / d.size) | 0;
    expect(whyNot(s, 'road', x, y - 6)).not.toBe('');
    const before = JSON.stringify(d.tiles), gold = s.gold;
    const path = [1, 2, 3, 4, 5].map((k) => ({ x: x - 0, y: y - k }));
    const ch = placeRoad(s, path, u);
    expect(ch?.tiles.length).toBeGreaterThan(5);
    expect(d.tiles.filter((t) => t.g === 'road').length).toBeGreaterThan(JSON.parse(before).filter((t: { g: string }) => t.g === 'road').length);
    undoLast(s, u);
    expect(JSON.stringify(d.tiles)).toBe(before);
    expect(s.gold).toBe(gold);
  });

  it('a mine shaft must stand beside a seam and a tunnel, and pays in gold', () => {
    const s = dwarves(), d = s.deep!, u: UndoStep[] = [];
    let spot: { x: number; y: number } | null = null;
    for (let i = 0; i < d.tiles.length && !spot; i++) if (!whyNot(s, 'mshaft', i % d.size, (i / d.size) | 0)) spot = { x: i % d.size, y: (i / d.size) | 0 };
    if (!spot) {
      // Dig to the nearest lit seam first.
      const seam = d.buildings.find((b) => b.type === 'ore' && tileAt(d, b.x, b.y)!.lit)!;
      const gate = d.tiles.findIndex((t) => t.g === 'road');
      const gx = gate % d.size, gy = (gate / d.size) | 0;
      const path = []; for (let x = gx; x !== seam.x; x += Math.sign(seam.x - gx)) path.push({ x, y: gy }); for (let y = gy; y !== seam.y + 1; y += Math.sign(seam.y + 1 - gy) || 1) path.push({ x: seam.x, y });
      placeRoad(s, path, u);
      for (let i = 0; i < d.tiles.length && !spot; i++) if (!whyNot(s, 'mshaft', i % d.size, (i / d.size) | 0)) spot = { x: i % d.size, y: (i / d.size) | 0 };
    }
    expect(spot).not.toBeNull();
    expect(placeBuilding(s, 'mshaft', spot!.x, spot!.y, u)).not.toBeNull();
    s.layer = 'surface';
    const r = stepMonth(s);
    expect(r.gold.mines).toBeGreaterThan(10);
    expect(whyNot(s, 'mshaft', spot!.x + 1, spot!.y)).toBe('Only in the Deep');
  });

  it('the seams beyond the Sealed Door hold twice the gold, and things come up from below', () => {
    const s = dwarves(), d = s.deep!;
    openDoor(d, s.month);
    const rich = d.buildings.filter((o) => o.rich);
    expect(rich.length).toBeGreaterThan(0);
    expect(seamLeft(rich[0])).toBe(2 * SEAM_GOLD[rich[0].type as 'ore' | 'gems']);
    const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: rich[0].x + dx, y: rich[0].y + dy })).find((p) => { const t = tileAt(d, p.x, p.y); return t && t.b < 0; })!;
    tileAt(d, free.x, free.y)!.b = d.buildings.length; d.buildings.push({ type: 'mshaft', x: free.x, y: free.y });
    s.gold = 50000;
    let horror;
    for (let i = 0; i < 240 && !horror; i++) horror = stepMonth(s).people.horror;
    expect(horror).toBeTruthy();
    expect(d.buildings.find((o) => o.type === 'mshaft')!.ruin).toBe(true);
    expect(s.report!.mood.some(([k]) => k === 'A horror from below')).toBe(true);
  });

  it('orc tribute feeds Fear up to 12%, and the horde grumbles above it', () => {
    const row = (tithe: number, gold = 1500) => { const s = newGame(3, 'orcs'); s.tithe = tithe; s.gold = gold; return stepMonth(s).mood; };
    expect(row(12).find(([k]) => k.startsWith('Tribute'))![1]).toBe(6);
    expect(row(16).find(([k]) => k.startsWith('Tribute'))![1]).toBe(-10);
    expect(row(12, -100).some(([k]) => k.includes('can’t pay'))).toBe(true);
  });

  it('a seam runs dry after it gives up its gold', () => {
    const s = dwarves(), d = s.deep!;
    const seam = d.buildings.find((o) => o.type === 'ore')!;
    const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: seam.x + dx, y: seam.y + dy })).find((p) => { const t = tileAt(d, p.x, p.y); return t && t.b < 0; })!;
    const t = tileAt(d, free.x, free.y)!;
    t.b = d.buildings.length; d.buildings.push({ type: 'mshaft', x: free.x, y: free.y });
    expect(seamLeft(seam)).toBe(SEAM_GOLD.ore);
    expect(mineGold(d, 1)).toBe(MINE.ore);
    expect(seamLeft(seam)).toBe(SEAM_GOLD.ore - MINE.ore);
    seam.left = 5;
    expect(mineGold(d, 1)).toBe(5);
    expect(mineGold(d, 1)).toBe(0);
  });

  it('mushroom halls feed the hold even in winter', () => {
    const s = dwarves(), d = s.deep!, u: UndoStep[] = [];
    for (let i = 0; i < d.tiles.length; i++) if (!whyNot(s, 'mhall', i % d.size, (i / d.size) | 0)) { placeBuilding(s, 'mhall', i % d.size, (i / d.size) | 0, u); break; }
    s.layer = 'surface'; s.month = 9;
    expect(stepMonth(s).food.mushrooms).toBeGreaterThan(15);
  });

  it('the vault behind the Sealed Door cannot be dug until the door is opened', () => {
    const s = dwarves(), d = s.deep!;
    const sealed = d.tiles.findIndex((t) => t.seal);
    expect(whyNot(s, 'road', sealed % d.size, (sealed / d.size) | 0)).toMatch(/Sealed Door/);
    openDoor(d, s.month);
    expect(d.tiles.some((t) => t.seal)).toBe(false);
    expect(d.opened).toBe(0);
    s.layer = 'surface';
    expect(stepMonth(s).mood.some(([l]) => /stirs/.test(l))).toBe(true);
  });

  it('dwarven trade halls buy food when the hold runs short', () => {
    const s = newGame(3, 'dwarves'); s.stores = 0; s.map.buildings = s.map.buildings.filter((b) => b.type !== 'farm');
    const r = stepMonth(s);
    expect(r.food.bought).toBeGreaterThan(0);
    expect(r.gold.trade).toBe(r.food.bought);
  });
});

describe('orc Fear', () => {
  it('Terror drives orcs into the wastes and the captives into revolt', () => {
    const s = newGame(7, 'orcs'); s.people = 400; s.kids = 80; s.elders = 10; s.captives = 50;
    s.mood = 95; const r = stepMonth(s);
    expect(r.people.leaving).toBeGreaterThan(0);
    expect(r.people.escaped).toBeGreaterThan(2);
  });
  it('the Warlord’s visit adds Fear while he walks the pits', () => {
    const a = newGame(7, 'orcs'), b = newGame(7, 'orcs');
    b.warlord = b.month + WARLORD.months;
    stepMonth(a); stepMonth(b);
    expect(b.mood).toBeGreaterThan(a.mood + 8);
  });
  it('captives past what the towers and pits can guard rise up and break out', () => {
    const s = newGame(7, 'orcs'); s.people = 400; s.kids = 80; s.elders = 10; s.mood = 60;
    const held = captivesHeld(s);
    s.captives = held + 60;
    let rose = 0;
    for (let m = 0; m < 24 && !rose; m++) { const r = stepMonth(s); if (r.people.rising) { rose++; expect(r.people.rising[2]).toBeGreaterThan(10); expect(r.people.rising[3]).toBeGreaterThan(0); } }
    expect(rose).toBe(1);
    // A guarded horde never rises.
    const g = newGame(7, 'orcs'); g.people = 400; g.kids = 80; g.elders = 10; g.mood = 60; g.captives = Math.min(captivesHeld(g), 20);
    for (let m = 0; m < 24; m++) expect(stepMonth(g).people.rising).toBeUndefined();
    expect(CAPTIVES.guard).toBeGreaterThan(CAPTIVES.pit);
  });
  it('the Warlord asks a bigger price of a bigger horde', () => {
    const s = newGame(7, 'orcs');
    s.people = 100; const small = warlordCost(s);
    s.people = 2000; const big = warlordCost(s);
    expect(small).toBeGreaterThanOrEqual(WARLORD.cost);
    expect(big).toBeGreaterThan(small * 3);
  });
});

describe('newcomers', () => {
  it('a happy town of the free peoples is asked by other races; orcs never are', () => {
    for (const race of RACES) {
      const s = newGame(7, race); s.people = 420; s.kids = 100; s.elders = race === 'elves' ? 0 : 20; s.mood = 80; s.stores = 5000;
      // Plenty of room.
      for (let i = 0; i < 160; i++) { const sp = s.map.tiles.findIndex((t) => t.g === 'grass' && t.b < 0); s.map.tiles[sp].b = s.map.buildings.length; s.map.buildings.push({ type: 'cottage', x: sp % s.map.size, y: (sp / s.map.size) | 0 }); }
      let asked = 0;
      for (let m = 0; m < 120; m++) { s.mood = 99; s.stores = 5000; stepMonth(s); if (s.offer) { asked++; expect(s.offer.race).not.toBe(race); const n = s.offer.n, p = s.people; expect(welcome(s)).toBe(n); expect(s.people).toBe(p + n); expect(s.kin?.[s.offer?.race ?? 'humans'] ?? 1).toBeGreaterThan(0); } }
      if (race === 'orcs') expect(asked).toBe(0); else expect(asked, race).toBeGreaterThan(0);
    }
  });
});
void mapOf;
