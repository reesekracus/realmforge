import { BUILD, LEVEL_TITHE, MINE, MUSHROOMS, TRADE_FOOD, TRADE_PRICE, UPGRADE_COST, bedsOf, tierOf, tierRank } from './catalog';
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
/** Fees from each shopper a month. */
export const FEE = 0.2;
/**
 * Wages for the people who keep a town running (clerks, carters, lamplighters, gravediggers), per head.
 * A big town needs more of them for every family, so the cost per head grows with the square root of the size.
 */
export const WAGE = 0.2;
export const wagesFor = (people: number) => Math.round(people * WAGE * Math.sqrt(people / 1000));
const WATCH_GUARDS = 150;
/** Each granary holds this much more food. */
export const GRANARY_HOLDS = 400;
/** An inn's travellers: it fills its beds from up to this many townsfolk's worth of custom. */
const INN_SERVES = 300;
/** A feast on the green: how long its cheer lasts, how often one can be held, what it lifts mood by, and gold per head. */
export const FEAST = { months: 3, every: 12, mood: 8, perHead: 1 };
/** Food a month from a fully worked hunting lodge (in good forest), fishery and orchard in season. */
export const HUNT = 18, FISH = 24, ORCHARD = 40;
/** Orchards bear from their third year. */
export const ORCHARD_BEARS = 24;
/** Gold a caravan pays for each market, and the markets one trading post serves. */
export const CARAVAN = 2, POST_SERVES = 10;
/** Homes that can grow in one month. */
const UPGRADES_A_MONTH = 2;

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
  // Homes grow to level 2 with a well and a market in reach, and to level 3 in a town with faith, an inn and a school too.
  // Growing costs gold; a home that loses its services slips back a level.
  const upgrades = growHomes(s, bs);
  const homes = bs.reduce((k, b) => k + bedsOf(b), 0);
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
  // Schools train apprentices: a smithy or mill in a school's reach helps the farms half again as much.
  const schooled = count('school') ? coverage(m, 'school') : null;
  const taught = (t: string) => { const l = bs.filter((b) => b.type === t); return l.length && schooled ? l.filter((b) => schooled[b.y * n + b.x]).length / l.length : 0; };
  const millBonus = Math.min(farms, mills * 4) * 0.25 * (1 + 0.5 * taught('mill'));
  // Dwarf smiths who settled here sharpen everyone's tools.
  const dwarfSmiths = race !== 'dwarves' && kin.dwarves ? Math.min(0.15, kin.dwarves / 100) : 0;
  const toolBonus = (smithies ? 0.1 * (1 + 0.5 * taught('smithy')) : 0) + (smithies ? dwarfSmiths : 0);
  const harvest = FOOD_PER_FARM * staffing * SEASON_HARVEST[sn];
  // Glowcaps grow in the dark whatever the season.
  const mushrooms = Math.round(deepB.filter((b) => b.type === 'mhall').length * MUSHROOMS * staffing);
  // Bakeries beside a mill make the grain of up to four farms go 15% further.
  const millsList = bs.filter((b) => b.type === 'mill');
  const baked = millsList.filter((ml) => bs.some((o) => o.type === 'bakery' && Math.max(Math.abs(o.x - ml.x), Math.abs(o.y - ml.y)) <= 2)).length;
  const bakeBonus = Math.min(farms, baked * 4) * 0.15;
  const fieldFood = Math.round(farms * soil * harvest * (1 + toolBonus) + (millBonus + bakeBonus) * soil * harvest);
  // Game from the woods, fish from the water, and fruit from orchards old enough to bear.
  const forestNear = (b: { x: number; y: number }) => { let k = 0; for (let y = b.y - 4; y <= b.y + 4; y++) for (let x = b.x - 4; x <= b.x + 4; x++) { const t = tileAt(m, x, y); if (t && t.g === 'forest' && (x - b.x) ** 2 + (y - b.y) ** 2 <= 16.5) k++; } return k; };
  const hunted = sn === 3 ? 0 : Math.round(bs.filter((b) => b.type === 'hunt').reduce((k, b) => k + HUNT * Math.min(1, forestNear(b) / 16), 0) * staffing);
  const fished = Math.round(count('fishery') * FISH * (sn === 3 ? 0.5 : 1) * staffing);
  const bearing = bs.filter((b) => b.type === 'orchard' && s.month - (b.at ?? -ORCHARD_BEARS) >= ORCHARD_BEARS).length;
  const fruit = sn === 1 || sn === 2 ? Math.round(bearing * ORCHARD * staffing) : 0;
  const wild = hunted + fished + fruit;
  // What the woods, waters and orchards give over a whole year, for the Reeve's forecast.
  const huntFull = bs.filter((b) => b.type === 'hunt').reduce((k, b) => k + HUNT * Math.min(1, forestNear(b) / 16), 0) * staffing;
  const wildYear = Math.round(huntFull * 9 + count('fishery') * FISH * staffing * 10.5 + bearing * ORCHARD * staffing * 6);
  const eaten = Math.round(s.people * R.food + captives);
  // Dwarven trade halls buy food from the lowlands to keep about four months in store.
  const tradeHalls = race === 'dwarves' ? count('market') : 0;
  const bought = tradeHalls && s.gold > 0 ? Math.max(0, Math.min(Math.round(tradeHalls * TRADE_FOOD * staffing), Math.floor(s.gold / TRADE_PRICE), eaten * 4 - (s.stores + fieldFood + mushrooms + wild))) : 0;
  const grown = fieldFood + mushrooms + bought + wild;
  const available = s.stores + grown;
  const fed = eaten ? Math.min(1, available / eaten) : 1;
  s.stores = Math.max(0, Math.min(available - eaten, storeCap(s, eaten)));

  // Reach: how many beds lie within reach of a market, the Watch, and a place of faith.
  const homesList = bs.filter((b) => bedsOf(b));
  const bedsIn = (cov: Uint8Array) => (homes ? homesList.reduce((k, b) => k + (cov[b.y * n + b.x] ? bedsOf(b) : 0), 0) / homes : 0);
  const reach = { trade: bedsIn(coverage(m, 'market')), safety: bedsIn(coverage(m, 'watch')), faith: bedsIn(coverage(m, 'chapel', 'shrine')) };

  // Gold.
  // Richer homes pay more tithe per head.
  const wealth = homes ? homesList.reduce((k, b) => k + bedsOf(b) * LEVEL_TITHE[(b.lvl ?? 1) - 1], 0) / homes : 1;
  const tithe = Math.round(s.people * s.tithe * 0.035 * wealth);
  const markets = count('market');
  const shoppers = Math.min(markets * MARKET_SERVES, s.people * reach.trade);
  // Human traders who settled here bring custom from other realms.
  const traders = race !== 'humans' && kin.humans ? 1 + Math.min(0.2, kin.humans / 100) : 1;
  const fees = Math.round(shoppers * FEE * staffing * (sn === 1 ? 1.15 : 1) * traders);
  const upkeep = [...bs, ...deepB].reduce((k, b) => k + (BUILD[b.type].upkeep ?? 0), 0);
  const roadTiles = m.tiles.reduce((k, t) => k + (t.g === 'road' ? 1 : 0), 0);
  const walls = bs.filter((b) => b.type === 'wall' || b.type === 'gate').length;
  const roads = Math.round(roadTiles / 25) + Math.ceil(walls / 20);
  const firewood = sn === 3 ? Math.ceil(homesList.length / 8) * (hard ? 3 : 1) : 0;
  const mines = s.deep ? Math.round(mineGold(s.deep) * staffing) : 0;
  const trade = bought * TRADE_PRICE;
  // Travellers pay for beds and ale at the inns. Orcs' pits take captives, not guests.
  const inns = count('inn');
  const travellers = orcs || !inns ? 0 : Math.round((Math.min(s.people, inns * INN_SERVES) / 15) * staffing);
  const wages = wagesFor(s.people);
  // Caravans come along a road that leaves the map, to every trading post on it.
  const posts = bs.filter((b) => b.type === 'post' && roadToEdge(m, b)).length;
  const caravans = Math.round(Math.min(markets, posts * POST_SERVES) * CARAVAN * staffing);
  const net = tithe + fees + mines + travellers + caravans - upkeep - wages - roads - firewood - trade - upgrades.cost;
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
  const shareOfBeds = (test: (b: { x: number; y: number; type: string }) => boolean) => (homes ? homesList.reduce((k, b) => k + (test(b) ? bedsOf(b) : 0), 0) / homes : 0);
  const greens = count('green') ? bedsIn(coverage(m, 'green')) : 0;
  const blossom = count('orchard') ? bedsIn(coverage(m, 'orchard')) : 0, bread = count('bakery') ? bedsIn(coverage(m, 'bakery')) : 0;
  const feasting = (s.feast ?? -1) > s.month;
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
    if (greens) mood.push(['Blood in the fighting ring', Math.round(greens * 6)]);
    if (blossom) mood.push(['Squabbles over the thorn-berries', -Math.round(blossom * 3)]);
    if (bread) mood.push(['Hot grub keeps them quiet', Math.round(bread * 3)]);
    if (feasting) mood.push(['A great gorging', FEAST.mood]);
    if (sn === 1) mood.push(['The summer sun', -6]);
    if (sn === 3) mood.push(hard ? ['A hard winter', R.winterMood * 3] : ['Winter cold', R.winterMood]);
  } else {
    mood.push(['Life in the realm', 55]);
    // A row that still helps says so; the complaint only shows once it hurts.
    const mk = Math.round(tradeCover * 14) - 4;
    mood.push([!markets ? 'No market' : reach.trade >= 0.75 && tradeCap >= 1 ? 'Markets nearby' : mk > 0 ? 'Markets for most homes' : reach.trade < 0.75 ? 'Homes far from a market' : 'Markets are crowded', mk]);
    const sf = Math.round(safe * 12) - 5;
    if (s.people > 60 || watch) mood.push([!watch ? 'No Watch on the streets' : safe >= 1 ? 'Safe streets (the Watch)' : sf > 0 ? 'The Watch on most streets' : reach.safety < 0.75 ? 'Homes beyond the Watch' : 'Too few watchmen', sf]);
    mood.push([`Tithe at ${s.tithe}%`, Math.round((8 - s.tithe) * (race === 'elves' ? 1.5 : 2.5))]);
    if (fed < 1) mood.push(['Not enough food', -Math.round((1 - fed) * 40)]);
    else if (s.stores > eaten * 2) mood.push(['Full granary', 5]);
    if (chapels || shrines) mood.push([chapels ? 'The chapel' : 'Shrine-stones', Math.round(reach.faith * (chapels ? 12 : 8))]);
    if (workers > 8 && idle / workers > 0.25) mood.push(['Not enough work', -Math.round((idle / workers) * 16)]);
    if (s.people > homes) mood.push(['Families without homes', -10]);
    if (sn === 3) mood.push(hard ? ['A hard winter', R.winterMood * 3] : ['Winter cold', R.winterMood]);
    if (ruins) mood.push([`Burned ruins (${ruins})`, -Math.min(race === 'dwarves' ? 16 : 8, ruins * (race === 'dwarves' ? 4 : 2))]);
    if (sn === 2 && fed >= 1) mood.push(['Harvest festival', 4]);
    if (greens) mood.push([race === 'elves' ? 'Songs in the glade' : race === 'dwarves' ? 'Ale and games in the yard' : 'Games on the green', Math.round(greens * 6)]);
    if (feasting) mood.push(['The feast', FEAST.mood]);
    if (blossom) mood.push([race === 'dwarves' ? 'Fine mushrooms close by' : race === 'elves' ? 'Starfruit in bloom' : 'Blossom in the orchards', Math.round(blossom * 3)]);
    if (bread) mood.push([race === 'elves' ? 'Honeycakes from the oven' : 'Fresh bread', Math.round(bread * 4)]);
    if (race === 'dwarves' && inns) {
      // Dwarves love their brewhalls, until too many of them start the brawls.
      mood.push(['A brewhall close by', Math.round(bedsIn(coverage(m, 'inn')) * 8)]);
      if (inns > Math.max(1, s.people / 150)) mood.push(['Brawls at the brewhalls', -6]);
    }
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
  // Healers save one in five who would have died in homes within reach, and half the cold deaths of a hard winter.
  const healed = count('healer') ? bedsIn(coverage(m, 'healer')) : 0, heal = 1 - 0.2 * healed;
  // Orcs turn on each other when Fear runs low.
  const fight = orcs && spirit0 < INFIGHTING ? 0.02 : R.adultDeath;
  const dK = Math.min(s.kids, roundish(s.kids * (R.kidDeath * heal + hunger), 4));
  const dA = Math.min(adults, roundish(adults * (fight * heal + hunger), 5));
  const winterK = sn === 3 ? R.elderWinter * (hard ? 2 - 0.5 * healed : 1) : 1;
  const dE = Math.min(s.elders, roundish(s.elders * (R.elderDeath * winterK * heal + hunger), 6));
  const cold = hard ? Math.min(dE, Math.round(s.elders * R.elderDeath * R.elderWinter * (1 - 0.5 * healed))) : 0;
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
    // The pens hold one captive for every four orcs, and twenty more for each captive pit. Only a fed horde goes raiding.
    taken = posts && fed >= 1 && captives < captiveCap(s) ? roundish(s.people * 0.006, 9) : 0;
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
    food: { grown, eaten, fed, farms, soil, millBonus, toolBonus, season: sn, ...(wild || wildYear ? { hunted, fished, fruit, wildYear } : {}), ...(bakeBonus ? { bakeBonus } : {}), ...(mushrooms ? { mushrooms } : {}), ...(tradeHalls ? { bought } : {}) },
    gold: { tithe, fees, upkeep, wages, roads, firewood, net, ...(s.deep ? { mines } : {}), ...(tradeHalls ? { trade } : {}), ...(travellers ? { travellers } : {}), ...(caravans ? { caravans } : {}), ...(upgrades.cost ? { upgrades: upgrades.cost } : {}) },
    levels: upgrades.levels, grew: upgrades.grew, slipped: upgrades.slipped,
    people: { births, settlers, deaths, leaving, grownUp, kids: s.kids, adults: a2, elders: s.elders, families: Math.max(1, Math.round(s.people / 4.5)), cold, ...(orcs ? { captives: s.captives, taken, escaped, revolt } : {}) },
    reach, mood, demand,
  };
  s.report = report;
  return report;
}

