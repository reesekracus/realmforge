import { GameMap, Ground, Tile, tileAt } from '../game/map';
import { TH, TW, isoX, isoY } from './iso';

/**
 * Paints the ground as soft, painterly layers (meadow, forest floor, fields, water, roads)
 * instead of hard tiles. Each layer is a tile mask, blurred, filled with a painted texture.
 *
 * The map is painted in square chunks so no texture exceeds phone GPU limits. Every chunk
 * paints all tiles that touch its rectangle from the same world-anchored inputs, so chunks
 * line up without seams. Blur uses downscale-then-upscale, which works in every browser
 * (Safari ignores canvas filters).
 */

export interface GroundTextures { ground: CanvasImageSource; water: CanvasImageSource; road: CanvasImageSource; field: CanvasImageSource; bridge?: CanvasImageSource; style?: BridgeStyle }

/**
 * How a race builds its bridges and roads. Bridges: the deck texture comes from GroundTextures.bridge,
 * these are the beams and rails. Roads: on stony or ashen land the paving matches the ground too
 * closely, so those races get a darker kerb, a wider bed and a tint that sets the road apart.
 */
export interface BridgeStyle {
  beam: string; rail: string; post: string; stone?: boolean;
  road?: { kerb: string; kerbW: number; bedW: number; tint: string };
}
export const BRIDGE_STYLES: Record<string, BridgeStyle> = {
  humans: { beam: '#4a3220', rail: '#7a5434', post: '#3a2616' },
  elves: { beam: '#6f6a58', rail: '#cfc6a2', post: '#8c8466' },
  // Dressed flagstones, warmer and lighter than the grey scree around them.
  dwarves: { beam: '#4c4e55', rail: '#8d9099', post: '#5d6068', stone: true, road: { kerb: 'rgba(16,12,9,.7)', kerbW: 1.02, bedW: 0.8, tint: 'rgba(240,206,150,.26)' } },
  // Black cobbles trodden dark, against the pale cracked ash.
  orcs: { beam: '#1f1915', rail: '#3b2e26', post: '#140f0c', road: { kerb: 'rgba(8,5,4,.68)', kerbW: 1.02, bedW: 0.8, tint: 'rgba(22,12,10,.38)' } },
};

/** A canvas that works on the page and in a worker: OffscreenCanvas where there is one. */
export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx = CanvasRenderingContext2D;
const mk = (w: number, h: number): AnyCanvas => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
};
const ctx = (c: AnyCanvas) => c.getContext('2d') as Ctx;
/** translate(tx, ty) then scale(k), as a plain matrix (DOMMatrix is missing in some workers). */
const tm = (tx: number, ty: number, k: number) => ({ a: k, b: 0, c: 0, d: k, e: tx, f: ty });

/** How a level is painted: the open land of a race, or the dwarves' Deep under the mountain. */
export type Paint = 'land' | 'deep';

/** Ground resolution relative to world pixels. Higher is sharper when zoomed in. */
export const GS = 1.5;
export const CHUNK = 16;
const PAD = TW * 3;

export interface ChunkCanvas { canvas: AnyCanvas; worldX: number; worldY: number; }

/** World-space rectangle covered by a chunk of tiles, padded for blur and building overhang. */
export function chunkRect(cx: number, cy: number) {
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = x0 + CHUNK - 1, y1 = y0 + CHUNK - 1;
  const left = isoX(x0, y1) - TW / 2 - PAD, right = isoX(x1, y0) + TW / 2 + PAD;
  const top = isoY(x0, y0) - TH / 2 - PAD, bottom = isoY(x1, y1) + TH / 2 + PAD;
  // Snap to a 16 px grid so the downscaled blur masks of neighbouring chunks line up exactly.
  const s = 16;
  return { left: Math.floor(left / s) * s, top: Math.floor(top / s) * s, right: Math.ceil(right / s) * s, bottom: Math.ceil(bottom / s) * s };
}

