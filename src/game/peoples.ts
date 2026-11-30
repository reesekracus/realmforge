import type { BuildingType } from './map';
import type { Race } from './races';
import type { ThreatKind } from './threats';

/**
 * How each race looks and speaks: its realm, its city, the founding legend, what its buildings
 * are called and how its crier talks. The rules live in races.ts; this is the voice.
 */

export interface RaceInfo {
  tag: string;
  /** The realm's name on the race screen. */
  realm: string;
  /** The first city's name. */
  city: string;
  cta: string;
  theme: string;
  terrain: string;
  legend: string;
  pros: [string, string, string];
  con: string;
  /** Accent, deep background, glow and button ink for the race's screens. */
  acc: string; deep: string; glow: string; ink: string;
  /** Who keeps order, as the crier says it: "the Watch". */
  guard: string; guards: string;
  /** What a home's household is called: "The Ashby family". */
  family: (name: string) => string;
  /** The loading line while the map is painted. */
  painting: string;
}

export const INFO: Record<Race, RaceInfo> = {
  humans: {
    tag: 'Humans', realm: 'The Kingdom', city: 'Riverhold', cta: 'Found the Kingdom', theme: 'Ambition, trade, faith', terrain: 'River valley and farmland',
    legend: 'When the old kingdom fell to fire, a young lord led the last of his people down the river until the water ran clear. Where his boat touched shore, he planted his banner and swore no one would ever drive them out again.',
    pros: ['Fastest growth', 'Best trade and tithe', 'Settlers flock to a happy town'], con: 'Average at everything',
    acc: '#2F5D9E', deep: '#1B365F', glow: '#EBCB7C', ink: '#FFFDF7',
    guard: 'the Watch', guards: 'watchmen', family: (n) => `The ${n} family`, painting: 'Painting the valley…',
  },
  elves: {
    tag: 'Elves', realm: 'The Grove-Realm', city: 'Silverglade', cta: 'Plant the Grove-Realm', theme: 'Ancient, patient, one with the forest', terrain: 'Old-growth forest and a sacred spring',
    legend: 'In the first age a single seed fell from the stars into the deep wood. The elves have guarded it ever since, and every grove they plant is a promise that the seed will one day grow into the World-Tree.',
    pros: ['Never grow old', 'Homes among the trees lift every heart', 'Wardens worth two of any watchman'], con: 'Very slow births, and some sail West',
    acc: '#3E8C83', deep: '#173B3A', glow: '#CFE6E8', ink: '#F2FAF9',
    guard: 'the Wardens', guards: 'wardens', family: (n) => `The house of ${n}`, painting: 'Waking the old wood…',
  },
  dwarves: {
    tag: 'Dwarves', realm: 'The Hold', city: 'Stonedeep', cta: 'Delve the Hold', theme: 'Craft, stone, ancestry, grudges', terrain: 'Mountain foothills, deep halls below',
    legend: 'The first dwarf-lord struck the mountain with his hammer and heard it answer. “Dig,” it said, “and I will give you everything.” His children have been digging ever since. They have never asked what the mountain wants in return.',
    pros: ['Best forges and defence', 'Dig the Deep for gold and gems', 'Long-lived and steady'], con: 'Little farmland: must trade for food',
    acc: '#B8662B', deep: '#1F2227', glow: '#F2A250', ink: '#1A1310',
    guard: 'the Hold-guard', guards: 'hold-guards', family: (n) => `The clan of ${n}`, painting: 'Hewing the hold…',
  },
  orcs: {
    tag: 'Orcs', realm: 'The Dread Horde', city: 'Ashgrip', cta: 'Raise the Horde', theme: 'Darkness, fear, endless crude industry', terrain: 'Ash wastes under a smoky sky',
    legend: 'Long ago our forefathers knelt in the dark beneath the burning mountain, and the master twisted them into something stronger. Their sons and daughters were born in shadow, and so were we. Build the black tower higher. Bury the green world in ash. And never, ever fail the master.',
    pros: ['Fastest births', 'Captives work the pits', 'Plunder from every won fight'], con: 'Ruled by Fear, not happiness',
    acc: '#9E2A1E', deep: '#0E0C0B', glow: '#C7C24A', ink: '#F4E6D6',
    guard: 'the Overseers', guards: 'overseers', family: (n) => `${n}’s brood`, painting: 'Stoking the ash wastes…',
  },
};

type Named = { name: string; desc?: string; does?: string; bank?: boolean };

