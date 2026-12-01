// @ts-nocheck: a study run under Node, not part of the game.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { stepMonth } from '../src/game/sim';
import { newGame, UndoStep } from '../src/game/state';
import { newThreats, stepThreats } from '../src/game/threats';
import type { Race } from '../src/game/races';
import { play } from './bot';

/** Not a check: run with PLAY=<out.json> to play 50 years of every race and log everything. */
it.skipIf(!(globalThis as any).process?.env.PLAY)('fifty-year playthroughs', () => {
  const out: Record<string, unknown> = {};
  const levels = ((process.env.LEVELS ?? 'standard').split(','));
  for (const level of levels) for (const race of ['humans', 'elves', 'dwarves', 'orcs'] as Race[]) for (const seed of [7, 11, 23]) {
    const s = newGame(seed, race); s.threats = newThreats(level as any); const undo: UndoStep[] = [];
    const years: any[] = []; const bad: string[] = []; let y: any = null;
    const news = new Set<string>();
    for (let i = 0; i < 600; i++) {
      if (i % 2 === 0) play(s, undo);
      const before = s.log?.length ?? 0;
      const r = stepMonth(s);
      if (!y) y = { y: s.month / 12, births: 0, deaths: 0, settlers: 0, leaving: 0, grownUp: 0, taken: 0, escaped: 0, cold: 0, grown: 0, eaten: 0, hungry: 0, news: [] as string[] };
      for (const e of stepThreats(s)) if (e.type === 'over') { const t = e.threat, q = t.result ?? {}; (y.threats ??= []).push(`${t.kind}:${q.outcome ?? ''} burned${(q.burned ?? []).length} lost${q.lost ?? 0} gold${q.gold ?? 0}`); }
      const p = r.people;
      y.births += p.births; y.deaths += p.deaths; y.settlers += p.settlers; y.leaving += p.leaving; y.grownUp += p.grownUp;
      y.taken += p.taken ?? 0; y.escaped += p.escaped ?? 0; y.cold += p.cold ?? 0;
      y.grown += r.food.grown; y.eaten += r.food.eaten; if (r.food.fed < 1) y.hungry++;
      for (const n of (s.log ?? []).slice(before)) if (n.kind === 'danger') y.news.push(n.text.slice(0, 70));
      // Invariants every month.
      const nums = { gold: s.gold, people: s.people, kids: s.kids, elders: s.elders, stores: s.stores, mood: s.mood, captives: s.captives ?? 0 };
      for (const [k, v] of Object.entries(nums)) if (!Number.isFinite(v) || v < 0) bad.push(`m${s.month} ${k}=${v}`);
      if (s.kids + s.elders > s.people) bad.push(`m${s.month} kids+elders ${s.kids + s.elders} > people ${s.people}`);
      if (s.mood > 100) bad.push(`m${s.month} mood ${s.mood}`);
      if (race === 'elves' && s.elders > 0) bad.push(`m${s.month} elves have elders ${s.elders}`);
      if (race !== 'orcs' && (s.captives ?? 0) > 0) bad.push(`m${s.month} captives in ${race}`);
      if (Math.abs(p.kids + p.adults + p.elders - s.people) > 0) bad.push(`m${s.month} split ${p.kids}+${p.adults}+${p.elders}!=${s.people}`);
      if (r.food.fed > 1.0001 || r.food.fed < 0) bad.push(`m${s.month} fed ${r.food.fed}`);
      if (i % 12 === 11) {
        const b = s.map.buildings.filter((b) => !b.ruin), ruins = s.map.buildings.length - b.length;
        const cap = null;
        Object.assign(y, { people: s.people, kids: s.kids, elders: s.elders, adults: p.adults, captives: s.captives, kin: s.kin, families: p.families, mood: Math.round(s.mood), gold: s.gold, tithe: s.tithe, stores: Math.round(s.stores), jobs: r.jobs, workers: r.workers, staffing: +r.staffing.toFixed(2), homes: r.homes, cap, levels: r.levels, ruins, buildings: b.length, reach: r.reach, moodRows: r.mood, costs: r.gold.upkeep + (r.gold.wages ?? 0) + r.gold.roads, net: r.gold.net, aether: s.aether ?? 0, rite: s.rite?.kind, wonder: [...s.map.buildings, ...(s.deep?.buildings ?? [])].find((o) => o.type === 'wonder')?.stage ?? 0, own: b.filter((o) => ['tollbridge', 'harbour', 'guildhall', 'tourney', 'treeloft', 'windfall', 'wardens', 'leygrove', 'quay', 'grudge', 'runeforge', 'pikes', 'kennels', 'warcamp', 'shadowforge'].includes(o.type)).map((o) => o.type).join(',') });
        y.grown = Math.round(y.grown); y.eaten = Math.round(y.eaten);
        years.push(y); y = null;
      }
    }
    out[`${level}-${race}-${seed}`] = { years, bad: bad.slice(0, 40), badCount: bad.length };
  }
  writeFileSync(process.env.PLAY!, JSON.stringify(out));
}, 1_800_000);