/** Paints one chunk for a season (0 spring, 1 summer, 2 autumn, 3 winter). */
export function paintChunk(map: GameMap, tex: GroundTextures, cx: number, cy: number, season = 0, paint: Paint = 'land'): ChunkCanvas {
  const r = chunkRect(cx, cy);
  const W = Math.round((r.right - r.left) * GS), H = Math.round((r.bottom - r.top) * GS);
  const c = mk(W, H);
  const g = ctx(c);
  // World px -> canvas px.
  const px = (wx: number) => (wx - r.left) * GS, py = (wy: number) => (wy - r.top) * GS;

  // Tiles whose diamond (plus blur reach) touches this rectangle.
  const reach = TW * 2;
  const near: [number, number, Tile][] = [];
  for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) {
    const wx = isoX(x, y), wy = isoY(x, y);
    if (wx > r.left - reach && wx < r.right + reach && wy > r.top - reach && wy < r.bottom + reach) near.push([x, y, map.tiles[y * map.size + x]]);
  }

  const pattern = (img: CanvasImageSource, scale: number) => {
    const p = g.createPattern(img, 'repeat')!;
    // Anchor in world space so neighbouring chunks share the same texture phase.
    p.setTransform(tm(-r.left * GS, -r.top * GS, scale));
    return p;
  };

  const tmp = mk(W, H);
  const tg = ctx(tmp);

  /** Draws `fill` through a soft mask of the tiles matching `test`. */
  const layer = (test: ((t: Tile) => boolean) | 'road' | 'river', fill: string | CanvasPattern, blur: number, grow = 1) => {
    const k = Math.max(1, Math.round(blur / 2)); // downscale factor = blur radius
    const mw = Math.ceil(W / k) + 2, mh = Math.ceil(H / k) + 2;
    const mc = mk(mw, mh);
    const q = ctx(mc);
    // Align mask cells to a world grid so every chunk blurs identically.
    const ox = (((r.left * GS) % k) + k) % k, oy = (((r.top * GS) % k) + k) % k;
    q.scale(1 / k, 1 / k); q.translate(ox, oy);
    q.fillStyle = '#000'; q.strokeStyle = '#000';
    q.beginPath();
    if (test === 'river') {
      // Water follows a smoothed centre line, so the river bends instead of stepping tile by tile.
      const pts = riverLine(map).map(([wx, wy]) => [px(wx), py(wy)]);
      q.lineWidth = TH * 2.05 * GS * grow; q.lineCap = 'round'; q.lineJoin = 'round';
      q.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
        q.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const e = pts[pts.length - 1]; q.lineTo(e[0], e[1]);
      q.stroke();
    } else if (test === 'road') {
      const isR = (t?: Tile) => !!t && t.g === 'road';
      q.lineWidth = TH * GS * grow; q.lineCap = 'round';
      for (const [x, y, t] of near) {
        if (!isR(t)) continue;
        const ax = px(isoX(x, y)), ay = py(isoY(x, y));
        q.moveTo(ax, ay); q.lineTo(ax + 0.1, ay);
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const o = tileAt(map, x + dx, y + dy);
          // A road runs on to its neighbour, or up to the near end of a bridge.
          if (o?.g === 'bridge') { q.moveTo(ax, ay); q.lineTo(px(isoX(x + dx * 0.5, y + dy * 0.5)), py(isoY(x + dx * 0.5, y + dy * 0.5))); }
          else if (dx + dy > 0 && isR(o)) { q.moveTo(ax, ay); q.lineTo(px(isoX(x + dx, y + dy)), py(isoY(x + dx, y + dy))); }
        }
      }
      q.stroke();
    } else {
      const a = (TW / 2) * GS * grow + 1, b = (TH / 2) * GS * grow + 1;
      for (const [x, y, t] of near) {
        if (!test(t)) continue;
        const ax = px(isoX(x, y)), ay = py(isoY(x, y));
        q.moveTo(ax, ay - b); q.lineTo(ax + a, ay); q.lineTo(ax, ay + b); q.lineTo(ax - a, ay); q.closePath();
      }
      q.fill();
    }
    // Upscaling the small mask softens its edges: a cheap blur that works everywhere.
    tg.globalCompositeOperation = 'copy';
    tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high';
    tg.drawImage(mc, -ox, -oy, mw * k, mh * k);
    tg.globalCompositeOperation = 'source-in';
    tg.fillStyle = fill; tg.fillRect(0, 0, W, H);
    tg.globalCompositeOperation = 'source-over';
    g.drawImage(tmp, 0, 0);
  };

  const is = (...kinds: Ground[]) => (t: Tile) => kinds.includes(t.g);
  const land = (t: Tile) => t.g !== 'water' && t.g !== 'bridge';
  if (paint === 'deep') {
    // The Deep: raw rock, galleries cut through it, and darkness where no miner has been.
    layer(() => true, pattern(tex.ground, 0.7 * GS), 10, 1.04);
    layer(() => true, 'rgba(12,10,8,.35)', 10, 1.04);
    layer('road', 'rgba(8,6,4,.55)', 6, 1.35);
    layer('road', pattern(tex.road, 0.5 * GS), 3, 1.05);
    layer('road', 'rgba(255,170,80,.08)', 8, 1.1);
    layer((t) => !t.lit, 'rgba(6,5,4,.96)', 16, 1.15);
    grade(g, W, H, 0.85, 1.06);
    return { canvas: c, worldX: r.left, worldY: r.top };
  }
  layer(() => true, pattern(tex.ground, 0.62 * GS), 10, 1.04);
  layer(is('forest'), 'rgba(16,30,10,.38)', 14, 1.2);
  layer(is('field'), pattern(tex.field, 0.45 * GS), 3, 0.92);
  // Blight from a shadow-forge: ash-grey, sickly earth where nothing grows.
  const blighted = (t: Tile) => !!t.blight && land(t);
  if (near.some(([, , t]) => t.blight)) {
    layer(blighted, 'rgba(38,30,34,.58)', 10, 1.1);
    layer(blighted, 'rgba(96,74,104,.2)', 6, 0.9);
  }
  // The season's colour over the land: warm summer light, autumn gold, winter snow.
  if (season === 1) layer(land, 'rgba(225,205,90,.08)', 10, 1.04);
  if (season === 2) {
    layer(land, 'rgba(196,128,40,.36)', 10, 1.04);
    layer(is('field'), 'rgba(214,160,60,.35)', 3, 0.92);
  }
  if (season === 3) {
    layer(land, snowPattern(g, r.left, r.top), 8, 1.04);
    layer(is('forest'), 'rgba(40,55,70,.16)', 14, 1.2);
  }
  const pool = (t: Tile) => !!t.pool;
  for (const w of ['river', pool] as const) {
    layer(w, season === 3 ? 'rgba(70,75,80,.4)' : 'rgba(60,50,30,.45)', 8, 1.3);
    layer(w, pattern(tex.water, 0.5 * GS), 4, 1);
    if (season === 3) layer(w, 'rgba(205,225,238,.42)', 4, 0.96);
  }
  const rd = tex.style?.road;
  layer('road', rd?.kerb ?? 'rgba(30,20,10,.32)', rd ? 4 : 5, rd?.kerbW ?? 0.95);
  layer('road', pattern(tex.road, 0.4 * GS), 2, rd?.bedW ?? 0.72);
  if (rd) layer('road', rd.tint, 2, rd.bedW);
  if (season === 3) layer('road', 'rgba(236,240,244,.4)', 3, 0.6);

  drawBridges(g, map, near, tex, px, py, season);

  grade(g, W, H, season === 3 ? 0.62 : season === 2 ? 0.88 : 0.8, 1.04);
  return { canvas: c, worldX: r.left, worldY: r.top };
}

