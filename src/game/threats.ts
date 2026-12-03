import { def, tierOf, tierRank, Tier } from './catalog';
import { Building, GameMap, tileAt } from './map';
import { inReach } from './reach';
import { rules } from './races';
import { riteOn } from './rites';
import type { GameState } from './state';
import { captiveRoom } from './sim';

const season = (s: GameState) => Math.floor((s.month % 12) / 3);

/**
 * Threats arrive slowly and never by surprise. Each one is first seen as an omen (smoke on the
 * wind, wolves howling, a camp on the road) at least a month before it strikes, so there is
 * always time to raise a Watch house or fill the granary. When it strikes, the outcome is fixed
 * from the defences standing that day; the damage lands when the month ends and a report follows.
 * Pure and deterministic, like the rest of the simulation.
 */

export type ThreatKind = 'fire' | 'flood' | 'winter' | 'wolves' | 'bandits' | 'raiders';
export type ThreatLevel = 'peaceful' | 'gentle' | 'standard' | 'harsh';

export const LEVELS: Record<ThreatLevel, { name: string; raids: number; nature: number }> = {
  peaceful: { name: 'Peaceful', raids: 0, nature: 0.5 },
  gentle: { name: 'Gentle', raids: 0.5, nature: 0.5 },
  standard: { name: 'Standard', raids: 1, nature: 1 },
  harsh: { name: 'Harsh', raids: 1.6, nature: 1.6 },
};

/** Raids by people or beasts. Peaceful turns these off. */
export const RAIDS: ThreatKind[] = ['wolves', 'bandits', 'raiders'];

export interface ThreatResult {
  /** driven: driven off or put out with no loss. held: some loss. lost: the defence broke. */
  outcome: 'driven' | 'held' | 'lost';
  /** Buildings that burn and stand as ruins until rebuilt. */
  burned: [number, number][];
  gold: number;
  food: number;
  wounded: number;
  lost: number;
  /** Watchmen who stood against it. */
  defenders: number;
  helped: string[];
  advice: string;
  /** Tiles under water, for a flood. */
  tiles?: number[];
  /** Orcs: captives taken from a beaten band. */
  captives?: number;
}

export interface Threat {
  id: number;
  kind: ThreatKind;
  /** The month it was first warned of. */
  omen: number;
  /** The month it arrives. Always later than the omen. */
  strike: number;
  /** Months it lasts once it arrives. */
  span: number;
  /** The place it aims for. */
  x: number; y: number;
  /** Where it comes from: a camp on the road, or the forest edge. */
  from?: { x: number; y: number };
  /** Attackers in the band. */
  size: number;
  stage: 'omen' | 'strike' | 'done';
  result?: ThreatResult;
}

export interface ThreatState {
  level: ThreatLevel;
  list: Threat[];
  /** Kinds the player has already been shown the danger card for. */
  seen: ThreatKind[];
  nextId: number;
  /** The month each kind last struck, for spacing them out. */
  last: Partial<Record<ThreatKind, number>>;
}

export interface ThreatEvent { type: 'omen' | 'strike' | 'over'; threat: Threat; text: string; first?: boolean }

/** What the danger card says the first time each threat appears. */
export const DANGER: Record<ThreatKind, { name: string; what: string; when: string; helps: string }> = {
  fire: { name: 'fire', what: 'Thatch roofs catch from a spark and fire jumps between close-packed homes.', when: 'Most often in the dry summer, and near the smithy.', helps: 'A Watch house within reach puts fires out. A well nearby makes fires rarer and stops them spreading. Burned homes can be rebuilt.' },
  flood: { name: 'floods', what: 'Snowmelt swells the river in early spring and drowns the low fields and banks.', when: 'Warned in late winter; the water rises in the first month of spring.', helps: 'Build homes a tile back from the river, and keep the granary full going into spring.' },
  winter: { name: 'a hard winter', what: 'A long, bitter winter: three times the firewood, and the old suffer.', when: 'Warned in autumn, lasting the three winter months.', helps: 'Fill the granary and keep gold for firewood. A chapel keeps spirits up.' },
  wolves: { name: 'wolves', what: 'A hungry pack comes out of the forest after the farm animals.', when: 'Most often in winter. You will hear them before they come.', helps: 'Watch houses within reach of the farms drive them off.' },
  bandits: { name: 'bandits', what: 'Outlaws camp on the road and raid for gold and grain. They burn what they can’t carry.', when: 'About two months after their camp is seen.', helps: 'Watch houses within reach drive them off. More watchmen than a third of the band wins the day.' },
  raiders: { name: 'raiders', what: 'A war band from the hills, far bigger than bandits. They come to burn and plunder.', when: 'About two months after their fires are seen.', helps: 'Wall towers count double. Ring the town with Watch houses and towers.' },
};

