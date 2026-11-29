import { Container, Graphics, Matrix, Rectangle, Sprite, Texture } from 'pixi.js';
import { BuildingType } from '../game/map';

/**
 * The small movements that make the town feel lived in: chimney smoke, the mill wheel,
 * smithy sparks and forge glow, banners, swaying trees, light on the river and winter snow.
 * Everything is layered over the painted art and only runs for what is on screen.
 */

export interface LifeBuilding { type: BuildingType; sprite: Sprite }

/** Where things happen on each building's painting, as a fraction of its width and height from the top left. */
const CHIMNEY: Partial<Record<BuildingType, [number, number, 'light' | 'dark']>> = {
  cottage: [0.28, 0.03, 'light'], farm: [0.39, 0.12, 'light'], smithy: [0.54, 0.03, 'dark'], keep: [0.27, 0.36, 'light'],
};
const FORGE: [number, number] = [0.635, 0.85];
const FLAG: Partial<Record<BuildingType, [number, number, number, number]>> = {
  // x, y, banner colour, stripe colour
  keep: [0.52, 0.03, 0x8e2a22, 0xd9a640], watch: [0.48, 0.01, 0x2f5d9e, 0xe9dfc6], tower: [0.5, 0.02, 0x8e2a22, 0xd9a640],
};
/** The mill wheel: centre and half-axes on the 229 × 300 painting (fitted to the painted rim). */
const WHEEL = { cx: 170.8, cy: 196.3, ax: [-0.90716, -0.42078], ay: [-0.42078, 0.90716], ra: 44.3, rb: 77.0, w: 229, h: 300 };

interface Particle { sp: Sprite; vx: number; vy: number; age: number; life: number; s0: number; s1: number; a: number; kind: 'smoke' | 'spark' | 'glint' }
interface Emitter { x: number; y: number; kind: 'smoke' | 'spark'; dark?: boolean; acc: number; rate: number }

export class Life {
  /** Smoke, sparks and glints: drawn above the town. */
  air = new Container();
  /** Snow falls in screen space, above everything. */
  sky = new Container();
  active: boolean;
  private emitters: Emitter[] = [];
  private wheels: { spin: Sprite; holder: Container }[] = [];
  private flags: { g: Graphics; x: number; y: number; k: number; c1: number; c2: number; ph: number }[] = [];
  private glows: { sp: Sprite; ph: number }[] = [];
  private trees: Sprite[] = [];
  private parts: Particle[] = [];
  private pool: Sprite[] = [];
  private flakes: { sp: Sprite; vx: number; vy: number; ph: number }[] = [];
  private water: [number, number][] = [];
  private t = 0;
  private winter = false;
  private lite: boolean;
  private tex: { puff: Texture; dot: Texture; star: Texture; wheel: Texture };

  constructor(private objects: Container) {
    this.active = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lite = (navigator.hardwareConcurrency || 8) <= 4;
    this.tex = { puff: Texture.from(puffCanvas()), dot: Texture.from(dotCanvas()), star: Texture.from(starCanvas()), wheel: Texture.from(wheelCanvas()) };
    this.air.eventMode = 'none'; this.sky.eventMode = 'none';
  }

  /** Target time between animation frames: 30 a second, 20 on low-power phones. */
  get frameMs() { return this.lite ? 50 : 33; }

  setWater(points: [number, number][]) { this.water = points; }
  setTrees(trees: Sprite[]) { this.trees = trees; }

  setWinter(on: boolean, screenW: number, screenH: number) {
    this.winter = on;
    for (const f of this.flakes) f.sp.destroy();
    this.flakes = [];
    if (!on || !this.active) return;
    const n = this.lite ? 50 : 110;
    for (let i = 0; i < n; i++) {
      const sp = new Sprite({ texture: this.tex.dot, anchor: 0.5, x: Math.random() * screenW, y: Math.random() * screenH, alpha: 0.55 + Math.random() * 0.4 });
      sp.scale.set(0.18 + Math.random() * 0.3);
      this.sky.addChild(sp);
      this.flakes.push({ sp, vx: 6 + Math.random() * 10, vy: 22 + Math.random() * 30, ph: Math.random() * 6.3 });
    }
  }

