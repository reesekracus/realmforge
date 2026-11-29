import { BUILD } from './catalog';
import { Building } from './map';
import { inReach } from './reach';
import { GameState, season, SEASONS, year } from './state';

/**
 * Life stories for the people of each building. The sim counts people in aggregate; these
 * put names and faces to them. Each building's household is fixed by where it stands, and
 * what they say follows how the town is really doing.
 */

const GIVEN_F = ['Edda', 'Maud', 'Hild', 'Linnet', 'Nell', 'Sela', 'Wynne', 'Agnes', 'Isolde', 'Bertha', 'Rosa', 'Elsbeth', 'Marigold', 'Tilde', 'Ada', 'Gwen'];
const GIVEN_M = ['Aldric', 'Osric', 'Piers', 'Tam', 'Garth', 'Ivo', 'Jory', 'Cade', 'Bram', 'Hugh', 'Wat', 'Rowan', 'Elric', 'Dunstan', 'Merrin', 'Hob'];
const KIDS = ['Wyn', 'Pip', 'Kit', 'Bess', 'Robin', 'Tib', 'Moll', 'Jack', 'Fenn', 'Lark', 'Dob', 'Elsie', 'Cob', 'Wren', 'Tansy', 'Hal'];
const SURNAMES = ['Ashby', 'Brook', 'Cooper', 'Dale', 'Fenn', 'Hollis', 'Marsh', 'Reed', 'Thatcher', 'Wells', 'Yarrow', 'Holt', 'Fairweather', 'Combe', 'Tanner', 'Underhill', 'Barrow', 'Pennick', 'Larkspur', 'Hedge'];
const TRADES = ['a weaver', 'a carter', 'a cooper', 'a thatcher', 'works the lord’s fields', 'a chandler', 'keeps bees', 'a woodcutter', 'a potter', 'a ferryman', 'a baker', 'a fletcher'];

const hash = (a: number, b: number, c: number) => {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export interface Story { title: string; people: string; lines: string[] }

export function storyFor(s: GameState, b: Building): Story {
  const seed = s.map.seed;
  const pick = <T,>(list: T[], salt: number) => list[Math.floor(hash(seed + salt, b.x, b.y) * list.length)];
  const family = pick(SURNAMES, 1);
  const she = pick(GIVEN_F, 2), he = pick(GIVEN_M, 3);
  const r = s.report, sn = SEASONS[season(s)].toLowerCase();
  const fed = r ? r.food.fed : 1, mood = s.mood;
  const lines: string[] = [];
  const feel = mood >= 70 ? 'They say Riverhold is a good place to raise a family.'
    : mood >= 50 ? 'They are content, mostly.'
    : mood >= 35 ? 'There is grumbling at their table these days.'
    : 'They talk of packing the cart and leaving.';

  if (b.type === 'cottage' || b.type === 'farm') {
    const full = r ? Math.min(1, s.people / Math.max(1, r.homes)) : 1;
    const nKids = Math.max(0, Math.round((hash(seed + 4, b.x, b.y) * 3 + 0.4) * full));
    const kids = Array.from({ length: nKids }, (_, i) => pick(KIDS, 10 + i)).filter((k, i, a) => a.indexOf(k) === i);
    const age = (salt: number) => 24 + Math.floor(hash(seed + salt, b.x, b.y) * 22) + Math.floor(s.month / 12);
    const trade = b.type === 'farm' ? 'farm the fields beside the house' : '';
    const people = `${she} (${age(5)}) and ${he} (${age(6)}) ${family}` + (kids.length ? `, with ${kids.length === 1 ? 'little ' + kids[0] : kids.slice(0, -1).join(', ') + ' and ' + kids[kids.length - 1]}` : '');
    lines.push(trade ? `They ${trade}.` : `${she} is ${pick(TRADES, 7)}; ${he} is ${pick(TRADES, 8)}.`);
    // A child born here this year, if the town has been growing.
    if (r && r.people.births > 0 && hash(seed + 20, b.x + s.month, b.y) < 0.25) lines.push(`A baby was born here this ${sn}: ${pick(KIDS, 30 + year(s))}.`);
    if (fed < 1) lines.push('The children go to bed hungry.');
    else if (season(s) === 3) lines.push(s.stores > s.people * 2 ? 'The larder is full and the fire is warm.' : 'They are counting the sacks in the larder.');
    else if (season(s) === 2) lines.push('Everyone is out bringing the harvest in.');
    const market = s.map.buildings.find((o) => o.type === 'market' && inReach('market', o.x, o.y, b.x, b.y));
    lines.push(market ? 'The market is a short walk away.' : `It is a long walk to market, and ${she} complains of it.`);
    lines.push(feel);
    return { title: `The ${family} family`, people, lines };
  }
  const d = BUILD[b.type];
  const staff = r ? r.staffing : 1;
  const keeper = `${hash(seed + 9, b.x, b.y) < 0.5 ? she : he} ${family}`;
  const busy = staff >= 1 ? 'Every bench is staffed.' : staff >= 0.6 ? 'They could use more hands.' : 'Half the work goes undone for want of workers.';
  const byType: Partial<Record<string, string>> = {
    keep: `The lord keeps court here. Steward ${keeper} counts the tithe every month.`,
    market: `${keeper} runs the stalls. ${r && r.reach.trade < 0.75 ? 'Folk from the far homes rarely come.' : 'Trade is brisk.'}`,
    smithy: `${keeper} works the forge. Better tools mean better harvests.`,
    mill: `${keeper} grinds the grain of up to four farms.`,
    watch: `Sergeant ${keeper} walks the night watch.`,
    chapel: `Brother ${he} rings the bell at dawn.`,
    shrine: `${keeper} tends the stone and reads the ley.`,
    tower: `Archers keep the wall under ${keeper}.`,
  };
  lines.push(byType[b.type] ?? d.does, busy);
  if (b.type !== 'keep') lines.push(feel);
  return { title: d.name, people: d.jobs ? `${d.jobs} workers` : '', lines };
}