export function newThreats(level: ThreatLevel = 'standard'): ThreatState {
  return { level, list: [], seen: [], nextId: 1, last: {} };
}

/** Is a hard winter biting in month m? */
export function hardWinter(s: GameState, m = s.month) {
  if (riteOn(s, 'winter')) return false;
  return !!s.threats?.list.some((t) => t.kind === 'winter' && t.stage !== 'omen' && m >= t.strike && m < t.strike + t.span);
}

const live = (m: GameMap) => m.buildings.filter((b) => !b.ruin);
const isHome = (b: Building) => b.type === 'cottage' || b.type === 'farm' || b.type === 'treeloft';
/** The stage the city's Wonder stands at, 0 with none. */
const wonderAt = (s: GameState) => { const w = live(s.map).find((b) => b.type === 'wonder'); return w ? w.stage ?? 1 : 0; };
/** Months of extra warning: the omens rite, the Cathedral's bells, the elven wardens. At most two. */
export function leadTime(s: GameState) {
  let n = 0;
  if (riteOn(s, 'omens')) n++;
  if (s.race === 'humans' && wonderAt(s) >= 3) n++;
  if (s.race === 'elves' && live(s.map).some((b) => b.type === 'wardens')) n++;
  return Math.min(2, n);
}
const name = (b: Building, s: GameState) => def(s.race, b.type).name.toLowerCase();

/** The Watch and wall towers within reach of a place, and how many fighters that makes. Towers count double. */
export function defenceAt(s: GameState, x: number, y: number, from?: { x: number; y: number }, kind?: ThreatKind) {
  let watch = 0, towers = 0, barracks = 0, wargs = 0, wardens = 0, boost = false;
  for (const b of live(s.map)) {
    if (b.type === 'watch' && inReach('watch', b.x, b.y, x, y)) watch++;
    if (b.type === 'tower' && inReach('watch', b.x, b.y, x, y)) towers++;
    if (b.type === 'barracks' || b.type === 'warcamp') barracks++;
    if (b.type === 'kennels') wargs++;
    // Elven wardens range the woods against wolves and outlaws.
    if (b.type === 'wardens' && (kind === 'wolves' || kind === 'bandits') && Math.hypot(b.x - x, b.y - y) <= 12) wardens++;
    if (b.type === 'tourney' || b.type === 'runeforge') boost = true;
  }
  const staffing = s.report?.staffing ?? 1, R = rules(s);
  // Fighters per Watch house and tower depend on the race (three human watchmen; a tower's archers count double).
  // Orcs also muster the whole horde: one fighter for every so many adults.
  const muster = R.muster ? Math.floor(Math.max(0, s.people - s.kids - s.elders) / R.muster) : 0;
  // The garrison meets every raid, wherever it strikes.
  const garrison = barracks * R.econ.garrison;
  // Orc wargs fight beside the horde; the Dread Spire's champion meets every raid.
  const pack = wargs * WARG_FIGHTERS, champion = s.race === 'orcs' && wonderAt(s) >= 3 ? CHAMPION : 0, ranged = wardens * WARDENS;
  const fighters = watch * R.watch + towers * R.tower + muster + garrison + pack + champion + ranged;
  // Behind a wall, every defender counts half again. A tourney field (humans) or rune-forge (dwarves) adds a quarter.
  const walled = !!from && wallBetween(s.map, from, { x, y });
  const sharp = boost ? 1.25 : 1;
  return { watch, towers, muster, garrison, pack, champion, wardens: ranged, sharp: boost, walled, fighters, strength: fighters * Math.max(0.4, staffing) * (walled ? 1.5 : 1) * sharp };
}

/** Odds the Watch puts out a fire with nothing lost, before the season, wells, staffing and crowding. */
export const FIRE_ODDS = 0.72;

