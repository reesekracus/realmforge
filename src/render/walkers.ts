import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Building, GameMap } from '../game/map';
import { inReach } from '../game/reach';
import type { Threat } from '../game/threats';
import { isoX, isoY } from './iso';

/**
 * Townsfolk walking the roads: farmers out to the fields, the smith to the forge, women with
 * baskets to market, children trailing after, the Watch on patrol. Raiders, wolves and the
 * Watch that meets them walk on the same system. Everything moves in tile coordinates and is
 * depth-sorted with the buildings, so people pass behind houses and in front of them.
 */

export type FolkKind = 'farmer' | 'woman' | 'merchant' | 'smith' | 'watch' | 'child';
export const FOLK: FolkKind[] = ['farmer', 'woman', 'merchant', 'smith', 'watch', 'child'];
/** Height of each figure on the map, in world pixels (a cottage is 64 wide). */
const HEIGHT: Record<FolkKind, number> = { farmer: 21, woman: 19, merchant: 20.5, smith: 21, watch: 23.5, child: 13.5 };

export interface FolkArt { folk: Record<FolkKind, Texture>; wolves: Texture[]; band: Texture; /** Raiders, where they are another people than the bandits. */ warband?: Texture; camp: Texture; raidcamp?: Texture; shadow: Texture; /** Race height: dwarves are short, elves tall. */ scale?: number }

interface Walker {
  sp: Sprite; sh: Sprite; kind: FolkKind; h: number;
  home: Building; work: Building | null;
  /** Tile path being walked, as [x, y] tile centres. */
  path: [number, number][]; seg: number; u: number;
  wait: number; lane: number; phase: number; speed: number;
  next: 'work' | 'market' | 'home' | 'patrol';
  x: number; y: number;
}

/** When each part of a raid happens, as a share of the month it strikes in. */
export const RAID = { arrive: 0.4, fight: 0.7 };

interface Unit { sp: Sprite; sh: Sprite; path: [number, number][]; lane: number; fall: number; h: number; phase: number }
interface RaidVis { id: number; attackers: Unit[]; defenders: Unit[]; home: [number, number][][]; camp?: Sprite; arrows: { g: Graphics; age: number }[]; t: Threat }

export class Walkers {
  private list: Walker[] = [];
  private map!: GameMap;
  private roads = new Uint8Array(0);
  private cache = new Map<string, [number, number][] | null>();
  private doors = new Map<Building, [number, number] | null>();
  private raids = new Map<number, RaidVis>();
  private arrowLayer = new Graphics();
  private lite: boolean;
  private winter = false;

  constructor(private objects: Container, private art: FolkArt) {
    this.lite = (navigator.hardwareConcurrency || 8) <= 4;
    this.arrowLayer.zIndex = 1e7;
    objects.addChild(this.arrowLayer);
  }

  /** The town changed (or a month passed): keep the right number of people out and about. */
  setTown(map: GameMap, people: number, season: number) {
    const fresh = map !== this.map;
    this.map = map; this.winter = season === 3;
    const n = map.size;
    this.roads = new Uint8Array(n * n);
    map.tiles.forEach((t, i) => { if (t.g === 'road' || t.g === 'bridge') this.roads[i] = 1; });
    this.cache.clear(); this.doors.clear();
    const standing = map.buildings.filter((b) => !b.ruin && this.door(b));
    const homes = standing.filter((b) => b.type === 'cottage' || b.type === 'farm' || b.type === 'keep');
    // Drop walkers whose home or work is gone.
    this.list = this.list.filter((w) => {
      const ok = !fresh && standing.includes(w.home) && (!w.work || standing.includes(w.work));
      if (!ok) { w.sp.destroy(); w.sh.destroy(); }
      return ok;
    });
    if (!homes.length) return;
    const want = Math.min(this.lite ? 70 : 160, Math.max(10, Math.round(people / 2.6)));
    const works = standing.filter((b) => b.type !== 'cottage');
    const kindFor = (b: Building | null, i: number): FolkKind => {
      if (!b) return i % 3 === 0 ? 'child' : 'woman';
      return ({ farm: 'farmer', mill: 'farmer', smithy: 'smith', market: 'merchant', watch: 'watch', tower: 'watch', keep: 'woman', chapel: 'woman', shrine: 'woman', cottage: 'woman' } as Partial<Record<string, FolkKind>>)[b.type] ?? 'smith';
    };
    for (let i = this.list.length; i < want; i++) {
      const home = homes[(i * 7) % homes.length];
      // Most walkers have work; some are children or at home.
      const r = hash(map.seed, i);
      const work = r < 0.72 && works.length ? works[Math.floor(hash(map.seed, i + 999) * works.length)] : null;
      const kind = kindFor(work, i);
      this.spawn(kind, home, work, i);
    }
    while (this.list.length > want) { const w = this.list.pop()!; w.sp.destroy(); w.sh.destroy(); }
  }

