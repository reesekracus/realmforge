import { BuildingType } from './map';
import { NAMES, NOT_BUILT } from './peoples';
import type { Race } from './races';

export type Category = 'village' | 'roads' | 'homes' | 'food' | 'markets' | 'workshops' | 'defense' | 'aether' | 'deep';
export type Tier = 'Hamlet' | 'Village' | 'Town' | 'City' | 'Free City';

export interface BuildDef {
  name: string;
  cost: number;
  cat: Category;
  desc: string;
  /** Settlement tier that unlocks it, if not available from the start. */
  tier?: Tier;
  /** People it houses. */
  homes?: number;
  /** Workers it needs to run at full strength. */
  jobs?: number;
  /** Gold it costs each month. */
  upkeep?: number;
  /** Must stand on a riverbank. */
  bank?: boolean;
  /** Helps in the simulation, shown on the info sheet. */
  does: string;
  /** Built in the dwarves' Deep, not on the surface. */
  deep?: boolean;
  /** Found in the rock; cannot be built or pulled down. */
  found?: boolean;
  /** Not chosen from the menu: made by another tool (a gate is a wall laid across a road). */
  auto?: boolean;
  /** Laid by dragging, like roads, with no road needed beside it. */
  drawn?: boolean;
  /** Only this race builds it. */
  only?: Race;
  /** A Wonder: one per city, raised in three stages. */
  wonder?: boolean;
}

/** Gold for each stage of a Wonder: the first is paid on placing it. */
export const WONDER_COST = [2000, 5000, 12000] as const;

/** Gold a month from a fully worked mine shaft on each kind of seam. */
export const MINE = { ore: 22, gems: 45 } as const;
/** Gold in a seam before it runs dry: about 11 years of a gold seam, 11 of a gem seam. */
export const SEAM_GOLD = { ore: 3000, gems: 6000 } as const;
/** Gold a seam still holds. Seams beyond the Sealed Door hold twice as much. */
export const seamLeft = (b: { type: string; left?: number; rich?: 1 }) => b.left ?? (SEAM_GOLD[b.type as 'ore' | 'gems'] ?? 0) * (b.rich ? 2 : 1);
/** The Deep after the Sealed Door is opened: the chance each month that something comes up from below, halved by each barracks. */
export const HORROR = { chance: 0.06, mood: -8, months: 12, lost: [2, 5] } as const;
/** Glowcaps from a fully worked mushroom hall each month. */
export const MUSHROOMS = 26;
/** Food a dwarven Trade hall buys from lowland traders each month, and the gold it costs. */
export const TRADE_FOOD = 30, TRADE_PRICE = 1;

