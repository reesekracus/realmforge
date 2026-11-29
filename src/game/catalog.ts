import { BuildingType } from './map';

export type Category = 'village' | 'roads' | 'homes' | 'markets' | 'workshops' | 'defense' | 'aether';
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
}

/** What the human player can build. Other races rename and reshape these later. */
export const BUILD: Record<BuildingType | 'road', BuildDef> = {
  road: { name: 'Road', cost: 5, cat: 'roads', desc: 'Joins up by itself', does: 'Connects buildings. Every building needs a road beside it.' },
  cottage: { name: 'Cottage', cost: 40, cat: 'homes', desc: 'Houses one family', homes: 6, does: 'Home for a family of up to 6.' },
  farm: { name: 'Farmstead', cost: 60, cat: 'homes', desc: 'A family and its fields', homes: 4, jobs: 4, does: 'Houses 4 and grows food for about 30 a month. Ploughs up to 3 open tiles around it; more fields and richer soil grow more.' },
  market: { name: 'Market stall', cost: 75, cat: 'markets', desc: 'Trade and fees', jobs: 3, does: 'Serves 40 people living within 7 tiles. Earns fees and lifts mood.' },
  smithy: { name: 'Smithy', cost: 120, cat: 'workshops', desc: 'Tools and iron', jobs: 3, upkeep: 2, does: 'Makes tools: every farm grows 10% more.' },
  mill: { name: 'Water mill', cost: 150, cat: 'workshops', desc: 'Grinds grain; needs a riverbank', jobs: 3, upkeep: 3, bank: true, does: 'Grinds grain for up to 4 farms: each grows 25% more.' },
  watch: { name: 'Watch house', cost: 90, cat: 'defense', desc: 'The Watch keeps order', tier: 'Village', jobs: 3, upkeep: 6, does: 'Keeps up to 150 people safe within 9 tiles. Lifts mood.' },
  keep: { name: 'Lord’s hall', cost: 0, cat: 'village', desc: 'The seat of the lord', homes: 8, jobs: 4, does: 'Your seat. Houses the lord’s household and collects the tithe.' },
  chapel: { name: 'Chapel', cost: 200, cat: 'village', desc: 'Faith and calm', tier: 'Town', jobs: 2, upkeep: 4, does: 'Lifts the mood of homes within 11 tiles.' },
  tower: { name: 'Wall tower', cost: 160, cat: 'defense', desc: 'Archers guard the walls', tier: 'City', jobs: 4, upkeep: 8, does: 'Defends the walls. Arrives with threats.' },
  shrine: { name: 'Shrine-stone', cost: 180, cat: 'aether', desc: 'Draws aether from the ley', tier: 'Town', upkeep: 3, does: 'Draws aether from the ley and calms homes within 7 tiles.' },
};

export const BUILDABLE = (Object.keys(BUILD) as (BuildingType | 'road')[]).filter((k) => k !== 'keep');

export const CATEGORIES: [Category, string, string][] = [
  ['village', 'star', 'Village'], ['roads', 'road', 'Roads'], ['homes', 'home', 'Homes'], ['markets', 'market', 'Markets'],
  ['workshops', 'hammer', 'Workshops'], ['defense', 'shield', 'Defense'], ['aether', 'aether', 'Aether'],
];

export const TIERS: [Tier, number][] = [['Hamlet', 0], ['Village', 100], ['Town', 500], ['City', 1500], ['Free City', 5000]];
export function tierOf(people: number): Tier { let t: Tier = 'Hamlet'; for (const [n, min] of TIERS) if (people >= min) t = n; return t; }
export function nextTier(people: number): [Tier, number] | null { for (const [n, min] of TIERS) if (people < min) return [n, min]; return null; }
export const tierRank = (t: Tier) => TIERS.findIndex(([n]) => n === t);

/** Gold to clear a forest tile before building on it. */
export const CLEAR_COST = 10;