/** Each race's own buildings. What they do is the same idea; the names and the telling are theirs. */
export const NAMES: Record<Race, Partial<Record<BuildingType | 'road', Named>>> = {
  humans: {},
  elves: {
    cottage: { name: 'Leaf-house', desc: 'A home in the boughs', does: 'Home for a household of up to 6, high among the leaves.' },
    farm: { name: 'Garden house', desc: 'A household and its gardens', does: 'Houses 4 and tends gardens that feed about 30 a month. Up to 3 open tiles around it become gardens.' },
    market: { name: 'Silk pavilion', desc: 'Trade under silk', does: 'Serves 40 people living within 7 tiles. Earns fees and lifts the mood.' },
    smithy: { name: 'Craft hall', desc: 'Fine tools and silverwork', does: 'Makes fine tools: every garden grows 10% more. Its forge-smoke troubles the homes close by.' },
    mill: { name: 'Spring shrine', desc: 'Blesses the gardens; beside water', does: 'Blesses the gardens of up to 4 households with spring water: each grows 25% more. Must stand beside water.' },
    watch: { name: 'Watch spire', desc: 'The Wardens keep the wood', does: 'Keeps up to 150 people safe within 9 tiles. Lifts the mood.' },
    keep: { name: 'Moon palace', desc: 'The seat of the Lady', does: 'The seat of the Lady of the wood. Houses her household and gathers the tithe.' },
    chapel: { name: 'Moon temple', desc: 'Starlight and song', does: 'Lifts the mood of homes within 11 tiles.' },
    tower: { name: 'Guard spire', desc: 'Archers on the high spires', does: 'Elven archers guard the borders. Count double against raids.' },
    shrine: { name: 'Moonwell', desc: 'Draws aether from the ley', does: 'Draws aether from the ley and calms homes within 7 tiles.' },
    well: { name: 'Spring', desc: 'Clear water from the rock', does: 'Leaf-houses within 5 tiles are far less likely to catch fire, and a fire that starts there does not spread. Homes need one to grow to level 2.' },
    green: { name: 'Glade of song', desc: 'Starlight, songs and feasts', does: 'Lifts the mood of homes within 6 tiles. Once a year the wood can hold a feast here.' },
    healer: { name: 'Healing bower', desc: 'Herb-lore older than kingdoms', does: 'One in five deaths fewer among homes within 9 tiles, and half the cold deaths of a hard winter.' },
    inn: { name: 'Guest-house', desc: 'Wine, beds and travellers', does: 'Travellers pay for beds and wine, and newcomers ask to settle twice as often. Homes need one in reach to grow to level 3.' },
    school: { name: 'Hall of lore', desc: 'Old songs and older books', does: 'Craft halls and spring shrines within 9 tiles work 10% better. Homes need one in reach to grow to level 3.' },
    granary: { name: 'Leaf-store', desc: 'Stores wrapped in leaves', does: 'Holds 400 more food, and halves what raiders steal or floods spoil from the stores.' },
  },
  dwarves: {
    cottage: { name: 'Stone house', desc: 'Houses one clan family', does: 'Home for a family of up to 6, cut into the rock.' },
    farm: { name: 'Goat barn', desc: 'Goats and terraced plots', does: 'Houses 4 and raises goats and barley for about 30 a month on good ground; the foothills are poor. Up to 3 open tiles around it become plots.' },
    market: { name: 'Trade hall', desc: 'Trade, and food from the lowlands', does: 'Serves 40 people within 7 tiles and earns fees. Each hall buys up to 30 food a month from lowland traders, at 1 gold each.' },
    smithy: { name: 'Great forge', desc: 'Dwarves love the forge', does: 'Makes tools: every plot grows 10% more. Dwarves are happier with forges burning.' },
    mill: { name: 'Iron mill', desc: 'A water wheel; on the stream', does: 'Grinds for up to 4 goat barns: each yields 25% more. Must stand on the stream bank.' },
    watch: { name: 'Bastion', desc: 'The Hold-guard', does: 'Keeps up to 150 people safe within 9 tiles. Five axes to a bastion.' },
    keep: { name: 'Mountain gate', desc: 'The gate of the hold', does: 'The gate of the hold, and the stair to the Deep. Houses the lord’s household and gathers the tithe.' },
    chapel: { name: 'Ancestor hall', desc: 'The dead are remembered', does: 'Lifts the mood of homes within 11 tiles.' },
    tower: { name: 'Wall bastion', desc: 'Crossbows on the walls', does: 'Defends the walls. Count double against raids.' },
    shrine: { name: 'Rune stone', desc: 'Forge-fire and runes', does: 'Draws aether from the forge-fire and calms homes within 7 tiles.' },
    well: { name: 'Cistern', desc: 'Snowmelt in carved stone', does: 'Stone houses within 5 tiles are far less likely to catch fire, and a fire that starts there does not spread. Homes need one to grow to level 2.' },
    green: { name: 'Ale yard', desc: 'Tables, songs and feasts', does: 'Lifts the mood of homes within 6 tiles. Once a year the hold can hold a feast here.' },
    healer: { name: 'Bonesetter', desc: 'Splints, poultices and grim jokes', does: 'One in five deaths fewer among homes within 9 tiles, and half the cold deaths of a hard winter.' },
    inn: { name: 'Brewhall', desc: 'Dwarven ale, famous far and wide', does: 'Dwarves are much happier within 9 tiles, travellers pay for ale and beds, and newcomers ask to settle twice as often. More than one brewhall for every 150 dwarves starts brawls. Homes need one in reach to grow to level 3.' },
    school: { name: 'Rune school', desc: 'Runes, reckoning and craft', does: 'Great forges and iron mills within 9 tiles work 10% better. Homes need one in reach to grow to level 3.' },
    granary: { name: 'Larder-hold', desc: 'Cool stone vaults of food', does: 'Holds 400 more food, and halves what raiders steal or floods spoil from the stores.' },
  },
  orcs: {
    cottage: { name: 'Hut', desc: 'Packs in a brood', does: 'Home for a brood of up to 6.' },
    farm: { name: 'Pig pen', desc: 'Pigs and grubby fields', does: 'Houses 4 and fattens pigs for about 30 a month. Up to 3 open tiles around it are trampled into pens.' },
    market: { name: 'Loot den', desc: 'Plunder changes hands', does: 'Serves 40 orcs within 7 tiles. Takes a cut of every swap.' },
    smithy: { name: 'War forge', desc: 'Blades and hooks', does: 'Makes hooks and blades: every pen yields 10% more.' },
    mill: { name: 'Slag pit', desc: 'Boils bones into swill', bank: false, does: 'Boils bones and slag into swill for up to 4 pig pens: each yields 25% more. Needs no river.' },
    watch: { name: 'Spike tower', desc: 'Overseers with whips', does: 'Overseers keep up to 150 orcs in line within 9 tiles. Raises Fear, and sends out raiding parties for captives.' },
    keep: { name: 'Black tower', desc: 'The warchief’s seat', does: 'The warchief’s seat. Its shadow keeps the horde afraid, and the tribute flows in.' },
    chapel: { name: 'Fire idol', desc: 'Offerings to the master', does: 'Lifts the Fear of homes within 11 tiles.' },
    tower: { name: 'War tower', desc: 'Archers and raiders', does: 'Defends the walls, counts double against raids, and sends out raiding parties.' },
    shrine: { name: 'Blood altar', desc: 'Dark aether', does: 'Draws dark aether and keeps homes within 7 tiles cowed.' },
    well: { name: 'Sump', desc: 'Black water in a pit', does: 'Huts within 5 tiles are far less likely to catch fire, and a fire that starts there does not spread. Homes need one to grow to level 2.' },
    green: { name: 'Fighting ring', desc: 'Blood on the sand', does: 'The strong beat the weak for all to see: raises the Fear of homes within 6 tiles. Once a year the warchief can throw a feast here.' },
    healer: { name: 'Shaman hut', desc: 'Bones, smoke and stitches', does: 'One in five deaths fewer among huts within 9 tiles, and half the cold deaths of a hard winter.' },
    inn: { name: 'Captive pits', desc: 'Pens for the taken', does: 'Each pit holds 20 more captives, so raiding parties can take more. Captives fill jobs but never breed. Huts need one in reach to grow to level 3.' },
    school: { name: 'Whelp pit', desc: 'Whelps learn to fight', does: 'War forges and slag pits within 9 tiles work 10% better. Huts need one in reach to grow to level 3.' },
    granary: { name: 'Gut store', desc: 'Salted meat and worse', does: 'Holds 400 more food, and halves what raiders steal or floods spoil from the stores.' },
  },
};