/**
 * Bridges, drawn tile by tile so a span of any length joins up: a shadow on the water, piers at each
 * tile's end, the deck in the race's own planks or flagstones laid across the way, edge beams, and a
 * rail on posts (a low parapet for the dwarves' stone). A span runs along x or y, whichever way its
 * neighbours lie.
 */
function drawBridges(g: Ctx, map: GameMap, near: [number, number, Tile][], tex: GroundTextures, px: (w: number) => number, py: (w: number) => number, season: number) {
  const st = tex.style ?? BRIDGE_STYLES.humans;
  const P = (x: number, y: number) => [px(isoX(x, y)), py(isoY(x, y))] as const;
  const crossing = (t?: Tile) => !!t && t.g !== 'water';
  const deck = tex.bridge ? g.createPattern(tex.bridge, 'repeat') : null;
  const half = 0.36, H = 7 * GS; // half the deck's width in tiles; rail height in canvas px
  for (const [x, y, t] of near) {
    if (t.g !== 'bridge') continue;
    // Which way the span runs: toward bridge or land neighbours on x, else on y.
    const ax = crossing(tileAt(map, x - 1, y)) || crossing(tileAt(map, x + 1, y));
    const ay = crossing(tileAt(map, x, y - 1)) || crossing(tileAt(map, x, y + 1));
    const alongX = ax || !ay;
    // Corners of the deck, in tile space: u runs along the span, v across it.
    const at = (u: number, v: number) => (alongX ? P(x + u, y + v) : P(x + v, y + u));
    const endA = alongX ? tileAt(map, x - 1, y) : tileAt(map, x, y - 1), endB = alongX ? tileAt(map, x + 1, y) : tileAt(map, x, y + 1);
    // Reach a little onto the bank, so the deck sits on the land instead of stopping at the water's edge.
    const u0 = endA && endA.g !== 'bridge' && endA.g !== 'water' ? -0.68 : -0.5, u1 = endB && endB.g !== 'bridge' && endB.g !== 'water' ? 0.68 : 0.5;
    const quad = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], d: readonly [number, number]) => { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.lineTo(...d); g.closePath(); };
    // Shadow on the water, cast down and to the right.
    g.save(); g.translate(6 * GS, 10 * GS);
    quad(at(u0, -half), at(u1, -half), at(u1, half), at(u0, half)); g.fillStyle = 'rgba(8,18,24,.38)'; g.fill();
    g.restore();
    // Piers: a post into the water under each edge, at the middle of the tile.
    for (const v of [-half, half]) {
      const [bx, by] = at(0, v);
      g.fillStyle = st.post; g.fillRect(bx - 2.5 * GS, by, 5 * GS, 9 * GS);
      g.fillStyle = 'rgba(220,240,245,.35)'; g.fillRect(bx - 4 * GS, by + 8 * GS, 8 * GS, 1.5 * GS);
    }
    // Deck, with the planks laid across the way.
    quad(at(u0, -half), at(u1, -half), at(u1, half), at(u0, half));
    g.fillStyle = st.beam; g.fill();
    if (deck) {
      const [ox, oy] = P(0, 0), [ux, uy] = P(alongX ? 1 : 0, alongX ? 0 : 1), [vx, vy] = P(alongX ? 0 : 1, alongX ? 1 : 0);
      // Texture x (across the boards) follows the span; texture y (along each board) runs across it. 512 px = 1.5 tiles.
      const k = 1 / 340;
      deck.setTransform({ a: (ux - ox) * k, b: (uy - oy) * k, c: (vx - ox) * k, d: (vy - oy) * k, e: ox, f: oy });
      g.save();
      quad(at(u0, -half + 0.06), at(u1, -half + 0.06), at(u1, half - 0.06), at(u0, half - 0.06)); g.clip();
      g.fillStyle = deck; g.fill();
      if (season === 3) { g.fillStyle = 'rgba(236,240,244,.45)'; g.fill(); }
      g.restore();
    }
    // Rails: the far one first, then the near one over the deck.
    for (const v of [-half, half]) {
      const r0 = u0 < -0.5 ? u0 + 0.06 : u0, r1 = u1 > 0.5 ? u1 - 0.06 : u1;
      const [a1, a2] = at(r0, v), [b1, b2] = at(r1, v);
      if (st.stone) {
        // A low parapet of the same grey stone.
        g.beginPath(); g.moveTo(a1, a2); g.lineTo(b1, b2); g.lineTo(b1, b2 - H * 0.8); g.lineTo(a1, a2 - H * 0.8); g.closePath();
        g.fillStyle = st.rail; g.fill(); g.strokeStyle = st.post; g.lineWidth = 1.2 * GS; g.stroke();
        continue;
      }
      g.strokeStyle = st.post; g.lineWidth = 2.2 * GS; g.lineCap = 'round';
      for (const u of [r0 + (u0 < -0.5 ? 0.02 : 0), 0, r1 - (u1 > 0.5 ? 0.02 : 0)]) { const [cx, cy] = at(u, v); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - H); g.stroke(); }
      g.strokeStyle = st.rail; g.lineWidth = 2 * GS;
      g.beginPath(); g.moveTo(a1, a2 - H); g.lineTo(b1, b2 - H); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1 * GS;
      g.beginPath(); g.moveTo(a1, a2 - H * 0.45); g.lineTo(b1, b2 - H * 0.45); g.stroke();
    }
  }
}

