import { BUILD, MINE, MUSHROOMS, TRADE_FOOD, TRADE_PRICE } from './catalog';
import { coverage, farmYield } from './reach';
import { GameState, MonthReport, season } from './state';
import { hardWinter, newThreats } from './threats';
import { FULL_TREASURY, INFIGHTING, REVOLT, Race, TERROR, raceOf, rules } from './races';
import { GameMap, tileAt } from './map';

/**
 * The monthly simulation. A few plain rules that push on each other:
 * homes cap the population, farms feed it, the tithe and markets pay for upkeep,
 * and mood (safety, trade, food, faith, tithe) decides whether families grow or leave.
 * People are children, adults and elders: children grow up, adults work and have children, elders pass on.
 * Markets, the Watch and chapels only serve the homes within their reach.
 * Pure and deterministic: the same state always gives the same next month.
 */

/** How much each season changes the harvest. Winter grows nothing; autumn brings the harvest in. */
export const SEASON_HARVEST = [0.9, 1.1, 1.4, 0];
const FOOD_PER_FARM = 30;
const MARKET_SERVES = 40;
const WATCH_GUARDS = 150;

/** Brings an older save up to date. */
export function migrate(s: GameState) {
  if (typeof s.kids !== 'number') s.kids = Math.round(s.people * 0.3);
  if (typeof s.elders !== 'number') s.elders = Math.round(s.people * 0.1);
  s.threats ??= newThreats();
  s.race ??= 'humans';
  s.felled ??= 0;
  if (s.race === 'orcs') s.captives ??= 0;
  if (rules(s).ageing === 0) s.elders = 0; // elves never grow old
}