/** Fighters in each barracks, before the balance pass (each race sets its own: rules(s).econ.garrison). */
export const GARRISON = 12;
/** Fighters: each warg kennel, the Spire's champion, each elven warden lodge. */
export const WARG_FIGHTERS = 4, CHAMPION = 20, WARDENS = 8;

/** True if a wall or gate stands on the straight line between two places. */
export function wallBetween(m: GameMap, a: { x: number; y: number }, b: { x: number; y: number }) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
  for (let k = 1; k < steps; k++) {
    const t = tileAt(m, Math.round(a.x + ((b.x - a.x) * k) / steps), Math.round(a.y + ((b.y - a.y) * k) / steps));
    if (t && t.b >= 0) { const o = m.buildings[t.b]; if ((o.type === 'wall' || o.type === 'gate') && !o.ruin) return true; }
  }
  return false;
}

/** Where a road leaves the map: a band on the road comes in from there. */
function roadEnds(m: GameMap) {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < m.tiles.length; i++) {
    const t = m.tiles[i];
    if (t.g !== 'road') continue;
    const x = i % m.size, y = (i / m.size) | 0;
    if (x <= 1 || y <= 1 || x >= m.size - 2 || y >= m.size - 2) out.push({ x, y });
  }
  return out;
}

/** The compass side of the map a place lies on, for the crier. */
export function sideOf(m: GameMap, x: number, y: number) {
  // Screen directions on the isometric map: x grows to the lower right, y to the lower left; north is up.
  const c = (m.size - 1) / 2, sx = (x - c) - (y - c), sy = (x - c) + (y - c);
  const a = Math.round((Math.atan2(sy, sx) / (Math.PI / 4)) + 8) % 8;
  return ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'][a];
}

