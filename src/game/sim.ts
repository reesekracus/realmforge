import { BUILD } from './catalog';
import { coverage, farmYield } from './reach';
import { GameState, MonthReport, season } from './state';
import { hardWinter, newThreats } from './threats';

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
/** Months a child takes to grow up, and the share of adults who grow old each month. */
const CHILDHOOD = 96, AGEING = 1 / 240;

/** Brings an older save up to date. */
export function migrate(s: GameState) {
  if (typeof s.kids !== 'number') s.kids = Math.round(s.people * 0.3);
  if (typeof s.elders !== 'number') s.elders = Math.round(s.people * 0.1);
  s.threats ??= newThreats();
}

export function stepMonth(s: GameState): MonthReport {
  migrate(s);
  const m = s.map, bs = m.buildings.filter((b) => !b.ruin), n = m.size;
  const ruins = m.buildings.length - bs.length;
  const hard = hardWinter(s);
  const count = (t: string) => bs.filter((b) => b.type === t).length;
  const homes = bs.reduce((k, b) => k + (BUILD[b.type].homes ?? 0), 0);
  const jobs = bs.reduce((k, b) => k + (BUILD[b.type].jobs ?? 0), 0);
  const adults = Math.max(0, s.people - s.kids - s.elders);
  const workers = adults;
  const staffing = jobs ? Math.min(1, workers / jobs) : 1;
  const sn = season(s);
  /** Rounds a small flow up or down by a fixed per-month draw, so fractions still add up over time. */
  const roundish = (v: number, salt: number) => Math.floor(v + draw(m.seed, s.month, salt));

  // Food: every farm grows by its fields and soil.
  const farmsList = bs.filter((b) => b.type === 'farm');
  const farms = farmsList.length, mills = count('mill'), smithies = count('smithy');
  const soil = farms ? farmsList.reduce((k, b) => k + farmYield(m, b.x, b.y), 0) / farms : 1;
  const millBonus = Math.min(farms, mills * 4) * 0.25;
  const toolBonus = smithies ? 0.1 : 0;
  const harvest = FOOD_PER_FARM * staffing * SEASON_HARVEST[sn];
  const grown = Math.round(farms * soil * harvest * (1 + toolBonus) + millBonus * soil * harvest);
  const eaten = s.people;
  const available = s.stores + grown;
  const fed = eaten ? Math.min(1, available / eaten) : 1;
  s.stores = Math.max(0, Math.min(available - eaten, Math.max(300, s.people * 8)));

  // Reach: how many beds lie within reach of a market, the Watch, and a place of faith.
  const homesList = bs.filter((b) => BUILD[b.type].homes);
  const bedsIn = (cov: Uint8Array) => (homes ? homesList.reduce((k, b) => k + (cov[b.y * n + b.x] ? BUILD[b.type].homes! : 0), 0) / homes : 0);
  const reach = { trade: bedsIn(coverage(m, 'market')), safety: bedsIn(coverage(m, 'watch')), faith: bedsIn(coverage(m, 'chapel', 'shrine')) };

  // Gold.
  const tithe = Math.round(s.people * s.tithe * 0.035);
  const markets = count('market');
  const shoppers = Math.min(markets * MARKET_SERVES, s.people * reach.trade);
  const fees = Math.round(shoppers * 0.25 * staffing * (sn === 1 ? 1.15 : 1));
  const upkeep = bs.reduce((k, b) => k + (BUILD[b.type].upkeep ?? 0), 0);
  const roadTiles = m.tiles.reduce((k, t) => k + (t.g === 'road' ? 1 : 0), 0);
  const roads = Math.round(roadTiles / 25);
  const firewood = sn === 3 ? Math.ceil(homesList.length / 8) * (hard ? 3 : 1) : 0;
  const net = tithe + fees - upkeep - roads - firewood;
  s.gold += net;

  // Mood: what people are happy and unhappy about.
  const mood: [string, number][] = [['Life in the realm', 55]];
  const tradeCap = s.people ? Math.min(1, (markets * MARKET_SERVES) / s.people) : 1;
  const tradeCover = reach.trade * tradeCap;
  mood.push([!markets ? 'No market' : reach.trade < 0.75 ? 'Homes far from a market' : tradeCap < 1 ? 'Markets are crowded' : 'Markets nearby', Math.round(tradeCover * 14) - 4]);
  const watch = count('watch');
  const safe = s.people ? Math.min(1, (watch * WATCH_GUARDS) / s.people) * reach.safety : 1;
  if (s.people > 60 || watch) mood.push([!watch ? 'No Watch on the streets' : reach.safety < 0.75 ? 'Homes beyond the Watch' : safe >= 1 ? 'Safe streets (the Watch)' : 'Too few watchmen', Math.round(safe * 12) - 5]);
  mood.push([`Tithe at ${s.tithe}%`, Math.round((8 - s.tithe) * 2.5)]);
  if (fed < 1) mood.push(['Not enough food', -Math.round((1 - fed) * 40)]);
  else if (s.stores > s.people * 2) mood.push(['Full granary', 5]);
  const chapels = count('chapel'), shrines = count('shrine');
  if (chapels || shrines) mood.push([chapels ? 'The chapel' : 'Shrine-stones', Math.round(reach.faith * (chapels ? 12 : 8))]);
  const idle = Math.max(0, workers - jobs);
  if (workers > 8 && idle / workers > 0.25) mood.push(['Not enough work', -Math.round((idle / workers) * 16)]);
  if (s.people > homes) mood.push(['Families without homes', -10]);
  if (sn === 3) mood.push(hard ? ['A hard winter', -9] : ['Winter cold', -3]);
  if (ruins) mood.push([`Burned ruins (${ruins})`, -Math.min(8, ruins * 2)]);
  if (sn === 2 && fed >= 1) mood.push(['Harvest festival', 4]);
  const target = Math.max(5, Math.min(100, mood.reduce((k, [, v]) => k + v, 0)));
  s.mood = Math.round(s.mood + (target - s.mood) * 0.5);

  // People: births, settlers, growing up, growing old, deaths and leaving.
  const room = Math.max(0, homes - s.people);
  const mf = s.mood / 100;
  const births = room > 0 ? Math.min(room, roundish(adults * 0.012 * (0.5 + mf) * fed * (sn === 0 ? 1.25 : 1), 1)) : 0;
  const settlers = room > births && s.mood >= 50 && fed >= 1 ? Math.min(room - births, Math.round(1 + s.people * 0.012 * mf)) : 0;
  const newKids = Math.round(settlers * 0.3), newAdults = settlers - newKids;
  const grownUp = Math.min(s.kids, roundish(s.kids / CHILDHOOD, 2));
  const aged = Math.min(adults, roundish(adults * AGEING, 3));
  const hunger = (1 - fed) * 0.05;
  const dK = Math.min(s.kids, roundish(s.kids * (0.0015 + hunger), 4));
  const dA = Math.min(adults, roundish(adults * (0.001 + hunger), 5));
  const dE = Math.min(s.elders, roundish(s.elders * ((sn === 3 ? (hard ? 0.07 : 0.035) : 0.02) + hunger), 6));
  const cold = hard ? Math.min(dE, Math.round(s.elders * 0.035)) : 0;
  const deaths = dK + dA + dE;
  const leaving = Math.min(s.people - deaths, (s.mood < 35 ? Math.round(s.people * 0.03) : 0) + Math.max(0, Math.round((s.people - homes) * 0.3)));
  // Whole families leave: split those leaving across the ages.
  const lK = s.people ? Math.round((leaving * s.kids) / s.people) : 0, lE = s.people ? Math.round((leaving * s.elders) / s.people) : 0;
  s.kids = Math.max(0, s.kids + births + newKids - grownUp - dK - lK);
  s.elders = Math.max(0, s.elders + aged - dE - lE);
  const a2 = Math.max(0, adults + newAdults + grownUp - aged - dA - (leaving - lK - lE));
  s.people = s.kids + s.elders + a2;

  // Demand meter, 0 to 100: what the city would grow fastest with.
  const freeHomes = homes - s.people;
  const demand = {
    homes: clamp(70 - freeHomes * 6 + (s.mood - 50) * 0.6),
    markets: clamp((s.people / MARKET_SERVES - markets) * 35 + 20 + (1 - reach.trade) * 40),
    workshops: clamp((idle / Math.max(1, workers)) * 160 + (farms > mills * 4 && sn !== 3 ? 25 : 0)),
  };

  s.month += 1;
  const report: MonthReport = {
    homes, workers, jobs, staffing,
    food: { grown, eaten, fed, farms, soil, millBonus, toolBonus, season: sn },
    gold: { tithe, fees, upkeep, roads, firewood, net },
    people: { births, settlers, deaths, leaving, grownUp, kids: s.kids, adults: a2, elders: s.elders, families: Math.max(1, Math.round(s.people / 4.5)), cold },
    reach, mood, demand,
  };
  s.report = report;
  return report;
}

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));

/** A fixed draw in [0, 1) for a month and a purpose. */
function draw(seed: number, month: number, salt: number) {
  let h = (seed * 73856093) ^ (month * 19349663) ^ (salt * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