  /** Rebuilds the building effects after the town changed. */
  setBuildings(list: LifeBuilding[]) {
    for (const w of this.wheels) w.holder.destroy({ children: true });
    for (const f of this.flags) f.g.destroy();
    for (const g of this.glows) g.sp.destroy();
    this.wheels = []; this.flags = []; this.glows = []; this.emitters = [];
    for (const { type, sprite } of list) {
      const at = (u: number, v: number) => ({ x: sprite.x + (u - 0.5) * sprite.width, y: sprite.y - (1 - v) * sprite.height });
      const ch = CHIMNEY[type];
      if (ch) { const p = at(ch[0], ch[1]); this.emitters.push({ ...p, kind: 'smoke', dark: ch[2] === 'dark', acc: Math.random(), rate: ch[2] === 'dark' ? 2.6 : 1.8 }); }
      if (type === 'smithy') {
        const p = at(FORGE[0], FORGE[1]);
        this.emitters.push({ ...p, kind: 'spark', acc: 0, rate: 7 });
        const glow = new Sprite({ texture: this.tex.dot, anchor: 0.5, x: p.x, y: p.y, tint: 0xff8a2a, blendMode: 'add', alpha: 0.5 });
        glow.scale.set(sprite.width / 70); glow.zIndex = sprite.zIndex + 0.01;
        this.objects.addChild(glow);
        this.glows.push({ sp: glow, ph: Math.random() * 9 });
      }
      if (type === 'shrine') {
        const p = at(0.5, 0.42);
        const glow = new Sprite({ texture: this.tex.dot, anchor: 0.5, x: p.x, y: p.y, tint: 0x7fd8ff, blendMode: 'add', alpha: 0.35 });
        glow.scale.set(sprite.width / 40); glow.zIndex = sprite.zIndex + 0.01;
        this.objects.addChild(glow);
        this.glows.push({ sp: glow, ph: Math.random() * 9 });
      }
      const fl = FLAG[type];
      if (fl) {
        const p = at(fl[0], fl[1]);
        const g = new Graphics(); g.zIndex = sprite.zIndex + 0.01;
        this.objects.addChild(g);
        this.flags.push({ g, ...p, k: sprite.width / 64, c1: fl[2], c2: fl[3], ph: Math.random() * 6 });
      }
      if (type === 'mill') {
        // The wheel turns in its own plane: a round wheel, squashed into the painted rim's ellipse.
        const s = sprite.width / WHEEL.w, R = 128;
        const ox = sprite.x + (WHEEL.cx - WHEEL.w / 2) * s, oy = sprite.y - (WHEEL.h - WHEEL.cy) * s;
        const holder = new Container();
        holder.setFromMatrix(new Matrix(WHEEL.ax[0] * WHEEL.ra * s / R, WHEEL.ax[1] * WHEEL.ra * s / R, WHEEL.ay[0] * WHEEL.rb * s / R, WHEEL.ay[1] * WHEEL.rb * s / R, ox, oy));
        const spin = new Sprite({ texture: this.tex.wheel, anchor: 0.5 });
        holder.addChild(spin);
        holder.zIndex = sprite.zIndex + 0.01;
        this.objects.addChild(holder);
        this.wheels.push({ spin, holder });
        this.emitters.push({ x: ox - 2 * s * 10, y: oy + WHEEL.rb * s * 0.85, kind: 'smoke', acc: 0, rate: 3 });
      }
    }
    this.drawFlags();
  }

