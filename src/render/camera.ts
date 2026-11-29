import { TH, TW } from './iso';

/**
 * Pan and zoom for touch, mouse and keyboard.
 * One finger or mouse drag pans with momentum, pinch or wheel zooms around the fingers
 * or cursor, double tap zooms in, arrow keys and WASD pan, + and - zoom.
 */
export interface CameraState { x: number; y: number; z: number; }

export interface CameraOptions {
  el: HTMLElement;
  mapSize: number;
  minZoom: number;
  maxZoom: number;
  /** The part of the screen not covered by side panels, used to centre things. */
  viewport: () => { left: number; top: number; width: number; height: number };
  onChange: () => void;
  onTap?: (sx: number, sy: number, touch: boolean) => void;
  /** An active placing tool. `down` returns true to take over the drag (laying road) instead of panning. */
  tool?: ToolHooks;
}

export interface ToolHooks {
  down(sx: number, sy: number): boolean;
  move(sx: number, sy: number): void;
  up(sx: number, sy: number): void;
  /** A second finger arrived: drop the drag and pinch instead. */
  cancel(): void;
  /** Mouse moved with no button held. */
  hover(sx: number, sy: number): void;
}

export class Camera {
  /** World position drawn at the screen origin is -x/z, -y/z. */
  s: CameraState = { x: 0, y: 0, z: 1 };
  private vel = { x: 0, y: 0 };
  private target: { z: number; ax: number; ay: number } | null = null;
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private lastPinch: { d: number; mx: number; my: number } | null = null;
  private lastMove = { t: 0, x: 0, y: 0 };
  private lastTap = { t: 0, x: 0, y: 0 };
  private keys = new Set<string>();
  private dragging = false;
  private toolId: number | null = null;
  /** True while a building or road tool is chosen: taps place instead of double-tap zooming. */
  placing = false;

