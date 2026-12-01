import { Building } from './map';
import { inReach } from './reach';
import { GameState, season, SEASONS, year } from './state';
import { def } from './catalog';
import { INFO } from './peoples';
import { Race, raceOf } from './races';

/**
 * Life stories for the people of each building. The sim counts people in aggregate; these
 * put names and faces to them. Each building's household is fixed by where it stands, and
 * what they say follows how the town is really doing.
 */

interface Folk { she: string[]; he: string[]; kids: string[]; families: string[]; trades: string[]; farm: string; age: [number, number]; born: string }
const FOLK: Record<Race, Folk> = {
  humans: {
    she: ['Edda', 'Maud', 'Hild', 'Linnet', 'Nell', 'Sela', 'Wynne', 'Agnes', 'Isolde', 'Bertha', 'Rosa', 'Elsbeth', 'Marigold', 'Tilde', 'Ada', 'Gwen'],
    he: ['Aldric', 'Osric', 'Piers', 'Tam', 'Garth', 'Ivo', 'Jory', 'Cade', 'Bram', 'Hugh', 'Wat', 'Rowan', 'Elric', 'Dunstan', 'Merrin', 'Hob'],
    kids: ['Wyn', 'Pip', 'Kit', 'Bess', 'Robin', 'Tib', 'Moll', 'Jack', 'Fenn', 'Lark', 'Dob', 'Elsie', 'Cob', 'Wren', 'Tansy', 'Hal'],
    families: ['Ashby', 'Brook', 'Cooper', 'Dale', 'Fenn', 'Hollis', 'Marsh', 'Reed', 'Thatcher', 'Wells', 'Yarrow', 'Holt', 'Fairweather', 'Combe', 'Tanner', 'Underhill', 'Barrow', 'Pennick', 'Larkspur', 'Hedge'],
    trades: ['a weaver', 'a carter', 'a cooper', 'a thatcher', 'works the lord’s fields', 'a chandler', 'keeps bees', 'a woodcutter', 'a potter', 'a ferryman', 'a baker', 'a fletcher'],
    farm: 'farm the fields beside the house', age: [24, 22], born: 'A baby was born here this',
  },
  elves: {
    she: ['Aelith', 'Ilvarë', 'Siriel', 'Nimreth', 'Lethiel', 'Eloriel', 'Tirwen', 'Calenna', 'Mirethel', 'Faelis', 'Lunwen', 'Ithilde'],
    he: ['Thalion', 'Caladir', 'Eriathal', 'Galathir', 'Aerandir', 'Faelon', 'Lindrel', 'Haldarion', 'Sorondil', 'Elrin', 'Maelir', 'Tharael'],
    kids: ['Nimeth', 'Lirë', 'Ellan', 'Silmë', 'Taurë', 'Faen', 'Ithel', 'Laerel'],
    families: ['Silverbough', 'Moonleaf', 'Starwater', 'Ashenvale', 'Dawnsong', 'Mistglade', 'Willowmere', 'Nightbloom', 'Brightspring', 'Elmshade', 'Larkwind', 'Fernhollow'],
    trades: ['a silversmith', 'a harper', 'a bow-maker', 'a weaver of silk', 'tends the old trees', 'a lore-keeper', 'a healer', 'a star-watcher', 'a carver of white wood', 'a singer at the spring'],
    farm: 'tend the gardens below the boughs', age: [180, 1400], born: 'A child was born here this',
  },
  dwarves: {
    she: ['Brynja', 'Dagny', 'Hilda', 'Ragna', 'Thyra', 'Gudrun', 'Solveig', 'Ingrid', 'Ottilde', 'Berga'],
    he: ['Borin', 'Durgan', 'Thragni', 'Hagal', 'Grimnar', 'Kolli', 'Barik', 'Torvald', 'Ulfar', 'Dolgrim', 'Brokk', 'Halvar', 'Narri', 'Skaldi'],
    kids: ['Brokki', 'Dagr', 'Fenni', 'Hetta', 'Runa', 'Tordi', 'Gimra', 'Ottar'],
    families: ['Ironfist', 'Stonehelm', 'Deepdelver', 'Copperbeard', 'Hammerhand', 'Goldvein', 'Anvilborn', 'Flintbrow', 'Coalbeard', 'Granitebrow', 'Runecarver', 'Oakshield'],
    trades: ['a stone-cutter', 'a jeweller', 'a brewer', 'a miner', 'an axe-smith', 'a tunneller', 'a goatherd', 'a lamp-maker', 'a rune-carver', 'a mason'],
    farm: 'keep the goats and the barley terraces', age: [45, 120], born: 'A child was born to the clan this',
  },
  orcs: {
    she: ['Ghasha', 'Urzog', 'Mog', 'Shazra', 'Yazga', 'Durba', 'Rakha', 'Grisha', 'Bolga', 'Ushna'],
    he: ['Gorzak', 'Uzgash', 'Skarn', 'Krishak', 'Murzog', 'Lugrash', 'Bolk', 'Rukk', 'Snirk', 'Krogg', 'Ufrak', 'Gazmog'],
    kids: ['Snik', 'Grub', 'Muzz', 'Rat', 'Gob', 'Skab', 'Nob', 'Zug'],
    families: ['Skullsplitter', 'Blackfang', 'Ashmaw', 'Gutripper', 'Bonechewer', 'Ironhide', 'Redeye', 'Grimtusk', 'Muckfoot', 'Rotgut', 'Sootback', 'Bloodnail'],
    trades: ['a pit-digger', 'a slaver', 'a hook-maker', 'a bone-boiler', 'a tusk-filer', 'a scavenger', 'a wolf-feeder', 'a drummer', 'a tar-stirrer', 'a whip-hand'],
    farm: 'fatten the pigs in the pens', age: [12, 14], born: 'Another whelp was born here this',
  },
};