export function stepMonth(s: GameState): MonthReport {
  migrate(s);
  const m = s.map, bs = m.buildings.filter((b) => !b.ruin), n = m.size;
  const ruins = m.buildings.length - bs.length;
  const hard = hardWinter(s);
  const count = (t: string) => bs.filter((b) => b.type === t).length;
  // The Deep's halls and shafts employ and cost like any building.
  const deepB = s.deep?.buildings.filter((b) => !BUILD[b.type].found) ?? [];
  const homes = bs.reduce((k, b) => k + (BUILD[b.type].homes ?? 0), 0);
  const jobs = [...bs, ...deepB].reduce((k, b) => k + (BUILD[b.type].jobs ?? 0), 0);
  const kin = s.kin ?? {};
  const R = rules(s), race = raceOf(s), orcs = race === 'orcs';
  const captives = s.captives ?? 0;
  const adults = Math.max(0, s.people - s.kids - s.elders);
  // Orc captives work but do not breed.
  const workers = adults + captives;
  const staffing = jobs ? Math.min(1, workers / jobs) : 1;
  const sn = season(s);
  /** Rounds a small flow up or down by a fixed per-month draw, so fractions still add up over time. */
  const roundish = (v: number, salt: number) => Math.floor(v + draw(m.seed, s.month, salt));

  // Food: every farm grows by its fields and soil.
  const farmsList = bs.filter((b) => b.type === 'farm');
  const farms = farmsList.length, mills = count('mill'), smithies = count('smithy');
  const soil = farms ? farmsList.reduce((k, b) => k + farmYield(m, b.x, b.y), 0) / farms : 1;
  const millBonus = Math.min(farms, mills * 4) * 0.25;
  // Dwarf smiths who settled here sharpen everyone's tools.
  const dwarfSmiths = race !== 'dwarves' && kin.dwarves ? Math.min(0.15, kin.dwarves / 100) : 0;
  const toolBonus = (smithies ? 0.1 : 0) + (smithies ? dwarfSmiths : 0);
  const harvest = FOOD_PER_FARM * staffing * SEASON_HARVEST[sn];
  // Glowcaps grow in the dark whatever the season.
  const mushrooms = Math.round(deepB.filter((b) => b.type === 'mhall').length * MUSHROOMS * staffing);
  const fieldFood = Math.round(farms * soil * harvest * (1 + toolBonus) + millBonus * soil * harvest);
  const eaten = Math.round(s.people * R.food + captives);
  // Dwarven trade halls buy food from the lowlands to keep about four months in store.
  const tradeHalls = race === 'dwarves' ? count('market') : 0;
  const bought = tradeHalls && s.gold > 0 ? Math.max(0, Math.min(Math.round(tradeHalls * TRADE_FOOD * staffing), Math.floor(s.gold / TRADE_PRICE), eaten * 4 - (s.stores + fieldFood + mushrooms))) : 0;
  const grown = fieldFood + mushrooms + bought;
  const available = s.stores + grown;
  const fed = eaten ? Math.min(1, available / eaten) : 1;
  s.stores = Math.max(0, Math.min(available - eaten, Math.max(300, eaten * 8)));

  // Reach: how many beds lie within reach of a market, the Watch, and a place of faith.
  const homesList = bs.filter((b) => BUILD[b.type].homes);
  const bedsIn = (cov: Uint8Array) => (homes ? homesList.reduce((k, b) => k + (cov[b.y * n + b.x] ? BUILD[b.type].homes! : 0), 0) / homes : 0);
  const reach = { trade: bedsIn(coverage(m, 'market')), safety: bedsIn(coverage(m, 'watch')), faith: bedsIn(coverage(m, 'chapel', 'shrine')) };

  // Gold.
  const tithe = Math.round(s.people * s.tithe * 0.035);
  const markets = count('market');
  const shoppers = Math.min(markets * MARKET_SERVES, s.people * reach.trade);
  // Human traders who settled here bring custom from other realms.
  const traders = race !== 'humans' && kin.humans ? 1 + Math.min(0.2, kin.humans / 100) : 1;
  const fees = Math.round(shoppers * 0.25 * staffing * (sn === 1 ? 1.15 : 1) * traders);
  const upkeep = [...bs, ...deepB].reduce((k, b) => k + (BUILD[b.type].upkeep ?? 0), 0);
  const roadTiles = m.tiles.reduce((k, t) => k + (t.g === 'road' ? 1 : 0), 0);
  const roads = Math.round(roadTiles / 25);
  const firewood = sn === 3 ? Math.ceil(homesList.length / 8) * (hard ? 3 : 1) : 0;
  const mines = s.deep ? Math.round(mineGold(s.deep) * staffing) : 0;
  const trade = bought * TRADE_PRICE;
  const net = tithe + fees + mines - upkeep - roads - firewood - trade;
  s.gold += net;

  // Mood (Fear, for orcs): what the people are content or uneasy about. Each race cares about different things.
  const mood: [string, number][] = [];
  /** Last month's mood (Fear): what the people act on this month. */
  const spirit0 = s.mood;
  const tradeCap = s.people ? Math.min(1, (markets * MARKET_SERVES) / s.people) : 1;
  const tradeCover = reach.trade * tradeCap;
  const watch = count('watch');
  const safe = s.people ? Math.min(1, (watch * WATCH_GUARDS) / s.people) * reach.safety : 1;
  const chapels = count('chapel'), shrines = count('shrine');
  const idle = Math.max(0, workers - jobs);
  const near = (b: { x: number; y: number }, r: number, test: (i: number) => boolean) => {
    for (let y = Math.max(0, b.y - r); y <= Math.min(n - 1, b.y + r); y++)
      for (let x = Math.max(0, b.x - r); x <= Math.min(n - 1, b.x + r); x++) if ((x - b.x) ** 2 + (y - b.y) ** 2 <= r * r + 0.5 && test(y * n + x)) return true;
    return false;
  };
  const shareOfBeds = (test: (b: { x: number; y: number }) => boolean) => (homes ? homesList.reduce((k, b) => k + (test(b) ? BUILD[b.type].homes! : 0), 0) / homes : 0);
  const done = (s.threats?.list ?? []).filter((t) => t.stage === 'done' && t.result && ['wolves', 'bandits', 'raiders'].includes(t.kind));
  if (orcs) {
    mood.push(['Under the warchief’s whip', 40]);
    mood.push([watch ? (reach.safety < 0.75 ? 'Too few overseers' : 'Overseers on every street') : 'No overseers', watch ? Math.round(safe * 20) : -5]);
    if (count('keep')) mood.push(['The warchief’s hall', 10]);
    mood.push([`Tribute at ${s.tithe}%`, Math.round((s.tithe - 8) * 1.5)]);
    if ((s.warlord ?? -1) > s.month) mood.push(['The Warlord walks the pits', WARLORD.fear]);
    // Full bellies make orcs bold; hunger makes them desperate. Either way, Fear slips.
    if (fed < 1) mood.push(['Empty bellies, desperate orcs', -Math.round((1 - fed) * 40)]);
    else if (s.stores > eaten * 3) mood.push(['Fat and bold on full larders', -6]);
    if (captives > s.people * 0.25) mood.push(['Restless captives', -Math.min(12, Math.round((captives / Math.max(1, s.people)) * 20))]);
    const won = done.find((t) => t.result!.outcome === 'driven' && s.month - t.strike <= 6);
    if (won) mood.push(['Plunder from a won fight', 8]);
    if (idle / Math.max(1, workers) > 0.25 && workers > 8) mood.push(['Idle hands make trouble', -Math.round((idle / workers) * 16)]);
    if (s.people > homes) mood.push(['Crowded pits', -10]);
    if (sn === 1) mood.push(['The summer sun', -6]);
    if (sn === 3) mood.push(hard ? ['A hard winter', R.winterMood * 3] : ['Winter cold', R.winterMood]);
  } else {
    mood.push(['Life in the realm', 55]);
    mood.push([!markets ? 'No market' : reach.trade < 0.75 ? 'Homes far from a market' : tradeCap < 1 ? 'Markets are crowded' : 'Markets nearby', Math.round(tradeCover * 14) - 4]);
    if (s.people > 60 || watch) mood.push([!watch ? 'No Watch on the streets' : reach.safety < 0.75 ? 'Homes beyond the Watch' : safe >= 1 ? 'Safe streets (the Watch)' : 'Too few watchmen', Math.round(safe * 12) - 5]);
    mood.push([`Tithe at ${s.tithe}%`, Math.round((8 - s.tithe) * (race === 'elves' ? 1.5 : 2.5))]);
    if (fed < 1) mood.push(['Not enough food', -Math.round((1 - fed) * 40)]);
    else if (s.stores > eaten * 2) mood.push(['Full granary', 5]);
    if (chapels || shrines) mood.push([chapels ? 'The chapel' : 'Shrine-stones', Math.round(reach.faith * (chapels ? 12 : 8))]);
    if (workers > 8 && idle / workers > 0.25) mood.push(['Not enough work', -Math.round((idle / workers) * 16)]);
    if (s.people > homes) mood.push(['Families without homes', -10]);
    if (sn === 3) mood.push(hard ? ['A hard winter', R.winterMood * 3] : ['Winter cold', R.winterMood]);
    if (ruins) mood.push([`Burned ruins (${ruins})`, -Math.min(race === 'dwarves' ? 16 : 8, ruins * (race === 'dwarves' ? 4 : 2))]);
    if (sn === 2 && fed >= 1) mood.push(['Harvest festival', 4]);
    // Folk of other races: gifts, and old frictions.
    if (kin.elves && race !== 'elves') mood.push(['Elven songs in the evenings', Math.min(4, 1 + Math.floor(kin.elves / 8))]);
    const friction = FRICTION[race];
    for (const [other, label] of friction) if (kin[other]) mood.push([label, -Math.min(4, 2 + Math.floor((kin[other] ?? 0) / 15))]);
    const strangers = Object.values(kin).reduce((a, b) => a + (b ?? 0), 0);
    if (strangers > s.people * 0.15) mood.push(['Strangers on every street', -3]);
    if (race === 'elves') {
      // Elves love the trees and starlight, and mourn every tree felled.
      const woods = shareOfBeds((b) => near(b, 4, (i) => m.tiles[i].g === 'forest'));
      mood.push([woods > 0.5 ? 'The forest close about our homes' : 'Homes far from the trees', Math.round(woods * 12) - 3]);
      const felled = s.felled ?? 0;
      if (felled >= 10) mood.push([`Trees felled (${felled})`, -Math.min(6, Math.floor(felled / 10))]);
      const smoke = shareOfBeds((b) => homesList.length > 0 && bs.some((o) => o.type === 'smithy' && (o.x - b.x) ** 2 + (o.y - b.y) ** 2 <= 9.5));
      if (smoke > 0) mood.push(['Smoke from the smithy', -Math.round(smoke * 8)]);
    }
    if (race === 'dwarves') {
      // Dwarves love the forge and gold, and never forget a wrong.
      const forges = count('smithy');
      mood.push([forges ? 'Forges at work' : 'No forge burning', forges ? Math.min(8, Math.round(forges * 4 * staffing)) : -4]);
      if (s.gold > 0) mood.push(['Gold in the treasury', Math.min(8, Math.floor(s.gold / 250))]);
      const grudge = done.find((t) => t.result!.outcome !== 'driven' && s.month - t.strike <= 24);
      if (grudge) mood.push([`An old grudge: the ${grudge.kind}`, -6]);
      if (s.deep?.opened !== undefined) mood.push(['Something stirs below the Sealed Door', -5]);
    }
  }
  const target = Math.max(5, Math.min(100, mood.reduce((k, [, v]) => k + v, 0)));
  s.mood = Math.round(s.mood + (target - s.mood) * R.moodSpeed);

  // People: births, settlers, growing up, growing old, deaths and leaving.
  const room = Math.max(0, homes - s.people);
  const mf = s.mood / 100;
  const births = room > 0 ? Math.min(room, roundish(adults * R.births * (0.5 + mf) * fed * (sn === 0 ? 1.25 : 1), 1)) : 0;
  const S = R.settlers;
  const drawn = !S ? false : S.needs === 'forest' ? shareOfBeds((b) => near(b, 3, (i) => m.tiles[i].g === 'forest')) >= 0.3 : S.needs === 'treasury' ? s.gold >= FULL_TREASURY : true;
  const settlers = S && drawn && room > births && s.mood >= S.minMood && fed >= 1 ? Math.min(room - births, S.base ? Math.round(S.base + s.people * S.rate * mf) : roundish(s.people * S.rate * mf, 7)) : 0;
  const newKids = Math.round(settlers * 0.3), newAdults = settlers - newKids;
  const grownUp = Math.min(s.kids, roundish(s.kids / R.childhood, 2));
  const aged = Math.min(adults, roundish(adults * R.ageing, 3));
  const hunger = (1 - fed) * R.hunger;
  // Orcs turn on each other when Fear runs low.
  const fight = orcs && spirit0 < INFIGHTING ? 0.02 : R.adultDeath;
  const dK = Math.min(s.kids, roundish(s.kids * (R.kidDeath + hunger), 4));
  const dA = Math.min(adults, roundish(adults * (fight + hunger), 5));
  const winterK = sn === 3 ? R.elderWinter * (hard ? 2 : 1) : 1;
  const dE = Math.min(s.elders, roundish(s.elders * (R.elderDeath * winterK + hunger), 6));
  const cold = hard ? Math.min(dE, Math.round(s.elders * R.elderDeath * R.elderWinter)) : 0;
  const deaths = dK + dA + dE;
  // Leaving: humans and dwarves move away when unhappy; elves sail West, a few each year whatever happens. Orcs never leave.
  const unhappy = s.mood < R.leave.below ? s.people * R.leave.rate : 0;
  const weary = roundish(s.people * R.leave.always, 8);
  // Orcs never leave, unless Terror drives them out into the wastes.
  const fled = orcs && spirit0 > TERROR ? roundish(adults * 0.015, 13) : 0;
  const leaving = orcs ? Math.min(s.people - deaths, fled) : Math.min(s.people - deaths, Math.round(unhappy) + weary + Math.max(0, Math.round((s.people - homes) * 0.3)));
  // Whole families leave: split those leaving across the ages.
  const lK = s.people ? Math.round((leaving * s.kids) / s.people) : 0, lE = s.people ? Math.round((leaving * s.elders) / s.people) : 0;
  s.kids = Math.max(0, s.kids + births + newKids - grownUp - dK - lK);
  s.elders = Math.max(0, s.elders + aged - dE - lE);
  const a2 = Math.max(0, adults + newAdults + grownUp - aged - dA - (leaving - lK - lE));
  s.people = s.kids + s.elders + a2;

  // Orcs: captives taken by raiding parties from the war posts, and escapes when Fear is low.
  let taken = 0, escaped = 0, revolt: [number, number] | null = null;
  if (orcs) {
    const posts = count('watch') + count('tower');
    // The pens hold at most four captives for every ten orcs, and only a fed horde goes raiding.
    taken = posts && fed >= 1 && captives < s.people * 0.4 ? roundish(s.people * 0.006, 9) : 0;
    // Low Fear lets them slip away; a starving horde stops feeding its pens, and captives die or flee.
    // Terror drives the captives to revolt and break out.
    escaped = roundish(captives * ((spirit0 < INFIGHTING ? 0.03 : 0) + (spirit0 > TERROR ? 0.08 : 0) + (fed < 1 ? (1 - fed) * 0.15 : 0)), 10);
    s.captives = Math.max(0, captives + taken - escaped);
    // Below REVOLT a building is put to the torch.
    if (spirit0 < REVOLT && draw(m.seed, s.month, 11) < 0.5) {
      const list = m.buildings.filter((b) => !b.ruin && b.type !== 'keep');
      const b = list[Math.floor(draw(m.seed, s.month, 12) * list.length)];
      if (b) { b.ruin = true; revolt = [b.x, b.y]; }
    }
  }

  // Settled kin age, leave and die with everyone else.
  if (s.kin) {
    const keep = s.people + deaths + leaving > 0 ? s.people / (s.people + deaths + leaving) : 0;
    for (const k of Object.keys(s.kin) as Race[]) { s.kin[k] = Math.min(s.people, Math.round((s.kin[k] ?? 0) * keep)); if (!s.kin[k]) delete s.kin[k]; }
  }
  offerKin(s);

  // Demand meter, 0 to 100: what the city would grow fastest with.
  const freeHomes = homes - s.people;
  const demand = {
    // A fast-breeding race fills empty homes sooner, so the same few free beds mean more need.
    homes: clamp(70 - freeHomes * 6 * Math.min(1, 0.012 / R.births) + (s.mood - 50) * 0.6),
    markets: clamp((s.people / MARKET_SERVES - markets) * 35 + 20 + (1 - reach.trade) * 40),
    workshops: clamp((idle / Math.max(1, workers)) * 160 + (farms > mills * 4 && sn !== 3 ? 25 : 0)),
  };

  s.month += 1;
  const report: MonthReport = {
    homes, workers, jobs, staffing,
    food: { grown, eaten, fed, farms, soil, millBonus, toolBonus, season: sn, ...(mushrooms ? { mushrooms } : {}), ...(tradeHalls ? { bought } : {}) },
    gold: { tithe, fees, upkeep, roads, firewood, net, ...(s.deep ? { mines } : {}), ...(tradeHalls ? { trade } : {}) },
    people: { births, settlers, deaths, leaving, grownUp, kids: s.kids, adults: a2, elders: s.elders, families: Math.max(1, Math.round(s.people / 4.5)), cold, ...(orcs ? { captives: s.captives, taken, escaped, revolt } : {}) },
    reach, mood, demand,
  };
  s.report = report;
  return report;
}