  constructor(private o: CameraOptions) {
    const el = o.el;
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.up);
    el.addEventListener('wheel', this.wheel, { passive: false });
    addEventListener('keydown', (e) => { if (!isTyping(e)) this.keys.add(e.key.toLowerCase()); if (!isTyping(e) && (e.key === '+' || e.key === '=')) this.zoomBy(1.25); if (!isTyping(e) && (e.key === '-' || e.key === '_')) this.zoomBy(0.8); });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
  }

  /** Centres the view on a tile. */
  centerOn(tx: number, ty: number) {
    const v = this.o.viewport();
    const wx = ((tx - ty) * TW) / 2, wy = ((tx + ty) * TH) / 2;
    this.s.x = wx * this.s.z - (v.left + v.width / 2);
    this.s.y = wy * this.s.z - (v.top + v.height / 2);
    this.clamp();
    this.o.onChange();
  }

  /** Screen position of a world point. */
  toScreen(wx: number, wy: number) { return { x: wx * this.s.z - this.s.x, y: wy * this.s.z - this.s.y }; }
  toWorld(sx: number, sy: number) { return { x: (sx + this.s.x) / this.s.z, y: (sy + this.s.y) / this.s.z }; }

  zoomBy(f: number, sx?: number, sy?: number) {
    const v = this.o.viewport();
    const cur = this.target ? this.target.z : this.s.z;
    this.target = { z: clamp(cur * f, this.o.minZoom, this.o.maxZoom), ax: sx ?? v.left + v.width / 2, ay: sy ?? v.top + v.height / 2 };
  }

  /** Advances momentum, smooth zoom and keyboard panning. Returns true when the view moved. */
  update(dt: number): boolean {
    let moved = false;
    const k = Math.min(dt / 16.7, 3);
    if (this.target) {
      const t = this.target, nz = this.s.z + (t.z - this.s.z) * Math.min(1, 0.28 * k);
      this.setZoom(Math.abs(nz - t.z) < 0.001 ? t.z : nz, t.ax, t.ay);
      if (this.s.z === t.z) this.target = null;
      moved = true;
    }
    if (!this.dragging && (Math.abs(this.vel.x) > 0.05 || Math.abs(this.vel.y) > 0.05)) {
      this.s.x -= this.vel.x * k; this.s.y -= this.vel.y * k;
      const decay = Math.pow(0.9, k);
      this.vel.x *= decay; this.vel.y *= decay;
      moved = true;
    }
    const sp = 11 * k;
    let kx = 0, ky = 0;
    if (this.keys.has('arrowleft') || this.keys.has('a')) kx -= sp;
    if (this.keys.has('arrowright') || this.keys.has('d')) kx += sp;
    if (this.keys.has('arrowup') || this.keys.has('w')) ky -= sp;
    if (this.keys.has('arrowdown') || this.keys.has('s')) ky += sp;
    if (kx || ky) { this.s.x += kx; this.s.y += ky; moved = true; }
    if (moved) { this.clamp(); this.o.onChange(); }
    return moved;
  }

  private setZoom(z: number, ax: number, ay: number) {
    const wx = (ax + this.s.x) / this.s.z, wy = (ay + this.s.y) / this.s.z;
    this.s.z = z;
    this.s.x = wx * z - ax; this.s.y = wy * z - ay;
  }

  /** Keeps the centre of the view over the map. */
  private clamp() {
    const v = this.o.viewport();
    const cx = (v.left + v.width / 2 + this.s.x) / this.s.z, cy = (v.top + v.height / 2 + this.s.y) / this.s.z;
    let a = (cx / (TW / 2) + cy / (TH / 2)) / 2, b = (cy / (TH / 2) - cx / (TW / 2)) / 2;
    const n = this.o.mapSize;
    a = clamp(a, 2, n - 3); b = clamp(b, 2, n - 3);
    const nx = ((a - b) * TW) / 2, ny = ((a + b) * TH) / 2;
    this.s.x = nx * this.s.z - (v.left + v.width / 2);
    this.s.y = ny * this.s.z - (v.top + v.height / 2);
  }

  private local(e: PointerEvent) { const r = this.o.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  private down = (e: PointerEvent) => {
    this.o.el.setPointerCapture(e.pointerId);
    const p = this.local(e);
    if (this.toolId !== null) { this.o.tool?.cancel(); this.toolId = null; }
    else if (this.pointers.size === 0 && e.button === 0 && this.o.tool?.down(p.x, p.y)) this.toolId = e.pointerId;
    this.pointers.set(e.pointerId, { ...p, sx: p.x, sy: p.y, t: performance.now() });
    this.vel = { x: 0, y: 0 }; this.target = null;
    this.dragging = true; this.lastPinch = null;
    this.lastMove = { t: performance.now(), ...p };
    this.o.el.style.cursor = 'grabbing';
  };

  private move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    const q = this.local(e);
    if (!p) { if (e.pointerType === 'mouse') this.o.tool?.hover(q.x, q.y); return; }
    if (this.toolId === e.pointerId) { p.x = q.x; p.y = q.y; this.o.tool?.move(q.x, q.y); return; }
    if (this.pointers.size === 1) {
      const dx = q.x - p.x, dy = q.y - p.y;
      this.s.x -= dx; this.s.y -= dy;
      const now = performance.now(), dt = Math.max(1, now - this.lastMove.t);
      const f = 16.7 / dt;
      this.vel = { x: this.vel.x * 0.4 + dx * f * 0.6, y: this.vel.y * 0.4 + dy * f * 0.6 };
      this.lastMove = { t: now, ...q };
    }
    p.x = q.x; p.y = q.y;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (this.lastPinch) {
        this.s.x -= mx - this.lastPinch.mx; this.s.y -= my - this.lastPinch.my;
        this.setZoom(clamp(this.s.z * (d / this.lastPinch.d), this.o.minZoom, this.o.maxZoom), mx, my);
      }
      this.lastPinch = { d, mx, my };
    }
    this.clamp();
    this.o.onChange();
  };

  private up = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.toolId === e.pointerId) {
      this.toolId = null; this.dragging = false; this.o.el.style.cursor = '';
      if (e.type === 'pointercancel') this.o.tool?.cancel(); else this.o.tool?.up(p!.x, p!.y);
      return;
    }
    if (this.pointers.size === 0) {
      this.dragging = false; this.o.el.style.cursor = '';
      if (performance.now() - this.lastMove.t > 80) this.vel = { x: 0, y: 0 };
    }
    if (this.pointers.size < 2) this.lastPinch = null;
    if (p && Math.hypot(p.x - p.sx, p.y - p.sy) < 8 && performance.now() - p.t < 400 && this.pointers.size === 0) {
      this.vel = { x: 0, y: 0 };
      const now = performance.now();
      if (!this.placing && now - this.lastTap.t < 320 && Math.hypot(p.x - this.lastTap.x, p.y - this.lastTap.y) < 30) { this.zoomBy(1.6, p.x, p.y); this.lastTap.t = 0; }
      else { this.lastTap = { t: now, x: p.x, y: p.y }; this.o.onTap?.(p.x, p.y, e.pointerType !== 'mouse'); }
    }
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.local(e as unknown as PointerEvent);
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    this.zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), p.x, p.y);
  };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const isTyping = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
