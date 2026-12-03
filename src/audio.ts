/**
 * Music, sound effects and ambience, mixed through Web Audio so that every volume works on phones
 * too (iOS ignores an <audio> element's own volume). Nothing plays until the player first touches
 * the page, as browsers require; the whole mix goes quiet while the tab is hidden.
 *
 * Music streams from two <audio> elements that take turns, so a mood change crossfades instead
 * of cutting, and a long track never has to be decoded whole into memory. Effects and ambient
 * beds are small and are decoded once into buffers.
 */
import { onPrefs, prefs } from './prefs';

export type Sfx =
  | 'ui_tap' | 'ui_toggle' | 'ui_error' | 'ui_open' | 'ui_close'
  | 'build_wood' | 'build_stone' | 'saw' | 'road' | 'bridge' | 'demolish' | 'demolish_wood'
  | 'coin' | 'fanfare' | 'wonder' | 'bell' | 'fire' | 'flood' | 'wardrum' | 'battle' | 'cheer'
  | 'roar' | 'stone_door' | 'chest' | 'harp' | 'horn' | 'crow' | 'sack' | 'bird' | 'ships';
type Bed = 'amb_river' | 'amb_night' | 'amb_cave' | 'amb_stream' | 'amb_town' | 'amb_rain' | 'amb_wind' | 'amb_fire';
export type Mood = 'day' | 'calm' | 'danger';

/** What the player is looking at, which picks the music and the ambience. */
export interface Scene { race: string; deep: boolean; season: number; danger: boolean; people: number }

const MUSIC: Record<string, string[]> = {
  humans: ['humans_1', 'humans_2'], elves: ['elves_1', 'elves_2'], dwarves: ['dwarves_1', 'dwarves_2'], orcs: ['orcs_1', 'orcs_2'],
  calm: ['night_1', 'night_2'], danger: ['danger_1', 'danger_2'],
};
/** How loud each effect sits in the mix, before the player's own volume. */
const LEVEL: Partial<Record<Sfx, number>> = {
  ui_tap: 0.35, ui_toggle: 0.4, ui_open: 0.35, ui_close: 0.3, ui_error: 0.5, coin: 0.45, bird: 0.35, crow: 0.45,
  build_wood: 0.8, bridge: 0.8, road: 0.55, saw: 0.6, sack: 0.6, harp: 0.6, bell: 0.7, fire: 0.7,
};
const FADE = 2.5; // seconds of crossfade between tracks and moods
const GAP: [number, number] = [12, 30]; // seconds of quiet between tracks, as in a long play session

let ctx: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, sfxBus: GainNode, ambBus: GainNode;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
const lastPlayed = new Map<Sfx, number>();
let scene: Scene | null = null;
/** The music for the screen before a city opens, until a scene is set. */
let menu: string | null = null;

/** Turns the volume settings (0 to 1) into gains: an even curve, since ears hear loudness logarithmically. */
const curve = (v: number) => (v <= 0 ? 0 : v * v);
function applyVolumes(ramp = 0.15) {
  if (!ctx) return;
  const t = ctx.currentTime;
  musicBus.gain.setTargetAtTime(curve(prefs.music), t, ramp);
  sfxBus.gain.setTargetAtTime(curve(prefs.effects), t, ramp);
  ambBus.gain.setTargetAtTime(curve(prefs.ambient), t, ramp);
  master.gain.setTargetAtTime(prefs.muted ? 0 : 1, t, ramp);
}