/** Moves one step forward. Called right after stepMonth, at the start of the month that now begins. */
export function stepThreats(s: GameState): ThreatEvent[] {
  const ts = (s.threats ??= newThreats());
  const ev: ThreatEvent[] = [];
  const m = s.map, M = s.month;

  // 1. A threat whose time is up lands its damage and gets its report.
  for (const t of ts.list) {
    if (t.stage !== 'strike') continue;
    if (t.kind === 'winter') {
      // Count what the hard month just past cost.
      const r = s.report;
      if (r && t.result) { t.result.gold += Math.round((r.gold.firewood * 2) / 3); t.result.lost += r.people.cold ?? 0; }
    }
    if (M < t.strike + t.span) continue;
    apply(s, t);
    t.stage = 'done';
    ev.push({ type: 'over', threat: t, text: overText(t) });
  }

  // 2. A threat whose day has come strikes: the outcome is fixed now from what stands.
  for (const t of ts.list) {
    if (t.stage !== 'omen' || t.strike !== M) continue;
    t.result = resolve(s, t);
    t.stage = 'strike';
    ts.last[t.kind] = M;
    ev.push({ type: 'strike', threat: t, text: strikeText(s, t) });
  }

  // 3. New omens.
  const L = LEVELS[ts.level], tier = tierOf(s.people);
  const at = (need: Tier) => tierRank(tier) >= tierRank(need);
  const busy = (k: ThreatKind) => ts.list.some((t) => t.kind === k && t.stage !== 'done');
  const rested = (k: ThreatKind, gap: number) => M - (ts.last[k] ?? -99) >= gap;
  const roll = (salt: number, p: number) => draw(m.seed, M, salt) < p;
  const sn = season(s), mo = M % 12;
  const homes = live(m).filter(isHome);
  const lead = leadTime(s);
  const add = (t: Omit<Threat, 'id' | 'omen' | 'stage'>) => {
    const th: Threat = { ...t, strike: t.strike + lead, id: ts.nextId++, omen: M, stage: 'omen' };
    ts.list.push(th);
    const first = !ts.seen.includes(th.kind);
    if (first) ts.seen.push(th.kind);
    ev.push({ type: 'omen', threat: th, text: omenText(s, th), first });
  };

  if (L.nature > 0) {
    // Fire: dry summers and the smithy's sparks.
    // Homes near a quarry are built in stone and never catch.
    const qs = quarries(m), thatch = homes.filter((b) => !stone(m, b, qs));
    if (M >= 8 && thatch.length >= 8 && !busy('fire') && rested('fire', 8) && !riteOn(s, 'fire')) {
      const smithies = live(m).filter((b) => b.type === 'smithy');
      // Wells: buckets close at hand stop most sparks from catching.
      const wells = live(m).filter((b) => b.type === 'well');
      const wet = (b: { x: number; y: number }) => wells.some((w) => inReach('well', w.x, w.y, b.x, b.y));
      const dry = thatch.filter((b) => !wet(b)).length / thatch.length;
      const p = (0.03 + (sn === 1 ? 0.04 : 0) + (smithies.length ? 0.015 : 0)) * L.nature * (0.4 + 0.6 * dry);
      if (roll(11, p)) {
        // Thatch nearest the smithy, or any crowded street.
        const scored = thatch.map((b) => ({ b, k: crowd(m, b) * 2 - (wet(b) ? 4 : 0) + (smithies.some((f) => Math.hypot(f.x - b.x, f.y - b.y) <= 3) ? 3 : 0) + draw(m.seed, M, 12 + b.x * 31 + b.y) }));
        scored.sort((a, b) => b.k - a.k);
        const b = scored[0].b;
        add({ kind: 'fire', strike: M + 1, span: 1, x: b.x, y: b.y, size: 1 });
      }
    }
    // Spring flood: warned in the middle of winter, rises in the first month of spring.
    if (mo === 10 && M >= 10 && !busy('flood') && roll(13, 0.4 * L.nature)) {
      const wet = floodTiles(m);
      if (wet.length >= 3) {
        const i = wet[Math.floor(draw(m.seed, M, 14) * wet.length)];
        add({ kind: 'flood', strike: M + 2, span: 1, x: i % m.size, y: (i / m.size) | 0, size: wet.length });
      }
    }
    // Hard winter: warned in the middle of autumn.
    if (mo === 7 && M >= 18 && !busy('winter') && !riteOn(s, 'winter') && roll(15, 0.3 * L.nature)) {
      const keep = live(m).find((b) => b.type === 'keep') ?? m.buildings[0];
      add({ kind: 'winter', strike: M + 2, span: 3, x: keep.x, y: keep.y, size: 1 });
    }
  }

  if (L.raids > 0) {
    const big = ts.level === 'harsh' ? 1.3 : ts.level === 'gentle' ? 0.7 : 1;
    // Wolves: out of the forest after the farms, most often in winter.
    if (at('Village') && M >= 12 && !busy('wolves') && rested('wolves', 10)) {
      const p = (sn === 3 ? 0.12 : 0.04) * L.raids;
      const farms = live(m).filter((b) => b.type === 'farm');
      if (farms.length && roll(17, p)) {
        const prey = farms.map((b) => ({ b, f: nearestForest(m, b.x, b.y) })).filter((o) => o.f).sort((a, b) => a.f!.d - b.f!.d)[0];
        if (prey) add({ kind: 'wolves', strike: M + 1, span: 1, x: prey.b.x, y: prey.b.y, from: { x: prey.f!.x, y: prey.f!.y }, size: Math.max(3, Math.round((3 + draw(m.seed, M, 18) * 3) * big)) });
      }
    }
    // Bandits once the town is worth robbing; raiders once it is a city.
    for (const [kind, need, minM, gap, p, base, per] of [['bandits', 'Town', 24, 14, 0.07, 6, 80], ['raiders', 'City', 36, 16, 0.06, 14, rules(s).econ.raiders]] as const) {
      if (!at(need) || M < minM || busy(kind) || busy(kind === 'bandits' ? 'raiders' : 'bandits') || !rested(kind, gap)) continue;
      if (!roll(kind === 'bandits' ? 19 : 21, p * L.raids)) continue;
      const ends = roadEnds(m);
      if (!ends.length) continue;
      const from = ends[Math.floor(draw(m.seed, M, 22) * ends.length)];
      // They go for the market, or the nearest homes, closest to where they come in.
      const score = (b: Building) => Math.hypot(b.x - from.x, b.y - from.y) - (b.type === 'market' ? 4 : 0);
      const goal = live(m).filter((b) => b.type === 'market' || isHome(b)).sort((a, b) => score(a) - score(b))[0];
      if (!goal) continue;
      const size = Math.round((base + s.people / per) * (0.8 + draw(m.seed, M, 23) * 0.4) * big);
      add({ kind, strike: M + 2, span: 1, x: goal.x, y: goal.y, from, size });
    }
  }

  // Keep the record short.
  const done = ts.list.filter((t) => t.stage === 'done');
  if (done.length > 8) ts.list = ts.list.filter((t) => t.stage !== 'done' || done.indexOf(t) >= done.length - 8);
  return ev;
}

