import type { GameState } from './state';

/**
 * Aether, drawn by shrines and ley groves, pays for rites. A rite holds for one season (three months),
 * and only one can hold at a time.
 */
export type RiteKind = 'harvest' | 'fire' | 'winter' | 'omens';

export const RITES: Record<RiteKind, { name: string; cost: number; does: string }> = {
  harvest: { name: 'Bless the harvest', cost: 30, does: 'Fields, gardens and halls grow a fifth more for a season.' },
  fire: { name: 'Ward against fire', cost: 20, does: 'No fire takes hold for a season.' },
  winter: { name: 'Soften the winter', cost: 25, does: 'No hard winter can come this season, and the cold bites half as hard.' },
  omens: { name: 'Read the omens', cost: 15, does: 'For a season, every threat is seen a month sooner.' },
};

/** Months a rite holds. */
export const RITE_MONTHS = 3;
/** Aether a month from each shrine, and from each ley grove; the most the realm can hold. */
export const AETHER = { shrine: 3, leygrove: 6, cap: 120 };

/** True while this rite holds. */
export const riteOn = (s: GameState, k: RiteKind) => !!s.rite && s.rite.kind === k && s.rite.until > s.month;

/** Why a rite can't be held now, or '' when it can. */
export function riteBlock(s: GameState, k: RiteKind): string {
  if (!s.map.buildings.some((b) => !b.ruin && (b.type === 'shrine' || b.type === 'leygrove'))) return 'Needs a shrine';
  if (s.rite && s.rite.until > s.month) return `${RITES[s.rite.kind].name} holds until ${['spring', 'summer', 'autumn', 'winter'][Math.floor((s.rite.until % 12) / 3)]}`;
  if ((s.aether ?? 0) < RITES[k].cost) return `Needs ${RITES[k].cost} aether`;
  return '';
}

/** Holds a rite: spends the aether. Returns why not, or '' when it is done. */
export function holdRite(s: GameState, k: RiteKind): string {
  const why = riteBlock(s, k);
  if (why) return why;
  s.aether = (s.aether ?? 0) - RITES[k].cost;
  s.rite = { kind: k, until: s.month + RITE_MONTHS };
  return '';
}