/** What the human player can build. Other races rename and reshape these later. */
export const BUILD: Record<BuildingType | 'road', BuildDef> = {
  road: { name: 'Road', cost: 5, cat: 'roads', desc: 'Joins up by itself', does: 'Connects buildings. Every building needs a road beside it. Drag it across the river and it becomes a bridge.' },
  cottage: { name: 'Cottage', cost: 40, cat: 'homes', desc: 'Houses one family', homes: 6, does: 'Home for a family of up to 6.' },
  farm: { name: 'Farmstead', cost: 60, cat: 'food', desc: 'A family and its fields', homes: 4, jobs: 4, does: 'Houses 4 and grows food for about 30 a month. Ploughs up to 3 open tiles around it; more fields and richer soil grow more.' },
  market: { name: 'Market stall', cost: 75, cat: 'markets', desc: 'Trade and fees', jobs: 3, does: 'Serves 40 people living within 7 tiles. Earns fees and lifts mood.' },
  smithy: { name: 'Smithy', cost: 120, cat: 'workshops', desc: 'Tools and iron', jobs: 3, upkeep: 2, does: 'Makes tools: every farm grows 10% more.' },
  mill: { name: 'Water mill', cost: 150, cat: 'workshops', desc: 'Grinds grain; needs a riverbank', jobs: 3, upkeep: 3, bank: true, does: 'Grinds grain for up to 4 farms: each grows 25% more.' },
  watch: { name: 'Watch house', cost: 90, cat: 'defense', desc: 'The Watch keeps order', tier: 'Village', jobs: 3, upkeep: 6, does: 'Keeps up to 150 people safe within 9 tiles. Lifts mood.' },
  keep: { name: 'Lord’s hall', cost: 0, cat: 'village', desc: 'The seat of the lord', homes: 8, jobs: 4, does: 'Your seat. Houses the lord’s household and collects the tithe.' },
  chapel: { name: 'Chapel', cost: 200, cat: 'village', desc: 'Faith and calm', tier: 'Town', jobs: 2, upkeep: 4, does: 'Lifts the mood of homes within 11 tiles.' },
  tower: { name: 'Wall tower', cost: 160, cat: 'defense', desc: 'Archers guard the walls', tier: 'City', jobs: 4, upkeep: 8, does: 'Defends the walls. Arrives with threats.' },
  well: { name: 'Well', cost: 20, cat: 'village', desc: 'Water, and buckets for fires', does: 'Homes within 5 tiles are far less likely to catch fire, and a fire that starts there does not spread. Homes need one to grow to level 2.' },
  green: { name: 'Village green', cost: 30, cat: 'village', desc: 'Games, dances and feasts', upkeep: 1, does: 'Lifts the mood of homes within 6 tiles. Once a year the town can hold a feast here.' },
  healer: { name: 'Healer’s house', cost: 110, cat: 'village', desc: 'Herbs and a steady hand', tier: 'Village', jobs: 2, upkeep: 3, does: 'One in five deaths fewer among homes within 9 tiles, and half the cold deaths of a hard winter.' },
  inn: { name: 'Inn', cost: 130, cat: 'markets', desc: 'Ale, beds and travellers', tier: 'Village', jobs: 3, upkeep: 2, does: 'Travellers pay for beds and ale, and newcomers ask to settle twice as often. Homes need one in reach to grow to level 3.' },
  school: { name: 'School', cost: 180, cat: 'village', desc: 'Letters and numbers', tier: 'Town', jobs: 2, upkeep: 4, does: 'Smithies and mills within 9 tiles work 10% better. Homes need one in reach to grow to level 3.' },
  granary: { name: 'Granary', cost: 120, cat: 'food', desc: 'Grain against the lean months', tier: 'Village', jobs: 1, upkeep: 2, does: 'Holds 400 more food, and halves what raiders steal or floods spoil from the stores.' },
  hunt: { name: 'Hunting lodge', cost: 50, cat: 'food', desc: 'Game from the woods', jobs: 2, does: 'Hunters bring in up to 18 food a month from forest within 4 tiles, in every season but winter. The more forest, the more game.' },
  fishery: { name: 'Fishery', cost: 70, cat: 'food', desc: 'Nets on the river; needs a bank', tier: 'Village', jobs: 2, upkeep: 1, bank: true, does: 'Catches 24 food a month, half that in winter. Must stand beside water.' },
  orchard: { name: 'Orchard', cost: 80, cat: 'food', desc: 'Fruit trees, slow to bear', tier: 'Village', jobs: 2, does: 'From its third year, bears 40 food a month in summer and autumn. Blossom lifts the mood of homes within 5 tiles.' },
  bakery: { name: 'Bakery', cost: 100, cat: 'workshops', desc: 'Bread; best beside a mill', tier: 'Village', jobs: 2, upkeep: 2, does: 'Beside a mill (within 2 tiles), the mill’s farms feed 15% more. Fresh bread lifts the mood of homes within 7 tiles.' },
  timber: { name: 'Timber yard', cost: 60, cat: 'workshops', desc: 'Cut timber, cheaper building', jobs: 2, upkeep: 1, does: 'Anything built within 8 tiles costs 15% less.' },
  quarry: { name: 'Quarry', cost: 140, cat: 'workshops', desc: 'Stone; needs stony high ground', tier: 'Town', jobs: 3, upkeep: 3, does: 'Homes within 8 tiles are built in stone and never catch fire. Walls cost a quarter less. Must stand on poor, stony ground.' },
  post: { name: 'Trading post', cost: 220, cat: 'markets', desc: 'Caravans from far realms', tier: 'Town', jobs: 2, upkeep: 4, does: 'On a road that runs to the edge of the map, caravans come to trade: 2 gold a month for each market, up to 10 markets for each post.' },
  barracks: { name: 'Barracks', cost: 300, cat: 'defense', desc: 'A standing garrison', tier: 'City', jobs: 6, upkeep: 12, does: 'A garrison of 12 meets every raid, anywhere in the town.' },
  wall: { name: 'Walls and gate', cost: 3, cat: 'defense', desc: 'Drag to raise a wall', tier: 'Town', drawn: true, does: 'Drag to raise a wall, like a road; where it crosses a road it becomes a gate. Raiders must break through, so defenders count half again as many behind it. Every 20 tiles cost 1 gold a month.' },
  gate: { name: 'Gate', cost: 3, cat: 'defense', desc: 'A gate in the wall', auto: true, does: 'A gate where the wall crosses a road. Townsfolk pass; raiders must break it.' },
  tollbridge: { name: 'Toll bridge', cost: 120, cat: 'markets', desc: 'Tolls from every crossing', tier: 'Village', jobs: 1, upkeep: 1, only: 'humans', does: 'Stands beside a bridge. Tolls pay 1 gold a month for every 50 people, for up to three toll bridges.' },
  harbour: { name: 'River harbour', cost: 260, cat: 'markets', desc: 'Boats from down the river', tier: 'Town', jobs: 3, upkeep: 3, bank: true, only: 'humans', does: 'Boats bring 3 gold a month for each market, up to 10 markets for each harbour, and bands of newcomers ask to settle more often. Must stand on the riverbank.' },
  guildhall: { name: 'Guildhall', cost: 320, cat: 'workshops', desc: 'Masters and their guilds', tier: 'Town', jobs: 3, upkeep: 4, only: 'humans', does: 'Smithies and mills within 10 tiles help the farms 15% more, and top-level homes within 10 tiles pay 10% more tithe.' },
  tourney: { name: 'Tourney field', cost: 240, cat: 'village', desc: 'Jousts, banners and crowds', tier: 'Town', jobs: 2, upkeep: 3, only: 'humans', does: 'Lifts the mood of homes within 10 tiles, and the Watch fights 25% harder. Each summer’s tourney draws settlers to a happy town.' },
  treeloft: { name: 'Tree-loft', cost: 50, cat: 'homes', desc: 'A home in a living tree', homes: 5, only: 'elves', does: 'A home built into a standing tree, so no tree is felled. Houses 5. Must stand in the forest, beside a road.' },
  windfall: { name: 'Windfall yard', cost: 60, cat: 'workshops', desc: 'Fallen wood, never felled', jobs: 2, upkeep: 1, only: 'elves', does: 'Anything built within 8 tiles costs 10% less. It takes only fallen wood, and each season the forest grows back over two open tiles nearby. Must stand in a clearing.' },
  wardens: { name: 'Pathwarden lodge', cost: 110, cat: 'defense', desc: 'Wardens who range the woods', tier: 'Village', jobs: 3, upkeep: 3, only: 'elves', does: 'Wardens range the woods: every omen comes a month earlier, and 8 wardens join the fight against loggers and wolves within 12 tiles.' },
  leygrove: { name: 'Ley grove', cost: 160, cat: 'aether', desc: 'Old stones on a ley line', tier: 'Town', jobs: 2, upkeep: 2, only: 'elves', does: 'Draws twice a moonwell’s aether, and calms homes within 7 tiles. Needs 8 forest tiles within 3.' },
  quay: { name: 'Westward Quay', cost: 300, cat: 'village', desc: 'White ships for the West', tier: 'Town', jobs: 2, upkeep: 3, bank: true, only: 'elves', does: 'Half as many elves sail West, and those who sail leave aether behind as a parting gift. While the aether is full, their songs come back over the sea and lift the mood. Must stand by the water.' },
  grudge: { name: 'Grudge hall', cost: 120, cat: 'village', desc: 'Every wrong, carved in stone', tier: 'Village', jobs: 2, upkeep: 2, only: 'dwarves', does: 'Grudges fade twice as fast, and every raid beaten off lifts the hold’s mood for a year: a grudge settled.' },
  runeforge: { name: 'Rune-forge', cost: 280, cat: 'workshops', desc: 'Runes struck into steel', tier: 'Town', jobs: 3, upkeep: 4, only: 'dwarves', does: 'The Hold-guard, bastions and the garrison fight 25% harder, and forge tools help the farms 20%, not 10%. Must stand within 2 tiles of a Great forge.' },
  vault: { name: 'Hoard vault', cost: 250, cat: 'deep', deep: true, desc: 'The hold’s gold, under rune and stone', tier: 'Town', jobs: 2, upkeep: 2, only: 'dwarves', does: 'Raiders who break in carry off only half the gold they would, and the hoard cheers the hold more: up to 6 mood from the treasury, not 4.' },
  pikes: { name: 'Skull pikes', cost: 15, cat: 'defense', desc: 'Cheap and grim', only: 'orcs', does: 'Raises Fear in huts within 5 tiles. The quick fix when the horde starts to brawl.' },
  kennels: { name: 'Warg kennels', cost: 60, cat: 'food', desc: 'Wargs hunt the wastes', jobs: 2, upkeep: 1, only: 'orcs', does: 'Wargs hunt the wastes for 20 food a month in every season, with no forest needed, and 4 wargs fight in every raid.' },
  warcamp: { name: 'War camp', cost: 260, cat: 'defense', desc: 'Warbands and a garrison', tier: 'Town', jobs: 6, upkeep: 10, only: 'orcs', does: 'A garrison of 12 meets every raid. Each spring a warband marches out and comes back with loot and captives, and sometimes it loses a few.' },
  shadowforge: { name: 'Shadow-forge', cost: 300, cat: 'workshops', desc: 'Dark iron, poisoned land', tier: 'Town', jobs: 4, only: 'orcs', does: 'Makes 40 gold a month and doubles the help of war forges within 8 tiles. But it blights the land within 4 tiles, and the blight creeps a tile a year: blighted fields grow nothing and trees wither.' },
  wonder: { name: 'The Great Cathedral', cost: WONDER_COST[0], cat: 'village', desc: 'A Wonder, raised in three stages', tier: 'City', jobs: 8, upkeep: 10, wonder: true, does: 'Each stage lifts the mood of the whole city. Finished, its bells give a month more warning of every threat, and people live longer: a tenth fewer deaths.' },
  shrine: { name: 'Shrine-stone', cost: 180, cat: 'aether', desc: 'Draws aether from the ley', tier: 'Town', upkeep: 3, does: 'Draws aether from the ley and calms homes within 7 tiles.' },
  mshaft: { name: 'Mine shaft', cost: 110, cat: 'deep', deep: true, desc: 'Mines a seam beside it', jobs: 4, upkeep: 2, does: `Mines the gold or gem seam beside it: ${MINE.ore} gold a month from gold, ${MINE.gems} from gems, when fully worked, until the seam runs dry.` },
  mhall: { name: 'Mushroom hall', cost: 90, cat: 'deep', deep: true, desc: 'Glowcaps feed the hold', jobs: 3, upkeep: 1, does: `Grows ${MUSHROOMS} glowcaps a month in every season, winter too.` },
  ore: { name: 'Gold seam', cost: 0, cat: 'deep', deep: true, found: true, desc: '', does: 'A seam of gold in the rock. Sink a mine shaft beside it. It holds about 3,000 gold before it runs dry.' },
  gems: { name: 'Gem seam', cost: 0, cat: 'deep', deep: true, found: true, desc: '', does: 'Rubies and moonstones in the rock. A mine shaft beside it earns twice what gold does, and the seam holds twice as much.' },
  sdoor: { name: 'The Sealed Door', cost: 0, cat: 'deep', deep: true, found: true, desc: '', does: 'Carved with runes older than the hold: “Let what sleeps below stay sleeping.”' },
};

