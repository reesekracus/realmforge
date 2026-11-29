import { BUILD } from './catalog';
import { GameState, MonthReport, season } from './state';

/**
 * The monthly simulation. A few plain rules that push on each other:
 * homes cap the population, farms feed it, the tithe and markets pay for upkeep,
 * and mood (safety, trade, food, tithe) decides whether families grow or leave.
 * Pure and deterministic: the same state always gives the same next month.
 */

/** How much each season changes the harvest. Winter grows nothing; autumn brings the harvest in. */
export const SEASON_HARVEST = [0.9, 1.1, 1.4, 0];
const FOOD_PER_FARM = 30;
const MARKET_SERVES = 40;
const WATCH_GUARDS = 150;

export function stepMonth(s: GameState): MonthReport {
  const bs = s.map.buildings;
  const count = (t: string) => bs.filter((b) => b.type === t).length;
  const homes = bs.reduce((n, b) => n + (BUILD[b.type].homes ?? 0), 0);
  const jobs = bs.reduce((n, b) => n + (BUILD[b.type].jobs ?? 0), 0);
  // About half of all people are of working age.
  const workers = Math.round(s.people * 0.5);
  const staffing = jobs ? Math.min(1, workers / jobs) : 1;

  // Food.
  const farms = count('farm'), mills = count('mill'), smithies = count('smithy');
  const sn = season(s);
  const millBonus = Math.min(farms, mills * 4) * 0.25;
  const toolBonus = smithies ? 0.1 : 0;
  const grown = Math.round(farms * FOOD_PER_FARM * staffing * SEASON_HARVEST[sn] * (1 + toolBonus) + FOOD_PER_FARM * millBonus * staffing * SEASON_HARVEST[sn]);
  const eaten = s.people;
  const available = s.stores + grown;
  const fed = eaten ? Math.min(1, available / eaten) : 1;
  s.stores = Math.max(0, Math.min(available - eaten, Math.max(300, s.people * 8)));

  // Gold.
  const tithe = Math.round(s.people * s.tithe * 0.035);
  const markets = count('market');
  const fees = Math.round(Math.min(markets * MARKET_SERVES, s.people) * 0.25 * staffing);
  const upkeep = bs.reduce((n, b) => n + (BUILD[b.type].upkeep ?? 0), 0);
  const roadTiles = s.map.tiles.reduce((n, t) => n + (t.g === 'road' ? 1 : 0), 0);
  const roads = Math.round(roadTiles / 25);
  const net = tithe + fees - upkeep - roads;
  s.gold += net;

  // Mood: what people are happy and unhappy about.
  const mood: [string, number][] = [['Life in the realm', 55]];
  const tradeCover = s.people ? Math.min(1, (markets * MARKET_SERVES) / s.people) : 1;
  mood.push([markets ? (tradeCover >= 1 ? 'Markets nearby' : 'Markets are crowded') : 'No market', Math.round(tradeCover * 14) - 4]);
  const watch = count('watch');
  const safe = s.people ? Math.min(1, (watch * WATCH_GUARDS) / s.people) : 1;
  if (s.people > 60 || watch) mood.push([watch ? (safe >= 1 ? 'Safe streets (the Watch)' : 'Too few watchmen') : 'No Watch on the streets', Math.round(safe * 12) - 5]);
  mood.push([`Tithe at ${s.tithe}%`, Math.round((8 - s.tithe) * 2.5)]);
  if (fed < 1) mood.push(['Not enough food', -Math.round((1 - fed) * 40)]);
  else if (s.stores > s.people * 2) mood.push(['Full granary', 5]);
  const chapels = count('chapel'), shrines = count('shrine');
  if (chapels) mood.push(['The chapel', Math.min(2, chapels) * 6]);
  if (shrines) mood.push(['Shrine-stones', Math.min(2, shrines) * 4]);
  const idle = Math.max(0, workers - jobs);
  if (workers > 8 && idle / workers > 0.25) mood.push(['Not enough work', -Math.round((idle / workers) * 16)]);
  if (s.people > homes) mood.push(['Families without homes', -10]);
  if (sn === 3) mood.push(['Winter cold', -3]);
  const target = Math.max(5, Math.min(100, mood.reduce((n, [, v]) => n + v, 0)));
  s.mood = Math.round(s.mood + (target - s.mood) * 0.5);

  // People.
  const room = Math.max(0, homes - s.people);
  const m = s.mood / 100;
  const births = room > 0 ? Math.min(room, Math.round(s.people * 0.018 * (0.5 + m) * fed)) : 0;
  const settlers = room > births && s.mood >= 50 && fed >= 1 ? Math.min(room - births, Math.round(2 + s.people * 0.02 * m)) : 0;
  const deaths = Math.round(s.people * 0.004 + (1 - fed) * s.people * 0.05);
  const leaving = (s.mood < 35 ? Math.round(s.people * 0.03) : 0) + Math.max(0, Math.round((s.people - homes) * 0.3));
  s.people = Math.max(0, s.people + births + settlers - deaths - leaving);

  // Demand meter, 0 to 100: what the city would grow fastest with.
  const freeHomes = homes - s.people;
  const demand = {
    homes: clamp(70 - freeHomes * 6 + (s.mood - 50) * 0.6),
    markets: clamp((s.people / MARKET_SERVES - markets) * 35 + 20),
    workshops: clamp((idle / Math.max(1, workers)) * 160 + (farms > mills * 4 && sn !== 3 ? 25 : 0)),
  };

  s.month += 1;
  const report: MonthReport = {
    homes, workers, jobs, staffing,
    food: { grown, eaten, fed, farms, millBonus, toolBonus, season: sn },
    gold: { tithe, fees, upkeep, roads, net },
    people: { births, settlers, deaths, leaving },
    mood, demand,
  };
  s.report = report;
  return report;
}

const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)));