/** How many homes stand within two tiles: crowded thatch burns. */
function crowd(m: GameMap, b: Building) {
  return live(m).filter((o) => o !== b && isHome(o) && Math.hypot(o.x - b.x, o.y - b.y) <= 2).length;
}

/** Land beside the river that the spring flood reaches: within one tile of the water. */
export function floodTiles(m: GameMap) {
  const out: number[] = [];
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) {
    const t = m.tiles[y * m.size + x];
    if (t.g === 'water' || t.g === 'bridge' || t.g === 'road' || t.g === 'forest') continue;
    let wet = false;
    for (let dy = -1; dy <= 1 && !wet; dy++) for (let dx = -1; dx <= 1; dx++) if (tileAt(m, x + dx, y + dy)?.g === 'water') { wet = true; break; }
    if (wet) out.push(y * m.size + x);
  }
  return out;
}

function nearestForest(m: GameMap, x: number, y: number) {
  let best: { x: number; y: number; d: number } | null = null;
  for (let i = 0; i < m.tiles.length; i++) {
    if (m.tiles[i].g !== 'forest') continue;
    const fx = i % m.size, fy = (i / m.size) | 0, d = Math.hypot(fx - x, fy - y);
    if (d >= 3 && (!best || d < best.d)) best = { x: fx, y: fy, d };
  }
  return best;
}