  private spawn(kind: FolkKind, home: Building, work: Building | null, i: number) {
    const tex = this.art.folk[kind];
    const h = HEIGHT[kind] * (this.art.scale ?? 1) * (0.94 + hash(i, 3) * 0.12);
    const sp = new Sprite({ texture: tex, anchor: { x: 0.5, y: 1 }, cullable: true });
    sp.scale.set(h / tex.height);
    const sh = new Sprite({ texture: this.art.shadow, anchor: 0.5, alpha: 0.5, cullable: true });
    sh.width = h * 0.62; sh.height = h * 0.22;
    this.objects.addChild(sh, sp);
    const w: Walker = { sp, sh, kind, h, home, work, path: [], seg: 0, u: 0, wait: hash(i, 7) * 5, lane: (hash(i, 5) - 0.5) * 0.36, phase: hash(i, 9) * 6, speed: 0.75 + hash(i, 11) * 0.35, next: work ? 'work' : 'market', x: home.x, y: home.y };
    sp.visible = sh.visible = false;
    this.list.push(w);
  }

  /** The road tile in front of a building's door. */
  private door(b: Building): [number, number] | null {
    if (this.doors.has(b)) return this.doors.get(b)!;
    const n = this.map.size;
    let d: [number, number] | null = null;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const x = b.x + dx, y = b.y + dy;
      if (x >= 0 && y >= 0 && x < n && y < n && this.roads[y * n + x]) { d = [x, y]; break; }
    }
    this.doors.set(b, d);
    return d;
  }

  /** Shortest way along the roads, door to door. */
  private route(a: [number, number], b: [number, number]): [number, number][] | null {
    const key = `${a}|${b}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const n = this.map.size, start = a[1] * n + a[0], goal = b[1] * n + b[0];
    const prev = new Int32Array(n * n).fill(-1);
    prev[start] = start;
    const q = [start];
    for (let h = 0; h < q.length && prev[goal] < 0; h++) {
      const i = q[h], x = i % n, y = (i / n) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * n + nx;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n || prev[j] >= 0 || !this.roads[j]) continue;
        prev[j] = i; q.push(j);
      }
    }
    let out: [number, number][] | null = null;
    if (prev[goal] >= 0) {
      out = [];
      for (let i = goal; ; i = prev[i]) { out.push([i % n, (i / n) | 0]); if (i === start) break; }
      out.reverse();
    }
    if (this.cache.size > 400) this.cache.clear();
    this.cache.set(key, out);
    return out;
  }

  private trip(from: Building, to: Building): [number, number][] | null {
    const a = this.door(from), b = this.door(to);
    if (!a || !b) return null;
    const r = this.route(a, b);
    return r ? [[from.x, from.y], ...r, [to.x, to.y]] : null;
  }

  /** Picks the next walk once someone has arrived and rested. */
  private plan(w: Walker) {
    const m = this.map, markets = m.buildings.filter((b) => b.type === 'market' && !b.ruin);
    const from = m.buildings.find((b) => b.x === Math.round(w.x) && b.y === Math.round(w.y)) ?? w.home;
    let dest: Building | null = null;
    if (w.next === 'work' && w.work) dest = w.work;
    else if (w.next === 'market' && markets.length) dest = markets.reduce((a, b) => (Math.hypot(b.x - w.home.x, b.y - w.home.y) < Math.hypot(a.x - w.home.x, a.y - w.home.y) ? b : a));
    else if (w.next === 'patrol' && w.work) {
      // A watchman walks to a home within reach and back.
      const near = m.buildings.filter((b) => !b.ruin && b !== w.work && inReach('watch', w.work!.x, w.work!.y, b.x, b.y));
      dest = near.length ? near[Math.floor(Math.random() * near.length)] : w.work;
    } else dest = w.home;
    const path = dest && dest !== from ? this.trip(from, dest) : null;
    // After work: some go to market, then home. Watchmen patrol from the watch house.
    const after = (k: Walker['next']): Walker['next'] => {
      if (w.kind === 'watch' && w.work) return k === 'patrol' ? 'work' : 'patrol';
      if (k === 'work') return Math.random() < 0.35 ? 'market' : 'home';
      if (k === 'market') return 'home';
      return w.work ? 'work' : 'market';
    };
    w.next = after(w.next);
    if (!path) { w.wait = 4 + Math.random() * 6; return; }
    w.path = path; w.seg = 0; w.u = 0;
  }

  /** Raids and their defenders, by the threats the town now faces. */
  setThreats(list: Threat[]) {
    const keep = new Set<number>();
    for (const t of list) {
      if (t.kind !== 'wolves' && t.kind !== 'bandits' && t.kind !== 'raiders') continue;
      if (t.stage === 'done') continue;
      keep.add(t.id);
      let v = this.raids.get(t.id);
      if (!v) { v = { id: t.id, attackers: [], defenders: [], home: [], arrows: [], t }; this.raids.set(t.id, v); }
      v.t = t;
      // The camp stands from the day it is seen until the raid is over.
      if (t.kind !== 'wolves' && t.from && !v.camp) {
        const c = this.campSpot(t.from);
        const big = t.kind === 'raiders' && this.art.raidcamp, tex = big || this.art.camp, w = 46;
        v.camp = new Sprite({ texture: tex, anchor: { x: 0.5, y: 0.8 }, x: isoX(c[0], c[1]), y: isoY(c[0], c[1]), cullable: true });
        v.camp.scale.set(w / tex.width);
        if (t.kind === 'raiders' && !big) v.camp.tint = 0xd8b8b0;
        v.camp.zIndex = (c[0] + c[1]) * 10 + 0.8;
        this.objects.addChild(v.camp);
      }
      if (t.stage === 'strike' && !v.attackers.length) this.muster(v);
    }
    for (const [id, v] of this.raids) if (!keep.has(id)) { this.clearRaid(v); this.raids.delete(id); }
  }

  /** Grass beside the road end where the band makes camp. */
  campSpot(from: { x: number; y: number }): [number, number] {
    const m = this.map;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const x = from.x + dx, y = from.y + dy, t = m.tiles[y * m.size + x];
      if (t && x > 0 && y > 0 && x < m.size - 1 && y < m.size - 1 && (t.g === 'grass' || t.g === 'forest') && t.b < 0) return [x, y];
    }
    return [from.x, from.y];
  }

  private clearRaid(v: RaidVis) {
    for (const u of [...v.attackers, ...v.defenders]) { u.sp.destroy(); u.sh.destroy(); }
    v.camp?.destroy();
    for (const a of v.arrows) a.g.destroy();
    v.attackers = []; v.defenders = []; v.arrows = [];
  }

  private unit(tex: Texture, h: number, path: [number, number][], lane: number, tint = 0xffffff): Unit {
    const sp = new Sprite({ texture: tex, anchor: { x: 0.5, y: 1 }, tint, cullable: true });
    sp.scale.set(h / tex.height);
    const sh = new Sprite({ texture: this.art.shadow, anchor: 0.5, alpha: 0.5, cullable: true });
    sh.width = Math.max(h * 0.62, (tex.width / tex.height) * h * 0.8); sh.height = h * 0.22;
    this.objects.addChild(sh, sp);
    return { sp, sh, path, lane, fall: 1, h, phase: Math.random() * 6 };
  }

  /** The band sets out, and the Watch within reach comes to meet it. */
  private muster(v: RaidVis) {
    const t = v.t, m = this.map, r = t.result;
    const target = m.buildings.find((b) => b.x === t.x && b.y === t.y);
    const from = t.from ?? { x: t.x, y: t.y };
    let path: [number, number][] | null = null;
    if (t.kind === 'wolves') {
      // Wolves come straight across the land from the trees.
      path = [];
      const steps = Math.max(2, Math.ceil(Math.hypot(t.x - from.x, t.y - from.y)));
      for (let i = 0; i <= steps; i++) path.push([from.x + ((t.x - from.x) * i) / steps, from.y + ((t.y - from.y) * i) / steps]);
    } else {
      const d = target && this.door(target);
      path = d ? this.route([from.x, from.y], d) : null;
      if (path) path.push([t.x, t.y]);
      const c = this.campSpot(from); path?.unshift(c);
    }
    if (!path || path.length < 2) path = [[from.x, from.y], [t.x, t.y]];
    const groups = t.kind === 'wolves' ? Math.min(t.size, 6) : Math.min(8, Math.ceil(t.size / 3));
    for (let i = 0; i < groups; i++) {
      const war = t.kind === 'raiders' && this.art.warband;
      const tex = t.kind === 'wolves' ? this.art.wolves[i % this.art.wolves.length] : war || this.art.band;
      const h = t.kind === 'wolves' ? 13 : 30;
      v.attackers.push(this.unit(tex, h, path, (i % 3 - 1) * 0.28 + (Math.random() - 0.5) * 0.1, t.kind === 'raiders' && !war ? 0xc89c92 : 0xffffff));
    }
    // Defenders: three from each Watch house in reach, up to nine.
    if (r && r.defenders) {
      const posts = m.buildings.filter((b) => !b.ruin && (b.type === 'watch' || b.type === 'tower') && inReach('watch', b.x, b.y, t.x, t.y));
      for (const p of posts) {
        const a = this.door(p), b = target ? this.door(target) : null;
        const route = a && b ? this.route(a, b) : null;
        const full: [number, number][] = route ? [[p.x, p.y], ...route] : [[p.x, p.y], [t.x, t.y]];
        for (let k = 0; k < 3 && v.defenders.length < 9; k++) v.defenders.push(this.unit(this.art.folk.watch, HEIGHT.watch, full, (k - 1) * 0.25));
      }
    }
  }

  /**
   * Advances everyone. dt in seconds of real time; pace is the game speed (0 when paused);
   * progress is how far through the month we are, which times the raids.
   */
  update(dt: number, pace: number, progress: number, now: number) {
    const step = dt * pace;
    for (const w of this.list) this.walk(w, step);
    this.arrowLayer.clear();
    for (const v of this.raids.values()) this.raid(v, progress, step, now);
  }

  private walk(w: Walker, step: number) {
    if (!w.path.length) {
      w.wait -= step;
      const out = !this.winter || hash(w.home.x * 7 + w.home.y, w.lane * 100) > 0.45;
      if (w.wait <= 0) { if (out) this.plan(w); else w.wait = 8; }
      w.sp.visible = w.sh.visible = false;
      return;
    }
    const a = w.path[w.seg], b = w.path[w.seg + 1];
    if (!b) { w.x = a[0]; w.y = a[1]; w.path = []; w.wait = 2 + Math.random() * 6; w.sp.visible = w.sh.visible = false; return; }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    w.u += (step * w.speed * (w.kind === 'child' ? 1.15 : 1)) / len;
    while (w.u >= 1 && w.seg < w.path.length - 1) { w.u -= 1; w.seg++; if (w.seg >= w.path.length - 1) break; }
    const u = Math.min(1, w.u);
    // The first and last steps go in and out of the doorway: fade there.
    const atEnds = w.seg === 0 ? u : w.seg >= w.path.length - 2 ? 1 - u : 1;
    this.along(w.sp, w.sh, w.path, w.seg + u, w.lane, w.h, w.phase += step * 9, Math.min(1, atEnds * 2.2));
    const p = w.path[w.seg], q = w.path[Math.min(w.seg + 1, w.path.length - 1)];
    w.x = p[0] + (q[0] - p[0]) * u; w.y = p[1] + (q[1] - p[1]) * u;
  }

  /**
   * Puts a figure `pos` steps along a path, offset sideways into its lane, bobbing as it walks.
   * `back` turns it to face the way it came (running away).
   */
  private along(sp: Sprite, sh: Sprite, path: [number, number][], pos: number, lane: number, h: number, phase: number, alpha: number, still = false, back = false) {
    const n = path.length - 1;
    pos = Math.max(0, Math.min(n, pos));
    const k = Math.min(n - 1, Math.floor(pos)), u = pos - k;
    const a = path[k], b = path[k + 1] ?? a;
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const tx = a[0] + dx * u - (dy / l) * lane, ty = a[1] + dy * u + (dx / l) * lane;
    const wx = isoX(tx, ty), wy = isoY(tx, ty);
    const bob = still ? 0 : Math.abs(Math.sin(phase)) * h * 0.06;
    sp.position.set(wx, wy - bob); sh.position.set(wx + 1, wy);
    // Face the way they walk on screen.
    if (back) { dx = -dx; dy = -dy; }
    const sx = isoX(dx, dy);
    if (Math.abs(sx) > 0.01) sp.scale.x = Math.abs(sp.scale.x) * (sx < 0 ? -1 : 1);
    sp.rotation = still ? 0 : Math.sin(phase) * 0.035;
    sp.zIndex = sh.zIndex = (tx + ty) * 10 + 0.65;
    sh.zIndex -= 0.01;
    sp.alpha = alpha; sh.alpha = alpha * 0.5;
    sp.visible = sh.visible = alpha > 0.02;
  }

  /** A raid plays out over the month it strikes: approach, fight, then flight or plunder. */
  private raid(v: RaidVis, p: number, step: number, now: number) {
    const t = v.t, r = t.result;
    if (t.stage !== 'strike' || !r) { for (const u of [...v.attackers, ...v.defenders]) u.sp.visible = u.sh.visible = false; return; }
    const won = r.outcome === 'driven';
    const falls = won ? 0.45 : r.outcome === 'held' ? 0.25 : 0.1;
    v.attackers.forEach((u, i) => {
      const n = u.path.length - 1, front = n * 0.92 - i * 0.35;
      let pos: number, alpha = 1, still = false, back = false;
      if (p < RAID.arrive) pos = (p / RAID.arrive) * front;
      else if (p < RAID.fight) { pos = front + Math.sin(now / 300 + i) * 0.15; still = true; }
      else if (won || p > 0.85) {
        // Running back the way they came, fading as they reach the edge of the map.
        const t0 = won ? RAID.fight : 0.85, f = (p - t0) / (1 - t0);
        pos = front * (1 - f); back = true; alpha = 1 - Math.max(0, f - 0.7) / 0.3;
      } else pos = n - (i % 3) * 0.4 + Math.sin(now / 200 + i) * 0.3; // plundering among the homes
      // Some fall in the fight.
      const fallen = i < Math.round(v.attackers.length * falls) && p > RAID.arrive + 0.1 + (i / v.attackers.length) * 0.15;
      if (fallen) { u.fall = Math.max(0, u.fall - step * 0.8); alpha *= u.fall; }
      this.along(u.sp, u.sh, u.path, Math.max(0, pos), u.lane, u.h, u.phase += step * (back ? 14 : 10), alpha * Math.min(1, p / 0.04), still || fallen, back);
      if (fallen) u.sp.rotation = (1 - u.fall) * 1.4 * Math.sign(u.sp.scale.x);
    });
    v.defenders.forEach((u, i) => {
      const n = u.path.length - 1, stand = Math.max(0, n - 0.6);
      let pos: number;
      if (p < 0.15) pos = 0; else if (p < RAID.arrive) pos = ((p - 0.15) / (RAID.arrive - 0.15)) * stand; else if (p < 0.78) pos = stand; else pos = stand * (1 - (p - 0.78) / 0.22);
      const fighting = p >= RAID.arrive && p < 0.78;
      this.along(u.sp, u.sh, u.path, pos, u.lane, u.h, u.phase += step * 10, p < 0.15 ? 0 : Math.min(1, (p - 0.15) / 0.03), fighting, p >= 0.78);
      // Arrows fly while they fight.
      if (p >= RAID.arrive && p < RAID.fight && v.attackers.length) {
        const foe = v.attackers[(i + Math.floor(now / 400)) % v.attackers.length].sp;
        const f = (now / 380 + i * 0.37) % 1;
        const ax = u.sp.x, ay = u.sp.y - u.h * 0.75, bx = foe.x, by = foe.y - 8;
        const arc = (q: number) => [ax + (bx - ax) * q, ay + (by - ay) * q - Math.sin(q * Math.PI) * 10];
        const [x0, y0] = arc(Math.max(0, f - 0.08)), [x1, y1] = arc(f);
        this.arrowLayer.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 1.1, color: 0xf4ead2, alpha: 0.9 });
      }
    });
  }

  /** The home of whoever is walking at a world point, for tapping on them. */
  hit(wx: number, wy: number, radius: number): Building | null {
    let best: Walker | null = null, bd = radius;
    for (const w of this.list) {
      if (!w.sp.visible) continue;
      const d = Math.hypot(w.sp.x - wx, w.sp.y - w.h * 0.5 - wy);
      if (d < bd) { bd = d; best = w; }
    }
    return best?.home ?? null;
  }

  /** How many walkers are out right now (for tests). */
  get out() { return this.list.filter((w) => w.sp.visible).length; }
}

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
