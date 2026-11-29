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

export interface GroundTextures { ground: HTMLImageElement; water: HTMLImageElement; road: HTMLImageElement; field: HTMLImageElement; }

/** Ground resolution relative to world pixels. Higher is sharper when zoomed in. */
export const GS = 1.5;
export const CHUNK = 16;
const PAD = TW * 3;

export interface ChunkCanvas { canvas: HTMLCanvasElement; worldX: number; worldY: number; }

/** World-space rectangle covered by a chunk of tiles, padded for blur and building overhang. */
export function chunkRect(cx: number, cy: number) {
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = x0 + CHUNK - 1, y1 = y0 + CHUNK - 1;
  const left = isoX(x0, y1) - TW / 2 - PAD, right = isoX(x1, y0) + TW / 2 + PAD;
  const top = isoY(x0, y0) - TH / 2 - PAD, bottom = isoY(x1, y1) + TH / 2 + PAD;
  // Snap to a 16 px grid so the downscaled blur masks of neighbouring chunks line up exactly.
  const s = 16;
  return { left: Math.floor(left / s) * s, top: Math.floor(top / s) * s, right: Math.ceil(right / s) * s, bottom: Math.ceil(bottom / s) * s };
}

export function paintChunk(map: GameMap, tex: GroundTextures, cx: number, cy: number): ChunkCanvas {
  const r = chunkRect(cx, cy);
  const W = Math.round((r.right - r.left) * GS), H = Math.round((r.bottom - r.top) * GS);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // World px -> canvas px.
  const px = (wx: number) => (wx - r.left) * GS, py = (wy: number) => (wy - r.top) * GS;

  // Tiles whose diamond (plus blur reach) touches this rectangle.
  const reach = TW * 2;
  const near: [number, number, Tile][] = [];
  for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) {
    const wx = isoX(x, y), wy = isoY(x, y);
    if (wx > r.left - reach && wx < r.right + reach && wy > r.top - reach && wy < r.bottom + reach) near.push([x, y, map.tiles[y * map.size + x]]);
  }

  const pattern = (img: HTMLImageElement, scale: number) => {
    const p = g.createPattern(img, 'repeat')!;
    // Anchor in world space so neighbouring chunks share the same texture phase.
    p.setTransform(new DOMMatrix().translate(-r.left * GS, -r.top * GS).scale(scale));
    return p;
  };

  const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
  const tg = tmp.getContext('2d')!;

  /** Draws `fill` through a soft mask of the tiles matching `test`. */
  const layer = (test: ((t: Tile) => boolean) | 'road' | 'river', fill: string | CanvasPattern, blur: number, grow = 1) => {
    const k = Math.max(1, Math.round(blur / 2)); // downscale factor = blur radius
    const mw = Math.ceil(W / k) + 2, mh = Math.ceil(H / k) + 2;
    const mc = document.createElement('canvas'); mc.width = mw; mc.height = mh;
    const q = mc.getContext('2d')!;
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
      const isR = (t?: Tile) => !!t && (t.g === 'road' || t.g === 'bridge');
      q.lineWidth = TH * GS * grow; q.lineCap = 'round';
      for (const [x, y, t] of near) {
        if (!isR(t)) continue;
        const ax = px(isoX(x, y)), ay = py(isoY(x, y));
        q.moveTo(ax, ay); q.lineTo(ax + 0.1, ay);
        for (const [dx, dy] of [[1, 0], [0, 1]]) if (isR(tileAt(map, x + dx, y + dy))) { q.moveTo(ax, ay); q.lineTo(px(isoX(x + dx, y + dy)), py(isoY(x + dx, y + dy))); }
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
  layer(() => true, pattern(tex.ground, 0.62 * GS), 10, 1.04);
  layer(is('forest'), 'rgba(16,30,10,.38)', 14, 1.2);
  layer(is('field'), pattern(tex.field, 0.45 * GS), 3, 0.92);
  layer('river', 'rgba(60,50,30,.45)', 8, 1.3);
  layer('river', pattern(tex.water, 0.5 * GS), 4, 1);
  layer('road', 'rgba(30,20,10,.32)', 5, 0.95);
  layer('road', pattern(tex.road, 0.4 * GS), 2, 0.72);

  // Bridge planks.
  g.fillStyle = '#8a6a45';
  for (const [x, y, t] of near) {
    if (t.g !== 'bridge') continue;
    g.save(); g.translate(px(isoX(x, y)), py(isoY(x, y)));
    for (let i = -3; i <= 3; i++) { g.save(); g.translate((i * TW) / 14 * GS, (-i * TH) / 14 * GS); g.fillRect(-TW * 0.32 * GS, -2 * GS, TW * 0.64 * GS, 4 * GS); g.restore(); }
    g.restore();
  }

  grade(g, W, H, 0.8, 1.04);
  return { canvas: c, worldX: r.left, worldY: r.top };
}

/** Saturation and contrast grade done per pixel, since canvas filters are missing in Safari. */
function grade(g: CanvasRenderingContext2D, W: number, H: number, sat: number, con: number) {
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
    for (let y = 0; y < map.size; y++) { const g = map.tiles[y * map.size + x].g; if (g === 'water' || g === 'bridge') { sum += y; n++; } }
    if (n) pts.push([x, sum / n]);
  }
  if (pts.length < 2) return [];
  const [a, b] = pts, [y1, z] = [pts[pts.length - 2], pts[pts.length - 1]];
  pts.unshift([a[0] - 3 * (b[0] - a[0]), a[1] - 3 * (b[1] - a[1])]);
  pts.push([z[0] + 3 * (z[0] - y1[0]), z[1] + 3 * (z[1] - y1[1])]);
  return pts.map(([x, y]) => [isoX(x, y), isoY(x, y)]);
}