/** Saturation and contrast grade done per pixel, since canvas filters are missing in Safari. */
function grade(g: Ctx, W: number, H: number, sat: number, con: number) {
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const l = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    d[i] = (l + (r - l) * sat - 128) * con + 128;
    d[i + 1] = (l + (gr - l) * sat - 128) * con + 128;
    d[i + 2] = (l + (b - l) * sat - 128) * con + 128;
  }
  g.putImageData(img, 0, 0);
}

/** World-space centre line of the river: the middle of the water in each map column, extended past both edges. */
export function riverLine(map: GameMap): [number, number][] {
  const pts: [number, number][] = [];
  for (let x = 0; x < map.size; x++) {
    let sum = 0, n = 0;
    for (let y = 0; y < map.size; y++) { const t = map.tiles[y * map.size + x]; if ((t.g === 'water' || t.g === 'bridge') && !t.pool) { sum += y; n++; } }
    if (n) pts.push([x, sum / n]);
  }
  if (pts.length < 2) return [];
  const [a, b] = pts, [y1, z] = [pts[pts.length - 2], pts[pts.length - 1]];
  pts.unshift([a[0] - 3 * (b[0] - a[0]), a[1] - 3 * (b[1] - a[1])]);
  pts.push([z[0] + 3 * (z[0] - y1[0]), z[1] + 3 * (z[1] - y1[1])]);
  return pts.map(([x, y]) => [isoX(x, y), isoY(x, y)]);
}

