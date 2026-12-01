// @ts-nocheck: a study run under Node, not part of the game.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { stepMonth } from '../src/game/sim';
import { newGame, UndoStep } from '../src/game/state';
import type { Race } from '../src/game/races';
import { play } from './bot';

/** Not a check: run with STUDY=1 to print 50 years of gold for each race. */
it.skipIf(!(globalThis as { process?: { env: Record<string, string> } }).process?.env.STUDY)('gold over fifty years', () => {
  const out: Record<string, unknown[]> = {};
  for (const race of ['humans', 'elves', 'dwarves', 'orcs'] as Race[]) for (const seed of [7, 11, 23]) {
    const s = newGame(seed, race); const undo: UndoStep[] = [];
    const rows: unknown[] = [];
    let up = 0, upk = 0, inc = 0;
    for (let i = 0; i < 600; i++) {
      if (i % 2 === 0) play(s, undo);
      const r = stepMonth(s);
      up += r.gold.upgrades ?? 0; upk += r.gold.upkeep; inc += r.gold.tithe + r.gold.fees + (r.gold.travellers ?? 0) + (r.gold.mines ?? 0);
      if (i % 60 === 59) rows.push({ y: s.month / 12, people: s.people, gold: s.gold, upkeep: r.gold.upkeep, net: r.gold.net, months: +(s.gold / Math.max(1, r.gold.upkeep + (r.gold.wages ?? 0) + r.gold.roads)).toFixed(1), tI: r.gold.tithe, fee: r.gold.fees, trav: r.gold.travellers ?? 0, wages: r.gold.wages, tithe: s.tithe, mood: s.mood, lv: r.levels });
    }
    out[`${race}-${seed}`] = rows;
    rows.push({ upgrades: up, upkeep: upk, income: inc });
  }
  writeFileSync(process.env.STUDY!, JSON.stringify(out));
}, 600_000);
