/**
 * How each race lives, grows and dies. The shapes come from the fantasy literature:
 * Men are short-lived and fertile; Elves do not age, have few children and in the end
 * sail West; Dwarves live long, breed slowly (few of them are women) and never forget a
 * wrong; Orcs multiply fast, live hard, are ruled by Fear and take captives.
 * The ratios follow the lore; the time scale is compressed so each race reaches Town in
 * about 40 to 60 minutes of play. The monthly sim and the Council's forecast both read
 * this one table, so predictions stay exact for every race.
 */

export type Race = 'humans' | 'elves' | 'dwarves' | 'orcs';
export const RACES: Race[] = ['humans', 'elves', 'dwarves', 'orcs'];

export interface RaceRules {
  name: string;
  /** Months a child takes to come of age. */
  childhood: number;
  /** Share of adults who grow old each month (0: they never do). */
  ageing: number;
  /** Monthly death rate of elders, and how much winter multiplies it. */
  elderDeath: number; elderWinter: number;
  /** Monthly death rates of children and adults from accident, sickness or violence. */
  kidDeath: number; adultDeath: number;
  /** Extra monthly death rate when there is no food at all. */
  hunger: number;
  /** Share of adults who have a child each month, at mood 50 and fully fed. */
  births: number;
  /** Food each person eats a month (a farm grows about 30). */
  food: number;
  /** Settlers each month: base + rate × people × mood, when mood is at least minMood (hamlet: the line while still a Hamlet). Null: none come. */
  settlers: { base: number; rate: number; minMood: number; hamlet?: number; needs?: 'forest' | 'treasury' } | null;
  /** Leaving: `rate` a month while mood is below `below`; `always` a month whatever the mood. */
  leave: { below: number; rate: number; always: number };
  /** Share of the gap to the target mood closed each month. */
  moodSpeed: number;
  /** Fighters per Watch house and per wall tower; muster: adults per extra fighter (0: none). */
  watch: number; tower: number; muster: number;
  /** Winter's bite on mood. */
  winterMood: number;
  /** Who you start with in the older hamlet start. */
  start: { people: number; kids: number; elders: number };
  /** The founding party of a new realm: eight who all live in the fortress (people counts kids and elders). */
  founders: { people: number; kids: number; elders: number };
  /** Humans, elves and dwarves have mood; orcs have Fear in its place. */
  spirit: 'mood' | 'fear';
  /**
   * The economy and the dangers, tuned race by race (each race is balanced as its own game).
   * fee: gold a shopper pays a month · innPer: townsfolk per gold of inn custom · tithe: mood per point
   * of tithe below and above 8% · debt: unpaid wages hurt mood and staffing · raid: share of the treasury
   * bandits and raiders carry off when they break through, the mood lost for a year after a raid gets in,
   * and the mood lost with no Watch in a Town · garrison: fighters per barracks · raiders: people per extra
   * raider · gold: gold a new realm starts with.
   */
  econ: { fee: number; innPer: number; tithe: [number, number]; debt: boolean; raid: { bandits: number; raiders: number; grief: number; noWatch: number }; garrison: number; raiders: number; gold: number };
}

/** The economy before the race-by-race balance pass; races not yet balanced keep it. */
const ECON0: RaceRules['econ'] = { fee: 0.2, innPer: 15, tithe: [2.5, 2.5], debt: false, raid: { bandits: 0, raiders: 0, grief: 0, noWatch: 5 }, garrison: 12, raiders: 110, gold: 1500 };