/** Buildings a race may raise from the founding, before the rank that opens them for others. */
const FROM_START: Partial<Record<Race, BuildingType[]>> = { humans: ['watch'] };

/** A building as a race knows it: its own name and telling, and any rule of its own. */
export function def(race: Race | undefined, type: BuildingType | 'road', deep = false): BuildDef {
  if (type === 'road' && deep) return { ...BUILD.road, name: 'Tunnel', cost: 8, desc: 'Dig through the rock', does: 'Digs a gallery. Every hall and shaft needs a tunnel beside it, and each tunnel lights the rock within 2 tiles.' };
  const n = race ? NAMES[race][type] : undefined;
  const d = n ? { ...BUILD[type], ...n } : BUILD[type];
  // Some races may build a thing from the founding on: Men raise a Watch before their first fire.
  return race && FROM_START[race]?.includes(type as BuildingType) ? { ...d, tier: undefined } : d;
}

export const BUILDABLE = (Object.keys(BUILD) as (BuildingType | 'road')[]).filter((k) => k !== 'keep' && !BUILD[k].found && !BUILD[k].auto);

/** True if this race can build this type: its own buildings, and the shared ones it has not replaced. */
export const builds = (race: Race, t: BuildingType | 'road') => t === 'road' || ((!BUILD[t].only || BUILD[t].only === race) && !NOT_BUILT[race].includes(t as BuildingType));