const hash = (a: number, b: number, c: number) => {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export interface Story { title: string; people: string; lines: string[] }

export function storyFor(s: GameState, b: Building): Story {
  const seed = s.map.seed, race = raceOf(s), F = FOLK[race], I = INFO[race];
  const pick = <T,>(list: T[], salt: number) => list[Math.floor(hash(seed + salt, b.x, b.y) * list.length)];
  const family = pick(F.families, 1);
  const she = pick(F.she, 2), he = pick(F.he, 3);
  const r = s.report, sn = SEASONS[season(s)].toLowerCase();
  const fed = r ? r.food.fed : 1, mood = s.mood;
  const lines: string[] = [];
  const feasting = (s.feast ?? -1) > s.month;
  const feel = race === 'orcs'
    ? (mood > 85 ? 'They flinch at every shadow of the Black Tower.' : mood >= 50 ? 'They keep their heads down and work.' : mood >= 30 ? 'They mutter about the warchief when the overseers are far off.' : 'They sharpen their blades and eye their neighbours.')
    : mood >= 70 ? (race === 'elves' ? `They say ${I.city} is as fair as the woods of old.` : race === 'dwarves' ? `They say ${I.city} will stand a thousand years.` : `They say ${I.city} is a good place to raise a family.`)
    : mood >= 50 ? 'They are content, mostly.'
    : mood >= 35 ? 'There is grumbling at their table these days.'
    : race === 'elves' ? 'They speak of the white ships, and of sailing West.' : race === 'dwarves' ? 'They speak of other holds, where the stone is kinder.' : 'They talk of packing the cart and leaving.';

  if (b.type === 'cottage' || b.type === 'farm' || b.type === 'treeloft') {
    const full = r ? Math.min(1, s.people / Math.max(1, r.homes)) : 1;
    // Elves have few children; orcs whole litters.
    const many = race === 'elves' ? 1.2 : race === 'orcs' ? 4.5 : race === 'dwarves' ? 2 : 3;
    const nKids = Math.max(0, Math.round((hash(seed + 4, b.x, b.y) * many + 0.4) * full));
    const kids = Array.from({ length: nKids }, (_, i) => pick(F.kids, 10 + i)).filter((k, i, a) => a.indexOf(k) === i);
    // They have aged since the house was built; after a generation their children have it, so no one is ninety with a baby.
    const gen = { humans: 20, elves: 100000, dwarves: 60, orcs: 10 }[race];
    const here = Math.floor(Math.max(0, s.month - (b.at ?? 0)) / 12) % gen;
    const age = (salt: number) => F.age[0] + Math.floor(hash(seed + salt, b.x, b.y) * F.age[1]) + here;
    const trade = b.type === 'farm' ? F.farm : '';
    const people = `${she} (${age(5)}) and ${he} (${age(6)}) ${race === 'orcs' ? 'of the ' + family : family}` + (kids.length ? `, with ${kids.length === 1 ? 'little ' + kids[0] : kids.slice(0, -1).join(', ') + ' and ' + kids[kids.length - 1]}` : '');
    lines.push(trade ? `They ${trade}.` : `${she} is ${pick(F.trades, 7)}; ${he} is ${pick(F.trades, 8)}.`);
    if (r && r.people.births > 0 && hash(seed + 20, b.x + s.month, b.y) < (race === 'elves' ? 0.06 : 0.25)) lines.push(`${F.born} ${sn}: ${pick(F.kids, 30 + year(s))}.`);
    if (fed < 1) lines.push(race === 'orcs' ? 'The whelps fight over scraps.' : 'The children go to bed hungry.');
    else if (season(s) === 3) lines.push(s.stores > s.people * 2 ? 'The larder is full and the fire is warm.' : 'They are counting the sacks in the larder.');
    else if (season(s) === 2) lines.push(race === 'orcs' ? 'The pigs are fat for the winter slaughter.' : 'Everyone is out bringing the harvest in.');
    const market = s.map.buildings.find((o) => o.type === 'market' && inReach('market', o.x, o.y, b.x, b.y));
    const m = def(race, 'market').name.toLowerCase();
    lines.push(market ? `The ${m} is a short walk away.` : `It is a long walk to the ${m}, and ${she} complains of it.`);
    const lv = b.type === 'cottage' ? b.lvl ?? 1 : 1;
    if (lv === 3) lines.push(race === 'orcs' ? 'The biggest den on the street. Others keep clear of it.' : 'One of the finest homes in town, with glass in the windows.');
    else if (lv === 2) lines.push(race === 'orcs' ? 'They have dug the den out wider and roofed it with hides.' : 'They have built on a second floor, and taken in kin.');
    if (b.type === 'treeloft') lines.push('Their rooms wind up through the living boughs; the tree still grows around them.');
    lines.push(feel);
    return { title: I.family(family), people, lines };
  }
  const d = def(race, b.type);
  const staff = r ? r.staffing : 1;
  const keeper = `${hash(seed + 9, b.x, b.y) < 0.5 ? she : he} ${family}`;
  const busy = staff >= 1 ? 'Every bench is staffed.' : staff >= 0.6 ? 'They could use more hands.' : 'Half the work goes undone for want of workers.';
  const BY: Record<Race, Partial<Record<string, string>>> = {
    humans: {
      keep: `The lord keeps court here. Steward ${keeper} counts the tithe every month.`,
      market: `${keeper} runs the stalls. ${r && r.reach.trade < 0.75 ? 'Folk from the far homes rarely come.' : 'Trade is brisk.'}`,
      smithy: `${keeper} works the forge. Better tools mean better harvests.`, mill: `${keeper} grinds the grain of up to four farms.`,
      watch: `Sergeant ${keeper} walks the night watch.`, chapel: `Brother ${he} rings the bell at dawn.`, shrine: `${keeper} tends the stone and reads the ley.`, tower: `Archers keep the wall under ${keeper}.`,
      well: `The women meet here with their buckets. ${she} hears all the news first.`, green: `${feasting ? 'Long tables, ale and fiddles: the feast is on.' : `The children play at knights here, and ${he} umpires the archery on holy days.`}`,
      healer: `Mother ${she} knows every herb in the hedgerow, and sits up with the sick.`, inn: `${keeper} keeps the ale cold and the beds aired. ${r?.gold.travellers ? `Travellers paid ${r.gold.travellers} gold this month.` : 'The road is quiet.'}`,
      school: `Master ${he} teaches letters and sums to the children of ${I.city}.`, granary: `${keeper} counts the sacks. ${s.stores > s.people * 3 ? 'The bins are full.' : 'There is room for more.'}`,
      hunt: `${keeper} knows every deer trail in the wood.`, fishery: `${keeper} mends the nets at dawn and sells the catch by noon.`, orchard: `${keeper} prunes the trees and guards the apples from the boys.`,
      bakery: `${keeper} has the ovens lit before the cock crows.`, timber: `${keeper} saws the beams for half the houses in ${I.city}.`, quarry: `${keeper} cuts stone blocks as square as a die.`,
      post: `${keeper} weighs the caravans' goods and counts the coin.`, barracks: `Captain ${keeper} drills the garrison every morning.`,
      tollbridge: `${keeper} takes a penny from every cart that crosses.`, harbour: `${keeper} counts the barges in at dawn and out at dusk.`,
      guildhall: `Guildmaster ${keeper} sets the prices, and the masters grumble.`, tourney: `${keeper} keeps the lists. Knights ride in from three valleys for the summer tourney.`,
      wonder: `Master mason ${keeper} has worked on the Cathedral since ${he} was an apprentice.`,
    },
    elves: {
      keep: `The Lady of the wood holds court beneath the moon. ${keeper} keeps her counsel.`,
      market: `${keeper} trades silk and silver under the pavilion. ${r && r.reach.trade < 0.75 ? 'Those who dwell far off seldom come.' : 'Songs and bargains mingle.'}`,
      smithy: `${keeper} works fine silver and steel. The smoke grieves the neighbours.`, mill: `${keeper} keeps the spring and blesses the gardens.`,
      watch: `Warden ${keeper} keeps watch from the spire.`, chapel: `${he} sings to the stars at dusk.`, shrine: `${keeper} draws moonlight from the well.`, tower: `${keeper}’s archers never miss.`,
      well: `The water rises clear and cold between the roots. ${she} says it remembers the first spring of the world.`, green: `${feasting ? 'Lanterns in the branches and singing until dawn: the feast is on.' : `${he} plays the harp here at dusk, and the young dance.`}`,
      healer: `${she} has healed wounds no mortal could, with song and leaf.`, inn: `${keeper} welcomes wanderers of every kind. ${r?.gold.travellers ? `Guests left ${r.gold.travellers} gold in thanks this month.` : 'No guests have come this month.'}`,
      school: `${he} keeps the old books, and teaches the young the speech of trees.`, granary: `${keeper} keeps the honeycake and dried fruit under the leaves.`,
      hunt: `${keeper} takes only what the wood can spare.`, fishery: `${keeper} sings to the fish, and the fish come.`, orchard: `${keeper} has tended these silver trees since before the town had a name.`,
      bakery: `${keeper} bakes honeycakes that keep for a month on the road.`, quarry: `${keeper} asks the stone's leave before cutting it.`,
      post: `${keeper} greets the traders of the far shores.`, barracks: `${keeper} leads the Wardens of the wood.`,
      windfall: `${keeper} gathers only what the storms bring down.`, wardens: `${keeper} ranges the woods for weeks and comes back with news before the crows.`,
      leygrove: `${keeper} sits among the old trees and listens to the ley.`, quay: `${keeper} keeps the white ships ready. ${r?.people.leaving ? `${r.people.leaving} sailed West this month, with songs.` : 'No one has sailed this season.'}`,
      wonder: `${keeper} has sung to the Starbloom Tree every dawn for three hundred years.`,
    },
    dwarves: {
      keep: `The lord of the hold sits at the Mountain gate. ${keeper} keeps the ledgers, and the grudges.`,
      market: `${keeper} haggles with the lowland traders for grain. ${r && r.food.bought ? `This month they bought ${r.food.bought} sacks.` : 'The hold needs no grain this month.'}`,
      smithy: `${keeper} has not let the forge go cold in forty years.`, mill: `${keeper} keeps the great wheel turning.`,
      watch: `Captain ${keeper} keeps the axes sharp.`, chapel: `${keeper} reads the names of the ancestors.`, shrine: `${keeper} cuts runes into the stone.`, tower: `Crossbows on the wall under ${keeper}.`,
      mshaft: `${keeper} leads the miners down the shaft.`, mhall: `${keeper} tends the glowcaps in the dark.`,
      well: `Deep pipes bring the snowmelt down from the peaks. ${keeper} checks the seals each spring.`, green: `${feasting ? 'Barrels broached and songs of gold: the feast is on.' : `Axe-throwing and stone-lifting in the yard, with ${he} keeping score.`}`,
      healer: `${keeper} sets bones that a rockfall broke, and stitches what an axe cut.`, inn: `${keeper} brews the darkest ale in the hold. ${r?.mood.some(([l]) => l.startsWith('Brawls')) ? 'There was a brawl again last night.' : 'Song shakes the rafters.'}`,
      school: `${he} teaches the young runes, reckoning, and the long list of grudges.`, granary: `${keeper} keeps the cheese, the barley and the salted goat.`,
      hunt: `${keeper} brings down mountain goats with a crossbow.`, fishery: `${keeper} curses the cold and empties the traps.`, orchard: `${keeper} grows mushrooms as big as a shield.`,
      bakery: `${keeper} bakes rye bread hard enough to break a tooth.`, timber: `${keeper} picks the straightest pines for the mine props.`, quarry: `${keeper} reads the grain of the granite like a book.`,
      post: `${keeper} haggles with the lowland caravans, and always wins.`, barracks: `${keeper} keeps the Hold-guard's axes sharp.`,
      grudge: `${keeper} keeps the Book of Grudges, and adds to it in red ink.`, runeforge: `${keeper} strikes the runes into each blade by lamplight.`,
      vault: `${keeper} holds the only key, and sleeps beside the door.`, wonder: `${keeper} carves the Throne Hall one pillar at a time, as ${he}'s grandfather did.`,
    },
    orcs: {
      keep: `The warchief broods in the Black Tower. ${keeper} carries out his orders, and the bodies.`,
      market: `${keeper} takes a cut of every swap. ${r && r.reach.trade < 0.75 ? 'The far warrens trade among themselves.' : 'Loot changes hands, and knives come out.'}`,
      smithy: `${keeper} hammers out hooks and blades.`, mill: `${keeper} stirs the slag and the bones.`,
      watch: `Overseer ${keeper} keeps the whip busy.`, chapel: `${keeper} feeds the fire to the master’s glory.`, shrine: `${keeper} keeps the altar wet.`, tower: `${keeper}’s archers watch the wastes.`,
      well: `A foul black sump. ${keeper} beats anyone who spits in it.`, green: `${feasting ? 'Roasting pits and drums: the horde gorges itself.' : `${he} sets the captives fighting, and the horde howls for blood.`}`,
      healer: `The shaman ${keeper} burns bones and mutters. Some of the wounded live.`, inn: `${keeper} keeps the pens. ${s.captives ? `${s.captives} captives toil for the horde.` : 'The pens are empty.'}`,
      school: `${keeper} whips the whelps into shape. Only the strong come out.`, granary: `${keeper} guards the gut store with a cleaver.`,
      fishery: `${keeper} spears eels out of the muck.`, orchard: `${keeper} beats anyone who picks the berries.`,
      bakery: `${keeper} stirs the cauldron. Nobody asks what is in it.`, timber: `${keeper} hacks the trees down and burns what's left.`, quarry: `${keeper} drives the captives at the black rock.`,
      post: `${keeper} takes tribute from the lesser tribes.`,
      pikes: `${keeper} keeps the pikes fresh. Nobody argues with ${keeper}.`, kennels: `${keeper} feeds the wargs, and has lost two fingers doing it.`,
      warcamp: `Warleader ${keeper} picks who marches in the spring. ${s.warband ? `${s.warband.n} are away raiding.` : 'The camp sharpens its blades.'}`,
      shadowforge: `${keeper} feeds the black fires. The land around it is dying.`, wonder: `${keeper} drives the slaves up the Spire with a whip.`,
    },
  };
  lines.push(BY[race][b.type] ?? d.does, busy);
  if (b.type !== 'keep') lines.push(feel);
  return { title: d.name, people: d.jobs ? `${d.jobs} workers` : '', lines };
}
