import { Application, Assets, Container, Culler, Rectangle, Sprite, Texture } from 'pixi.js';
import { GameMap, BuildingType } from '../game/map';
import { CHUNK, GS, GroundTextures, paintChunk } from './ground';
import { TH, TW, isoX, isoY } from './iso';
import { Camera } from './camera';

const ART = 'art/';

/** Footprint width of each building in tiles, matched to the painted art. */
const WIDTH: Record<BuildingType, number> = {
  cottage: 1, farm: 1.15, market: 1, smithy: 1.1, mill: 1.15, watch: 0.9, keep: 1.7, chapel: 1.2, tower: 1.1, shrine: 1.1,
};

export interface WorldOptions {
  host: HTMLElement;
  map: GameMap;
  race: string;
  viewport: () => { left: number; top: number; width: number; height: number };
  onProgress?: (done: number, total: number) => void;
}

/** The painted isometric map: ground chunks, trees and buildings, drawn with WebGL. */
export class WorldView {
  app = new Application();
  world = new Container();
  private ground = new Container();
  private objects = new Container({ sortableChildren: true });
  camera!: Camera;
  private dirty = true;

  constructor(private o: WorldOptions) {}

  async init() {
    const { host } = this.o;
    await this.app.init({
      resizeTo: host,
      backgroundColor: 0x141a10,
      antialias: false,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
      powerPreference: 'low-power',
    });
    this.app.ticker.maxFPS = 60;
    const cv = this.app.canvas;
    cv.id = 'map';
    cv.setAttribute('aria-label', 'City map. Drag to move, pinch or scroll to zoom.');
    host.appendChild(cv);
    this.world.addChild(this.ground, this.objects);
    this.app.stage.addChild(this.world);

    this.camera = new Camera({
      el: cv, mapSize: this.o.map.size, minZoom: 0.45, maxZoom: 2.6, viewport: this.o.viewport,
      onChange: () => (this.dirty = true),
    });

    // Render only when something changed: keeps phones cool and saves battery.
    this.app.ticker.autoStart = false;
    this.app.ticker.stop();
    let last = performance.now();
    const loop = (now: number) => {
      const dt = now - last; last = now;
      this.camera.update(dt);
      if (this.dirty) { this.apply(); this.app.render(); this.dirty = false; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new ResizeObserver(() => { this.app.resize(); this.dirty = true; }).observe(host);

    this.build().catch((e) => console.error(e));
  }

  invalidate() { this.dirty = true; }

  private apply() {
    const s = this.camera.s;
    this.world.scale.set(s.z);
    this.world.position.set(-s.x, -s.y);
    const r = this.app.screen;
    Culler.shared.cull(this.world, new Rectangle(r.x, r.y, r.width, r.height), false);
  }

  private async build() {
    const { map, race } = this.o;
    const img = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = ART + src; });
    const [ground, water, road, field] = await Promise.all(['ground', 'water', 'road', 'field'].map((t) => img(`${race}_t_${t}.jpg`)));
    const tex: GroundTextures = { ground, water, road, field };

    const types = [...new Set(map.buildings.map((b) => b.type))];
    const bt = Object.fromEntries(await Promise.all(types.map(async (t) => [t, await Assets.load<Texture>(`${ART}${race}_b_${t}.webp`)])));
    const trees = await Promise.all(['tree', 'tree2'].map((t) => Assets.load<Texture>(`${ART}${race}_${t}.webp`)));
    const shadow = Texture.from(shadowCanvas());

    // Trees: two per forest tile, sized by the tile's random value.
    for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) {
      const t = map.tiles[y * map.size + x];
      if (t.g !== 'forest') continue;
      const cx = isoX(x, y), cy = isoY(x, y);
      // Jitter positions and thin the forest edge so woods read as natural, not tiled.
      const r1 = (t.v * 13.7) % 1, r2 = (t.v * 29.3) % 1, r3 = (t.v * 51.1) % 1;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => map.tiles[(y + dy) * map.size + x + dx]?.g !== 'forest' || x + dx < 0 || x + dx >= map.size).length;
      this.addTree(trees, shadow, cx - 8 + (r1 - 0.5) * 14, cy - 2 + (r2 - 0.5) * 6, 1, t.v, x + y);
      if (edge < 2 || r3 > 0.5) this.addTree(trees, shadow, cx + 9 + (r2 - 0.5) * 12, cy + 5 + (r1 - 0.5) * 6, 0.9, (t.v * 7) % 1, x + y + 0.05);
    }
    // A few lone trees in the meadows.
    for (let y = 0; y < map.size; y++) for (let x = 0; x < map.size; x++) {
      const t = map.tiles[y * map.size + x];
      if (t.g !== 'grass' || t.b >= 0 || t.v > 0.035) continue;
      this.addTree(trees, shadow, isoX(x, y) + (t.v * 300 - 5), isoY(x, y), 0.95, (t.v * 97) % 1, x + y);
    }
    // Buildings.
    for (const b of map.buildings) {
      const tx = bt[b.type] as Texture;
      const w = TW * WIDTH[b.type], h = (w * tx.height) / tx.width;
      const cx = isoX(b.x, b.y), cy = isoY(b.x, b.y);
      const sh = new Sprite({ texture: shadow, anchor: 0.5, x: cx + w * 0.06, y: cy + TH * 0.12, width: w * 0.92, height: w * 0.4, alpha: 0.75, cullable: true });
      const sp = new Sprite({ texture: tx, anchor: { x: 0.5, y: 1 }, x: cx, y: cy + (TH / 2) * 1.05, width: w, height: h, cullable: true });
      sh.zIndex = (b.x + b.y) * 10 + 0.5; sp.zIndex = (b.x + b.y) * 10 + 1;
      this.objects.addChild(sh, sp);
    }
    this.dirty = true;

    // Ground chunks, centre first, one per frame so the page stays responsive while painting.
    const n = Math.ceil(map.size / CHUNK), order: [number, number][] = [];
    for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) order.push([cx, cy]);
    const mid = (n - 1) / 2;
    order.sort((a, b) => Math.hypot(a[0] - mid, a[1] - mid) - Math.hypot(b[0] - mid, b[1] - mid));
    let done = 0;
    for (const [cx, cy] of order) {
      await nextFrame();
      const ch = paintChunk(map, tex, cx, cy);
      const sp = new Sprite({ texture: Texture.from(ch.canvas), x: ch.worldX, y: ch.worldY, scale: 1 / GS, cullable: true });
      this.ground.addChild(sp);
      this.o.onProgress?.(++done, order.length);
      this.dirty = true;
    }
  }

  private addTree(trees: Texture[], shadow: Texture, cx: number, cy: number, scale: number, v: number, depth: number) {
    const tx = trees[v > 0.5 ? 0 : 1];
    const w = (34 + v * 16) * scale, h = (w * tx.height) / tx.width;
    const sh = new Sprite({ texture: shadow, anchor: 0.5, x: cx + 5 * scale, y: cy, width: w * 0.76, height: w * 0.28, alpha: 0.55, cullable: true });
    const sp = new Sprite({ texture: tx, anchor: { x: 0.5, y: 1 }, x: cx, y: cy + w * 0.06, width: w, height: h, cullable: true });
    sh.zIndex = depth * 10 + 0.4; sp.zIndex = depth * 10 + 0.45;
    this.objects.addChild(sh, sp);
  }
}

/** A soft oval shadow, reused for every tree and building. */
function shadowCanvas() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 0.5, 0, 0);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(10,8,4,.55)'); gr.addColorStop(0.6, 'rgba(10,8,4,.3)'); gr.addColorStop(1, 'rgba(10,8,4,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return c;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
