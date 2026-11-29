import { BuildingType } from './map';

export type Category = 'village' | 'roads' | 'homes' | 'markets' | 'workshops' | 'defense' | 'aether';

export interface BuildDef {
  name: string;
  cost: number;
  cat: Category;
  desc: string;
  /** Settlement tier that unlocks it, if not available from the start. */
  tier?: 'Town' | 'City';
}

/** What the human player can build. Other races rename and reshape these later. */
export const BUILD: Partial<Record<BuildingType | 'road', BuildDef>> = {
  road: { name: 'Road', cost: 5, cat: 'roads', desc: 'Joins up by itself' },
  cottage: { name: 'Cottage', cost: 40, cat: 'homes', desc: 'Houses one family' },
  farm: { name: 'Farmstead', cost: 60, cat: 'homes', desc: 'A family and its fields' },
  market: { name: 'Market stall', cost: 75, cat: 'markets', desc: 'Trade and fees' },
  smithy: { name: 'Smithy', cost: 120, cat: 'workshops', desc: 'Tools and iron' },
  mill: { name: 'Water mill', cost: 150, cat: 'workshops', desc: 'Grinds grain; needs a riverbank' },
  watch: { name: 'Watch house', cost: 90, cat: 'defense', desc: 'The Watch keeps order' },
  chapel: { name: 'Chapel', cost: 200, cat: 'village', desc: 'Faith and calm', tier: 'Town' },
  tower: { name: 'Wall tower', cost: 160, cat: 'defense', desc: 'Archers guard the walls', tier: 'City' },
  shrine: { name: 'Shrine-stone', cost: 180, cat: 'aether', desc: 'Draws aether from the ley', tier: 'Town' },
};

export const CATEGORIES: [Category, string, string][] = [
  ['village', 'star', 'Village'], ['roads', 'road', 'Roads'], ['homes', 'home', 'Homes'], ['markets', 'market', 'Markets'],
  ['workshops', 'hammer', 'Workshops'], ['defense', 'shield', 'Defense'], ['aether', 'aether', 'Aether'],
];