/** Decides how it goes, from the defences standing on the day it strikes. */
export function resolve(s: GameState, t: Threat): ThreatResult {
  const m = s.map, seed = m.seed, M = s.month;
  const d = defenceAt(s, t.x, t.y, t.kind === 'wolves' ? undefined : t.from, t.kind);
  const r: ThreatResult = { outcome: 'driven', burned: [], gold: 0, food: 0, wounded: 0, lost: 0, defenders: d.fighters, helped: [], advice: '' };
  const target = live(m).find((b) => b.x === t.x && b.y === t.y);
  const helpedBy = () => {
    if (d.watch) r.helped.push(`${d.watch} Watch house${d.watch > 1 ? 's' : ''} within reach`);
    if (d.towers) r.helped.push(`${d.towers} wall tower${d.towers > 1 ? 's' : ''}`);
    if (d.muster) r.helped.push(`${d.muster} fighters mustered from the warrens`);
    if (d.garrison) r.helped.push(`The garrison of the ${def(s.race, 'barracks').name.toLowerCase()}`);
    if (d.pack) r.helped.push(`${d.pack} wargs from the kennels`);
    if (d.champion) r.helped.push('The champion of the Dread Spire');
    if (d.wardens) r.helped.push(`${d.wardens} wardens out of the woods`);
    if (d.sharp) r.helped.push(s.race === 'dwarves' ? 'Rune-forged steel' : 'Knights trained at the tourney field');
    if (d.walled) r.helped.push(`The ${def(s.race, 'wall').name.toLowerCase()}: they had to break through`);
  };

  if (t.kind === 'fire') {
    // The Watch, or soldiers from a barracks close by, run with buckets. They save the street most times, not every time.
    const wells = live(m).filter((w) => w.type === 'well');
    const wet = !!target && wells.some((w) => inReach('well', w.x, w.y, target.x, target.y));
    const camp = live(m).some((o) => o.type === 'barracks' && inReach('barracks', o.x, o.y, t.x, t.y));
    const well = def(s.race, 'well').name.toLowerCase(), guard = def(s.race, 'watch').name;
    if (d.watch) r.helped.push(`${d.watch} ${guard}${d.watch > 1 ? 's' : ''} within reach`);
    if (d.towers) r.helped.push(`${d.towers} wall tower${d.towers > 1 ? 's' : ''}`);
    if (camp) r.helped.push(`Soldiers from the ${def(s.race, 'barracks').name.toLowerCase()}`);
    if (d.watch || d.towers || camp) {
      const staffing = s.report?.staffing ?? 1, summer = Math.floor((M % 12) / 3) === 1, packed = target ? crowd(m, target) : 0;
      const short = Math.max(0, 1 - staffing) * 0.5, tight = Math.max(0, packed - 4) * 0.03;
      const odds = Math.min(0.97, Math.max(0.4, FIRE_ODDS + (wet ? 0.1 : 0) - (summer ? 0.1 : 0) - short - tight));
      if (wet) r.helped.push(`A ${well} close by`);
      if (draw(seed, M, 37) < odds) {
        r.outcome = 'driven'; r.gold = 10; r.wounded = 1;
        r.helped.push('The bucket line');
        r.advice = 'The fire was put out before it spread. Keep a Watch house near every street of thatch.';
      } else {
        r.outcome = 'held'; r.gold = 10; r.wounded = 1;
        r.burned = target ? [[target.x, target.y]] : [];
        const why = short >= 0.1 ? 'There were too few hands on the bucket line: fill the empty jobs.'
          : tight > 0 ? 'The street was packed with thatch. Leave gaps between rows, or build in stone near a quarry.'
          : summer && !wet ? `It was a dry summer and no ${well} was close. A ${well} nearby makes the bucket line quicker.`
          : summer ? 'It was a dry summer, and the thatch went up too fast to save.'
          : !wet ? `No ${well} was close, so the buckets came too slowly. Dig a ${well} among the homes.`
          : 'The roof caught too fast to save. Homes in stone near a quarry never catch.';
        r.advice = `The fire was stopped before it spread, but one home burned. ${why}`;
      }
    } else if (target && wet) {
      r.outcome = 'held'; r.gold = 10; r.wounded = 1;
      r.burned = [[target.x, target.y]];
      r.helped.push(`A ${well} close by: the neighbours’ bucket line`);
      r.advice = `The ${well} stopped it spreading, but one home burned. A Watch house nearby would likely have saved it.`;
    } else {
      r.outcome = 'lost';
      const near = live(m).filter((o) => o !== target && isHome(o) && !stone(m, o) && Math.hypot(o.x - t.x, o.y - t.y) <= 1.5).slice(0, 2);
      r.burned = [target, ...near].filter(Boolean).map((b) => [b!.x, b!.y]);
      r.lost = draw(seed, M, 31) < 0.4 ? 1 : 0; r.wounded = 2;
      r.helped.push('Nothing: no Watch was near');
      r.advice = 'With no Watch nearby the fire spread from roof to roof. Raise a Watch house among the homes, and leave gaps between rows.';
    }
    return r;
  }
  if (t.kind === 'flood') {
    const tiles = floodTiles(m);
    r.tiles = tiles;
    const set = new Set(tiles);
    const fields = tiles.filter((i) => m.tiles[i].g === 'field').length;
    const soaked = live(m).filter((b) => set.has(b.y * m.size + b.x) && b.type !== 'mill').length;
    r.food = fields * 20; r.gold = soaked * 12;
    if (fields && granary(m)) { r.food = Math.round(r.food / 2); r.helped.push('Grain kept dry in the granary'); }
    r.outcome = fields + soaked ? 'held' : 'driven';
    r.helped.push(soaked ? 'Homes built back from the river stayed dry' : 'Every home stood back from the river');
    r.advice = fields ? 'The low fields lost their seed. Plant farms a little back from the banks, and fill the granary before spring.' : 'The river spread over empty banks and did no harm.';
    return r;
  }
  if (t.kind === 'winter') {
    r.outcome = 'held';
    r.helped.push(s.stores >= s.people * 3 ? 'A full granary' : 'What the granary held');
    if (live(m).some((b) => b.type === 'chapel')) r.helped.push('The chapel kept spirits up');
    if (live(m).some((b) => b.type === 'healer')) r.helped.push('The healers sat up with the old');
    r.advice = 'Winter is behind us. Keep three months of food in the granary each autumn.';
    return r;
  }

  // Raids: wolves, bandits and raiders.
  const need = t.size * 0.35, ratio = need ? d.strength / need : 9;
  helpedBy();
  const loot = t.kind === 'wolves' ? 0 : t.kind === 'bandits' ? 14 : 24;
  const eat = t.kind === 'wolves' ? 10 : t.kind === 'bandits' ? 5 : 8;
  const side = t.from ? sideOf(m, t.from.x, t.from.y) : 'far';
  const who = t.kind === 'wolves' ? 'wolves' : t.kind;
  if (ratio >= 1) {
    r.outcome = 'driven';
    r.wounded = Math.round(t.size * 0.12);
    r.advice = `The Watch held. Keep watchmen near the ${side} edge of town, where the ${who} came in.`;
  } else {
    const miss = 1 - ratio;
    r.outcome = ratio >= 0.5 ? 'held' : 'lost';
    const vault = live(s.map).some((b) => b.type === 'vault') || !!s.deep?.buildings.some((b) => b.type === 'vault' && !b.ruin);
    // They carry off what they can find, and a share of the treasury itself: the closer the defence came, the less.
    const share = t.kind === 'raiders' ? rules(s).econ.raid.raiders : t.kind === 'bandits' ? rules(s).econ.raid.bandits : 0;
    // A hoard vault keeps half of it safe.
    r.gold = Math.round((vault ? 0.5 : 1) * Math.min(Math.max(0, s.gold), Math.round(t.size * loot * miss + Math.max(0, s.gold) * share * miss)));
    if (vault) r.helped.push('The hoard vault: half the gold was kept safe');
    r.food = Math.min(s.stores, Math.round(t.size * eat * miss * (granary(m) ? 0.5 : 1)));
    if (r.food && granary(m)) r.helped.push('The granary’s doors held');
    r.wounded = Math.round(t.size * 0.2);
    r.lost = t.kind === 'wolves' ? (r.outcome === 'lost' && draw(seed, M, 33) < 0.5 ? 1 : 0) : Math.round(t.size * 0.1 * miss);
    if (r.outcome === 'lost' && t.kind !== 'wolves') {
      const burn = t.kind === 'bandits' ? 1 + (draw(seed, M, 34) < 0.5 ? 1 : 0) : 2 + Math.floor(draw(seed, M, 35) * 3);
      r.burned = live(m).filter(isHome).sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y)).slice(0, burn).map((b) => [b.x, b.y]);
    }
    if (!d.watch && !d.towers) r.helped.push(`Nothing: no Watch stood near the ${target ? name(target, s) : 'homes'}`);
    const want = Math.max(1, Math.ceil((need - d.strength) / (rules(s).watch * Math.max(0.4, s.report?.staffing ?? 1))));
    r.advice = `We needed about ${want} more Watch house${want > 1 ? 's' : ''} within reach of the ${side} side. ${t.kind === 'raiders' ? 'Wall towers count double.' : 'They will come back if it stays easy.'}`;
  }
  return r;
}