/** True if a road runs from beside this building to the edge of the map. */
export function roadToEdge(m: GameMap, b: { x: number; y: number }) {
  const n = m.size, seen = new Uint8Array(n * n), q: number[] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = tileAt(m, b.x + dx, b.y + dy); if (t && (t.g === 'road' || t.g === 'bridge')) { const i = (b.y + dy) * n + b.x + dx; seen[i] = 1; q.push(i); } }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % n, y = (i / n) | 0;
    if (x === 0 || y === 0 || x === n - 1 || y === n - 1) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = (y + dy) * n + x + dx, t = tileAt(m, x + dx, y + dy); if (t && !seen[j] && (t.g === 'road' || t.g === 'bridge')) { seen[j] = 1; q.push(j); } }
  }
  return false;
}

/** Most food the stores can hold: eight months' eating, and more with granaries. */
export function storeCap(s: GameState, eaten: number) {
  const granaries = s.map.buildings.filter((b) => b.type === 'granary' && !b.ruin).length;
  return Math.max(300, eaten * 8) + granaries * GRANARY_HOLDS;
}

/** Orcs: how many captives the pens can hold. */
export function captiveCap(s: GameState) {
  return s.people * 0.25 + s.map.buildings.filter((b) => b.type === 'inn' && !b.ruin).length * 20;
}

