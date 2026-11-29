import { describe, expect, it } from 'vitest';
import { stepMonth } from '../src/game/sim';
import { GameState, newGame, UndoStep } from '../src/game/state';
import { RAIDS, ThreatEvent, ThreatLevel, newThreats, stepThreats } from '../src/game/threats';
import { play } from './bot';

/** Plays a realm for some years at a threat level, the way the game does: a month, then threats. */
function run(level: ThreatLevel, years: number, seed = 7) {
  const s: GameState = newGame(seed); s.threats = newThreats(level);
  const undo: UndoStep[] = [], events: (ThreatEvent & { at: number })[] = [];
  for (let i = 0; i < years * 12; i++) {
    if (i % 2 === 0) play(s, undo);
    stepMonth(s);
    for (const e of stepThreats(s)) events.push({ ...e, at: s.month });
  }
  return { s, events };
}

describe('threats', () => {
  const standard = run('standard', 30);
  const harsh = run('harsh', 30, 11);

  it('every threat is warned before it arrives', () => {
    for (const { events } of [standard, harsh]) {
      const strikes = events.filter((e) => e.type === 'strike');
      expect(strikes.length).toBeGreaterThan(3);
      for (const e of strikes) {
        const omen = events.find((o) => o.type === 'omen' && o.threat.id === e.threat.id);
        expect(omen, `${e.threat.kind} #${e.threat.id} had no omen`).toBeTruthy();
        expect(omen!.at).toBeLessThan(e.at);
        expect(e.threat.strike).toBeGreaterThan(e.threat.omen);
      }
    }
  });

  it('arrive gradually: nothing in the first months, and raids only once the town has grown', () => {
    const first = standard.events.find((e) => e.type === 'omen')!;
    expect(first.at).toBeGreaterThan(8);
    const raid = standard.events.find((e) => e.type === 'omen' && RAIDS.includes(e.threat.kind));
    if (raid) expect(raid.at).toBeGreaterThan(12);
  });

  it('shows the danger card once per kind', () => {
    const firsts = harsh.events.filter((e) => e.first).map((e) => e.threat.kind);
    expect(new Set(firsts).size).toBe(firsts.length);
  });

  it('Peaceful turns raids off', () => {
    const { events } = run('peaceful', 30);
    expect(events.some((e) => RAIDS.includes(e.threat.kind))).toBe(false);
    expect(events.length).toBeGreaterThan(0); // fire, flood and winter still come, gently
  });

  it('a Watch house within reach drives off a small band', () => {
    const s = newGame(); s.threats = newThreats('standard');
    // A watch house stands in the starting hamlet; point a band of 6 at the market beside it.
    const mk = s.map.buildings.find((b) => b.type === 'market')!;
    s.month = 30;
    s.threats.list.push({ id: 99, kind: 'bandits', omen: 28, strike: 30, span: 1, x: mk.x, y: mk.y, from: { x: 1, y: mk.y }, size: 6, stage: 'omen' });
    const gold = s.gold;
    stepThreats(s);
    expect(s.threats.list[0].result!.outcome).toBe('driven');
    s.month = 31; stepThreats(s);
    expect(s.gold).toBe(gold);
    expect(s.map.buildings.some((b) => b.ruin)).toBe(false);
  });

  it('with no Watch, a big band burns homes, and the ruins can be rebuilt', async () => {
    const s = newGame(); s.threats = newThreats('standard');
    s.map.buildings = s.map.buildings.filter((b) => b.type !== 'watch');
    const mk = s.map.buildings.find((b) => b.type === 'market')!;
    s.month = 30;
    s.threats.list.push({ id: 99, kind: 'bandits', omen: 28, strike: 30, span: 1, x: mk.x, y: mk.y, from: { x: 1, y: mk.y }, size: 14, stage: 'omen' });
    stepThreats(s); s.month = 31; const ev = stepThreats(s);
    expect(ev.find((e) => e.type === 'over')).toBeTruthy();
    const ruins = s.map.buildings.filter((b) => b.ruin);
    expect(ruins.length).toBeGreaterThan(0);
    const homes = (st: GameState) => stepMonth(JSON.parse(JSON.stringify(st))).homes;
    const before = homes(s);
    const { rebuild, reindex } = await import('../src/game/state');
    reindex(s.map);
    const r = ruins[0];
    expect(rebuild(s, r.x, r.y, [])).toBeTruthy();
    expect(homes(s)).toBeGreaterThan(before);
  });
});