export const RULES: Record<Race, RaceRules> = {
  humans: {
    name: 'Humans', childhood: 96, ageing: 1 / 240, elderDeath: 0.02, elderWinter: 1.75, kidDeath: 0.0015, adultDeath: 0.001, hunger: 0.05,
    births: 0.012, food: 1, settlers: { base: 2, rate: 0.012, minMood: 50 }, leave: { below: 35, rate: 0.03, always: 0 },
    moodSpeed: 0.5, watch: 3, tower: 6, muster: 0, winterMood: -3, start: { people: 40, kids: 12, elders: 4 }, founders: { people: 8, kids: 2, elders: 1 }, spirit: 'mood',
    // Balance pass (2026-12): side income trimmed, a heavy tithe resented, debt and raids hurt, a quicker hamlet.
    econ: { fee: 0.12, innPer: 25, tithe: [2.5, 4], debt: true, raid: { bandits: 0.12, raiders: 0.25, grief: 8, noWatch: 10 }, garrison: 8, raiders: 75, gold: 1000 },
  },
  // Tolkien: Elves do not age or sicken, marry young and have few children, and grow weary of the world.
  elves: {
    name: 'Elves', childhood: 192, ageing: 0, elderDeath: 0, elderWinter: 1, kidDeath: 0.0002, adultDeath: 0.0004, hunger: 0.02,
    births: 0.003, food: 0.7, settlers: { base: 2, rate: 0.01, minMood: 55, hamlet: 50 }, leave: { below: 45, rate: 0.01, always: 0.0005 },
    moodSpeed: 0.25, watch: 4, tower: 9, muster: 0, winterMood: -1, start: { people: 30, kids: 6, elders: 0 }, founders: { people: 8, kids: 1, elders: 0 }, spirit: 'mood',
    econ: { fee: 0.12, innPer: 25, tithe: [1.5, 3], debt: true, raid: { bandits: 0.12, raiders: 0.25, grief: 8, noWatch: 10 }, garrison: 8, raiders: 75, gold: 1000 },
  },
  // Appendix A: Dwarves live about 250 years, fewer than a third are women, and they multiply slowly.
  dwarves: {
    name: 'Dwarves', childhood: 144, ageing: 1 / 480, elderDeath: 0.01, elderWinter: 1.25, kidDeath: 0.001, adultDeath: 0.0008, hunger: 0.04,
    births: 0.006, food: 1.2, settlers: { base: 2, rate: 0.008, minMood: 50, needs: 'treasury' }, leave: { below: 30, rate: 0.02, always: 0 },
    moodSpeed: 0.3, watch: 5, tower: 6, muster: 0, winterMood: -1, start: { people: 36, kids: 8, elders: 6 }, founders: { people: 8, kids: 1, elders: 1 }, spirit: 'mood',
    // Balance pass (2026-12): dwarves resent a heavy tithe most, and a hold with no bastion feels naked.
    econ: { fee: 0.12, innPer: 25, tithe: [1.5, 5], debt: true, raid: { bandits: 0.12, raiders: 0.25, grief: 8, noWatch: 15 }, garrison: 12, raiders: 75, gold: 1500 },
  },
  // Orcs are born, not made; they multiply fast, die young and fight among themselves.
  orcs: {
    name: 'Orcs', childhood: 48, ageing: 1 / 120, elderDeath: 0.05, elderWinter: 1.5, kidDeath: 0.004, adultDeath: 0.006, hunger: 0.08,
    births: 0.045, food: 1.4, settlers: null, leave: { below: 0, rate: 0, always: 0 },
    moodSpeed: 0.7, watch: 3, tower: 6, muster: 40, winterMood: -2, start: { people: 56, kids: 18, elders: 4 }, founders: { people: 8, kids: 3, elders: 0 }, spirit: 'fear', econ: ECON0,
  },
};

/** Fear below which orcs turn on each other, and below which they revolt. */
export const INFIGHTING = 30, REVOLT = 15;
/** Fear above which orcs flee into the wastes and captives revolt. */
export const TERROR = 85;
/** A dwarf treasury is "full" from this much gold; settlers come to a rich hold. */
export const FULL_TREASURY = 500;

export const raceOf = (s: { race?: Race }): Race => s.race ?? 'humans';
export const rules = (s: { race?: Race }) => RULES[raceOf(s)];
