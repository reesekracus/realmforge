/**
 * Player preferences for this device: display, comfort and autosave. They are kept apart from the
 * city, so a phone and a laptop can each be set up to suit their screen.
 */
export type Graphics = 'high' | 'balanced' | 'low';
export interface Prefs {
  graphics: Graphics;
  /** Fewer animation frames, a 30 fps cap and lighter weather. */
  battery: boolean;
  fps: 30 | 60;
  /** Scale for all interface text: 1, 1.15 or 1.3. */
  text: number;
  /** Swaps overlay colours for a palette that stays apart for every kind of colour blindness. */
  colorblind: boolean;
  /** Still smoke, trees, water and townsfolk; no sliding panels. */
  reduceMotion: boolean;
  /** Seconds between autosaves while time runs. */
  autosave: number;
  /** Sound volumes from 0 to 1. */
  music: number;
  /** True once the player has chosen a music volume themselves; until then the quiet default applies. */
  musicSet?: boolean;
  effects: number;
  ambient: number;
  /** All sound off, whatever the volumes. */
  muted: boolean;
}

const KEY = 'realmforge.prefs.v1';
const systemReduce = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const lowEnd = () => (navigator.hardwareConcurrency || 8) <= 4;

export const DEFAULTS = (): Prefs => ({
  graphics: lowEnd() ? 'balanced' : 'high', battery: false, fps: 60, text: 1, colorblind: false, reduceMotion: systemReduce(),
  autosave: 60, music: 0.3, effects: 0.8, ambient: 0.6, muted: false,
});

function load(): Prefs {
  const d = DEFAULTS();
  try {
    const j = localStorage.getItem(KEY);
    if (j) {
      const p = { ...d, ...(JSON.parse(j) as Partial<Prefs>) };
      // Music was louder by default before (0.6); still on that old default means never chosen, so it gets the quieter one.
      if (!p.musicSet && p.music === 0.6) p.music = d.music;
      return p;
    }
  } catch { /* blocked storage: defaults */ }
  return d;
}

export const prefs: Prefs = load();
const listeners: ((p: Prefs, changed: keyof Prefs) => void)[] = [];

export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  if (prefs[k] === v) return;
  prefs[k] = v;
  if (k === 'music') prefs.musicSet = true;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* blocked */ }
  applyDocument();
  for (const f of listeners) f(prefs, k);
}
export function onPrefs(f: (p: Prefs, changed: keyof Prefs) => void) { listeners.push(f); }

/** Renderer pixel density for the chosen graphics quality. */
export function pixelRatio(p = prefs) {
  const dpr = window.devicePixelRatio || 1;
  const q = p.battery ? 'low' : p.graphics;
  return q === 'high' ? Math.min(dpr, 2) : q === 'balanced' ? Math.min(dpr, 1.5) : 1;
}
/** Frames a second the map may draw. */
export const frameCap = (p = prefs) => (p.battery ? 30 : p.fps);

/** Text size, motion and colour choices that the interface reads from the page itself. */
export function applyDocument() {
  const r = document.documentElement;
  r.style.setProperty('--tz', String(prefs.text));
  r.classList.toggle('still', prefs.reduceMotion);
  r.classList.toggle('cb', prefs.colorblind);
}
applyDocument();

export const TEXT_SIZES: [number, string][] = [[1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']];
/** Volume steps offered in Settings. */
export const VOLUMES: [number, string][] = [[0, 'Off'], [0.3, 'Low'], [0.6, 'Medium'], [1, 'High']];
export const AUTOSAVES: [number, string][] = [[30, '30 s'], [60, '1 min'], [180, '3 min']];