let snowTile: AnyCanvas | null = null;
/** A seamless painted snow texture: white with soft blue-grey drifts, slightly see-through at the thin spots. */
function snowPattern(g: Ctx, left: number, top: number) {
  if (!snowTile) {
    const S = 256, c = mk(S, S);
    const q = ctx(c);
    q.fillStyle = 'rgba(238,242,247,.86)'; q.fillRect(0, 0, S, S);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 90; i++) {
      const x = rnd() * S, y = rnd() * S, rad = 10 + rnd() * 38, light = rnd() > 0.45;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const gr = q.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, light ? 'rgba(255,255,255,.5)' : 'rgba(150,170,190,.22)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        q.fillStyle = gr; q.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
    snowTile = c;
  }
  const p = g.createPattern(snowTile, 'repeat')!;
  p.setTransform(tm(-left * GS, -top * GS, 0.7 * GS));
  return p;
}

/** The parts of a map the ground painter reads, packed small enough to send to a worker cheaply. */
export interface PackedMap { size: number; g: Uint8Array; f: Uint8Array }
const GROUNDS: Ground[] = ['grass', 'water', 'road', 'bridge', 'field', 'forest', 'rock'];
export function packTiles(map: GameMap): PackedMap {
  const n = map.tiles.length, g = new Uint8Array(n), f = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const t = map.tiles[i]; g[i] = GROUNDS.indexOf(t.g); f[i] = (t.pool ? 1 : 0) | (t.lit ? 2 : 0) | (t.blight ? 4 : 0); }
  return { size: map.size, g, f };
}
export function unpackTiles(p: PackedMap): GameMap {
  const tiles: Tile[] = [];
  for (let i = 0; i < p.g.length; i++) {
    const t: Tile = { g: GROUNDS[p.g[i]], v: 0, b: -1 };
    if (p.f[i] & 1) t.pool = 1; if (p.f[i] & 2) t.lit = 1; if (p.f[i] & 4) t.blight = 1;
    tiles.push(t);
  }
  return { size: p.size, tiles, buildings: [] } as unknown as GameMap;
}

/**
 * Paints chunks in a worker where the browser can (OffscreenCanvas with a 2D context), and on the
 * page otherwise. Results come back in the order asked.
 */
export class GroundPainter {
  private w: Worker | null = null;
  private next = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private waiting = new Map<number, (r: { source: CanvasImageSource; worldX: number; worldY: number } | null) => void>();
  constructor(private tex: GroundTextures) {}

  async start() {
    try {
      if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) return;
      const bm = await Promise.all([this.tex.ground, this.tex.water, this.tex.road, this.tex.field, ...(this.tex.bridge ? [this.tex.bridge] : [])].map((i) => createImageBitmap(i as ImageBitmapSource)));
      const w = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ id: number; bmp?: ImageBitmap; worldX: number; worldY: number }>) => {
        const f = this.waiting.get(e.data.id); this.waiting.delete(e.data.id);
        f?.(e.data.bmp ? { source: e.data.bmp, worldX: e.data.worldX, worldY: e.data.worldY } : null);
      };
      w.onerror = () => { this.w = null; for (const f of this.waiting.values()) f(null); this.waiting.clear(); };
      w.postMessage({ tex: { ground: bm[0], water: bm[1], road: bm[2], field: bm[3], ...(bm[4] ? { bridge: bm[4] } : {}), style: this.tex.style } }, bm);
      this.w = w;
    } catch { this.w = null; }
  }

  /** One chunk. `packed` lets a batch share one copy of the map. */
  async paint(map: GameMap, cx: number, cy: number, season: number, paint: Paint, packed?: PackedMap) {
    if (this.w) {
      const id = ++this.next;
      const got = await new Promise<{ source: CanvasImageSource; worldX: number; worldY: number } | null>((res) => {
        this.waiting.set(id, res);
        this.w!.postMessage({ id, map: packed ?? packTiles(map), cx, cy, season, paint });
      });
      if (got) return got;
    }
    // On the page, chunks paint one per frame in the order asked, so loading and input stay responsive.
    const run = this.chain.then(() => new Promise<void>((r) => requestAnimationFrame(() => r()))).then(() => paintChunk(map, this.tex, cx, cy, season, paint));
    this.chain = run.then(() => undefined, () => undefined);
    const ch = await run;
    return { source: ch.canvas as CanvasImageSource, worldX: ch.worldX, worldY: ch.worldY };
  }
}
