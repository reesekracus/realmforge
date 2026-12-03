// @ts-nocheck: a study run under Node, not part of the game.
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { stepMonth } from '../src/game/sim';
import { newGame, UndoStep, wonderStage } from '../src/game/state';
import { newThreats, stepThreats } from '../src/game/threats';
import { tierOf } from '../src/game/catalog';
import { play } from './bot';
import { RULES } from '../src/game/races';
import { TRIBUTE } from '../src/game/sim';
const env0 = (globalThis as any).process?.env ?? {};
// Study tweaks: RULE='{"births":0.07,"econ":{...}}' merges into the race's rules; TRIB='{"cap":12,"over":3}' into the orc tribute.
if (env0.RULE) { const R = RULES[env0.RACE ?? 'humans'], o = JSON.parse(env0.RULE); for (const k in o) R[k] = typeof o[k] === 'object' && !Array.isArray(o[k]) ? { ...R[k], ...o[k] } : o[k]; }
if (env0.TRIB) Object.assign(TRIBUTE, JSON.parse(env0.TRIB));

import { placeBuilding, whyNot } from '../src/game/state';
/** A lazy player: homes and farms only, never a service, Watch or anything else. */
function lazy(s, undo) {
  const c = Math.floor(s.map.size / 2), r = s.report; if (!r) return;
  const spot = (t) => { for (let d = 1; d < 20; d++) for (let y = c - d; y <= c + d; y++) for (let x = c - d; x <= c + d; x++) if (!whyNot(s, t, x, y)) return { x, y }; return null; };
  const b = (t) => { const p = spot(t); if (p) placeBuilding(s, t, p.x, p.y, undo); };
  if (r.food.eaten * 1.1 > r.food.farms * 30 * r.food.soil) b('farm');
  if (r.homes - s.people < 6) { b('cottage'); }
  if (env.LAZY === 'market' && r.demand.markets > 50) b('market');
}
const env = (globalThis as any).process?.env ?? {};
/** Human balance pass: real founding start, many seeds, standard + harsh, existing bot. */
it.skipIf(!env.HUMAN)('human founding playthroughs', () => {
  const out: Record<string, unknown> = {};
  const seeds = (env.SEEDS ?? '7,11,23,31,42').split(',').map(Number);
  const levels = (env.LEVELS ?? 'standard,harsh').split(',');
  const start = env.START ?? 'founding';
  const every = Number(env.EVERY ?? 2);
  for (const level of levels) for (const seed of seeds) {
    const s = newGame(seed, env.RACE ?? 'humans', start); s.threats = newThreats(level); const undo: UndoStep[] = [];
    const tiers: Record<string, number> = {}; const years: any[] = []; const threats: string[] = []; const built: Record<string, number> = {};
    let minGold = Infinity, broke = 0, hungry = 0, riteM = 0, horrors = 0, horrorLost = 0, risings = 0, freed = 0; let inc: any = {}; let y: any = {};
    for (let i = 0; i < 600; i++) {
      const nb = s.map.buildings.length;
      if (i % every === 0) { if (env.LAZY) lazy(s, undo); else play(s, undo); }
      if (env.TITHE) s.tithe = Number(env.TITHE);
      for (const b of s.map.buildings.slice(nb)) built[b.type] = (built[b.type] ?? 0) + 1;
      const r = stepMonth(s);
      for (const e of stepThreats(s)) if (e.type === 'over') { const t = e.threat, q = t.result ?? {}; threats.push(`y${Math.ceil(s.month / 12)} ${t.kind}(${t.size}):${q.outcome} def${q.defenders} burned${(q.burned ?? []).length} gold${q.gold} food${q.food} lost${q.lost}`); }
      const t = tierOf(s.people); if (tiers[t] === undefined) tiers[t] = s.month;
      minGold = Math.min(minGold, s.gold); if (s.gold < 50) broke++; if (r.food.fed < 1) hungry++; if (s.rite && s.rite.until > s.month) riteM++; if (r.people.rising) { risings++; freed += r.people.rising[2]; } if (r.people.horror) { horrors++; horrorLost += r.people.horror[2]; }
      for (const [k, v] of Object.entries(r.gold)) if (typeof v === 'number') y[k] = (y[k] ?? 0) + v;
      if (i % 12 === 11) {
        const costs = r.gold.upkeep + (r.gold.wages ?? 0) + r.gold.roads;
        years.push({ y: s.month / 12, people: s.people, gold: s.gold, months: +(s.gold / Math.max(1, costs)).toFixed(1), tithe: s.tithe, mood: s.mood, stores: s.stores, staffing: +r.staffing.toFixed(2), homes: r.homes, lv: r.levels, b: s.map.buildings.filter((b) => !b.ruin).length, ruins: s.map.buildings.filter((b) => b.ruin).length, aether: s.aether ?? 0, felled: s.felled ?? 0, riteM, horrors, horrorLost, risings, freed, captives: s.captives ?? 0, mined: s.deep ? s.deep.buildings.filter((b) => b.rich).reduce((k, b) => k + (2 * (b.type === 'gems' ? 6000 : 3000) - (b.left ?? 2 * (b.type === 'gems' ? 6000 : 3000))), 0) : 0, wonder: wonderStage(s), deep: s.deep ? Object.fromEntries(Object.entries(s.deep.buildings.reduce((a, b) => { a[b.type] = (a[b.type] ?? 0) + 1; return a; }, {}))) : null, door: s.deep?.opened ?? null, g: y, mood_rows: r.mood });
        y = {};
      }
    }
    out[`${level}-${seed}`] = { tiers, minGold, broke, hungry, built, threats, years };
  }
  writeFileSync(env.HUMAN, JSON.stringify(out));
}, 1_800_000);