/** A home within reach of a quarry is built in stone. */
const quarries = (m: GameMap) => live(m).filter((q) => q.type === 'quarry');
export const stone = (m: GameMap, b: { x: number; y: number }, qs = quarries(m)) => qs.some((q) => inReach('quarry', q.x, q.y, b.x, b.y));
const granary = (m: GameMap) => live(m).some((b) => b.type === 'granary');

/** The damage lands as the month ends. */
function apply(s: GameState, t: Threat) {
  const r = t.result;
  if (!r) return;
  if (t.kind === 'winter') return; // the sim already charged it month by month
  for (const [x, y] of r.burned) {
    const b = s.map.buildings.find((o) => o.x === x && o.y === y);
    if (b && b.type !== 'keep') b.ruin = true;
  }
  r.gold = Math.min(r.gold, Math.max(0, s.gold));
  s.gold -= r.gold;
  r.food = Math.min(r.food, s.stores);
  s.stores -= r.food;
  const adults = Math.max(0, s.people - s.kids - s.elders);
  r.lost = Math.min(r.lost, adults);
  s.people -= r.lost;
  // Orcs drag the beaten home as captives.
  if (s.race === 'orcs' && r.outcome === 'driven' && t.kind !== 'wolves' && t.kind !== 'fire' && t.kind !== 'flood') {
    // Only as many as the guards can (just about) hold; the rest are put to the sword.
    r.captives = Math.min(Math.floor(captiveRoom(s)), Math.max(1, Math.round(t.size * 0.1)));
    s.captives = (s.captives ?? 0) + r.captives;
  }
}