/** A home's name at each level, as each race builds it. */
export const HOUSE_NAMES: Record<Race, [string, string, string]> = {
  humans: ['Cottage', 'Town house', 'Manor'],
  elves: ['Leaf-house', 'Bough-house', 'Bough-hall'],
  dwarves: ['Stone house', 'Clan house', 'Clan hall'],
  orcs: ['Hut', 'Den', 'Brood hall'],
};

/** The threats as each race meets them: the bandits that trouble men are loggers to the elves. */
export const FOES: Record<Race, Partial<Record<ThreatKind, { name: string; what?: string; helps?: string }>>> = {
  humans: {},
  elves: {
    bandits: { name: 'loggers', what: 'Men with axes and carts come for the old trees, and burn what they can’t carry.', helps: 'Watch spires within reach drive them off. More wardens than a third of the band wins the day.' },
    fire: { name: 'fire', what: 'A spark in dry leaves, and fire leaps from bough to bough.', helps: 'A Watch spire within reach puts fires out before they spread. Burned homes can be rebuilt.' },
  },
  dwarves: {
    bandits: { name: 'goblins', what: 'Goblins creep down from the high passes to steal gold and goats. They burn what they can’t carry.', helps: 'Bastions within reach drive them off. More hold-guards than a third of the band wins the day.' },
    fire: { name: 'fire', what: 'Forge sparks catch on timber roofs and fire jumps between close-packed houses.', helps: 'A Bastion within reach puts fires out before they spread. Burned houses can be rebuilt.' },
  },
  orcs: {
    bandits: { name: 'man-hunters', what: 'Men of the free lands ride in to burn the warrens and free the captives.', helps: 'Spike towers within reach drive them off. More overseers than a third of the band wins the day, and the beaten are taken captive.' },
    raiders: { name: 'rival orcs', what: 'A rival warband, far bigger than man-hunters. They come for plunder and for the warchief’s seat.', helps: 'War towers count double. Ring the warrens with Spike towers and War towers.' },
    fire: { name: 'fire', what: 'Pitch and dry bones catch, and fire runs through the huddled huts.', helps: 'A Spike tower within reach beats the fire out before it spreads. Burned huts can be rebuilt.' },
  },
};