function load(name: string): Promise<AudioBuffer | null> {
  let p = buffers.get(name);
  if (!p) {
    p = fetch(`audio/sfx/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((b) => new Promise<AudioBuffer>((ok, no) => ctx!.decodeAudioData(b, ok, no)))
      // A failed load is forgotten, so the next play tries again (a phone may have been between masts).
      .catch(() => { buffers.delete(name); return null; });
    buffers.set(name, p);
  }
  return p;
}

/* ---------- music ---------- */
interface Deck { el: HTMLAudioElement; gain: GainNode; track: string | null }
let decks: Deck[] = [];
let live = 0; // which deck is playing
let mood: Mood | null = null, list: string[] = [], turn = 0, gapTimer = 0;

function makeDeck(): Deck {
  const el = new Audio(); el.preload = 'none'; el.crossOrigin = 'anonymous';
  const gain = ctx!.createGain(); gain.gain.value = 0;
  ctx!.createMediaElementSource(el).connect(gain).connect(musicBus);
  const d: Deck = { el, gain, track: null };
  el.addEventListener('ended', () => { if (decks[live] === d) queueNext(); });
  return d;
}
/** Plays the next track of the mood on the other deck and fades the old one out. */
function playTrack(name: string) {
  if (!ctx) return;
  clearTimeout(gapTimer);
  const old = decks[live], next = decks[1 - live], t = ctx.currentTime;
  old.gain.gain.cancelScheduledValues(t); old.gain.gain.setValueAtTime(old.gain.gain.value, t); old.gain.gain.linearRampToValueAtTime(0, t + FADE);
  setTimeout(() => { if (decks[live] !== old) old.el.pause(); }, FADE * 1000 + 100);
  next.track = name; next.el.src = `audio/music/${name}.mp3`; next.el.currentTime = 0;
  next.gain.gain.cancelScheduledValues(t); next.gain.gain.setValueAtTime(0, t); next.gain.gain.linearRampToValueAtTime(1, t + FADE);
  void next.el.play().catch(() => { /* not unlocked yet: the next gesture starts it */ });
  live = 1 - live;
}
function queueNext() {
  clearTimeout(gapTimer);
  const wait = GAP[0] + Math.random() * (GAP[1] - GAP[0]);
  gapTimer = window.setTimeout(() => { turn = (turn + 1) % list.length; playTrack(list[turn]); }, wait * 1000);
}
function setMood(m: Mood, race: string) {
  const want = m === 'danger' ? MUSIC.danger : m === 'calm' ? MUSIC.calm : MUSIC[race] ?? MUSIC.humans;
  if (m === mood && want === list) return;
  mood = m; list = want; turn = Math.floor(Math.random() * list.length);
  playTrack(list[turn]);
}

/* ---------- ambience ---------- */
const beds = new Map<Bed, { src: AudioBufferSourceNode; gain: GainNode }>();
/** The level each bed should be at now, so one that finishes loading after the scene moved on starts at the new level. */
const wanted = new Map<Bed, number>();
let chirps = 0;
async function bed(name: Bed, level: number) {
  if (!ctx) return;
  wanted.set(name, level);
  const have = beds.get(name), t = ctx.currentTime;
  if (have) { have.gain.gain.setTargetAtTime(level, t, 1.2); return; }
  if (level <= 0) return;
  const b = await load(name);
  const now = wanted.get(name) ?? 0;
  if (!b || !ctx || beds.has(name) || now <= 0) return;
  const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
  const gain = ctx.createGain(); gain.gain.value = 0; gain.gain.setTargetAtTime(now, ctx.currentTime, 1.5);
  src.connect(gain).connect(ambBus); src.start(0, Math.random() * b.duration);
  beds.set(name, { src, gain });
}
function ambience(sc: Scene) {
  const winter = sc.season === 3, orc = sc.race === 'orcs';
  const want: Partial<Record<Bed, number>> = sc.deep ? { amb_cave: 0.9 }
    : winter ? { amb_wind: 0.55, ...(orc ? { amb_fire: 0.35 } : {}) }
    : orc ? { amb_fire: 0.45, amb_stream: 0.25 }
    : { amb_river: sc.race === 'elves' ? 0.5 : 0.4, ...(sc.season === 2 ? { amb_rain: 0.25 } : {}) };
  // The town's own bustle (workshops, carts and footsteps, no voices) grows with it.
  if (!sc.deep && sc.people > 60) want.amb_town = Math.min(0.45, sc.people / 2500);
  for (const k of new Set<Bed>([...beds.keys(), ...wanted.keys(), ...(Object.keys(want) as Bed[])])) void bed(k, want[k] ?? 0);
}
/** Now and then a bird, or a crow over the orcs. */
function chirp() {
  clearTimeout(chirps);
  chirps = window.setTimeout(() => {
    if (scene && !scene.deep && scene.season !== 3 && !document.hidden) play(scene.race === 'orcs' ? 'crow' : 'bird', { vol: 0.5 + Math.random() * 0.5, rate: 0.9 + Math.random() * 0.25 }, ambBus);
    chirp();
  }, (9 + Math.random() * 16) * 1000);
}

/* ---------- public ---------- */
/** Call from the first touch, click or key: browsers only let sound start from one. */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.connect(ctx.destination);
    musicBus = ctx.createGain(); sfxBus = ctx.createGain(); ambBus = ctx.createGain();
    for (const b of [musicBus, sfxBus, ambBus]) b.connect(master);
    decks = [makeDeck(), makeDeck()];
    applyVolumes(0.01);
    if (scene) setScene(scene, true); else if (menu) menuMusic(menu);
    chirp();
  }
  if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
  // Elements that have played once inside a gesture may play later without one (iOS).
  for (const d of decks) if (d.el.paused && !d.el.ended && d.track && decks[live] === d) void d.el.play().catch(() => {});
}

/** Plays an effect. Repeats of one sound closer than 80 ms are dropped, so a long drag doesn't clatter. */
export function play(name: Sfx, o: { vol?: number; rate?: number; delay?: number } = {}, bus?: GainNode) {
  if (!ctx || ctx.state !== 'running' || prefs.muted) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? 0) < 80) return;
  lastPlayed.set(name, now);
  void load(name).then((b) => {
    if (!b || !ctx) return;
    const src = ctx.createBufferSource(); src.buffer = b;
    src.playbackRate.value = o.rate ?? 0.96 + Math.random() * 0.08; // a little variety, so repeats don't sound canned
    const g = ctx.createGain(); g.gain.value = (o.vol ?? 1) * (LEVEL[name] ?? 0.7);
    src.connect(g).connect(bus ?? sfxBus); src.start(ctx.currentTime + (o.delay ?? 0));
  });
}

/** Picks the music mood and ambience for what is on screen. Cheap to call every month. */
export function setScene(sc: Scene, force = false) {
  const was = scene; scene = sc;
  if (!ctx) return;
  const m: Mood = sc.danger ? 'danger' : sc.season === 3 && sc.race !== 'orcs' ? 'calm' : 'day';
  if (force || !was || was.race !== sc.race || mood !== m) setMood(m, sc.race);
  ambience(sc);
}

/**
 * Outside a city (the Hall of Realms and the choice of people): only music, no ambience.
 * A race plays its own theme; 'hall' plays the quiet night music. The city's scene takes over when it opens.
 */
export function menuMusic(key: string) {
  menu = key;
  if (!ctx) return;
  if (key === 'hall') { if (mood !== 'calm') setMood('calm', 'humans'); }
  else setMood('day', key);
}

/** Loads the effects a player meets in the first minute, so the first build isn't silent. */
export function warm() { for (const n of ['ui_tap', 'ui_open', 'ui_close', 'build_wood', 'road', 'coin'] as const) void load(n); }

onPrefs((_, k) => { if (k === 'music' || k === 'effects' || k === 'ambient' || k === 'muted') applyVolumes(); });
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) void ctx.suspend(); else void ctx.resume();
});

/** For tests: what is playing. */
export const audioState = () => ({ ready: !!ctx, state: ctx?.state ?? 'none', mood, track: decks[live]?.track ?? null, beds: [...beds.keys()].filter((k) => (beds.get(k)!.gain.gain.value > 0.01)) });

// For automated checks before a city opens (the Hall and the choice of people).
(window as unknown as { realmforgeAudio: typeof audioState }).realmforgeAudio = audioState;
