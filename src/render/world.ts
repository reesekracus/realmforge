import { Application, Assets, Container, Culler, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import { GameMap, BuildingType } from '../game/map';
import { BRIDGE_STYLES, CHUNK, GS, GroundPainter, GroundTextures, Paint, chunkRect, packTiles, PackedMap } from './ground';
import { TH, TW, isoX, isoY, tileFromWorld } from './iso';
import { Camera, ToolHooks } from './camera';
import { Fire, Life } from './life';
import { frameCap, pixelRatio, prefs } from '../prefs';
import { FOLK, FolkKind, RAID, Walkers } from './walkers';
import type { Threat } from '../game/threats';
import { seasonTrees } from './seasonart';
import { builds, seamLeft } from '../game/catalog';
import type { Race } from '../game/races';

const ART = 'art/';

/** Art for the things of the Deep, shared by every hold. */
const DEEP_ART: Partial<Record<BuildingType, string>> = { mshaft: 'deep_mine', mhall: 'deep_farm', ore: 'deep_ore', gems: 'deep_gems', sdoor: 'deep_door' };

/** Loads a texture, falling back to the human art where a race has none of its own yet. */
async function tex(src: string, fallback?: string): Promise<Texture> {
  try { return await Assets.load<Texture>(ART + src); } catch (e) { if (!fallback) throw e; return Assets.load<Texture>(ART + fallback); }
}

/** Footprint width of each building in tiles, matched to the painted art. */
const WIDTH: Record<BuildingType, number> = {
  cottage: 1, farm: 1.15, market: 1, smithy: 1.1, mill: 1.15, watch: 0.9, keep: 1.7, chapel: 1.2, tower: 1.1, shrine: 1.1,
  well: 0.6, green: 1.1, healer: 1, inn: 1.1, school: 1.1, granary: 1,
  hunt: 1, fishery: 1, orchard: 1.1, bakery: 1, timber: 1.05, quarry: 1.1, post: 1.15, barracks: 1.15, wall: 1.02, gate: 1.08,
  mshaft: 1.15, mhall: 1.1, ore: 0.95, gems: 0.9, sdoor: 0.9,
  tollbridge: 1.1, harbour: 1.15, guildhall: 1.15, tourney: 1.15, treeloft: 1.05, windfall: 1.05, wardens: 1.05, leygrove: 1.1, quay: 1.15,
  grudge: 1.1, runeforge: 1.1, vault: 1.1, pikes: 0.8, kennels: 1.05, warcamp: 1.15, shadowforge: 1.1, wonder: 1.7,
};

export interface WorldOptions {
  host: HTMLElement;
  map: GameMap;
  race: string;
  /** 'deep' draws the dwarves' mine level: rock, tunnels, seams and darkness. */
  paint?: Paint;
  viewport: () => { left: number; top: number; width: number; height: number };
  onProgress?: (done: number, total: number) => void;
  /** The camera exists: place it before the ground has finished painting. */
  onCamera?: (c: Camera) => void;
  onTap?: (sx: number, sy: number, touch: boolean) => void;
  tool?: ToolHooks;
}

export interface PathMark { x: number; y: number; ok: boolean }

/** The painted isometric map: ground chunks, trees and buildings, drawn with WebGL. */
export class WorldView {
  app = new Application();
  world = new Container();
  private ground = new Container();
  private marks = new Graphics();
  private objects = new Container({ sortableChildren: true });
  /** The building being placed always draws on top, so it is never lost behind the town. */
  private ghostLayer = new Container();
  camera!: Camera;
  private dirty = true;
  private ready = false;
  private tex!: GroundTextures;
  private painter!: GroundPainter;
  /** The newest paint asked for each chunk: an older picture arriving late is thrown away. */
  private paintVer = new Map<string, number>();
  private bt: Partial<Record<BuildingType, Texture>> = {};
  /** Grown homes and the lord's hall as the town rises: art by name, null where a race has none yet. */
  private vt = new Map<string, Texture | null>();
  /** The lord's hall grows with the town: 1 to a town, 2 to a city, 3 from then on. */
  private hallLevel = 1;
  private levelsKey = '';
  /** Tree textures for each season: [season][variant]. */
  private trees: Texture[][] = [];
  private season = 0;
  private millHollow?: Texture;
  private overlay = new Graphics();
  /** Overlay badges that must show over the buildings: the cross on a home left out. */
  private overlayTop = new Graphics({ eventMode: 'none' });
  life!: Life;
  walkers?: Walkers;
  private ruinTex?: Texture;
  private flood = new Graphics();
  private threats: Threat[] = [];
  private fireKey = '';
  /** With reduce motion, the month progress the raid was last drawn at. */
  private stillAt = -1;
  /** Game speed (0 when paused) and how far through the month we are: walkers and raids follow it. */
  clock: () => { pace: number; progress: number } = () => ({ pace: 1, progress: 0 });
  private shadow!: Texture;
  private treeSprites = new Map<number, Sprite[]>();
  private buildingSprites: Sprite[] = [];
  /** Buildings just placed drop into place with a puff of dust: tile key to start time. */
  private drops = new Map<string, number>();
  private dropping: { key: string; sp: Sprite; sh: Sprite; y: number; sx: number; sy: number }[] = [];
  private dust = new Container({ eventMode: 'none' });
  private puffs: { sp: Sprite; t0: number; vx: number; vy: number; s0: number }[] = [];
  private chunks = new Map<string, Sprite>();
  private repaintQueue = new Set<string>();
  private painting = false;
  private ghost: Sprite[] = [];
  /** Called after every frame drawn, so DOM overlays (the cost tag) can follow the map. */
  onFrame?: () => void;

  constructor(private o: WorldOptions) {}

  get map() { return this.o.map; }

  async init() {
    const { host } = this.o;
    await this.app.init({
      resizeTo: host,
      backgroundColor: this.o.paint === 'deep' ? 0x08070a : 0x5f6b60,
      antialias: false,
      autoDensity: true,
      resolution: pixelRatio(),
      preference: 'webgl',
      powerPreference: 'low-power',
    });
    this.app.ticker.maxFPS = 60;
    const cv = this.app.canvas;
    cv.id = 'map';
    cv.setAttribute('aria-label', 'City map. Drag to move, pinch or scroll to zoom.');
    host.appendChild(cv);
    this.life = new Life(this.objects);
    this.world.addChild(this.ground, this.flood, this.overlay, this.objects, this.overlayTop, this.dust, this.life.air, this.marks, this.ghostLayer);
    this.app.stage.addChild(this.world, this.life.sky);

    this.camera = new Camera({
      el: cv, mapSize: this.o.map.size, minZoom: 0.45, maxZoom: 2.6, viewport: this.o.viewport,
      onChange: () => (this.dirty = true), onTap: this.o.onTap, tool: this.o.tool,
    });
    this.o.onCamera?.(this.camera);

    // Render only when something changed: keeps phones cool and saves battery.
    this.app.ticker.autoStart = false;
    this.app.ticker.stop();
    let last = performance.now(), lastLife = last, lastDraw = 0;
    const loop = (now: number) => {
      const dt = now - last; last = now;
      this.camera.update(dt);
      if (this.ready && now - lastLife >= this.life.frameMs) {
        const z = this.camera.s.z, sc = this.app.screen, sec = (now - lastLife) / 1000, c = this.clock();
        this.threatFx(c.progress);
        if (this.life.active) this.life.update(sec, new Rectangle(this.camera.s.x / z, this.camera.s.y / z, sc.width / z, sc.height / z), sc.width, sc.height);
        // Reduce motion: townsfolk stand still and a raid moves in a few steps, not a smooth animation.
        if (this.walkers && (this.life.active || Math.abs(c.progress - this.stillAt) >= 0.25)) {
          if (!this.life.active) this.stillAt = Math.floor(c.progress * 4) / 4;
          this.walkers.update(this.life.active ? Math.min(sec, 0.1) : 0, this.life.active ? c.pace : 0, this.life.active ? c.progress : this.stillAt, this.life.active ? now : 0);
        }
        lastLife = now; if (this.life.active || this.threats.length) this.dirty = true;
      }
      if (this.dropping.length || this.puffs.length) this.animateDrops(now);
      if (this.dirty && now - lastDraw >= 1000 / frameCap() - 4) { lastDraw = now; this.apply(); this.app.render(); this.dirty = false; this.onFrame?.(); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new ResizeObserver(() => { this.app.resize(); this.dirty = true; }).observe(host);

    await this.build();
  }

  invalidate() { this.dirty = true; }

  /**
   * Mist where the land ends: a soft haze thickens over the last few tiles and hides the hard edge
   * of the map. Painted once, small, and stretched, since it is all blur. In the Deep it is darkness.
   */
  private addMist() {
    const n = this.map.size, K = 8, pad = 6 * TW;
    const minX = isoX(0, n) - pad, maxX = isoX(n, 0) + pad, minY = -pad, maxY = isoY(n, n) + pad;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil((maxX - minX) / K); cv.height = Math.ceil((maxY - minY) / K);
    const g = cv.getContext('2d');
    if (!g) return;
    const deep = this.o.paint === 'deep';
    g.fillStyle = deep ? 'rgb(8,7,10)' : 'rgb(95,107,96)';
    g.fillRect(0, 0, cv.width, cv.height);
    // Cut the land out of the haze, inset by a few tiles and blurred, so the mist fades in at the edge.
    const inset = 3.2, P = (x: number, y: number) => [(isoX(x, y) - minX) / K, (isoY(x, y) - minY) / K] as const;
    // Rings of cut-out, each a little further in, build a smooth fade without canvas filters.
    g.globalCompositeOperation = 'destination-out';
    for (let k = 0; k <= 26; k++) {
      g.globalAlpha = k === 26 ? 1 : 0.1;
      const d = -0.5 + (inset + 0.5) * (k / 26);
      g.beginPath();
      const c = [P(d, d), P(n - d, d), P(n - d, n - d), P(d, n - d)];
      g.moveTo(...c[0]); for (const p of c.slice(1)) g.lineTo(...p); g.closePath();
      g.fill();
    }
    const sp = new Sprite({ texture: Texture.from(cv), x: minX, y: minY, width: maxX - minX, height: maxY - minY, alpha: 1, eventMode: 'none' });
    sp.zIndex = 1e9;
    this.world.addChildAt(sp, this.world.getChildIndex(this.life.air));
  }

  /** The building just placed at x, y falls the last stretch and settles with a puff of dust. */
  dropAt(x: number, y: number) {
    if (prefs.reduceMotion || !this.ready) return;
    const now = performance.now();
    this.drops.set(`${x},${y}`, now);
    const cx = isoX(x, y), cy = isoY(x, y) + TH * 0.3;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5, sp = new Sprite({ texture: this.shadow, anchor: 0.5, x: cx, y: cy, tint: 0xd9c7a2, alpha: 0 });
      sp.width = 22; sp.height = 12; this.dust.addChild(sp);
      this.puffs.push({ sp, t0: now + 260, vx: Math.cos(a) * (40 + Math.random() * 30), vy: Math.sin(a) * (18 + Math.random() * 12) - 6, s0: 0.8 + Math.random() * 0.5 });
    }
    this.dirty = true;
  }

  private animateDrops(now: number) {
    const DUR = 300;
    this.dropping = this.dropping.filter((d) => {
      const t0 = this.drops.get(d.key) ?? 0, k = Math.min(1, (now - t0) / DUR);
      if (d.sp.destroyed) return false;
      // Falls with gravity, then a small squash as it lands.
      const fall = k < 1 ? (1 - k * k) * -46 : 0, land = Math.max(0, (now - t0 - DUR) / 180);
      const squash = land > 0 && land < 1 ? Math.sin(land * Math.PI) * 0.06 : 0;
      d.sp.y = d.y + fall; d.sp.scale.set(d.sx * (1 + squash), d.sy * (1 - squash));
      d.sh.alpha = 0.75 * (0.3 + 0.7 * k);
      if (land >= 1) { d.sp.y = d.y; d.sp.scale.set(d.sx, d.sy); d.sh.alpha = 0.75; this.drops.delete(d.key); return false; }
      return true;
    });
    this.puffs = this.puffs.filter((p) => {
      const t = (now - p.t0) / 700;
      if (t < 0) return true;
      if (t >= 1) { p.sp.destroy(); return false; }
      const e = 1 - Math.pow(1 - t, 2);
      p.sp.position.set(p.sp.x + (p.vx * (1 - t)) / 60, p.sp.y + (p.vy * (1 - t)) / 60);
      p.sp.width = 22 * p.s0 * (1 + e * 1.6); p.sp.height = 12 * p.s0 * (1 + e * 1.6);
      p.sp.alpha = 0.55 * (1 - t);
      return true;
    });
    this.dirty = true;
  }

  /** After a display setting changed: sharpness, frame rate and motion. */
  applyPrefs() {
    const r = this.app.renderer;
    if (r.resolution !== pixelRatio()) r.resize(r.screen.width, r.screen.height, pixelRatio());
    this.life.setActive(!prefs.reduceMotion, r.screen.width, r.screen.height);
    this.dirty = true;
  }

  /** The tile under a point on the screen (may be off the map). */
  tileAtScreen(sx: number, sy: number) {
    const w = this.camera.toWorld(sx, sy);
    return tileFromWorld(w.x, w.y);
  }

  /** Screen position of a tile's centre. */
  tileToScreen(x: number, y: number) { return this.camera.toScreen(isoX(x, y), isoY(x, y)); }

  private apply() {
    const s = this.camera.s;
    this.world.scale.set(s.z);
    this.world.position.set(-s.x, -s.y);
    const r = this.app.screen;
    Culler.shared.cull(this.world, new Rectangle(r.x, r.y, r.width, r.height), false);
  }

  private async build() {
    const { race } = this.o;
    const deep = this.o.paint === 'deep';
    const map = this.map;
    const img = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = ART + src; });
    const [ground, water, road, field] = await Promise.all(deep ? ['cave_t.jpg', 'dwarves_t_water.jpg', 'dwarves_t_ground.jpg', 'dwarves_t_field.jpg'].map(img) : ['ground', 'water', 'road', 'field'].map((t) => img(`${race}_t_${t}.jpg`)));
    // Each race's own bridge deck; the Deep has no rivers to cross.
    const bridge = deep ? undefined : await img(`${race}_t_bridge.jpg`).catch(() => undefined);
    this.tex = { ground, water, road, field, bridge, style: BRIDGE_STYLES[race] ?? BRIDGE_STYLES.humans };
    this.painter = new GroundPainter(this.tex);
    const painterReady = this.painter.start();

    // Buildings already standing load first; the rest follow in the background for placing.
    const standing = [...new Set(map.buildings.map((b) => b.type))];
    const loadB = async (t: BuildingType) => { this.bt[t] = await tex(DEEP_ART[t] ? `${DEEP_ART[t]}.webp` : `${race}_b_${t}.webp`); };
    await Promise.all(standing.map(loadB));
    this.shadow = Texture.from(shadowCanvas());
    if (deep) {
      this.trees = [[], [], [], []];
    } else {
      const treeImgs = await Promise.all(['tree', 'tree2'].map((t) => img(`${race}_${t}.webp`)));
      this.trees = seasonTrees(treeImgs);
      // Only the human mill has a separate wheel that turns.
      if (race === 'humans') {
        if (map.buildings.some((b) => b.type === 'mill')) this.millHollow = await Assets.load<Texture>(`${ART}${race}_b_mill_hollow.webp`);
        else Assets.load<Texture>(`${ART}${race}_b_mill_hollow.webp`).then((t) => (this.millHollow = t)).catch(() => {});
      }
      const [folk, wolves, band, camp, ruin, warband, raidcamp] = await Promise.all([
        Promise.all(FOLK.map((k) => tex(`folk_${race}_${k}.webp`, `folk_${k}.webp`))),
        Promise.all(['A', 'B', 'C'].map((k) => Assets.load<Texture>(`${ART}wolf_${k}.webp`))),
        tex(`${race}_raiders.webp`, 'humans_raiders.webp'), tex(`${race}_camp.webp`, 'humans_camp.webp'), tex(`${race}_ruin.webp`, 'humans_ruin.webp'),
        // Raiders are a bigger, fiercer people than the bandits: hill warriors, or for the orcs a rival warband.
        Assets.load<Texture>(`${ART}${race}_warband.webp`).catch(() => Assets.load<Texture>(`${ART}warband.webp`)).catch(() => undefined),
        Assets.load<Texture>(`${ART}raidcamp.webp`).catch(() => undefined),
      ]);
      this.ruinTex = ruin;
      this.walkers = new Walkers(this.objects, { folk: Object.fromEntries(FOLK.map((k, i) => [k, folk[i]])) as Record<FolkKind, Texture>, wolves, band, warband, camp, raidcamp, shadow: this.shadow, scale: ({ humans: 1, elves: 1.08, dwarves: 0.8, orcs: 1.04 } as Record<string, number>)[race] ?? 1 });
    }
    // The hold's own halls in the Deep (the vault, and its Wonder) load with the Deep; other races' buildings never load.
    const below = (t: BuildingType) => !!DEEP_ART[t] || (race === 'dwarves' && (t === 'vault' || t === 'wonder'));
    const rest = (Object.keys(WIDTH) as BuildingType[]).filter((t) => !this.bt[t] && builds(race as Race, t) && (deep ? below(t) : !below(t)));
    Promise.all(rest.map(loadB)).then(() => (this.dirty = true)).catch((e) => console.error(e));

    for (let i = 0; i < map.tiles.length; i++) this.syncTrees(i);
    this.syncLifeTrees();
    this.syncBuildings();
    this.life.setWater(map.tiles.flatMap((t, i) => (t.g === 'water' ? [[isoX(i % map.size, (i / map.size) | 0), isoY(i % map.size, (i / map.size) | 0)] as [number, number]] : [])));
    this.addMist();
    this.ready = true;
    this.life.setWinter(this.season === 3 && this.o.paint !== 'deep', this.app.screen.width, this.app.screen.height);
    this.dirty = true;

    // Ground chunks, centre first, one per frame so the page stays responsive while painting.
    const n = Math.ceil(map.size / CHUNK), order: [number, number][] = [];
    for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) order.push([cx, cy]);
    const mid = (n - 1) / 2;
    order.sort((a, b) => Math.hypot(a[0] - mid, a[1] - mid) - Math.hypot(b[0] - mid, b[1] - mid));
    await painterReady;
    let done = 0;
    const packed = packTiles(map);
    // All chunks are asked for at once (the worker paints them in turn); each shows as it arrives.
    await Promise.all(order.map(async ([cx, cy]) => { await this.paint(cx, cy, false, packed); this.o.onProgress?.(++done, order.length); }));
  }

  private async paint(cx: number, cy: number, fade = false, packed?: PackedMap) {
    const key = `${cx},${cy}`, ver = (this.paintVer.get(key) ?? 0) + 1;
    this.paintVer.set(key, ver);
    const ch = await this.painter.paint(this.map, cx, cy, this.season, this.o.paint ?? 'land', packed);
    const drop = () => { if ('close' in ch.source) (ch.source as ImageBitmap).close(); };
    if (this.paintVer.get(key) !== ver) { drop(); return; }
    const old = this.chunks.get(key);
    const sp = new Sprite({ texture: Texture.from(ch.source as never), x: ch.worldX, y: ch.worldY, scale: 1 / GS, cullable: true });
    sp.on('destroyed', drop);
    this.ground.addChild(sp);
    this.chunks.set(key, sp);
    if (!old) { this.dirty = true; return; }
    if (!fade) { old.destroy({ texture: true, textureSource: true }); this.dirty = true; return; }
    // Seasons change slowly: the new picture fades in over the old one.
    sp.alpha = 0;
    const t0 = performance.now();
    const step = () => {
      sp.alpha = Math.min(1, (performance.now() - t0) / 1600);
      this.dirty = true;
      if (sp.alpha < 1) requestAnimationFrame(step); else old.destroy({ texture: true, textureSource: true });
    };
    requestAnimationFrame(step);
  }

  /** Repaints the land and retints the trees for a season (0 spring … 3 winter). */
  setSeason(sn: number) {
    // No seasons reach the Deep.
    if (this.o.paint === 'deep') return;
    if (sn === this.season || !this.ready) { this.season = sn; return; }
    this.season = sn;
    for (let i = 0; i < this.map.tiles.length; i++) this.syncTrees(i);
    this.syncLifeTrees();
    this.syncBuildings();
    this.life.setWinter(sn === 3, this.app.screen.width, this.app.screen.height);
    const n = Math.ceil(this.map.size / CHUNK), order: [number, number][] = [];
    for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) order.push([cx, cy]);
    const packed = packTiles(this.map);
    for (const [cx, cy] of order) void this.paint(cx, cy, true, packed);
  }

  /**
   * Shades tiles for a map overlay: one colour and strength per tile, or null to clear. Colour is never
   * the only sign: `mark` adds a pattern (a dot for covered ground, a cross for homes left out, hatching
   * for poor soil) so the overlay still reads in greyscale or with any colour blindness.
   */
  showOverlay(cells: { i: number; color: number; alpha: number; mark?: 'dot' | 'cross' | 'hatch' }[] | null) {
    const g = this.overlay;
    g.clear(); this.overlayTop.clear();
    if (cells) {
      const n = this.map.size, a = TW / 2, b = TH / 2;
      for (const c of cells) {
        const x = c.i % n, y = (c.i / n) | 0, cx = isoX(x, y), cy = isoY(x, y);
        g.poly([cx, cy - b, cx + a, cy, cx, cy + b, cx - a, cy]).fill({ color: c.color, alpha: c.alpha });
      }
      // Patterns go on top in one pass each, so the fills stay a single batch.
      for (const c of cells) {
        if (!c.mark) continue;
        const x = c.i % n, y = (c.i / n) | 0, cx = isoX(x, y), cy = isoY(x, y);
        if (c.mark === 'dot') g.circle(cx, cy, b * 0.16).fill({ color: 0xfffdf7, alpha: 0.75 });
        else if (c.mark === 'cross') {
          // A badge floating over the home, so the building can't hide it: the overlay colour with a white cross.
          const t = this.overlayTop, by = cy - TH * 0.9, r = TH * 0.42, k = r * 0.48;
          t.circle(cx, by, r).fill({ color: c.color, alpha: 0.95 }).stroke({ width: 3, color: 0x1e1a16, alpha: 0.9 });
          t.moveTo(cx - k, by - k).lineTo(cx + k, by + k).moveTo(cx + k, by - k).lineTo(cx - k, by + k).stroke({ width: 4, color: 0xfffdf7 });
        } else {
          // Two lines across the tile, running with the isometric grain.
          for (const t of [-0.25, 0.25]) g.moveTo(cx - a * 0.5 + a * t, cy - b * 0.5 - b * t).lineTo(cx + a * 0.5 + a * t, cy + b * 0.5 - b * t);
          g.stroke({ width: 2, color: 0x1e1a16, alpha: 0.55 });
        }
      }
    }
    this.dirty = true;
  }

  private syncLifeTrees() {
    const list: Sprite[] = [];
    for (const arr of this.treeSprites.values()) for (let i = 1; i < arr.length; i += 2) list.push(arr[i]);
    this.life.setTrees(list);
  }

  /**
   * Brings the map up to date after tiles changed: trees, buildings and the painted ground
   * around them. Ground chunks repaint one per frame; the old picture stays until the new one is ready.
   */
  refresh(changed: number[]) {
    if (!this.ready) return;
    const map = this.map;
    // Trees beside a changed tile may need to step back from a new road, or fill in again.
    const near = new Set<number>();
    for (const i of changed) {
      const x = i % map.size, y = Math.floor(i / map.size);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && x + dx < map.size && y + dy >= 0 && y + dy < map.size) near.add((y + dy) * map.size + x + dx);
    }
    for (const i of near) this.syncTrees(i);
    this.syncLifeTrees();
    this.syncBuildings();
    const n = Math.ceil(map.size / CHUNK), reach = TW * 2;
    for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
      const r = chunkRect(cx, cy);
      const hit = changed.some((i) => {
        const x = i % map.size, y = Math.floor(i / map.size), wx = isoX(x, y), wy = isoY(x, y);
        return wx > r.left - reach && wx < r.right + reach && wy > r.top - reach && wy < r.bottom + reach;
      });
      if (hit) this.repaintQueue.add(`${cx},${cy}`);
    }
    this.dirty = true;
    void this.drainRepaints();
  }

  private async drainRepaints() {
    if (this.painting) return;
    this.painting = true;
    while (this.repaintQueue.size) {
      await nextFrame();
      // Everything queued this frame goes together, sharing one copy of the map.
      const keys = [...this.repaintQueue]; this.repaintQueue.clear();
      const packed = packTiles(this.map);
      await Promise.all(keys.map((key) => { const [cx, cy] = key.split(',').map(Number); return this.paint(cx, cy, false, packed); }));
    }
    this.painting = false;
  }

  /** Puts the right trees on one tile: two per forest tile, and a few lone trees in the meadows. */
  private syncTrees(i: number) {
    const map = this.map, x = i % map.size, y = Math.floor(i / map.size), t = map.tiles[i];
    for (const s of this.treeSprites.get(i) ?? []) s.destroy();
    this.treeSprites.delete(i);
    const out: Sprite[] = [];
    const cx = isoX(x, y), cy = isoY(x, y);
    if (t.g === 'forest') {
      // Jitter positions and thin the forest edge so woods read as natural, not tiled.
      const r1 = (t.v * 13.7) % 1, r2 = (t.v * 29.3) % 1, r3 = (t.v * 51.1) % 1;
      const at = (dx: number, dy: number) => x + dx < 0 || x + dx >= map.size || y + dy < 0 || y + dy >= map.size ? undefined : map.tiles[(y + dy) * map.size + x + dx];
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => at(dx, dy)?.g !== 'forest').length;
      // A road just behind this tile would vanish under its crowns, so the trees here step back, and fewer, smaller ones stand.
      const isRoad = (dx: number, dy: number) => { const g = at(dx, dy)?.g; return g === 'road' || g === 'bridge'; };
      const roadBehind = isRoad(-1, 0) || isRoad(0, -1) || isRoad(-1, -1);
      // Tall crowns two rows in front still reach over the road.
      const roadNear = roadBehind || isRoad(-2, 0) || isRoad(0, -2) || isRoad(-2, -1) || isRoad(-1, -2) || isRoad(1, -1) || isRoad(-1, 1);
      const roadBeside = roadNear || isRoad(1, 0) || isRoad(0, 1);
      if (roadBehind) {
        out.push(...this.tree(cx + (r1 - 0.5) * 10, cy + 9, 0.74, t.v, x + y + 0.05));
      } else {
        out.push(...this.tree(cx - 8 + (r1 - 0.5) * 14, cy - 2 + (r2 - 0.5) * 6 + (roadNear ? 6 : 0), roadNear ? 0.8 : roadBeside ? 0.88 : 1, t.v, x + y));
        if (!roadBeside && (edge < 2 || r3 > 0.5)) out.push(...this.tree(cx + 9 + (r2 - 0.5) * 12, cy + 5 + (r1 - 0.5) * 6, 0.9, (t.v * 7) % 1, x + y + 0.05));
      }
    } else if (t.g === 'grass' && t.b < 0 && t.v <= 0.035) {
      out.push(...this.tree(cx + (t.v * 300 - 5), cy, 0.95, (t.v * 97) % 1, x + y));
    }
    if (out.length) this.treeSprites.set(i, out);
  }

  private syncBuildings() {
    for (const s of this.buildingSprites) s.destroy();
    this.buildingSprites = [];
    const life: { type: BuildingType; sprite: Sprite }[] = [];
    for (const b of this.map.buildings) {
      // In the Deep, what lies in unseen rock stays hidden.
      if (this.o.paint === 'deep' && !this.map.tiles[b.y * this.map.size + b.x].lit) continue;
      const lvl = b.type === 'cottage' ? b.lvl ?? 1 : b.type === 'keep' ? this.hallLevel : 1;
      const tx = b.ruin ? this.ruinTex : b.type === 'mill' && this.millHollow ? this.millHollow : b.type === 'wonder' ? this.variant(`wonder${b.stage ?? 1}`) ?? this.bt.wonder : (lvl > 1 && this.variant(`${b.type === 'keep' ? 'keep' : 'cottage'}${lvl}`)) || this.bt[b.type];
      if (!tx) continue;
      const [sh, sp] = this.buildingSprite(b.ruin ? 'cottage' : b.type, tx, b.x, b.y);
      const key = `${b.x},${b.y}`;
      if (this.drops.has(key)) { this.dropping = this.dropping.filter((d) => d.key !== key); this.dropping.push({ key, sp, sh, y: sp.y, sx: sp.scale.x, sy: sp.scale.y }); }
      if (this.season === 3) sp.tint = 0xe4ebf3;
      // A worked-out seam: dark, cold rock.
      const dry = (b.type === 'ore' || b.type === 'gems') && seamLeft(b) <= 0;
      if (dry) sp.tint = 0x3c3936;
      this.buildingSprites.push(sh, sp);
      if (!b.ruin && !dry && (b.type !== 'mill' || this.millHollow)) life.push({ type: b.type, sprite: sp });
    }
    this.life.setBuildings(life);
    this.fireKey = '';
    this.dirty = true;
  }

  /** The threats the town faces now: camps, raids, fires and floods drawn on the map. */
  setThreats(list: Threat[]) {
    this.threats = list.filter((t) => t.stage !== 'done');
    this.walkers?.setThreats(this.threats);
    this.fireKey = '';
    this.dirty = true;
  }

  /** The townsfolk follow the town: how many live here and the season. */
  setTown(people: number, season: number) {
    this.walkers?.setTown(this.map, people, season);
    // Homes that grew or slipped back, and the lord's hall rising with the town, are redrawn.
    this.hallLevel = people >= 1500 ? 3 : people >= 500 ? 2 : 1;
    const key = this.hallLevel + this.map.buildings.map((b) => (b.type === 'cottage' ? b.lvl ?? 1 : b.type === 'wonder' ? `w${b.stage ?? 1}` : '')).join('');
    if (key !== this.levelsKey && this.ready) { this.levelsKey = key; this.syncBuildings(); }
  }

  /** The art for a grown home or hall, loaded the first time it is needed. Null until it is there. */
  private variant(name: string): Texture | null {
    const hit = this.vt.get(name);
    if (hit !== undefined) return hit;
    this.vt.set(name, null);
    tex(`${this.o.race}_b_${name}.webp`).then((t) => { this.vt.set(name, t); this.syncBuildings(); }).catch(() => {});
    return null;
  }

  /** Who is walking under a point on the screen: the building they live in. */
  walkerAt(sx: number, sy: number) {
    const w = this.camera.toWorld(sx, sy);
    return this.walkers?.hit(w.x, w.y, 16 / Math.min(1, this.camera.s.z)) ?? null;
  }

  /** Fires and floods, timed to the month a threat strikes in. */
  private threatFx(p: number) {
    const fires: Fire[] = [];
    const at = (x: number, y: number, kind: Fire['kind'], w = TW): Fire => ({ x: isoX(x, y), y: isoY(x, y) + TH / 2, w, h: w * 0.9, z: (x + y) * 10 + 1, kind });
    for (const b of this.map.buildings) if (b.ruin) fires.push(at(b.x, b.y, 'smoulder'));
    let wet: { tiles: number[]; a: number } | null = null;
    for (const t of this.threats) {
      const r = t.result;
      if ((t.kind === 'bandits' || t.kind === 'raiders') && t.from && this.walkers) { const c = this.walkers.campSpot(t.from); if (t.stage === 'omen' || p < RAID.arrive) fires.push(at(c[0], c[1], 'camp', 20)); }
      if (t.stage !== 'strike' || !r) continue;
      if (t.kind === 'fire') {
        const lit = r.outcome === 'driven' ? p < 0.5 : true;
        if (lit && p > 0.02) fires.push(at(t.x, t.y, 'blaze'));
        if (r.outcome !== 'driven' && p > 0.35) for (const [x, y] of r.burned) if (x !== t.x || y !== t.y) fires.push(at(x, y, 'blaze'));
      } else if ((t.kind === 'bandits' || t.kind === 'raiders') && r.burned.length && p > RAID.fight - 0.1) {
        for (const [x, y] of r.burned) fires.push(at(x, y, 'blaze'));
      } else if (t.kind === 'flood' && r.tiles) {
        wet = { tiles: r.tiles, a: Math.min(1, p / 0.15, (1 - p) / 0.2) };
      }
      if (t.kind === 'winter') this.life.setWinter(this.season === 3, this.app.screen.width, this.app.screen.height, true);
    }
    const key = fires.map((f) => `${f.kind}${f.x},${f.y}`).join('|');
    if (key !== this.fireKey) { this.fireKey = key; this.life.setFires(fires); this.dirty = true; }
    // The flood: water spreading over the low banks.
    const g = this.flood;
    g.clear();
    if (wet && wet.a > 0) {
      const n = this.map.size, a = TW / 2, b = TH / 2, sh = Math.sin(performance.now() / 600) * 0.04;
      for (const i of wet.tiles) {
        const x = i % n, y = (i / n) | 0, cx = isoX(x, y), cy = isoY(x, y);
        g.poly([cx, cy - b, cx + a, cy, cx, cy + b, cx - a, cy]).fill({ color: 0x5f8ea8, alpha: (0.55 + sh) * wet.a });
      }
      this.dirty = true;
    }
  }

  private buildingSprite(type: BuildingType, tx: Texture, x: number, y: number): [Sprite, Sprite] {
    const w = TW * WIDTH[type], h = (w * tx.height) / tx.width;
    const cx = isoX(x, y), cy = isoY(x, y);
    const sh = new Sprite({ texture: this.shadow, anchor: 0.5, x: cx + w * 0.06, y: cy + TH * 0.12, width: w * 0.92, height: w * 0.4, alpha: 0.75, cullable: true });
    const sp = new Sprite({ texture: tx, anchor: { x: 0.5, y: 1 }, x: cx, y: cy + (TH / 2) * 1.05, width: w, height: h, cullable: true });
    sh.zIndex = (x + y) * 10 + 0.5; sp.zIndex = (x + y) * 10 + 1;
    this.objects.addChild(sh, sp);
    return [sh, sp];
  }

  private tree(cx: number, cy: number, scale: number, v: number, depth: number) {
    const set = this.trees[this.season];
    const tx = set[(v > 0.5 ? 0 : 1) + (set.length > 2 && ((v * 31) % 1) > 0.5 ? 2 : 0)];
    const w = (34 + v * 16) * scale, h = (w * tx.height) / tx.width;
    const sh = new Sprite({ texture: this.shadow, anchor: 0.5, x: cx + 5 * scale, y: cy, width: w * 0.76, height: w * 0.28, alpha: 0.55, cullable: true });
    const sp = new Sprite({ texture: tx, anchor: { x: 0.5, y: 1 }, x: cx, y: cy + w * 0.06, width: w, height: h, cullable: true });
    sh.zIndex = depth * 10 + 0.4; sp.zIndex = depth * 10 + 0.45;
    this.objects.addChild(sh, sp);
    return [sh, sp];
  }

  /* ---------- placement marks ---------- */

  /** Clears the ghost building and every highlighted tile. */
  clearMarks() {
    this.marks.clear();
    for (const s of this.ghost) s.destroy();
    this.ghost = [];
    this.dirty = true;
  }

  /** A see-through building where it would go, on a green or red tile. */
  showGhost(type: BuildingType, x: number, y: number, ok: boolean) {
    this.clearMarks();
    this.diamond(x, y, ok ? GOOD : BAD, 0.45, 1.12);
    const tx = this.bt[type];
    if (tx) {
      this.ghost = this.buildingSprite(type, tx, x, y);
      this.ghostLayer.addChild(...this.ghost);
      this.ghost[0].alpha = 0.4;
      this.ghost[1].alpha = ok ? 0.78 : 0.55;
      this.ghost[1].tint = ok ? 0xe2ffd6 : 0xffa090;
    }
    this.dirty = true;
  }

  /** Highlights each tile of a road being laid. */
  showPath(tiles: PathMark[]) {
    this.clearMarks();
    for (const t of tiles) this.diamond(t.x, t.y, t.ok ? GOOD : BAD, t.ok ? 0.55 : 0.45, 0.92);
    this.dirty = true;
  }

  /** A gold outline around the tile the player tapped. */
  select(x: number, y: number) {
    this.clearMarks();
    const a = TW / 2, b = TH / 2, cx = isoX(x, y), cy = isoY(x, y);
    this.marks.poly([cx, cy - b, cx + a, cy, cx, cy + b, cx - a, cy]).stroke({ width: 2.5, color: 0xf1cf7a, alpha: 0.95 });
    this.dirty = true;
  }

  private diamond(x: number, y: number, color: number, alpha: number, k: number) {
    const a = (TW / 2) * k, b = (TH / 2) * k, cx = isoX(x, y), cy = isoY(x, y);
    this.marks.poly([cx, cy - b, cx + a, cy, cx, cy + b, cx - a, cy]).fill({ color, alpha }).stroke({ width: 2, color: 0xfff6dc, alpha: 0.9 });
  }
}

const GOOD = 0xa8f07c, BAD = 0xf0604a;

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
