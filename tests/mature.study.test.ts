// @ts-nocheck
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { stepMonth } from '../src/game/sim';
import { newGame } from '../src/game/state';
import { stepThreats } from '../src/game/threats';
import { play } from './bot';
it.skipIf(!process.env.MATURE)('mature cities', () => {
  for (const race of ['humans', 'elves', 'dwarves', 'orcs']) {
    const s = newGame(11, race); const undo = [];
    for (let i = 0; i < Number(process.env.MONTHS ?? 300); i++) { if (i % 2 === 0) play(s, undo); stepMonth(s); stepThreats(s); }
    writeFileSync(`${process.env.MATURE}/${race}.json`, JSON.stringify(s));
  }
}, 600000);