  /** Advances everything by dt seconds. `view` is the visible world rectangle. */
  update(dt: number, view: Rectangle, screenW: number, screenH: number) {
    if (!this.active) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const t = this.t, margin = 80;
    const near = (x: number, y: number) => x > view.x - margin && x < view.x + view.width + margin && y > view.y - margin && y < view.y + view.height + margin;

    for (const w of this.wheels) w.spin.rotation -= dt * 0.9;
    for (const g of this.glows) g.sp.alpha = 0.32 + 0.18 * Math.sin(t * 7 + g.ph) * Math.sin(t * 2.3 + g.ph * 2) + 0.08;
    const wind = Math.sin(t * 0.35) * 0.5 + 0.8;
    for (let i = 0; i < this.trees.length; i++) {
      const sp = this.trees[i];
      if (!sp.visible && sp.cullable) continue;
      sp.skew.x = Math.sin(t * 1.4 + sp.x * 0.05 + sp.y * 0.03) * 0.022 * wind;
    }
    this.drawFlags();

    // Emit.
    const k = (this.lite ? 0.5 : 1) * (this.winter ? 1.4 : 1);
    for (const e of this.emitters) {
      if (!near(e.x, e.y)) continue;
      e.acc += dt * e.rate * (e.kind === 'smoke' ? k : 1);
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.kind === 'smoke' && e.rate === 3) this.spawn('glint', e.x + (Math.random() - 0.5) * 10, e.y, 0, -6, 0.5, 0.14, 0.3, 0.7); // mill spray
        else if (e.kind === 'smoke') this.spawn('smoke', e.x + (Math.random() - 0.5) * 2, e.y, 3 + wind * 3, -9 - Math.random() * 4, 4.2 + Math.random(), 0.12, 0.5 + Math.random() * 0.14, e.dark ? 0.95 : 0.9, e.dark ? 0x5e5953 : 0xcfcac2);
        else this.spawn('spark', e.x + (Math.random() - 0.5) * 4, e.y, (Math.random() - 0.5) * 16, -22 - Math.random() * 18, 0.5 + Math.random() * 0.5, 0.16, 0.06, 1);
      }
    }
    // Light on the river.
    if (this.water.length) {
      const want = this.lite ? 1.2 : 3;
      if (Math.random() < want * dt * 10) {
        const [x, y] = this.water[Math.floor(Math.random() * this.water.length)];
        if (near(x, y)) this.spawn('glint', x + (Math.random() - 0.5) * 40, y + (Math.random() - 0.5) * 16, 4, 1, 1.1 + Math.random() * 0.8, 0.12 + Math.random() * 0.1, 0.12, 0.9);
      }
    }
    // Move.
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      const f = p.age / p.life;
      if (f >= 1) { p.sp.visible = false; this.pool.push(p.sp); this.parts.splice(i, 1); continue; }
      if (p.kind === 'spark') p.vy += 40 * dt;
      p.sp.x += p.vx * dt; p.sp.y += p.vy * dt;
      p.sp.scale.set(p.s0 + (p.s1 - p.s0) * f);
      p.sp.alpha = p.kind === 'smoke' ? p.a * Math.min(1, f * 5) * Math.pow(1 - f, 1.3) : p.a * Math.sin(Math.PI * f);
    }
    // Snow.
    for (const fl of this.flakes) {
      fl.sp.x += (fl.vx + Math.sin(t * 1.3 + fl.ph) * 10) * dt; fl.sp.y += fl.vy * dt;
      if (fl.sp.y > screenH + 8) { fl.sp.y = -8; fl.sp.x = Math.random() * screenW; }
      if (fl.sp.x > screenW + 8) fl.sp.x = -8;
    }
  }

  private spawn(kind: Particle['kind'], x: number, y: number, vx: number, vy: number, life: number, s0: number, s1: number, a: number, tint = 0xffffff) {
    if (this.parts.length > (this.lite ? 160 : 400)) return;
    let sp = this.pool.pop();
    if (!sp) { sp = new Sprite({ anchor: 0.5 }); this.air.addChild(sp); }
    sp.texture = kind === 'smoke' ? this.tex.puff : kind === 'spark' ? this.tex.dot : this.tex.star;
    sp.tint = kind === 'spark' ? 0xffb347 : tint;
    sp.blendMode = kind === 'smoke' ? 'normal' : 'add';
    sp.position.set(x, y); sp.visible = true; sp.alpha = 0; sp.scale.set(s0);
    this.parts.push({ sp, vx, vy, age: 0, life, s0, s1, a, kind });
  }

  private drawFlags() {
    for (const f of this.flags) {
      const { g, x, y, k } = f, h = 13 * k, w = 9 * k, t = this.t;
      g.clear();
      g.moveTo(x, y).lineTo(x, y - h).stroke({ width: Math.max(1, 1.2 * k), color: 0x3a2a1c });
      const pts: number[] = [], top = y - h, n = 6;
      for (let i = 0; i <= n; i++) { const u = i / n; pts.push(x + u * w, top + Math.sin(t * 5 + f.ph - u * 3) * u * 1.6 * k); }
      for (let i = n; i >= 0; i--) { const u = i / n; pts.push(x + u * w * (i === n ? 0.82 : 1), top + h * 0.45 + Math.sin(t * 5 + f.ph - u * 3) * u * 1.6 * k - (i === n ? h * 0.08 : 0)); }
      g.poly(pts).fill({ color: f.c1 });
      g.poly(pts.slice(0, 4).concat([x + w * 0.18, top + h * 0.45, x, top + h * 0.45])).fill({ color: f.c2, alpha: 0.9 });
    }
  }
}

/* ---------- small painted textures ---------- */

function puffCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  for (const [x, y, r, a] of [[32, 34, 27, 0.85], [23, 28, 17, 0.55], [41, 26, 16, 0.5]] as const) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.45, `rgba(255,255,255,${a * 0.65})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  return c;
}

function dotCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return c;
}

function starCanvas() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 10);
  gr.addColorStop(0, 'rgba(255,255,250,.95)'); gr.addColorStop(1, 'rgba(255,255,250,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[30, 2.2], [2.2, 18]]) {
    const l = g.createLinearGradient(32 - w, 32, 32 + w, 32);
    l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.5, 'rgba(255,255,255,.8)'); l.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = l; g.fillRect(32 - w, 32 - h / 2, w * 2, h);
  }
  return c;
}

/** Spokes and hub of the mill wheel, painted to match the wooden wheel in the art. */
function wheelCanvas() {
  const S = 256, R = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.translate(R, R);
  const spokes = 10;
  for (let i = 0; i < spokes; i++) {
    g.save(); g.rotate((i / spokes) * Math.PI * 2);
    const grd = g.createLinearGradient(0, -7, 0, 7);
    grd.addColorStop(0, '#c4884a'); grd.addColorStop(0.35, '#8a5428'); grd.addColorStop(1, '#4a2a12');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(14, -6); g.lineTo(R - 2, -4.5); g.lineTo(R - 2, 4.5); g.lineTo(14, 6); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,16,6,.6)'; g.lineWidth = 1.5; g.stroke();
    g.restore();
  }
  // Inner ring that ties the spokes together.
  g.strokeStyle = '#6a3f1c'; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 56, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(210,150,90,.5)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 54, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
  // Iron hub.
  const hub = g.createRadialGradient(-5, -5, 2, 0, 0, 20);
  hub.addColorStop(0, '#e8e8e2'); hub.addColorStop(0.5, '#9a9a94'); hub.addColorStop(1, '#45453f');
  g.fillStyle = hub; g.beginPath(); g.arc(0, 0, 19, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2a2a26'; g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill();
  return c;
}
