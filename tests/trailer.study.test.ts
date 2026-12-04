// @ts-nocheck
import { it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { stepMonth, } from '../src/game/sim';
import { newGame } from '../src/game/state';
import { stepThreats } from '../src/game/threats';
import { play } from './bot';
it.skipIf(!process.env.TRAILER)('trailer snapshots', () => {
  const out = process.env.TRAILER;
  for (const race of ['humans', 'elves', 'dwarves', 'orcs']) {
    mkdirSync(`${out}/${race}`, { recursive: true });
    const s = newGame(Number(process.env.SEED ?? 11), race, 'founding'); const undo = [];
    const log = [];
    for (let i = 0; i <= Number(process.env.MONTHS ?? 300); i++) {
      if (i % 2 === 0) { play(s, undo); undo.length = 0; }
      if (i % 3 === 0) writeFileSync(`${out}/${race}/m${String(i).padStart(3, '0')}.json`, JSON.stringify(s));
      stepMonth(s); stepThreats(s);
      if (i % 24 === 0) log.push(`${race} m${i} people=${s.people} b=${s.map.buildings.length} gold=${s.gold|0}`);
    }
    console.log(log.join('\n'));
  }
}, 900000);
