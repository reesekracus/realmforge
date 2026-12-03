import { RULES } from '../src/game/races';
import { openDoor, tileAt } from '../src/game/map';
import { tierOf } from '../src/game/catalog';
import { captivesHeld, fearBand, holdFeast, TRIBUTE, welcome } from '../src/game/sim';
import { holdRite } from '../src/game/rites';
import { BuildingType } from '../src/game/map';
import { GameState, demolish, hasWonder, nextStageCost, placeBuilding, placeRoad, raiseWonder, rebuild, rebuildCost, UndoStep, whyNot } from '../src/game/state';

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
    // Studies: NODEF=1 plays a town that never raises a Watch, tower, barracks or wall.
    if ((globalThis as { process?: { env: Record<string, string> } }).process?.env.NODEF && ['watch', 'barracks', 'tower', 'wall', 'warcamp'].includes(t)) return false;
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
    // Hemmed in: pull down one cottage that blocks the way into open land, as a player would.
    for (const i of roads) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const path = Array.from({ length: 6 }, (_, k) => ({ x: (i % n) + dx * (k + 1), y: ((i / n) | 0) + dy * (k + 1) }));
      const first = s.map.tiles[path[0].y * n + path[0].x];
      if (!first || first.b < 0 || s.map.buildings[first.b].type !== 'cottage') continue;
      if (!path.slice(1).every((p) => ['', 'Not enough gold'].includes(whyNot(s, 'road', p.x, p.y)))) continue;
      demolish(s, path[0].x, path[0].y, undo); placeRoad(s, path, undo); return true;
    }
    return false;
  };
  const r = s.report;
  if (!r) return;
  // Newcomers are welcome when there is room for them.
  if (s.offer && s.report && s.report.homes - s.people >= s.offer.n) welcome(s);
  /** Dwarves: build in the Deep, digging new galleries when there is no room beside a tunnel. */
  const deep = (t: BuildingType) => {
    const d = s.deep;
    if (!d) return false;
    s.layer = 'deep';
    try {
      for (let i = 0; i < d.tiles.length; i++) { const x = i % d.size, y = (i / d.size) | 0; if (!whyNot(s, t, x, y)) return !!placeBuilding(s, t, x, y, undo); }
      if (s.gold < 80) return false;
      // Dig a short gallery from a tunnel tile into unexplored rock, towards the dark.
      const ends = d.tiles.map((tt, i) => (tt.g === 'road' ? i : -1)).filter((i) => i >= 0);
      for (let k = 0; k < ends.length; k++) {
        const i = ends[(k * 7 + s.month) % ends.length];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const path = Array.from({ length: 4 }, (_, j) => ({ x: (i % d.size) + dx * (j + 1), y: ((i / d.size) | 0) + dy * (j + 1) }));
          if (path.every((p) => d.tiles[p.y * d.size + p.x]?.g === 'rock' && !d.tiles[p.y * d.size + p.x].seal && d.tiles[p.y * d.size + p.x].b < 0) && placeRoad(s, path, undo)) return true;
        }
      }
      return false;
    } finally { s.layer = 'surface'; }
  };
  const mine = () => {
    const d = s.deep!; s.layer = 'deep';
    try {
      const N = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const seams = d.buildings.filter((b) => (b.type === 'ore' || b.type === 'gems') && !N.some(([dx, dy]) => { const t = tileAt(d, b.x + dx, b.y + dy); return t && t.b >= 0 && d.buildings[t.b].type === 'mshaft'; }));
      for (const b of seams) for (const [dx, dy] of N) if (!whyNot(s, 'mshaft', b.x + dx, b.y + dy)) { placeBuilding(s, 'mshaft', b.x + dx, b.y + dy, undo); return; }
      // Dig towards the nearest spot beside an unworked seam: a search through open rock from every tunnel.
      const n = d.size, free = (k: number) => { const t = d.tiles[k]; return !!t && t.g === 'rock' && t.b < 0 && !t.seal; };
      const goal = new Set<number>();
      for (const b of seams) for (const [dx, dy] of N) { const k = (b.y + dy) * n + b.x + dx; if (free(k)) goal.add(k); }
      const prev = new Map<number, number>(), q: number[] = [];
      d.tiles.forEach((t, k) => { if (t.g === 'road') { prev.set(k, -1); q.push(k); } });
      let hit = -1;
      for (let h = 0; h < q.length && hit < 0; h++) { const k = q[h], x = k % n, y = (k / n) | 0; for (const [dx, dy] of N) { const j = (y + dy) * n + x + dx; if (x + dx < 1 || y + dy < 1 || x + dx >= n - 1 || y + dy >= n - 1 || prev.has(j) || !free(j)) continue; prev.set(j, k); if (goal.has(j)) { hit = j; break; } q.push(j); } }
      if (hit < 0) return;
      const path: number[] = [];
      for (let k = prev.get(hit)!; k >= 0 && d.tiles[k].g !== 'road'; k = prev.get(k)!) path.unshift(k);
      if (path.length) placeRoad(s, path.slice(0, 6).map((k) => ({ x: k % n, y: (k / n) | 0 })), undo);
    } finally { s.layer = 'surface'; }
  };
  for (const b of s.map.buildings) if (b.ruin && s.gold > rebuildCost(b.type) + 100) rebuild(s, b.x, b.y, undo);
  if (s.deep) { s.layer = 'deep'; try { for (const b of s.deep.buildings) if (b.ruin && s.gold > rebuildCost(b.type) + 100) rebuild(s, b.x, b.y, undo); } finally { s.layer = 'surface'; } }
    // A well-run treasury holds one to two years of running costs: ease the tithe above that, raise it below.
  const costs = r.gold.upkeep + (r.gold.wages ?? 0) + r.gold.roads + r.gold.firewood;
  // Heeds the Steward's warning that a heavy tithe keeps settlers away, once three months of costs are in hand.
  const S0 = RULES[s.race ?? 'humans'].settlers, gate = !S0 ? 0 : S0.hamlet !== undefined && s.people < 100 ? S0.hamlet : S0.minMood;
  // Orcs: tribute feeds Fear as well as the war chest, and the Steward says to spend a full chest, not ease the tribute.
  // Keep Fear between the brawling and terror lines: raise tribute when Fear runs low, ease it when Terror nears.
  if (s.race === 'orcs') { if (s.mood < 45 && s.tithe < Math.min(20, TRIBUTE.cap)) s.tithe++; else if (s.mood > 75 && s.tithe > 5) s.tithe--; }
  else if (gate && s.tithe > 8 && s.mood < gate && s.gold >= costs * 3) s.tithe--;
  else if (s.gold > Math.max(800, costs * 24) && s.tithe > 0) s.tithe--;
  else if (s.gold < Math.max(300, costs * 12) && s.tithe < 14) s.tithe++;
  const winterNeed = r.food.eaten * 1.15;
  const grows = r.food.farms * 30 * r.food.soil * 0.85;
  const short = grows + (r.food.mushrooms ?? 0) + (r.food.bought ?? 0) < winterNeed || (s.month > 36 && s.month % 12 < 9 && s.stores < r.food.eaten * 2);
  for (let k = 0; short && k < 3; k++) if (!(s.deep && deep('mhall'))) build(k === 1 && s.race !== 'orcs' ? 'hunt' : k === 2 && tierOf(s.people) !== 'Hamlet' ? 'fishery' : 'farm') || build('farm');
  if (s.deep && s.gold < 600 && s.month % 6 === 0) deep('mshaft');
  if (r.demand.homes > 35) { if (!(s.race === 'elves' && build('treeloft'))) build('cottage'); build('cottage'); }
  if (r.demand.markets > 50) build('market');
  if (tierOf(s.people) !== 'Hamlet' && (r.reach.safety < 0.8 || s.people > s.map.buildings.filter((b) => b.type === 'watch').length * 150)) build('watch');
  if (r.demand.workshops > 50) build(s.map.buildings.some((b) => b.type === 'smithy') && s.gold > 300 ? 'mill' : 'smithy');
  if (tierOf(s.people) === 'Town' && !s.map.buildings.some((b) => b.type === 'chapel')) build('chapel');
  // Homes grow to the top level only with a chapel in reach, so a growing city keeps building them.
  // The services: a well for every street, then a green, healers, inns, schools and granaries as the town grows.
  const has = (t: BuildingType) => s.map.buildings.filter((b) => b.type === t && !b.ruin).length;
  const homes = s.map.buildings.filter((b) => b.type === 'cottage' && !b.ruin);
  const dry = homes.filter((h) => !s.map.buildings.some((w) => w.type === 'well' && (w.x - h.x) ** 2 + (w.y - h.y) ** 2 <= 25.5));
  if (dry.length >= 2 && s.gold > 60) {
    const h = dry[0];
    let best: [number, number, number] | null = null;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      if (whyNot(s, 'well', h.x + dx, h.y + dy)) continue;
      const k = dry.filter((o) => (o.x - h.x - dx) ** 2 + (o.y - h.y - dy) ** 2 <= 25.5).length;
      if (!best || k > best[2]) best = [h.x + dx, h.y + dy, k];
    }
    if (best) placeBuilding(s, 'well', best[0], best[1], undo);
  }
  const tier = tierOf(s.people), past = (t: string) => ['Hamlet', 'Village', 'Town', 'City', 'Free City'].indexOf(tier) >= ['Hamlet', 'Village', 'Town', 'City', 'Free City'].indexOf(t);
  const want = (t: BuildingType, per: number, from: string, spare: number) => { if (past(from) && has(t) < Math.ceil(s.people / per) && s.gold > spare) build(t); };
  want('green', 250, 'Hamlet', 80);
  // A shrine (or rune stone) for the rites, once a Village; elves draw aether from ley groves.
  if (s.race !== 'elves' && s.race !== 'orcs') want('shrine', 1500, 'Village', 300);
  want('granary', 500, 'Village', 200);
  want('healer', 400, 'Village', 200);
  want('inn', 400, 'Village', 220);
  want('school', 600, 'Town', 260);
  want('chapel', 500, 'Town', 250);
  // Food, crafts and trade as the town grows.
  if (s.race === 'elves' && has('windfall') < Math.ceil(s.people / 500) && s.gold > 150) build('windfall');
  if (s.race !== 'elves' && has('timber') < Math.ceil(s.people / 500) && s.gold > 150) build('timber');
  want('orchard', 300, 'Village', 200);
  want('quarry', 800, 'Town', 300);
  want('post', 400, 'Town', 400);
  if (s.race !== 'orcs') want('barracks', 1500, 'City', 600);
  // The Delve-master's advice once the Sealed Door is open: a barracks keeps the deep at bay.
  if (s.deep?.opened !== undefined && !has('barracks') && s.gold > 700) build('barracks');
  // Each race's own buildings.
  if (s.race === 'humans') { want('tollbridge', 2000, 'Village', 250); want('guildhall', 1000, 'Town', 500); want('tourney', 1500, 'Town', 450); want('harbour', 2000, 'Town', 500); }
  if (s.race === 'elves') { want('wardens', 2000, 'Village', 250); want('leygrove', 1000, 'Town', 350); want('quay', 3000, 'Town', 500); }
  if (s.race === 'dwarves') {
    want('grudge', 2000, 'Village', 250);
    if (past('Town') && !has('runeforge') && s.gold > 500) for (const f of s.map.buildings.filter((b) => b.type === 'smithy' && !b.ruin)) {
      let done = false;
      for (let dy = -2; dy <= 2 && !done; dy++) for (let dx = -2; dx <= 2 && !done; dx++) if (!whyNot(s, 'runeforge', f.x + dx, f.y + dy)) done = !!placeBuilding(s, 'runeforge', f.x + dx, f.y + dy, undo);
      if (done) break;
    }
    if (past('Town') && !s.deep?.buildings.some((b) => b.type === 'vault') && s.gold > 600) deep('vault');
    // MINER=1: works the Deep as a keen dwarf would: a shaft beside every seam it can reach, digging towards the next.
    if ((globalThis as { process?: { env: Record<string, string> } }).process?.env.MINER && s.deep && s.gold > 600 && r.workers - r.jobs >= 4) mine();
    // DOOR=1: a Town opens the Sealed Door for the rich seams behind it.
    if ((globalThis as { process?: { env: Record<string, string> } }).process?.env.DOOR && past('Town') && s.deep && s.deep.opened === undefined) openDoor(s.deep, s.month);
  }
  if (s.race === 'orcs') {
    const [low] = fearBand(s);
    if (s.mood < low + 8 && s.gold > 40 && has('pikes') < Math.ceil(s.people / 200)) build('pikes');
    want('kennels', 300, 'Hamlet', 120); want('warcamp', 1500, 'Town', 500);
    // Captives the towers and pits can't guard will rise up: build pens before they do.
    if (!(globalThis as { process?: { env: Record<string, string> } }).process?.env.NOPIT && (s.captives ?? 0) > captivesHeld(s) && s.gold > 150) build('inn');
    if (past('City') && !has('shadowforge') && s.gold > 800) build('shadowforge');
  }
  // The Wonder: begun once a City has two years of costs in hand, then raised stage by stage.
  if (past('City') && !hasWonder(s) && s.gold > 2000 + costs * 12) { if (!(s.race === 'dwarves' ? deep('wonder') : build('wonder'))) void 0; }
  const nextW = nextStageCost(s);
  if (nextW !== null && s.gold > nextW + costs * 12) raiseWonder(s);
  // Rites, a season at a time: bless the harvest in spring, ward the roofs in summer, soften the winter in autumn.
  const mo = s.month % 12;
  if ((globalThis as { process?: { env: Record<string, string> } }).process?.env.STANDING) { if (!s.rite || s.rite.until <= s.month) holdRite(s, 'harvest', true); }
  else if (mo === 0) holdRite(s, 'harvest'); else if (mo === 3) holdRite(s, 'fire'); else if (mo === 7) holdRite(s, 'winter');
  for (const ml of s.map.buildings.filter((b) => b.type === 'mill' && !b.ruin)) {
    if (s.gold < 160 || s.map.buildings.some((o) => o.type === 'bakery' && Math.max(Math.abs(o.x - ml.x), Math.abs(o.y - ml.y)) <= 2)) continue;
    let done = false;
    for (let dy = -2; dy <= 2 && !done; dy++) for (let dx = -2; dx <= 2 && !done; dx++) if (!whyNot(s, 'bakery', ml.x + dx, ml.y + dy)) done = !!placeBuilding(s, 'bakery', ml.x + dx, ml.y + dy, undo);
  }
  if (s.feasted === undefined || s.month - s.feasted >= 12) { if (s.mood < 55 && s.gold > s.people * 3) holdFeast(s); }
}