/** The plural name of a threat as this race calls it. */
export const foeName = (race: Race, kind: ThreatKind) => FOES[race][kind]?.name ?? kind;

/**
 * Speaks a line of crier or report text in this race's voice: the Watch becomes the Wardens,
 * a Watch house becomes a Watch spire, bandits become loggers, Riverhold becomes Silverglade.
 */
export function voice(race: Race, text: string, city = INFO[race].city): string {
  if (race === 'humans') return text.replace(/Riverhold/g, city);
  const I = INFO[race], N = NAMES[race];
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  let out = text;
  const swap = (from: string, to: string) => {
    out = out.replace(new RegExp(`\\b${from}`, 'g'), to).replace(new RegExp(`\\b${cap(from)}`, 'g'), cap(to));
  };
  for (const [type, human] of [['watch', 'Watch house'], ['tower', 'Wall tower'], ['keep', 'Lord’s hall'], ['chapel', 'chapel'], ['market', 'market stall'], ['smithy', 'smithy'], ['mill', 'mill'], ['farm', 'farmstead'], ['cottage', 'cottage'], ['granary', 'granary'], ['school', 'school']] as const) {
    const n = N[type]?.name;
    if (!n) continue;
    out = out.replace(new RegExp(`\\b${human}(s?)\\b`, 'g'), (_m, pl) => n + (pl ? 's' : ''))
      .replace(new RegExp(`\\b${cap(human)}(s?)\\b`, 'g'), (_m, pl) => n + (pl ? 's' : ''));
  }
  swap('the Watch’s', `${I.guard}’`);
  swap('the Watch', I.guard);
  out = out.replace(/\bThe Watch\b/g, cap(I.guard)).replace(/\bWatch\b(?! spire| house)/g, cap(I.guard.replace(/^the /, '')));
  swap('watchmen', I.guards);
  for (const k of ['bandits', 'raiders'] as const) { const f = FOES[race][k]?.name; if (f) swap(k, f); }
  // The Wardens and the Overseers are many.
  if (I.guard.endsWith('s')) out = out.replace(new RegExp(`(${cap(I.guard.replace(/^the /, ''))}) (is|was|has)\\b`, 'g'), (_m, g, v) => `${g} ${({ is: 'are', was: 'were', has: 'have' } as Record<string, string>)[v]}`);
  return out.replace(/Riverhold/g, city);
}