function omenText(s: GameState, t: Threat) {
  const m = s.map, b = s.map.buildings.find((o) => o.x === t.x && o.y === t.y);
  const side = t.from ? sideOf(m, t.from.x, t.from.y) : '';
  switch (t.kind) {
    case 'fire': return `A dry wind, and sparks on the air near the ${b ? name(b, s) : 'homes'}. The crier fears fire.`;
    case 'flood': return 'The snow lies deep in the hills. When it melts the river will rise this spring.';
    case 'winter': return 'The geese flew south early and the bark is thick. A hard winter is coming.';
    case 'wolves': return `Wolves howl in the forest beyond the ${b ? name(b, s) : 'farms'}.`;
    case 'bandits': return `Smoke from a camp on the ${side} road: bandits, ${t.size} or more.`;
    case 'raiders': return `War fires burn beyond the ${side} road: a raiding band of ${t.size}.`;
  }
}

function strikeText(s: GameState, t: Threat) {
  const side = t.from ? sideOf(s.map, t.from.x, t.from.y) : '';
  switch (t.kind) {
    case 'fire': return 'Fire! A roof has caught. The Watch is running with buckets.';
    case 'flood': return 'The river has burst its banks!';
    case 'winter': return s.race === 'elves' ? 'The hard winter has come. Firewood is dear, though the cold does not touch the Elves as it does Men.'
      : s.race === 'orcs' ? 'The hard winter has come. Firewood is dear, and the old and the weak freeze in the pits.'
      : 'The hard winter has come. Firewood is dear and the old feel the cold.';
    case 'wolves': return 'The wolves are among the farms!';
    case 'bandits': return `Bandits on the ${side} road!`;
    case 'raiders': return `Raiders on the ${side} road!`;
  }
}

function overText(t: Threat) {
  const r = t.result!;
  switch (t.kind) {
    case 'fire': return r.outcome === 'driven' ? 'The fire is out. The Watch saved the street.' : `The fire is out. ${r.burned.length} home${r.burned.length === 1 ? '' : 's'} burned.`;
    case 'flood': return 'The river has gone back within its banks.';
    case 'winter': return 'The hard winter is over.';
    default: return r.outcome === 'driven' ? `The ${t.kind} were driven off.` : `The ${t.kind} are gone, and took what they could.`;
  }
}

/** Title and lines for the report after it is over. */
export function reportOf(t: Threat) {
  const r = t.result!;
  const title = { fire: 'The fire is out', flood: 'The waters have gone down', winter: 'The hard winter is over', wolves: 'The wolves are gone', bandits: 'The raid is over', raiders: 'The raid is over' }[t.kind];
  const head = t.kind === 'winter' ? 'Endured' : t.kind === 'flood' ? (r.outcome === 'driven' ? 'No harm done' : 'Some fields lost')
    : r.outcome === 'driven' ? (t.kind === 'fire' ? 'Put out' : 'Driven off') : r.outcome === 'held' ? 'Held, with losses' : t.kind === 'fire' ? 'It spread' : 'They broke through';
  const rows: [string, string][] = [];
  if (t.kind !== 'winter' && t.kind !== 'flood') rows.push(['Homes burned', String(r.burned.length)]);
  if (t.kind === 'winter') rows.push(['Extra firewood', `${r.gold} gold`]);
  else if (t.kind === 'flood') rows.push(['Repairs', `${r.gold} gold`]);
  else rows.push([t.kind === 'fire' ? 'Repairs' : 'Gold stolen', `${r.gold}`]);
  if (t.kind !== 'winter') rows.push([t.kind === 'flood' ? 'Seed and grain lost' : 'Food lost', `${r.food}`]);
  if (t.kind !== 'flood' && t.kind !== 'winter') rows.push(['Wounded', String(r.wounded)]);
  rows.push([t.kind === 'winter' ? 'Elders lost to the cold' : 'Lost', String(r.lost)]);
  if (r.captives) rows.push(['Captives taken', String(r.captives)]);
  return { title, head, rows, helped: r.helped, advice: r.advice };
}

/** A fixed draw in [0, 1) for a month and a purpose. */
function draw(seed: number, month: number, salt: number) {
  let h = (seed * 2654435761) ^ (month * 40503) ^ (salt * 2246822519);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