/** What a home needs to grow to a level, and whether it has it. */
export function homeNeeds(s: GameState, b: { x: number; y: number }, lvl: 2 | 3) {
  const m = s.map, i = b.y * m.size + b.x;
  const has = (...t: Parameters<typeof coverage>[1][]) => coverage(m, ...t)[i] === 1;
  const need: [string, boolean][] = [['well', has('well')], ['market', has('market')]];
  if (lvl === 3) need.push(['chapel', has('chapel', 'shrine')], ['inn', has('inn')], ['school', has('school')], ['town', tierRank(tierOf(s.people)) >= 2]);
  return need;
}

/**
 * Homes grow and slip back. Each month up to two homes with the services in reach grow a level,
 * when the town is full and content and the treasury can pay; a home that has lost them slips back one.
 */
function growHomes(s: GameState, bs: GameMap['buildings']) {
  const m = s.map, n = m.size, out = { cost: 0, grew: 0, slipped: 0, levels: [0, 0, 0] as [number, number, number] };
  const houses = bs.filter((b) => b.type === 'cottage');
  if (!houses.length) return out;
  const cov = (...t: Parameters<typeof coverage>[1][]) => coverage(m, ...t);
  const well = cov('well'), market = cov('market'), faith = cov('chapel', 'shrine'), inn = cov('inn'), school = cov('school');
  const town = tierRank(tierOf(s.people)) >= 2;
  const ok2 = (i: number) => well[i] === 1 && market[i] === 1;
  const ok3 = (i: number) => ok2(i) && town && faith[i] === 1 && inn[i] === 1 && school[i] === 1;
  const beds = bs.reduce((k, b) => k + bedsOf(b), 0);
  const full = s.people >= beds * 0.9 && s.mood >= 50;
  for (const b of houses) {
    const i = b.y * n + b.x, l = b.lvl ?? 1;
    if (l === 3 && !ok3(i)) { b.lvl = 2; out.slipped++; }
    else if (l === 2 && !ok2(i)) { delete b.lvl; out.slipped++; }
    else if (full && out.grew < UPGRADES_A_MONTH && l < 3 && (l === 1 ? ok2(i) : ok3(i))) {
      const next = (l + 1) as 2 | 3, price = UPGRADE_COST[next];
      if (s.gold - out.cost >= price) { b.lvl = next; out.cost += price; out.grew++; }
    }
    out.levels[(b.lvl ?? 1) - 1]++;
  }
  return out;
}

/** Holding a feast on the green: needs a green, once a year, one gold a head. Returns why not, or null when held. */
export function feastBlock(s: GameState): string | null {
  if (!s.map.buildings.some((b) => b.type === 'green' && !b.ruin)) return 'Build a green first';
  if (s.feasted !== undefined && s.month - s.feasted < FEAST.every) return `The next feast in ${FEAST.every - (s.month - s.feasted)} months`;
  if (s.gold < feastCost(s)) return `A feast costs ${feastCost(s)} gold`;
  return null;
}
export const feastCost = (s: GameState) => Math.max(20, Math.round(s.people * FEAST.perHead));
export function holdFeast(s: GameState) {
  if (feastBlock(s)) return false;
  s.gold -= feastCost(s); s.feasted = s.month; s.feast = s.month + FEAST.months;
  return true;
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
  // An inn on the road brings word of the town: bands ask twice as often.
  const inn = raceOf(s) !== 'orcs' && s.map.buildings.some((b) => b.type === 'inn' && !b.ruin);
  if (s.month - (s.asked ?? 24) < (inn ? 15 : 30)) return;
  if (draw(s.map.seed, s.month, 14) > (inn ? 0.5 : 0.25)) return;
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