/** Gold from every mine shaft working a seam, fully staffed. */
export function mineGold(d: GameMap) {
  let gold = 0;
  for (const b of d.buildings) {
    if (b.type !== 'mshaft') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const t = tileAt(d, b.x + dx, b.y + dy), o = t && t.b >= 0 ? d.buildings[t.b] : null;
      if (o && (o.type === 'ore' || o.type === 'gems')) { gold += MINE[o.type]; break; }
    }
  }
  return gold;
}

/** Summoning the Warlord: what it costs, how much Fear it adds, and for how many months. */
export const WARLORD = { cost: 120, fear: 18, months: 3 };

/** Old frictions: who grumbles about whom when other races settle among them. */
const FRICTION: Record<Race, [Race, string][]> = {
  humans: [],
  elves: [['dwarves', 'Dwarves cutting the trees for their forges'], ['humans', 'Men and their axes in the wood']],
  dwarves: [['elves', 'Elves in the hold: old grudges']],
  orcs: [],
};

/** Who may come to settle: the free peoples ask at a happy, growing town. Orcs never mix. */
export const KIN_FROM: Record<Race, Race[]> = { humans: ['elves', 'dwarves'], elves: ['humans', 'dwarves'], dwarves: ['humans', 'elves'], orcs: [] };

/**
 * Now and then a small band of another race asks to settle: at a town of 300 or more, in good
 * spirits, a few years apart. The player says yes or no; they move on if no answer comes.
 */
function offerKin(s: GameState) {
  if (s.offer && s.month >= s.offer.until) s.offer = null;
  const from = KIN_FROM[raceOf(s)];
  if (!from.length || s.offer || s.people < 300 || s.mood < 55) return;
  if (s.month - (s.asked ?? 24) < 30) return;
  if (draw(s.map.seed, s.month, 14) > 0.25) return;
  const race = from[Math.floor(draw(s.map.seed, s.month, 15) * from.length)];
  s.offer = { race, n: 6 + Math.floor(draw(s.map.seed, s.month, 16) * 9), until: s.month + 3 };
  s.asked = s.month;
}

/** The player welcomes a band: they move into the free homes, as adults. */
export function welcome(s: GameState) {
  const o = s.offer;
  if (!o) return 0;
  s.people += o.n;
  s.kin = { ...(s.kin ?? {}), [o.race]: (s.kin?.[o.race] ?? 0) + o.n };
  s.offer = null;
  return o.n;
}

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));

/** A fixed draw in [0, 1) for a month and a purpose. */
function draw(seed: number, month: number, salt: number) {
  let h = (seed * 73856093) ^ (month * 19349663) ^ (salt * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