export const CATEGORIES: [Category, string, string][] = [
  ['village', 'star', 'Village'], ['roads', 'road', 'Roads'], ['homes', 'home', 'Homes'], ['food', 'food', 'Food'], ['markets', 'market', 'Markets'],
  ['workshops', 'hammer', 'Workshops'], ['defense', 'shield', 'Defense'], ['aether', 'aether', 'Aether'],
];

export const TIERS: [Tier, number][] = [['Hamlet', 0], ['Village', 100], ['Town', 500], ['City', 1500], ['Free City', 5000]];
export function tierOf(people: number): Tier { let t: Tier = 'Hamlet'; for (const [n, min] of TIERS) if (people >= min) t = n; return t; }
export function nextTier(people: number): [Tier, number] | null { for (const [n, min] of TIERS) if (people < min) return [n, min]; return null; }
export const tierRank = (t: Tier) => TIERS.findIndex(([n]) => n === t);

/** People a home holds at each level: a cottage grows from 6 to 9 to 12. */
export const HOUSE_BEDS = [6, 9, 12] as const;
/** What growing a home to each level costs, paid from the treasury when the services are there. */
export const UPGRADE_COST = { 2: 30, 3: 80 } as const;
/** Each level pays a little more tithe per head: richer homes, richer families. */
export const LEVEL_TITHE = [1, 1.2, 1.4] as const;

/** People a building houses, counting a home's level. */
export function bedsOf(b: { type: BuildingType; lvl?: 2 | 3 }) {
  return b.type === 'cottage' ? HOUSE_BEDS[(b.lvl ?? 1) - 1] : BUILD[b.type].homes ?? 0;
}

/** Gold to clear a forest tile before building on it. */
export const CLEAR_COST = 10;
