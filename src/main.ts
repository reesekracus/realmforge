import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './ui/style.css';
import './ui/forge.css';
import icons from './ui/icons.svg.html?raw';
import { BUILD, CATEGORIES, CLEAR_COST, Category, UPGRADE_COST, WONDER_COST, bedsOf, builds, MINE, MUSHROOMS, TIERS, TRADE_FOOD, nextTier, tierOf, tierRank, seamLeft } from './game/catalog';
import { BuildingType, openDoor, tileAt } from './game/map';
import { FEAST, HUNT, ORCHARD_BEARS, roadToEdge, WARLORD, warlordCost, captivesHeld, feastBlock, fearBand, feastCost, holdFeast, homeNeeds, migrate, stepMonth, TRIBUTE, welcome } from './game/sim';
import { AETHER, RITES, RiteKind, holdRite, riteBlock, riteOn, setStanding } from './game/rites';
import { FOES, HOUSE_NAMES, INFO, foeName, voice } from './game/peoples';
import { showRaceSelect, wearColours } from './race';
import { REACH, coverage, fertility, inReach } from './game/reach';
import { storyFor } from './game/stories';
import {
  Change, GameState, MonthReport, SEASONS, Tool, UndoStep, costAt, defOf, demolish, inDeep, mapOf, newGame, placeBuilding, placeRoad, placeWall, countOf, wonderStage,
  rebuild, rebuildCost, refund, roadPath, BRIDGE_COST, bridgesOn, season, undoLast, whyNot, year, hasWonder, nextStageCost, raiseWonder, wonderOf,
} from './game/state';
import { DANGER, LEVELS, RAIDS, Threat, ThreatEvent, ThreatKind, ThreatLevel, defenceAt, reportOf, sideOf, stepThreats } from './game/threats';
import { RAID } from './render/walkers';
import { RULES, Race, rules } from './game/races';
import { PathMark, WorldView } from './render/world';
import { Rectangle } from 'pixi.js';
import {
  ApiError, Clash, SlotMeta, SlotRow, Sync, account, changeCode, cleanName, fingerprint, allSaves, deleteSave, deviceName, fetchSave, local, localOnly, pack, saveNew, signOut, when,
} from './cloud';
import { showLogin } from './login';
import { creditsHtml } from './ui/credits';
import { showHall, hallHasRealms } from './hall';
import { DIRECT, FOUND, POINTER, SEED, adoptRow, isRace, metaFor, retire, saveKeyFor, session, store, thumbKeyFor } from './realms';
import { AUTOSAVES, Graphics, TEXT_SIZES, VOLUMES, onPrefs, prefs, setPref } from './prefs';
import { Sfx, audioState, play, setScene, unlock, warm } from './audio';
import { coinsTo, floatText, roll } from './ui/juice';
import { ico, paintIcons } from './ui/icons';
import { ceremony } from './ui/ceremony';
paintIcons();

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const pct = (f: number) => `${Math.round(f * 100)}%`;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

document.body.insertAdjacentHTML('afterbegin', icons);
const app = $('#app');

/* ---------- the realm, saved on this device ---------- */
/** ?race=dwarves opens (or founds) that race's city: for tests and links. */
const ASKED = new URLSearchParams(location.search).get('race');
/** The way this page was opened: a login made here, so the new realm is announced once it is drawn. */
let joined: 'created' | 'signed-in' | null = null;
/** A device signing in for the first time opens the newest city in the archive. */
async function adoptNewest(): Promise<Race | null> {
  try {
    const { rows } = await allSaves();
    const row = rows.filter((r) => !r.pending).sort((a, b) => b.updated - a.updated)[0];
    if (!row) return null;
    const { json, rev } = await fetchSave(row), race = row.meta.race ?? 'humans';
    store.set(saveKeyFor(race), json);
    new Sync(race, saveKeyFor(race)).switchTo(row.slot, rev, row.meta.label);
    return race;
  } catch { return null; }
}
/** First launch, or "Start a new realm": the login if there is none, then the race screen. */
async function chooseRealm(current: Race | null): Promise<Race> {
  const fresh = !!store.get(FOUND);
  store.del(FOUND);
  $('#loading').hidden = true;
  if (!current && !account() && !localOnly()) {
    const r = await showLogin();
    if (r === 'created' || r === 'signed-in') joined = r;
    if (r === 'signed-in') { const got = await adoptNewest(); if (got) { $('#loading').hidden = false; return got; } }
  }
  const pick = await showRaceSelect({ back: fresh && current ? `Back to ${INFO[current].city}` : undefined, start: current ?? 'humans' });
  $('#loading').hidden = false;
  if (!pick) return current!;
  await retire(pick);
  store.set(SEED, String(1 + Math.floor(Math.random() * 999983)));
  return pick;
}
/** Every launch opens in the Hall of Realms, unless the game reloaded into a city on purpose. */
async function enterHall(): Promise<Race> {
  $('#loading').hidden = true;
  for (;;) {
    const c = await showHall();
    if ('play' in c) { $('#loading').hidden = false; return c.play; }
    const pick = await showRaceSelect({ back: 'Back to the Hall of Realms', start: 'humans' });
    if (!pick) continue;
    $('#loading').hidden = false;
    await retire(pick);
    store.set(SEED, String(1 + Math.floor(Math.random() * 999983)));
    return pick;
  }
}
const direct = !!session.get(DIRECT);
session.del(DIRECT);
let START_RACE: Race | null = isRace(ASKED) ? ASKED : isRace(store.get(POINTER)) ? (store.get(POINTER) as Race) : store.get(saveKeyFor('humans')) ? 'humans' : null;
wearColours(START_RACE ?? 'humans');
// Scripted checks that load a city by hand can skip the Hall.
const skipHall = isRace(ASKED) || direct || !!store.get(FOUND) || store.get('realmforge.hall') === 'skip';
if (!skipHall && (hallHasRealms() || account())) START_RACE = await enterHall();
else if (!START_RACE || store.get(FOUND)) START_RACE = await chooseRealm(START_RACE);
const RACE: Race = START_RACE;
store.set(POINTER, RACE);
wearColours(RACE);
const SAVE_KEY = saveKeyFor(RACE);
/** Copies the city to the cloud; it always saves on this device first. */
const sync = new Sync(RACE, SAVE_KEY);
const hadCity = (() => { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } })();
// A newer copy of this city from another device is loaded before the game starts, when nothing here would be lost.
const booted = await sync.boot(hadCity);
function loadGame(): { s: GameState; resumed: boolean } {
  try {
    const j = localStorage.getItem(SAVE_KEY);
    if (j) { const s = JSON.parse(j) as GameState; if (s?.version === 1 && s.map?.tiles?.length === s.map.size * s.map.size) return { s, resumed: true }; }
  } catch { /* private mode or a damaged save: start fresh */ }
  // A new realm gets a fresh land; the very first human realm keeps the valley every player starts in.
  const seed = Number(store.get(SEED)) || 7;
  store.del(SEED);
  // A new realm starts with the fortress alone; scripted checks can ask for the older hamlet start.
  return { s: newGame(seed, RACE, store.get('realmforge.start') === 'hamlet' ? 'hamlet' : 'founding'), resumed: false };
}
const loaded = loadGame();
const s = loaded.s;
migrate(s);
s.layer = 'surface';
// The city's name is shown all over the page, so it never carries markup, whoever saved it.
if (s.city !== undefined) s.city = cleanName(s.city, 24).trim() || INFO[RACE].city;
const CITY = s.city ?? INFO[RACE].city;
/** Says a line in this race's voice: the Watch is the Wardens to elves, bandits are goblins to dwarves. */
const V = (t: string) => voice(RACE, t, CITY);
/** A building as this realm calls it, on the level in view. */
const D = (k: Tool) => defOf(s, k);
const news = (s.log ??= []);
s.paused = false;
const undo: UndoStep[] = [];
/** Set when this page is about to load another city, so the old one is not saved over it. */
let leaving = false;
/** The city itself, leaving out the crier's record and the speed: only real changes need to reach the other devices. */
const essence = () => JSON.stringify(s, (k, v) => (k === 'log' || k === 'paused' || k === 'speed' || k === 'guide' || k === 'layer' ? undefined : v));
let lastSaved = JSON.stringify(s), lastEssence = essence();
if (booted === 'adopted') sync.markSent(fingerprint(lastEssence));
function save() {
  if (leaving) return;
  const j = JSON.stringify(s);
  if (j === lastSaved) return;
  try {
    localStorage.setItem(SAVE_KEY, j); lastSaved = j;
    const e = essence();
    if (e !== lastEssence) { lastEssence = e; sync.touch(fingerprint(e)); }
  } catch { /* storage full or blocked */ }
}
addEventListener('visibilitychange', () => { if (document.hidden) { save(); void sync.push(snapshot, { keepalive: true }); } });
setInterval(() => { if (!document.hidden) void sync.push(snapshot); }, 20000);
addEventListener('online', () => void sync.push(snapshot));
addEventListener('pagehide', save);

/* ---------- saves across devices ---------- */
let thumb = '', thumbAt = 0;
/** A small painting of the town for the Saves list, taken from the map as it is now. */
function captureThumb(force = false) {
  if (!land || inDeep(s) || (!force && Date.now() - thumbAt < 60000)) return;
  try {
    const r = land.app.renderer, W = r.screen.width, H = r.screen.height;
    const c = r.extract.canvas({ target: land.app.stage, resolution: 0.35, frame: new Rectangle(0, 0, W, H) }) as HTMLCanvasElement;
    const t = document.createElement('canvas'); t.width = 192; t.height = 120;
    const k = Math.max(192 / c.width, 120 / c.height), ctx = t.getContext('2d')!;
    ctx.drawImage(c, (192 - c.width * k) / 2, (120 - c.height * k) / 2, c.width * k, c.height * k);
    thumb = t.toDataURL('image/webp', 0.72); thumbAt = Date.now();
    if (!thumb.startsWith('data:image/webp')) thumb = t.toDataURL('image/jpeg', 0.72);
    store.set(thumbKeyFor(RACE), thumb);
  } catch { /* the map is not drawn yet */ }
}
function metaOf(): SlotMeta {
  captureThumb();
  return { ...metaFor(s, RACE), ...(thumb ? { thumb } : {}) };
}
function snapshot() { return { json: JSON.stringify(s), meta: metaOf(), print: fingerprint(essence()) }; }
/** Leaves for another city (already written to its key), without saving this one over it. */
function goTo(race: Race) {
  leaving = true;
  store.set(POINTER, race);
  session.set(DIRECT, '1');
  location.href = location.pathname;
}
/** Back to the Hall of Realms: the city is made safe first. */
async function toHall() {
  await secureCity();
  leaving = true;
  location.href = location.pathname;
}
/** Before leaving this city: make sure its latest changes are safe, in the cloud or kept on this device. */
async function secureCity() {
  captureThumb(true);
  save();
  await sync.push(snapshot);
  if (sync.st.dirty) local.put(sync.st.slot, { rev: sync.st.rev, updated: Date.now(), meta: metaOf(), pending: true }, await pack(JSON.stringify(s)));
}

/** The same city was saved on another device after this one last saved: the player chooses. */
function showClash(c: Clash) {
  const wasPaused = s.paused;
  setSpeed(0);
  const here = deviceName(), there = c.meta.device === here ? `another ${here}` : `your ${c.meta.device}`;
  const sc = $('#syncS');
  sc.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="syncT"><div class="seal">${ico('device')}</div><h3 id="syncT">Saved on another device</h3>
    <p>${esc(c.meta.label ?? c.meta.city)} was played on ${esc(there)} after this ${here} last saved.</p>
    <div class="rows" style="align-self:stretch">
      <div class="row"><span><b>${esc(there[0].toUpperCase() + there.slice(1))}</b><br><span class="hint">${when(c.updated)}</span></span><b style="text-align:right">${SEASONS[c.meta.season]}, Year ${c.meta.year}<br><span class="hint">${fmt(c.meta.people)} people</span></b></div>
      <div class="row"><span><b>This ${here}</b><br><span class="hint">${when(sync.st.saved ?? Date.now())}</span></span><b style="text-align:right">${SEASONS[season(s)]}, Year ${year(s)}<br><span class="hint">${fmt(s.people)} people</span></b></div>
    </div>
    <button class="btn pri wide" id="syncNew">Load the newer city</button><button class="btn sec wide" id="syncKeep">Keep this one as a separate save</button>
    <p class="hint">Nothing is overwritten until you choose.</p></div>`;
  sc.hidden = false;
  $('#syncNew').onclick = async () => {
    $('#syncNew').textContent = 'Loading…';
    if (await sync.loadNewer()) { goTo(RACE); return; }
    $('#syncNew').textContent = "Can't reach the archive. Try again";
  };
  $('#syncKeep').onclick = () => {
    sync.keepSeparate(`${CITY} (${here})`);
    sc.hidden = true; save(); void sync.push(snapshot);
    if (!wasPaused) setSpeed(s.speed);
    toast('Kept as a separate save. The other city is in Saves.');
  };
}
sync.onClash = showClash;
sync.onStatus = () => { if (sheet === 'settings') renderSheet(); };

/** First launch: the name and code login (or play on this device for now). */
async function askLogin(canClose = false, mode?: 'create' | 'signin') {
  const wasPaused = s.paused;
  setSpeed(0);
  const r = await showLogin({ canClose, mode });
  if (r === 'created' || r === 'signed-in') {
    const b = await sync.boot(hadCity || s.month > 0 || undo.length > 0);
    if (b === 'adopted') { goTo(RACE); return; }
    if (b === 'clash' && sync.clash) showClash(sync.clash);
    else { save(); void sync.push(snapshot); }
    toast(r === 'created' ? 'Your realm is founded. It saves across your devices now.' : `Welcome back, ${account()?.name}.`);
  }
  if (!wasPaused && !sync.clash) setSpeed(s.speed);
  if (sheet === 'settings' || sheet === 'saves') renderSheet();
}

/** What next month looks like if nothing changes: drives the breakdowns and the demand meter. */
/** Next month as the city stands now: the forecast behind every number on screen. */
const forecastNow = () => stepMonth(JSON.parse(JSON.stringify(s)) as GameState);
let fc: MonthReport = forecastNow();
/**
 * The forecast is worked out in a Web Worker, so dragging the tithe or placing homes in a big city
 * never stutters. The numbers on screen catch up a moment later; a newer ask replaces an older one.
 */
let fcWorker: Worker | null = null, fcAsk = 0, fcBusy = false, fcAgain = false;
try {
  fcWorker = new Worker(new URL('./forecast.worker.ts', import.meta.url), { type: 'module' });
  fcWorker.onmessage = (e: MessageEvent<{ id: number; r?: MonthReport }>) => {
    fcBusy = false;
    if (fcAgain) { fcAgain = false; askForecast(); return; }
    if (e.data.r && e.data.id === fcAsk) { fc = e.data.r; forecastArrived(); }
  };
  fcWorker.onerror = () => { fcWorker = null; fc = forecastNow(); forecastArrived(); };
} catch { fcWorker = null; }
function askForecast() {
  if (fcBusy) { fcAgain = true; return; }
  fcBusy = true;
  try { fcWorker!.postMessage({ id: ++fcAsk, s }); } catch { fcWorker = null; fcBusy = false; fc = forecastNow(); forecastArrived(); }
}
/** Returns the forecast on hand and asks for a fresh one. */
function forecast(): MonthReport {
  if (!fcWorker) return forecastNow();
  askForecast();
  return fc;
}
/** A fresh forecast came back: bring the numbers on screen up to date, without redrawing a slider being dragged. */
function forecastArrived() {
  hud();
  if (document.getElementById('titheR')) { const g = document.getElementById('goldRows'); if (g) g.innerHTML = goldRows(fc); return; }
  if (sheet && sheet !== 'saves' && sheet !== 'settings') renderSheet();
  if (isBrowser() || !$('#build').hidden) renderCards();
}

/* ---------- layout: phone below 900 px wide, browser layout above ---------- */
const wide = matchMedia('(min-width: 900px)');
const isBrowser = () => app.classList.contains('browser');
function applyLayout() {
  app.classList.toggle('browser', wide.matches);
  openBuild(false);
  world?.invalidate();
}
wide.addEventListener('change', applyLayout);

/** The part of the screen the map is really visible in, for centring. */
function viewport() {
  const W = app.clientWidth, H = app.clientHeight;
  if (isBrowser()) return { left: 340, top: 72, width: W - 340, height: H - 72 };
  return { left: 0, top: 120, width: W, height: H - 230 };
}

/* ---------- toast ---------- */
let toastTimer = 0;
function toast(text: string, action?: { label: string; run: () => void }) {
  $('#toastT').textContent = V(text);
  const b = $<HTMLButtonElement>('#toastBtn');
  b.hidden = !action;
  if (action) { b.textContent = action.label; b.onclick = () => { action.run(); $('#toast').hidden = true; }; }
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($('#toast').hidden = true), action ? 4500 : 2800);
}

/* ---------- town crier: guided start and news ---------- */
interface Step { text: string; tab?: Category; tool?: Tool; deep?: boolean }
/** The guided start: three steps every realm shares, one in each race's own way, then a word on what to watch. */
const RACE_STEP: Record<Race, Step[]> = {
  humans: [{ text: 'A well beside the homes keeps any fire small. Place a well near the cottages.', tab: 'village', tool: 'well' }],
  elves: [{ text: 'Elves never fell a living tree for timber. Place a Windfall yard in a clearing: all built near it costs less.', tab: 'workshops', tool: 'windfall' }],
  dwarves: [{ text: 'Below the hold lies the Deep. Tap here, then cut a Mushroom hall beside the tunnel.', tab: 'deep', tool: 'mhall', deep: true }],
  orcs: [{ text: 'Orcs obey through Fear. Raise Skull pikes beside the warrens.', tab: 'defense', tool: 'pikes' }],
};
const LAST_WORD: Record<Race, string> = {
  humans: `${CITY} will grow by itself now. Tap gold, people, food or mood at the top to see why.`,
  elves: `${CITY} will grow by itself now. When the mood is high (50% in the grove, 55% later) new elves come out of the woods; below 45% they sail West. Tap mood to see why.`,
  dwarves: `${CITY} will grow by itself now. Dwarves remember every wrong: tap mood to see what weighs on them.`,
  orcs: `${CITY} will grow by itself now. Keep Fear in hand: too little and they brawl, too much and the captives revolt.`,
};
const GUIDE: Step[] = [
  RACE === 'elves' ? { text: 'Elves dwell in the living trees. Tap here, then grow a Tree-loft in the wood, beside a road.', tab: 'homes', tool: 'treeloft' } : { text: 'Families need homes. Tap here, then place a cottage beside a road.', tab: 'homes', tool: 'cottage' },
  { text: 'More mouths need more bread. Place a farmstead beside a road.', tab: 'food', tool: 'farm' },
  { text: 'Now lay a road: choose Road and drag across the meadow.', tab: 'roads', tool: 'road' },
  ...RACE_STEP[RACE],
  { text: LAST_WORD[RACE] },
];
let newsTimer = 0;
let crierAt: { x: number; y: number } | null = null;
/** The threat the crier is speaking of, if any: a tap opens what fits it. */
let crierThreat: Threat | null = null;
function crier(text: string, kind: '' | 'danger' | 'omen' = '', hold = 12000) {
  crierAt = null; crierThreat = null;
  const c = $('#crier');
  c.classList.remove('danger', 'omen', 'pulse', 'open', 'guide');
  if (kind) c.classList.add(kind);
  c.querySelector('b')!.textContent = V(text);
  clearTimeout(newsTimer);
  if (s.guide >= 0) newsTimer = window.setTimeout(showGuide, hold);
}
/** Announces news through the crier and keeps it for the Council's record. Tapping it goes to the place. */
function announce(text: string, kind: '' | 'danger' | 'omen' = '', at?: { x: number; y: number }) {
  news.push({ m: s.month, text: V(text), kind, ...(at ?? {}) });
  if (news.length > 30) news.shift();
  crier(text, kind);
  crierAt = at ?? null;
}
/** First-time tips: each is told once per realm, through the crier, after the guided start is done. */
const TIPS: Record<string, string> = {
  overlay: 'Overlays show who each service reaches. A dot is a home it covers, a cross is a home it leaves out.',
  deep: 'This is the Deep. Dig tunnels from the gate; a Mine shaft beside a gold or gem seam pays every month.',
  gold: 'The treasury is running low. Tap the gold at the top to see where it goes, and raise the tithe if you must.',
  council: 'The Council speaks for the city. Read what each advisor wants: it is the quickest way to know what to build next.',
  upgrade: 'A home grows when its family has what it needs nearby. Tap a home to see what it is waiting for.',
  water: 'Drag a road straight across the river to build a bridge, from bank to bank.',
};
function tipOnce(k: keyof typeof TIPS) {
  if (s.guide >= 0) return;
  const seen = (s.tips ??= []);
  if (seen.includes(k)) return;
  seen.push(k); save();
  crier(`Tip: ${TIPS[k]}`, 'omen', 16000);
}
function showGuide() {
  if (s.guide < 0) return;
  crier(GUIDE[s.guide].text);
  $('#crier').classList.toggle('pulse', s.guide < GUIDE.length - 1);
  $('#crier').classList.add('guide');
}
function advanceGuide(did: Tool) {
  if (s.guide < 0 || GUIDE[s.guide].tool !== did) return;
  s.guide++;
  showGuide();
}
// On phones the crier is as tall as the Need box beside it, so two lines of news fit without taking more of the map.
new ResizeObserver(() => $('#crier').style.setProperty('--needH', `${Math.round($('#needBtn').getBoundingClientRect().height)}px`)).observe($('#needBtn'));
/** On phones the crier shows two lines; a first tap on cut-off news opens the whole of it, the next tap acts on it. */
let crierShut = 0;
const crierOpen = (on: boolean) => {
  $('#crier').classList.toggle('open', on);
  clearTimeout(crierShut);
  if (on) crierShut = window.setTimeout(() => crierOpen(false), 12000);
};
$('#crier').onclick = () => {
  const cb = $('#crier'), line = cb.querySelector('b')!;
  // The guide answers the tap only while the crier is showing the guide's own words, not news that came after.
  const guiding = s.guide >= 0 && s.guide < GUIDE.length && cb.classList.contains('guide');
  if (!guiding && !cb.classList.contains('open') && line.scrollHeight > line.clientHeight + 2) { crierOpen(true); return; }
  crierOpen(false);
  if (guiding) {
    const g = GUIDE[s.guide];
    if (g.tool) {
      const go = () => { tab = g.tab!; openBuild(true); setTool(g.tool!); };
      if (g.deep && !inDeep(s)) {
        // The Deep's map paints first; then the tool is put in hand.
        setLayer('deep');
        const wait = () => (deepReady ? go() : setTimeout(wait, 100)); wait();
      } else go();
      return;
    }
    s.guide = -1; save();
    crier('Tap any building to see what it does.');
    // The Deep's tip waits until the guide is done, if the guide left the player down there.
    if (inDeep(s)) setTimeout(() => tipOnce('deep'), 5000);
    // The last word points at a number on top; open that one.
    openStat(RACE === 'humans' ? 'gold' : 'mood');
    return;
  }
  // A hard winter is about the granary, not a place on the map.
  if (crierThreat?.kind === 'winter' && !crierThreat.result) { openStat('food'); return; }
  if (crierReport != null && threats().list.some((t) => t.id === crierReport && t.result)) { openReport(crierReport); return; }
  if (crierAt && inDeep(s)) setLayer('surface');
  if (crierAt && world) {
    world.camera.centerOn(crierAt.x, crierAt.y); world.select(crierAt.x, crierAt.y);
    if ((tileAt(s.map, crierAt.x, crierAt.y)?.b ?? -1) >= 0) openStat({ ...crierAt });
    return;
  }
  if (inDeep(s)) setLayer('surface');
  world?.camera.centerOn(crossroads, crossroads - 1);
};

/* ---------- build menu ---------- */
let tab: Category = 'homes', landTab: Category = 'homes';
/** The Deep has its own build menu: tunnels, and the halls and shafts cut from the rock. */
const DEEP_TABS: [Category, string, string][] = [['deep', 'pick', 'Halls and mines'], ['roads', 'road', 'Tunnels']];
function renderTabs() {
  $('#btabs').innerHTML = (inDeep(s) ? DEEP_TABS : CATEGORIES).map(([k, i, l]) => `<button data-tab="${k}">${ico(i)}${l}</button>`).join('');
  $$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Category; renderCards(); }));
}
renderTabs();
const DEEP_ART: Partial<Record<Tool, string>> = { mshaft: 'deep_mine', mhall: 'deep_farm', ore: 'deep_ore', gems: 'deep_gems', sdoor: 'deep_door' };
const art = (k: Tool) => (k === 'road' ? (inDeep(s) ? 'art/dwarves_t_ground.jpg' : `art/${RACE}_t_road.jpg`) : DEEP_ART[k] ? `art/${DEEP_ART[k]}.webp` : `art/${RACE}_b_${k}.webp`);
const isLocked = (k: Tool) => { const d = D(k); return !!d.tier && tierRank(tierOf(s.people)) < tierRank(d.tier); };
/** The first sentence of what a building does, for the line under its name on its card. */
const blurb = (does: string) => does.split(/(?<=\.)\s/)[0];
function renderCards() {
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  const deep = inDeep(s);
  const items = (Object.keys(BUILD) as Tool[]).filter((k) => k !== 'keep' && !BUILD[k].found && !BUILD[k].auto && (k === 'road' || builds(RACE, k)) && !(k === 'wonder' && hasWonder(s)) && (deep ? k === 'road' || !!D(k).deep : !D(k).deep)
    && (tab === 'village' ? k !== 'road' : D(k).cat === tab || (deep && tab === 'deep' && k !== 'road')));
  $('#bcards').innerHTML = items.map((k) => {
    const d = D(k), locked = isLocked(k), poor = !locked && s.gold < d.cost;
    const price = locked ? ico('lock') + 'Unlocks at ' + d.tier : ico('coin') + d.cost;
    const card = `<button class="bcard${locked ? ' locked' : ''}${poor ? ' poor' : ''}" data-b="${k}" aria-pressed="${tool === k && !bridging}" title="${d.does}"><img src="${art(k)}" alt="" loading="lazy"><b>${d.name}</b><span>${price}</span><em>${blurb(d.does)}</em></button>`;
    // Bridges are roads laid over the river, so their card sits beside Road and starts the same drag.
    return k === 'road' && !deep ? card + `<button class="bcard${s.gold < BRIDGE_COST ? ' poor' : ''}" data-b="bridge" aria-pressed="${tool === 'road' && bridging}" title="Carries a road over the river, straight from bank to bank."><img src="art/${RACE}_b_bridge.webp" alt=""><b>Bridge</b><span>${ico('coin')}${BRIDGE_COST} a tile</span><em>Carries a road over the river.</em></button>` : card;
  }).join('');
  $$('[data-b]').forEach((b) => (b.onclick = () => {
    if (b.dataset.b === 'bridge') { const on = !(tool === 'road' && bridging); setTool(on ? 'road' : null, on); return; }
    const k = b.dataset.b as Tool;
    if (isLocked(k)) { const t = TIERS.find(([n]) => n === D(k).tier)!; toast(`${D(k).name} unlocks when ${CITY} reaches ${t[1]} people.`); return; }
    setTool(tool === k ? null : k);
  }));
}
function openBuild(on: boolean) {
  const b = isBrowser();
  $('#build').hidden = !on && !b;
  $('#fab').setAttribute('aria-pressed', String(on));
  $('#fab').innerHTML = ico(on ? 'close' : 'hammer', 'i l');
  $('#buildL').textContent = on ? 'Close' : 'Build';
  if (on) closeInfo();
  if (on || b) renderCards();
}
$('#buildBtn').onclick = () => { if (tool && !isBrowser()) { setTool(null); return; } openBuild($('#build').hidden); };
$('#buildClose').onclick = () => openBuild(false);

/* ---------- placing ---------- */
let tool: Tool | null = null;
/** The road tool was picked from the Bridge card: same drag, a bridge's name, picture and hint. */
let bridging = false;
let pending: { x: number; y: number } | null = null;
let drag: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;
let tag: { x: number; y: number; text: string; bad: boolean } | null = null;

function setTool(t: Tool | null, bridge = false) {
  tool = t; pending = null; drag = null; bridging = t === 'road' && bridge;
  world?.clearMarks(); setTag(null); drawOverlay();
  if (world) world.camera.placing = !!t;
  $('#placebar').hidden = !t;
  if (t) {
    closeInfo();
    if (!isBrowser()) openBuild(false);
    $<HTMLImageElement>('#pbImg').src = bridging ? `art/${RACE}_b_bridge.webp` : art(t);
    $('#pbName').textContent = bridging ? `Bridge · ${BRIDGE_COST} gold a tile` : `${D(t).name} · ${D(t).cost} gold`;
    if (bridging) hint(isBrowser() ? 'Drag across the river, bank to bank. Esc to stop.' : 'Drag across the river, bank to bank.');
    else hint(dragged(t)
      ? (isBrowser() ? `Drag across the map to ${t === 'road' ? 'lay road' : 'raise the wall'}.` : `Drag your finger across the map to ${t === 'road' ? 'lay road' : 'raise the wall'}.`)
      : (isBrowser() ? 'Click beside a road to build. Esc to stop.' : 'Tap the map where it should go.'));
    $<HTMLButtonElement>('#pbOk').disabled = true;
    $('#pbOk').style.display = dragged(t) ? 'none' : '';
    $('#fab').innerHTML = ico('close', 'i l'); $('#buildL').textContent = 'Done';
  } else if (!isBrowser()) { openBuild(false); }
  if (isBrowser() || !$('#build').hidden) renderCards();
}
function hint(text: string, bad = false) { const h = $('#pbHint'); h.textContent = text; h.classList.toggle('bad', bad); }
$('#pbCancel').onclick = () => setTool(null);
$('#pbOk').onclick = () => { if (pending && tool && !dragged(tool)) build(tool, pending.x, pending.y); };
/** Tools laid by dragging a path: roads and walls. */
function dragged(t: Tool | null): t is 'road' | 'wall' { return t === 'road' || t === 'wall'; }

function setTag(t: typeof tag) { tag = t; placeTag(); }
function placeTag() {
  const el = $('#costtag');
  if (!tag || !world) { el.hidden = true; return; }
  const p = world.tileToScreen(tag.x, tag.y);
  el.hidden = false;
  el.classList.toggle('bad', tag.bad);
  const W = app.clientWidth, half = el.offsetWidth / 2 || 40;
  el.style.left = `${Math.max(half + 8, Math.min(W - half - 8, p.x))}px`; el.style.top = `${Math.max(60, p.y - 52 * world.camera.s.z)}px`;
  $('#ctT').textContent = tag.text;
}

/** Shows where a building would go, and why not if it can't. Returns true when it can. */
function preview(t: BuildingType, x: number, y: number) {
  const why = whyNot(s, t, x, y);
  if (!tileAt(mapOf(s), x, y)) { world!.clearMarks(); setTag(null); return false; }
  world!.showGhost(t, x, y, !why);
  if (REACH[t]) drawOverlay({ type: t, x, y });
  setTag({ x, y, text: why || `${costAt(s, t, x, y)}`, bad: !!why });
  return !why;
}

function roadMarks(a: { x: number; y: number }, b: { x: number; y: number }, kind: 'road' | 'wall' = 'road') {
  let gold = s.gold, n = 0, nb = 0, cost = 0, last = '';
  const marks: PathMark[] = [];
  const path = roadPath(a, b), br = kind === 'road' && !inDeep(s) ? bridgesOn(s.map, path) : null;
  const wet = (p?: { x: number; y: number }) => !!p && tileAt(mapOf(s), p.x, p.y)?.g === 'water';
  let spanOk = false; // whether the bridge span being walked can be built whole
  for (let pi = 0; pi < path.length; pi++) {
    const p = path[pi], g = tileAt(mapOf(s), p.x, p.y)?.g, bi = p.y * s.map.size + p.x;
    // Across the river a road becomes a bridge: dearer, only straight from bank to bank, and built whole or not at all.
    if (br && g === 'water') {
      const bwhy = br.why.get(bi) ?? '';
      if (!wet(path[pi - 1])) {
        let len = 1; while (wet(path[pi + len])) len++;
        spanOk = !bwhy && len * BRIDGE_COST <= gold;
        if (spanOk) { gold -= len * BRIDGE_COST; n += len; nb += len; cost += len * BRIDGE_COST; } else last = bwhy || 'Not enough gold for the whole bridge';
      }
      marks.push({ ...p, ok: spanOk });
      continue;
    }
    const k: Tool = kind === 'wall' && g === 'road' ? 'gate' : kind;
    const why = whyNot(s, k, p.x, p.y);
    if (why === 'Already a road' || why === 'Off the map' || (kind === 'wall' && why === 'Already built here')) continue;
    const c = costAt(s, k, p.x, p.y) + (kind === 'wall' && g === 'forest' ? CLEAR_COST : 0);
    const ok = (!why || why === 'Not enough gold') && c <= gold;
    if (ok) { gold -= c; n++; cost += c; } else last = why || 'Not enough gold';
    marks.push({ ...p, ok });
  }
  return { marks, n, nb, cost, last };
}
function showRoad() {
  if (!drag || !world) return;
  const kind = tool === 'wall' ? 'wall' : 'road';
  const r = roadMarks(drag.a, drag.b, kind);
  world.showPath(r.marks);
  setTag(r.marks.length ? { ...drag.b, text: r.n ? `${r.nb ? `Bridge of ${r.nb}${r.n > r.nb ? ` + ${r.n - r.nb} road` : ''}` : `${r.n} ${kind}${r.n > 1 ? 's' : ''}`} · ${r.cost}` : r.last, bad: !r.n } : null);
}

const toolHooks = {
  down(sx: number, sy: number) {
    if (!dragged(tool)) return false;
    const t = world!.tileAtScreen(sx, sy);
    drag = { a: t, b: t }; showRoad();
    return true;
  },
  move(sx: number, sy: number) {
    if (!drag) return;
    const t = world!.tileAtScreen(sx, sy);
    if (t.x === drag.b.x && t.y === drag.b.y) return;
    drag.b = t; showRoad();
  },
  up() {
    if (!drag) return;
    const path = roadPath(drag.a, drag.b).filter((p) => tileAt(mapOf(s), p.x, p.y));
    const kind = tool === 'wall' ? 'wall' : 'road';
    const r = roadMarks(drag.a, drag.b, kind);
    drag = null; world!.clearMarks(); setTag(null);
    if (kind === 'wall') {
      const ch = placeWall(s, path, undo);
      if (!ch) { toast(r.last || 'Nothing to build there'); play('ui_error'); return; }
      play('build_stone');
      changed(ch, `${ch.tiles.length} ${D('wall').name.toLowerCase()} raised`);
      return;
    }
    const ch = placeRoad(s, path, undo);
    if (!ch?.bridges && path.some((p) => tileAt(mapOf(s), p.x, p.y)?.g === 'water')) setTimeout(() => tipOnce('water'), 1500);
    if (!ch) { toast(r.last || 'Nothing to build there'); play('ui_error'); return; }
    play(ch.bridges ? 'bridge' : inDeep(s) ? 'demolish' : 'road');
    changed(ch, inDeep(s) ? 'Tunnel dug' : ch.bridges ? `Bridge built across the river${ch.tiles.length > ch.bridges ? `, with ${ch.tiles.length - ch.bridges} ${ch.tiles.length - ch.bridges > 1 ? 'tiles' : 'tile'} of road` : ''}` : ch.tiles.length > 1 ? `${ch.tiles.length} roads laid` : 'Road laid');
    if (ch.found?.length) foundInDeep(ch.found);
    advanceGuide('road');
  },
  cancel() { drag = null; world?.clearMarks(); setTag(null); },
  hover(sx: number, sy: number) {
    if (!tool || drag || !world) return;
    const t = world.tileAtScreen(sx, sy);
    if (dragged(tool)) {
      const r = roadMarks(t, t, tool);
      world.showPath(r.marks);
      setTag(r.marks.length ? { ...t, text: r.n ? `${r.cost}` : r.last, bad: !r.n } : null);
    } else preview(tool, t.x, t.y);
  },
};

function build(t: BuildingType, x: number, y: number) {
  const why = whyNot(s, t, x, y);
  const gold0 = s.gold, ch = why ? null : placeBuilding(s, t, x, y, undo);
  if (!ch) { toast(why || 'Can’t build there'); play('ui_error'); return; }
  play(buildSound(t));
  (ch.deep ? deepView : land)?.dropAt(x, y);
  if (s.gold < gold0) floatText(goldChip(), `−${fmt(gold0 - s.gold)}`);
  pending = null;
  $<HTMLButtonElement>('#pbOk').disabled = true;
  hint(isBrowser() ? 'Click to build another, or Esc to stop.' : 'Tap to place another, or ✕ when done.');
  changed(ch, `${D(t).name} built`);
  advanceGuide(t);
}

/** After anything on the map changed: redraw, recount, save, offer undo. */
function changed(ch: Change, msg: string | null) {
  (ch.deep ? deepView : land)?.refresh(ch.tiles);
  world?.clearMarks(); setTag(null);
  if (undo.length > 60) undo.shift();
  if (msg) toast(msg, { label: 'Undo', run: doUndo });
  fc = forecast(); hud(); save(); drawOverlay();
  land?.setTown(s.people, season(s));
  if (isBrowser() || !$('#build').hidden) renderCards();
  if (sheet) renderSheet();
}
function doUndo() {
  const ch = undoLast(s, undo);
  if (!ch) { toast('Nothing to undo'); return; }
  changed(ch, null);
  toast(`Undone: ${ch.label}`);
}
$('#undoBtn').onclick = doUndo;

function onTap(sx: number, sy: number, touch: boolean) {
  if (!world) return;
  const { x, y } = world.tileAtScreen(sx, sy);
  if (tool && tool !== 'road') {
    if (!touch) { build(tool, x, y); return; }
    // On touch: the first tap shows the ghost, tapping it again (or Build) places it.
    if (pending && pending.x === x && pending.y === y && !whyNot(s, tool, x, y)) { build(tool, x, y); return; }
    pending = { x, y };
    const ok = preview(tool, x, y);
    $<HTMLButtonElement>('#pbOk').disabled = !ok;
    hint(ok ? `${costAt(s, tool, x, y)} gold. Tap Build, or tap it again.` : whyNot(s, tool, x, y) || 'Off the map', !ok);
    return;
  }
  if (tool) return;
  const folk = inDeep(s) ? null : world.walkerAt(sx, sy);
  if (folk) { world.select(folk.x, folk.y); openBuilding(folk.x, folk.y); return; }
  const t = tileAt(mapOf(s), x, y);
  if (t && t.b >= 0 && (!inDeep(s) || t.lit)) { world.select(x, y); openBuilding(x, y); }
  else if (t && (t.g === 'road' || t.g === 'bridge')) { world.select(x, y); openRoad(x, y); }
  else { world.clearMarks(); closeInfo(); }
}

/* ---------- time ---------- */
/** One month at 1×: 20 seconds, so a year takes about four minutes (in line with other city builders). */
const MONTH_MS = 20000;
let acc = 0, lastT = performance.now(), running = false, savedAt = lastT;
function frame(now: number) {
  const dt = Math.min(250, now - lastT); lastT = now;
  if (running && !s.paused && !document.hidden) {
    acc += dt * s.speed;
    if (acc >= MONTH_MS) { acc -= MONTH_MS; month(); }
    raidNews(acc / MONTH_MS);
    if (now - savedAt >= prefs.autosave * 1000) { savedAt = now; save(); }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/** The treasury chip in view: the HUD's, or the build menu's when the menu covers the HUD. */
const goldChip = () => $<HTMLElement>('[data-stat=gold]');
const drySeams = () => s.deep ? s.deep.buildings.filter((b) => (b.type === 'ore' || b.type === 'gems') && seamLeft(b) <= 0).length : 0;
function month() {
  const gold0 = s.gold, dry0 = drySeams();
  const tier0 = tierOf(s.people), sn0 = season(s), fear0 = s.mood, rite0 = s.rite && s.rite.until > s.month ? s.rite.kind : null, away0 = !!s.warband;
  const r = stepMonth(s);
  // A new month: last month's building can no longer be taken back, only pulled down.
  undo.length = 0;
  fc = forecast();
  const tier1 = tierOf(s.people), sn1 = season(s);
  if (tierRank(tier1) > tierRank(tier0)) {
    const opened = (Object.keys(BUILD) as Tool[]).filter((k) => D(k).tier === tier1).map((k) => D(k).name);
    play('fanfare');
    announce(`${CITY} is now a ${tier1}!${opened.length ? ' New to build: ' + opened.join(', ') + '.' : ''}`, 'omen');
    ceremony({ race: RACE, kicker: `${CITY} is now a`, title: tier1, line: opened.length ? `New to build: ${opened.join(', ')}` : undefined });
  } else if (r.food.fed < 1) announce('People are going hungry. Build farmsteads, or a mill on the river.', 'danger');
  else if (s.gold < 0 && RACE === 'orcs') announce('The war chest is empty and the thugs go unpaid. Fear is slipping: raise the tribute, or pull down what costs most.', 'danger');
  else if (s.gold < 0) announce(rules(s).econ.debt ? 'The treasury is empty and wages go unpaid. Folk are angry: raise the tithe, or pull down what costs most.' : 'The treasury is empty. Raise the tithe or build market stalls.', 'danger');
  else if (s.gold < 150 && !(s.tips ?? []).includes('gold')) tipOnce('gold');
  else if (s.map.buildings.some((b) => (b.lvl ?? 1) > 1) && !(s.tips ?? []).includes('upgrade')) tipOnce('upgrade');
  else if (sn1 !== sn0 && sn1 === 3) {
    const months = s.people ? s.stores / s.people : 9;
    announce(months >= 3 ? 'Winter has come. Nothing grows, but the granary is full enough.' : 'Winter has come and the granary is low. Build farmsteads before spring.', months >= 3 ? '' : 'danger');
  } else if (sn1 !== sn0 && sn1 === 0) announce(`Spring returns to ${CITY}. The fields are being sown.`);
  else if (sn1 !== sn0 && sn1 === 2) announce('Autumn. The harvest is coming in, the biggest of the year.');
  else if (r.people.births > 0 && s.month % 3 === 1) {
    const homesList = s.map.buildings.filter((b) => b.type === 'cottage' || b.type === 'farm');
    const b = homesList[(s.month * 7919) % Math.max(1, homesList.length)];
    if (b) announce(`A child was born to ${storyFor(s, b).title.replace(/^The /, 'the ')}.`, '', { x: b.x, y: b.y });
  } else if (r.people.settlers >= 3 && s.month % 3 === 2) announce(`${r.people.settlers} settlers arrived on the road and found homes.`);
  if (RACE === 'orcs') {
    // Fear has three bands; the crier calls out each crossing.
    const [INFIGHTING, TERROR] = fearBand(s);
    if (fear0 >= INFIGHTING && s.mood < INFIGHTING) announce('Fear is slipping. Brawls break out in the warrens and the captives watch for their chance.', 'danger');
    else if (fear0 <= TERROR && s.mood > TERROR) announce('Terror grips the horde. Workers slip away into the wastes, and the captives stir.', 'danger');
    else if ((fear0 < INFIGHTING || fear0 > TERROR) && s.mood >= INFIGHTING && s.mood <= TERROR) announce('The horde is obedient again.');
  }
  if (s.offer && s.offer.until - s.month === 3) newcomers();
  stepNews(r, rite0, away0);
  if (drySeams() > dry0) {
    announce('A seam in the Deep has run dry. The miners need a fresh one: dig on.', 'danger');
    deepView?.refresh(s.deep!.buildings.filter((b) => (b.type === 'ore' || b.type === 'gems') && seamLeft(b) <= 0).map((b) => b.y * s.deep!.size + b.x));
  }
  const hr = r.people.horror;
  if (hr) {
    if (hr[0] >= 0) deepView?.refresh([hr[1] * s.deep!.size + hr[0]]);
    play('roar', { rate: 0.6 });
    announce(`Something came up from below the open door. ${hr[2]} miners are gone${hr[0] >= 0 ? `, and the ${D(s.deep!.buildings[tileAt(s.deep!, hr[0], hr[1])!.b].type).name.toLowerCase()} lies wrecked` : ''}. ${countOf(s, 'barracks') ? 'More barracks would keep it at bay.' : tierRank(tierOf(s.people)) >= tierRank('City') ? 'Build a barracks to keep it at bay.' : 'Once we are a City, barracks will keep it at bay.'}`, 'danger');
  }
  if (r.people.rising) {
    const [x, y, freed, killed] = r.people.rising;
    if (x >= 0) land?.refresh([y * s.map.size + x]);
    play('roar', { rate: 0.9 });
    announce(`The captives have risen! ${freed} broke out${killed ? `, killing ${killed} orc${killed === 1 ? '' : 's'}` : ''}${x >= 0 ? `, and fired the ${D(s.map.buildings[tileAt(s.map, x, y)!.b].type).name.toLowerCase()}` : ''}. More spike towers or captive pits would hold them.`, 'danger', x >= 0 ? { x, y } : undefined);
  }
  if (r.people.revolt) {
    const [x, y] = r.people.revolt;
    land?.refresh([y * s.map.size + x]);
    announce('The orcs have turned on their masters and put a building to the torch! Raise their Fear.', 'danger', { x, y });
  }
  if (sn1 !== sn0) land?.setSeason(sn1);
  onThreats(stepThreats(s));
  if (r.people.leaving > 0 && RACE === 'elves' && s.month % 4 === 0) play('ships', { vol: 0.6 });
  sound();
  land?.setTown(s.people, sn1);
  hud();
  if (s.gold - gold0 >= 1) coinsTo(goldChip(), Math.round((s.gold - gold0) / 15));
  if (sheet && sheet !== 'saves') renderSheet();
  if (isBrowser() || !$('#build').hidden) renderCards();
}

onPrefs((_, k) => {
  for (const v of [land, deepView]) v?.applyPrefs();
  if (k === 'colorblind') drawOverlay();
  if (k === 'text') { world?.invalidate(); placeTag(); }
});

function setSpeed(sp: GameState['speed'] | 0) {
  if (sp === 0) s.paused = true; else { s.paused = false; s.speed = sp; }
  const b = $('#speedBtn');
  b.querySelector('.ibtn')!.innerHTML = ico(s.paused ? 'pause' : s.speed === 1 ? 'play' : 'fast');
  b.querySelector('span:not(.ibtn):not(.kbd)')!.textContent = s.paused ? 'Paused' : `Speed ${s.speed}×`;
  b.setAttribute('aria-label', s.paused ? 'Time is paused. Tap to resume.' : `Speed ${s.speed}×. Tap to change.`);
  $('#speedBtn .ibtn').setAttribute('aria-pressed', String(s.paused));
  if (sheet === 'settings') renderSheet();
}
$('#speedBtn').onclick = () => setSpeed(s.paused ? 1 : s.speed === 3 ? 0 : ((s.speed + 1) as 2 | 3));

/* ---------- HUD ---------- */
function hud() {
  roll($('#sGold'), Math.round(s.gold));
  roll($('#bGold'), Math.round(s.gold));
  roll($('#sPeople'), Math.round(s.people));
  $('#sFood').textContent = pct(fc.food.fed);
  $('#atmo').className = inDeep(s) ? 'deep' : `s${season(s)}`;
  $('#sMood').textContent = `${s.mood}%`;
  $('[data-stat=gold]').classList.toggle('bad', s.gold < 0);
  $('[data-stat=food]').classList.toggle('bad', fc.food.fed < 1);
  const [INFIGHTING, TERROR] = fearBand(s);
  $('[data-stat=mood]').classList.toggle('bad', RACE === 'orcs' ? s.mood < INFIGHTING || s.mood > TERROR : s.mood < 40);
  $('#date').textContent = `${tierOf(s.people)}${s.race && s.race !== 'humans' ? ' of ' + rules(s).name : ''} · ${SEASONS[season(s)]}, Year ${year(s)}`;
  const bars = $$('#needBtn .tr i'), d = fc.demand;
  [d.homes, d.markets, d.workshops].forEach((v, i) => (bars[i].style.height = `${Math.max(6, v)}%`));
}

/* ---------- sheets: stat breakdowns, buildings, settings ---------- */
type SheetKind = 'gold' | 'people' | 'food' | 'mood' | 'need' | 'settings' | 'saves' | 'council' | 'credits' | { x: number; y: number } | { report: number };
let sheet: SheetKind | null = null;
function openStat(k: SheetKind) { if (!isBrowser()) openBuild(false); if (tool) setTool(null); sheet = k; renderSheet(); }
/** The login code stays shown while Settings is open, even as the sheet redraws each month. */
let codeShown = false;
function closeInfo() { if (!$('#info').hidden) play('ui_close'); sheet = null; codeShown = false; $('#info').hidden = true; }
$('#infoClose').onclick = () => { closeInfo(); world?.clearMarks(); };
$$('[data-stat]').forEach((b) => (b.onclick = () => openStat(b.dataset.stat as SheetKind)));
$('#needBtn').onclick = () => openStat('need');
$('#bannerBtn').onclick = () => openStat('people');
$('#setBtn').onclick = () => openStat('settings');
function openBuilding(x: number, y: number) { openStat({ x, y }); }
function openReport(id: number) { openStat({ report: id }); }
function openRoad(x: number, y: number) { openStat({ x, y }); }

const row = (label: string, v: string, cls = '') => `<div class="row${cls === 'tot' ? ' tot' : ''}"><span>${label}</span><b class="${cls === 'tot' ? '' : cls}">${v}</b></div>`;
const tip = (text: string) => `<div class="tip">${ico('alert')}<span>${text}</span></div>`;
const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'dn' : '');

function renderSheet() {
  if (!sheet) return;
  const r = fc;
  let title = '', body = '';
  if (sheet === 'gold') {
    title = 'Treasury';
    body = `<div class="big">${fmt(s.gold)} <small>gold</small></div>
      <div class="rows" id="goldRows">${goldRows(r)}</div>
      <div><div class="slab"><span>${RACE === 'orcs' ? 'Tribute' : 'Tithe'}</span><b id="titheV">${s.tithe}%</b></div>
      <input type="range" id="titheR" min="0" max="20" step="1" value="${s.tithe}" aria-label="${RACE === 'orcs' ? 'Tribute' : 'Tithe'} rate"></div>
      ${RACE === 'orcs' ? `<p class="hint" style="margin:0">Tribute feeds Fear as well as the war chest: each point above 8% adds ${TRIBUTE.per} Fear, up to ${TRIBUTE.cap}%. Above ${TRIBUTE.cap}% the horde grumbles at the warchief’s cut, and each point costs ${TRIBUTE.over} Fear. Fall into debt and the thugs go unpaid: Fear drops 15.</p>` : `<p class="hint" style="margin:0">People accept a tithe up to 8%. Above that their mood falls${rules(s).econ.tithe[1] > rules(s).econ.tithe[0] ? ', faster with every point' : ''}; below it they cheer.${rules(s).econ.debt ? ' Fall into debt and wages go unpaid: mood drops 15, settlers stop coming and families start to leave.' : ''}</p>`}`;
  } else if (sheet === 'people') {
    const nt = nextTier(s.people), t = tierOf(s.people);
    const lo = TIERS.find(([n]) => n === t)![1];
    title = `${CITY}, a ${t}`;
    body = `<div class="big">${fmt(s.people)} <small>people</small></div>
      ${nt ? `<div><div class="slab"><span>Next: ${nt[0]}</span><b>${fmt(s.people)} / ${fmt(nt[1])}</b></div><div class="meter"><i style="width:${Math.min(100, ((s.people - lo) / (nt[1] - lo)) * 100)}%"></i></div></div>` : ''}
      <div class="rows">
        ${row('Families', fmt(r.people.families))}
        ${row('Children · adults · elders', `${fmt(r.people.kids)} · ${fmt(r.people.adults)} · ${fmt(r.people.elders)}`)}
        ${row('Homes', `${fmt(r.homes)} beds`)}
        ${row('Working age', `${fmt(r.workers)} for ${fmt(r.jobs)} jobs`)}
        ${row('Births next month', signed(r.people.births), cls(r.people.births))}
        ${s.race === 'orcs' ? row('Captives in the pens', fmt(s.captives ?? 0)) + row('Guarded by towers and pits', fmt(captivesHeld(s)), (s.captives ?? 0) > captivesHeld(s) ? 'dn' : '') + row('Captives taken / escaped', `${signed(r.people.taken ?? 0)} / ${signed(-(r.people.escaped ?? 0))}`) : row('Settlers arriving', signed(r.people.settlers), cls(r.people.settlers))}
        ${row('Deaths', signed(-r.people.deaths), cls(-r.people.deaths))}
        ${s.warband ? row('Away with the warband', fmt(s.warband.n)) : ''}
        ${row('Children coming of age', fmt(r.people.grownUp))}
        ${row(RACE === 'orcs' ? 'Fled into the wastes' : 'Leaving', signed(-r.people.leaving), cls(-r.people.leaving))}
        ${Object.entries(s.kin ?? {}).map(([k, n]) => row(`${INFO[k as Race].tag} living among us`, fmt(n ?? 0))).join('')}
      </div>
      ${tip(r.homes <= s.people ? 'Every home is full. Build cottages so families can grow.' : s.mood < 50 ? 'Settlers only come when mood is above 50%.' : 'Free homes and a happy town bring settlers.')}`;
  } else if (sheet === 'food') {
    const months = s.people ? s.stores / s.people : 0;
    title = 'Food';
    body = `<div class="big">${pct(r.food.fed)} <small>fed</small></div>
      <div class="rows">
        ${row(`Grown in ${SEASONS[r.food.season].toLowerCase()}`, fmt(r.food.grown))}
        ${row('Eaten each month', fmt(r.food.eaten))}
        ${row('In the granary', `${fmt(s.stores)} (${months.toFixed(1)} months)`)}
        ${row('Farmsteads', fmt(r.food.farms))}
        ${row('Soil and fields', r.food.farms ? pct(r.food.soil) : 'none')}
        ${row('Mill bonus', r.food.millBonus ? `+${Math.round((r.food.millBonus / Math.max(1, r.food.farms)) * 100)}%` : 'none')}
        ${row(`${D('smithy').name} tools`, r.food.toolBonus ? `+${pct(r.food.toolBonus)}` : 'none')}
        ${r.food.bakeBonus ? row(`${D('bakery').name} bonus`, `+${Math.round((r.food.bakeBonus / Math.max(1, r.food.farms)) * 100)}%`) : ''}
        ${r.food.hunted || countOf(s, 'hunt') ? row(`Game from the ${D('hunt').name.toLowerCase()}s`, fmt(r.food.hunted ?? 0)) : ''}
        ${r.food.fished || countOf(s, 'fishery') ? row(`Catch from the ${D('fishery').name.toLowerCase()}s`, fmt(r.food.fished ?? 0)) : ''}
        ${countOf(s, 'orchard') ? row(`${D('orchard').name}s bearing`, fmt(r.food.fruit ?? 0)) : ''}
        ${countOf(s, 'kennels') ? row('Game run down by the wargs', fmt(r.food.wargs ?? 0)) : ''}
        ${riteOn(s, 'harvest') ? row('Blessed harvest', '+20%', 'up') : ''}
        ${s.deep ? row('Glowcaps from the mushroom halls', fmt(r.food.mushrooms ?? 0)) : ''}
        ${RACE === 'dwarves' ? row('Bought from lowland traders', `${fmt(r.food.bought ?? 0)} for ${fmt(r.gold.trade ?? 0)} gold`) : ''}
      </div>
      ${tip(RACE === 'dwarves' ? `The foothills grow little. Each ${D('market').name} buys up to ${TRADE_FOOD} food a month, and mushroom halls in the Deep grow ${MUSHROOMS} glowcaps a month, winter too.` : r.food.season === 3 ? 'Nothing grows in winter. The town lives on what the granary holds.' : 'Autumn brings the biggest harvest. Store enough for three winter months.')}`;
  } else if (sheet === 'mood') {
    const total = Math.max(5, Math.min(100, r.mood.reduce((n, [, v]) => n + v, 0)));
    const fear = rules(s).spirit === 'fear';
    title = fear ? 'Fear' : 'Mood';
    const [INFIGHTING, TERROR] = fearBand(s);
    const band = s.mood < INFIGHTING ? 0 : s.mood > TERROR ? 2 : 1;
    const walking = (s.warlord ?? -1) > s.month;
    body = `<div class="big">${s.mood}% <small>${fear ? 'fear of the warchief' : 'content'}</small></div>
      ${fear ? `<div class="band" aria-label="Fear bands">${['Infighting', 'Obedient', 'Terror'].map((l, i) => `<span class="${i === band ? 'on' : ''}">${l}${i === 0 ? ` &lt;${INFIGHTING}` : i === 2 ? ` &gt;${TERROR}` : ''}</span>`).join('')}</div>` : ''}
      <div class="rows">${r.mood.map(([l, v], i) => row(l, i === 0 ? `${v}` : signed(v), i === 0 ? '' : cls(v))).join('')}
      ${row('Heading towards', `${total}%`, 'tot')}</div>
      ${fear ? `<button class="btn sec wide" id="warlordBtn"${walking || s.gold < warlordCost(s) ? ' disabled' : ''}>${ico('fear', 'i s')}${walking ? `The Warlord walks the pits until ${SEASONS[Math.floor((s.warlord! % 12) / 3)]}` : `Summon the Warlord · ${fmt(warlordCost(s))} gold`}</button>` : ''}
      ${tip(({ humans: 'Below 35% families start to leave. Above 50% settlers arrive.', elves: 'Elves are slow to change their minds. Below 45% they begin to sail West, and never return. Above 55% others come out of the woods (50% while the grove is a hamlet).', dwarves: 'Dwarves remember: ruins and raids weigh twice as long. Below 30% they leave. A full treasury and mood above 50% draw kin from other holds.', orcs: 'Overseers, the Black Tower, skull pikes, the Warlord and tribute up to 12% raise Fear; tribute above 12%, an empty war chest, a lost fight, full bellies and restless captives lower it. Below 30% the orcs brawl and captives escape, below 15% they burn. Above 85% workers flee and captives revolt.' } as Record<Race, string>)[s.race ?? 'humans'])}`;
  } else if (sheet === 'need') {
    const d = r.demand;
    const list: [string, string, number, string, string][] = [
      ['home', 'Homes', d.homes, '#7FB069', 'Families want cottages to move into.'],
      ['market', 'Markets', d.markets, '#E0B354', 'Each stall serves 40 people and earns fees.'],
      ['hammer', 'Workshops', d.workshops, '#C9785A', 'Idle hands want work: a smithy or a mill.'],
    ];
    const top = [...list].sort((a, b) => b[2] - a[2])[0];
    title = 'What the city needs';
    body = `<div>${list.map(([i, l, v, c, p]) => `<div class="drow">${ico(i)}<div class="meter"><i style="width:${v}%;background:${c}"></i></div><b>${v}</b><p>${l}: ${p}</p></div>`).join('')}</div>
      ${tip(`Most wanted right now: ${top[1].toLowerCase()}.`)}`;
  } else if (sheet === 'council') {
    tipOnce('council');
    title = 'The Council';
    body = council(r).map(([i, who, text, f]) => `<div class="adv">${f ? face(f) : `<i>${ico(i)}</i>`}<div><b>${who}</b><p>${text}</p></div></div>`).join('')
      + (news.length ? `<div class="slab" style="margin-top:6px"><span>The crier’s record</span></div><div class="rows">${news.slice(-6).reverse().map((n) => row(n.text, `${SEASONS[Math.floor((n.m % 12) / 3)]} ${Math.floor(n.m / 12) + 1}`)).join('')}</div>` : '');
  } else if (sheet === 'settings') {
    title = 'Settings';
    const seg = (key: string, opts: [string | number, string][], cur: string | number, label: string) =>
      `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button data-pref="${key}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
    const tog = (key: string, on: boolean, label: string, note: string) =>
      `<div class="opt"><span>${label}<br><span class="hint">${note}</span></span><button class="tog" data-pref="${key}" data-v="${on ? 0 : 1}" aria-pressed="${on}" aria-label="${label}"></button></div>`;
    // Volumes saved before the steps were fixed light up the nearest step.
    const near = (v: number) => VOLUMES.reduce((a, [w]) => (Math.abs(w - v) < Math.abs(a - v) ? w : a), VOLUMES[0][0]);
    const lvNote = threats().level === 'peaceful' ? 'Peaceful turns off raids and wolves. Fires, floods and hard winters still happen, gently.' : threats().level === 'gentle' ? 'Gentle: threats come half as often and bands are smaller.' : threats().level === 'harsh' ? 'Harsh: threats come more often and bands are bigger.' : 'Every threat is warned before it arrives. Peaceful turns raids off.';
    body = `${loginBlock()}
      <div class="sgroup"><div class="slab"><span>Game</span></div>
        <div class="opt"><span>Speed</span>${seg('speed', [[0, 'Pause'], [1, '1×'], [2, '2×'], [3, '3×']], s.paused ? 0 : s.speed, 'Game speed')}</div>
        <div class="opt"><span>Threats<br><span class="hint">${lvNote}</span></span>${seg('level', (Object.keys(LEVELS) as ThreatLevel[]).map((k) => [k, LEVELS[k].name]), threats().level, 'Threat level')}</div>
        <div class="opt"><span>Autosave<br><span class="hint">Also saved after everything you build.</span></span>${seg('autosave', AUTOSAVES, prefs.autosave, 'Autosave every')}</div></div>
      <div class="sgroup"><div class="slab"><span>Sound</span></div>
        ${tog('muted', !prefs.muted, 'All sound', prefs.muted ? 'All sound is off.' : 'Music, effects and the sounds of the land.')}
        <div class="opt"><span>Music</span>${seg('music', VOLUMES, near(prefs.music), 'Music volume')}</div>
        <div class="opt"><span>Effects<br><span class="hint">Building, alarms and buttons.</span></span>${seg('effects', VOLUMES, near(prefs.effects), 'Effects volume')}</div>
        <div class="opt"><span>Ambience<br><span class="hint">River, birds, wind and the murmur of the town.</span></span>${seg('ambient', VOLUMES, near(prefs.ambient), 'Ambience volume')}</div>
        <p class="hint">All music and sounds are free to use. Every composer is named under Credits.</p></div>
      ${installBlock()}
      <div class="sgroup"><div class="slab"><span>Display</span></div>
        <div class="opt"><span>Graphics<br><span class="hint">${prefs.graphics === 'high' ? 'Sharpest map, for newer devices.' : prefs.graphics === 'balanced' ? 'A little softer, and lighter on the phone.' : 'Softest map, for older phones.'}</span></span>${seg('graphics', [['high', 'High'], ['balanced', 'Balanced'], ['low', 'Low']], prefs.graphics, 'Graphics quality')}</div>
        ${tog('battery', prefs.battery, 'Battery saver', 'Fewer frames, lighter weather and smoke. The town still lives.')}
        <div class="opt"><span>Frame rate</span>${seg('fps', [[30, '30 fps'], [60, '60 fps']], prefs.battery ? 30 : prefs.fps, 'Frame rate')}</div>
        <div class="opt"><span>Text size</span>${seg('text', TEXT_SIZES, prefs.text, 'Text size')}</div>
        ${tog('colorblind', prefs.colorblind, 'Colorblind colours', 'Overlays use blue and orange, which stay apart for every kind of colour blindness. Patterns are always on.')}
        ${tog('reduceMotion', prefs.reduceMotion, 'Reduce motion', 'Stills smoke, trees, water, snow and townsfolk, and stops sliding panels.')}</div>
      ${isBrowser() ? `<div class="sgroup"><div class="slab"><span>Keys</span></div><p class="hint keys"><span class="kbd">B</span> build <span class="kbd">R</span> road <span class="kbd">O</span> overlays <span class="kbd">C</span> Council <span class="kbd">P</span> settings <span class="kbd">Space</span> pause <span class="kbd">1 2 3</span> speed <span class="kbd">Ctrl Z</span> undo <span class="kbd">Esc</span> cancel <span class="kbd">WASD</span> move <span class="kbd">+ −</span> zoom <span class="kbd">Tab</span> moves between buttons</p></div>` : ''}
      <div class="btnrow stack"><button class="btn sec" id="guideBtn">Show the guide again</button><button class="btn sec" id="creditsBtn">Credits</button><button class="btn sec" id="resetBtn">Start a new realm</button><button class="btn sec" id="hallBtn">Hall of Realms</button></div>`;
  } else if (sheet === 'credits') {
    title = 'Credits';
    body = `${creditsHtml()}
      <div class="btnrow"><a class="btn sec" href="audio/CREDITS.txt" target="_blank" rel="noopener">Sound files</a><button class="btn sec" id="backSet">Settings</button></div>`;
  } else if (sheet === 'saves') {
    title = 'Saves';
    body = `<div id="savesList"><p class="hint">Gathering your saves…</p></div>
      <button class="btn pri wide" id="saveNewBtn" style="margin-top:4px">${ico('save', 'i s')}Save as a new slot</button>`;
    void fillSaves();
  } else if ('report' in sheet) {
    const id = sheet.report, th = threats().list.find((t) => t.id === id);
    if (!th?.result) return closeInfo();
    const rp = reportOf(th), bad = th.result.outcome !== 'driven' && th.kind !== 'winter';
    title = rp.title;
    body = `<div class="verdict${bad ? ' bad' : ''}">${rp.head}</div>
      <div class="rows">${rp.rows.map(([l, v]) => row(l, v, v !== '0' && v !== '0 gold' ? 'dn' : '')).join('')}</div>
      ${rp.helped.length ? `<div><div class="slab"><span>What helped</span></div><ul class="helped">${rp.helped.map((h) => `<li>${h}</li>`).join('')}</ul></div>` : ''}
      <div class="adv">${face('captain')}<div><b>The Captain of the Watch</b><p>${rp.advice}</p></div></div>
      <div class="btnrow">${th.result.burned.some(([x, y]) => s.map.buildings.some((b) => b.x === x && b.y === y && b.ruin)) ? '<button class="btn pri" id="rebuildAll">Rebuild</button>' : ''}<button class="btn sec" id="showIt">Show it</button></div>`;
  } else {
    const { x, y } = sheet, m = mapOf(s), t = tileAt(m, x, y);
    if (!t) return closeInfo();
    const found = t.b >= 0 ? BUILD[m.buildings[t.b].type].found : false;
    if (found) {
      const b = m.buildings[t.b], d = D(b.type), seam = b.type !== 'sdoor';
      const worked = seam && m.buildings.some((o) => o.type === 'mshaft' && Math.abs(o.x - b.x) + Math.abs(o.y - b.y) === 1);
      title = d.name;
      const left = seam ? seamLeft(b) : 0;
      body = `<div class="story"><img src="${art(b.type)}" alt=""${seam && left <= 0 ? ' style="filter:grayscale(.85) brightness(.55)"' : ''}><div><p class="fam" style="margin:0 0 4px">${seam ? (left <= 0 ? 'Worked out. Nothing is left in it.' : worked ? `A mine shaft is working it. About ${fmt(left)} gold is left.` : `Waiting for a mine shaft. About ${fmt(left)} gold lies in it${b.rich ? ', the richest in the mountain' : ''}.`) : 'Shut fast. Cold air seeps under it.'}</p><p class="hint" style="margin:0">${d.does}</p></div></div>
        ${seam ? (worked || left <= 0 ? '' : `<p class="hint" style="margin:0">Dig a tunnel beside it, then build a Mine shaft next to the seam: ${b.type === 'gems' ? MINE.gems : MINE.ore} gold a month until it runs dry.</p>`)
        : `<div class="lines"><p>The oldest runes in the hold. Beyond it lie the richest seams any dwarf has dreamed of: twice the gold of any seam this side.</p><p>The elders say it was shut for a reason. Once it opens, things will come up from below to wreck shafts and take miners, until the Throne Hall is finished. Each barracks (from City) halves how often.</p></div>
          <div class="btnrow"><button class="btn sec" id="doorBtn">${ico('lock', 'i s')}Open the Sealed Door</button></div>`}`;
    } else if (t.b >= 0 && m.buildings[t.b].ruin) {
      const b = m.buildings[t.b], d = D(b.type), st = storyFor(s, b), cost = rebuildCost(b.type);
      title = d.homes && st.title !== d.name ? `Ruins of ${st.title.replace(/^The /, 'the ')}’s home` : `Ruins of the ${d.name.toLowerCase()}`;
      body = `<div class="story"><img class="ruinimg" src="art/${RACE}_ruin.webp" alt=""><div><p class="fam" style="margin:0 0 4px">${inDeep(s) ? 'Wrecked by what came up from below.' : 'Burned, and standing empty.'}</p><p class="hint" style="margin:0">A ruin houses no one and does no work. Rebuilding costs half the price of new.</p></div></div>
        <div class="btnrow"><button class="btn pri" id="rebuildBtn"${s.gold < cost ? ' disabled' : ''}>Rebuild · ${cost} gold</button><button class="btn sec" id="demoBtn">Clear ruins</button></div>`;
    } else if (t.b >= 0) {
      const b = m.buildings[t.b], st = storyFor(s, b), lvl = b.lvl ?? 1;
      const house = b.type === 'cottage' ? HOUSE_NAMES[RACE][lvl - 1] : '';
      const d = house ? { ...D(b.type), name: house, homes: bedsOf(b), does: `Home for a family of up to ${bedsOf(b)}.` } : D(b.type);
      title = st.title;
      body = `<div class="story"><img src="${b.type === 'wonder' ? `art/${RACE}_b_wonder${b.stage ?? 1}.webp` : house && lvl > 1 ? `art/${RACE}_b_cottage${lvl}.webp` : b.type === 'keep' && s.people >= 500 ? `art/${RACE}_b_keep${s.people >= 1500 ? 3 : 2}.webp` : art(b.type)}" alt=""><div>${st.people ? `<p class="fam" style="margin:0 0 4px">${st.people}</p>` : ''}<p class="hint" style="margin:0">${st.people && st.title !== d.name ? d.name + '. ' : ''}${d.does}</p></div></div>
        ${house ? homeLadder(b, lvl) : ''}
        ${b.type === 'green' ? feastButton() : ''}
        ${b.type === 'wonder' ? wonderPanel(b) : ''}
        ${b.type === 'shrine' || b.type === 'leygrove' ? ritePanel() : ''}
        ${workNote(b)}
        <div class="lines">${st.lines.map((l) => `<p>${l}</p>`).join('')}</div>
        <dl class="kv">
          ${b.type === 'mshaft' ? `<dt>Mines</dt><dd>${(() => { const sm = m.buildings.find((o) => (o.type === 'ore' || o.type === 'gems') && Math.abs(o.x - b.x) + Math.abs(o.y - b.y) === 1); return !sm ? 'nothing: no seam beside it' : seamLeft(sm) <= 0 ? 'nothing: the seam is worked out' : `${D(sm.type).name.toLowerCase()}, ${Math.min(MINE[sm.type as 'ore' | 'gems'], seamLeft(sm))} gold a month, about ${fmt(seamLeft(sm))} left`; })()}</dd>` : ''}
          ${d.homes ? `<dt>Houses</dt><dd>${d.homes} people</dd>` : ''}
          ${d.jobs ? `<dt>Workers</dt><dd>${d.jobs} needed, ${pct(r.staffing)} staffed</dd>` : ''}
          <dt>Upkeep</dt><dd>${d.upkeep ? `${d.upkeep} gold a month` : 'none'}</dd>
        </dl>
        ${b.type === 'keep' || b.type === 'wonder' ? '' : `<div class="btnrow"><button class="btn sec" id="demoBtn">Demolish · +${refund(b.type)} gold</button></div>`}`;
    } else if (t.g === 'road' && inDeep(s)) {
      title = 'Tunnel';
      body = `<p class="fam" style="margin:0">${D('road').does}</p><p class="hint" style="margin:0">Tunnels cost nothing to keep up.</p>
        <div class="btnrow"><button class="btn sec" id="demoBtn">Fill it in · +${refund('road', true)} gold</button></div>`;
    } else if (t.g === 'bridge') {
      title = 'Bridge';
      body = `<p class="fam" style="margin:0">Carries the road over the river. Townsfolk, carts and the Watch cross it like any road.</p><p class="hint" style="margin:0">Bridges cost ${BRIDGE_COST} gold a tile to build and nothing to keep up. Floods pass under them.</p>
        <div class="btnrow"><button class="btn sec" id="demoBtn">Take down the bridge · +${Math.floor(BRIDGE_COST / 2)} gold a tile</button></div>`;
    } else if (t.g === 'road') {
      title = 'Road';
      body = `<p class="fam" style="margin:0">${D('road').does}</p><p class="hint" style="margin:0">Every 25 road tiles cost 1 gold a month to keep up.</p>
        <div class="btnrow"><button class="btn sec" id="demoBtn">Remove road · +${refund('road')} gold</button></div>`;
    } else return closeInfo();
  }
  $('#infoT').textContent = V(title);
  $('#infoB').innerHTML = V(body);
  if ($('#info').hidden) play('ui_open');
  $('#info').hidden = false;

  // Wire the controls inside.
  const range = document.getElementById('titheR') as HTMLInputElement | null;
  if (range) range.oninput = () => {
    s.tithe = Number(range.value); fc = forecast();
    $('#titheV').textContent = `${s.tithe}%`; $('#goldRows').innerHTML = goldRows(fc); hud(); save();
  };
  $$('[data-pref]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.pref!, v = b.dataset.v!;
    if (k === 'speed') setSpeed(Number(v) as 0 | 1 | 2 | 3);
    else if (k === 'level') setLevel(v as ThreatLevel);
    else if (k === 'graphics') setPref('graphics', v as Graphics);
    else if (k === 'battery' || k === 'colorblind' || k === 'reduceMotion') setPref(k, v === '1');
    else if (k === 'fps') { setPref('battery', false); setPref('fps', Number(v) as 30 | 60); }
    else if (k === 'text' || k === 'autosave') setPref(k, Number(v));
    else if (k === 'music' || k === 'effects' || k === 'ambient') { setPref(k, Number(v)); if (k === 'effects') play('ui_tap', { vol: 2 }); }
    else if (k === 'muted') setPref('muted', v === '0');
    if (sheet === 'settings') { const y = $('#infoB').scrollTop; renderSheet(); $('#infoB').scrollTop = y; document.querySelector<HTMLElement>(`[data-pref="${k}"][aria-pressed="true"]`)?.focus(); }
  }));
  const rb = document.getElementById('rebuildBtn');
  if (rb && typeof sheet === 'object' && 'x' in sheet) {
    const { x, y } = sheet;
    rb.onclick = () => { const ch = rebuild(s, x, y, undo); if (ch) changed(ch, `${ch.label} rebuilt`); else toast('Not enough gold'); };
  }
  const ra = document.getElementById('rebuildAll');
  if (ra && typeof sheet === 'object' && 'report' in sheet) {
    const th = threats().list.find((t) => sheet && typeof sheet === 'object' && 'report' in sheet && t.id === sheet.report);
    ra.onclick = () => {
      // Raids burn the surface: rebuild there, whichever level is in view.
      if (inDeep(s)) setLayer('surface');
      const done: number[] = [];
      for (const [x, y] of th?.result?.burned ?? []) { const ch = rebuild(s, x, y, undo); if (ch) done.push(...ch.tiles); }
      if (done.length) changed({ tiles: done, label: 'Rebuilt' }, `${done.length} rebuilt`); else toast('Not enough gold to rebuild');
    };
  }
  const si = document.getElementById('showIt');
  if (si && typeof sheet === 'object' && 'report' in sheet) {
    const th = threats().list.find((t) => sheet && typeof sheet === 'object' && 'report' in sheet && t.id === sheet.report);
    si.onclick = () => { if (!th) return; closeInfo(); if (inDeep(s)) setLayer('surface'); world?.camera.centerOn(th.x, th.y); world?.select(th.x, th.y); };
  }
  const demo = document.getElementById('demoBtn');
  if (demo && typeof sheet === 'object' && 'x' in sheet) {
    const { x, y } = sheet;
    demo.onclick = () => {
      const t = tileAt(mapOf(s), x, y), b = t && t.b >= 0 ? mapOf(s).buildings[t.b] : null;
      const ch = demolish(s, x, y, undo);
      if (ch) { play(b && buildSound(b.type) === 'build_wood' ? 'demolish_wood' : 'demolish'); closeInfo(); changed(ch, `${ch.label} removed`); }
    };
  }
  const hb = document.getElementById('hallBtn') as HTMLButtonElement | null;
  if (hb) hb.onclick = () => { hb.disabled = true; hb.textContent = 'Saving…'; void toHall(); };
  const reset = document.getElementById('resetBtn');
  if (reset) reset.onclick = () => {
    if (reset.dataset.armed) {
      // The realm being played stays in Saves; the new one gets a save of its own.
      void secureCity().then(() => { store.set(FOUND, '1'); goTo(RACE); });
      return;
    }
    reset.dataset.armed = '1'; reset.textContent = `Tap again: ${CITY} stays in Saves`;
  };
  wireLogin();
  const wl = document.getElementById('warlordBtn');
  if (wl) wl.onclick = summonWarlord;
  const fb = document.getElementById('feastBtn');
  if (fb) fb.onclick = () => { if (holdFeast(s)) { play('cheer'); toast(RACE === 'orcs' ? 'The horde gorges itself' : 'The feast begins on the green'); fc = forecast(); hud(); save(); renderSheet(); } };
  const wb = document.getElementById('wonderBtn');
  if (wb) wb.onclick = () => {
    const why = raiseWonder(s);
    if (why) { toast(why); play('ui_error'); return; }
    play('wonder');
    // A Wonder's stone is set: the undo list can't take it back.
    undo.length = 0;
    const w = wonderOf(s)!, nm = D('wonder').name;
    (s.deep && s.deep.buildings.includes(w) ? deepView : land)?.refresh([w.y * mapOf(s).size + w.x]);
    announce(w.stage === 3 ? `${nm} is finished! ${WONDER_DONE[RACE]}` : `${nm} rises to its ${w.stage === 2 ? 'second' : 'third'} stage.`, 'omen', { x: w.x, y: w.y });
    closeInfo();
    ceremony({ race: RACE, kicker: w.stage === 3 ? 'A Wonder is finished' : `The Wonder rises · stage ${w.stage} of 3`, title: nm, line: w.stage === 3 ? WONDER_DONE[RACE] : undefined });
    fc = forecast(); hud(); save(); renderSheet();
  };
  $$('[data-rite]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.rite as RiteKind, why = holdRite(s, k);
    if (why) { toast(why); play('ui_error'); return; }
    play('harp'); play('chest', { delay: 0.25 });
    announce(`${RITES[k].name}. ${RITE_SAY[k]}`, 'omen');
    fc = forecast(); hud(); save(); renderSheet();
  }));
  const stand = document.getElementById('standBtn');
  if (stand) stand.onclick = () => { setStanding(s, !s.rite?.standing); play('harp'); save(); renderSheet(); };
  const door = document.getElementById('doorBtn');
  if (door) door.onclick = () => {
    if (!door.dataset.armed) { door.dataset.armed = '1'; door.innerHTML = `${ico('alert', 'i s')}Tap again: it cannot be shut`; return; }
    const ch = openDoor(s.deep!, s.month);
    deepView?.refresh(ch); closeInfo(); fc = forecast(); hud(); save();
    announce('The Sealed Door grinds open. The richest seams in the mountain lie beyond, and far below, something has woken.', 'omen');
  };
  const gb = document.getElementById('guideBtn');
  if (gb) gb.onclick = () => { s.guide = 0; closeInfo(); showGuide(); save(); };
  const cr = document.getElementById('creditsBtn'); if (cr) cr.onclick = () => { openStat('credits'); $('#infoB').scrollTop = 0; };
  const bs = document.getElementById('backSet'); if (bs) bs.onclick = () => { openStat('settings'); $('#infoB').scrollTop = 0; };
  const ib = document.getElementById('installBtn');
  if (ib) ib.onclick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice; installPrompt = null;
    if (outcome === 'accepted') announce(`${CITY} is on your home screen now, and plays without a connection.`);
    if (sheet === 'settings') renderSheet();
  };
}

/* ---------- install to the home screen, and play offline ---------- */
interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let installPrompt: InstallPrompt | null = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e as InstallPrompt; if (sheet === 'settings') renderSheet(); });
window.addEventListener('appinstalled', () => { installPrompt = null; if (sheet === 'settings') renderSheet(); });
// Only the built game is cached, so development always sees fresh code.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const reg = () => { void navigator.serviceWorker.register('sw.js').catch(() => { /* plays online only */ }); };
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
}
function installBlock() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const note = installed() ? 'Realmforge is installed. It opens full screen and plays without a connection; saves reach your archive when you are back online.'
    : installPrompt ? 'Add Realmforge to your home screen. It opens full screen and plays without a connection.'
    : ios ? 'In Safari, tap Share, then Add to Home Screen. Realmforge then opens full screen and plays without a connection.'
    : 'Your browser can install Realmforge from its menu (Install app, or Add to Home screen). It then plays without a connection.';
  return `<div class="sgroup"><div class="slab"><span>Home screen</span></div><p class="hint">${note}</p>${installPrompt && !installed() ? `<button class="btn pri wide" id="installBtn">${ico('home', 'i s')}Install Realmforge</button>` : ''}</div>`;
}

function syncLine() {
  if (!account()) return `${CITY} is saved on this device only.`;
  if (sync.status === 'saving') return 'Saving to your realm archive…';
  if (sync.status === 'conflict') return 'Waiting for you to choose which city to keep.';
  if (sync.status === 'offline') return 'Saved on this device. It will reach your archive when you are back online.';
  return sync.st.dirty || !sync.st.cloudAt ? 'Saved on this device. It goes to your archive in a moment.' : `Saved to your archive ${when(sync.st.cloudAt)}.`;
}
function loginBlock() {
  const a = account();
  const saves = `<button class="btn ghost" id="savesBtn">${ico('save', 'i s')}Saves</button>`;
  return `<div><div class="slab"><span>Login and saves</span></div>
    ${a ? `<div class="opt"><span><b>${esc(a.name)}</b><br><span class="hint">Code <span id="codeV">${codeShown ? esc(a.code) : '••••'}</span></span></span><span style="display:flex;gap:4px"><button class="btn ghost" id="showCode">${ico('eye', 'i s')}<span>${codeShown ? 'Hide' : 'Show'}</span></button>${saves}</span></div>`
    : `<div class="opt"><span>Playing on this device only<br><span class="hint">A login lets you play ${CITY} on any phone or browser.</span></span>${saves}</div>
      <button class="btn sec wide" id="loginBtn" style="margin-top:8px">${ico('user', 'i s')}Create a login or sign in</button>`}
    <p class="hint" style="margin:8px 0 0" id="syncLine">${syncLine()}</p>
    ${a ? `<div id="codeBox"><button class="btn ghost wide" id="codeBtn">${ico('lock', 'i s')}Change my code</button></div><button class="btn ghost wide" id="signOutBtn">Sign out of this device</button>` : ''}</div>`;
}
function wireLogin() {
  const sc = document.getElementById('showCode');
  if (sc) sc.onclick = () => {
    codeShown = !codeShown;
    $('#codeV').textContent = codeShown ? account()?.code ?? '' : '••••';
    sc.querySelector('span')!.textContent = codeShown ? 'Hide' : 'Show';
  };
  const sb = document.getElementById('savesBtn');
  if (sb) sb.onclick = () => openStat('saves');
  const lb = document.getElementById('loginBtn');
  if (lb) lb.onclick = () => { closeInfo(); void askLogin(true); };
  const cb = document.getElementById('codeBtn');
  if (cb) cb.onclick = () => {
    const box = $('#codeBox');
    box.innerHTML = `<div class="opt"><span>New 4-digit code<br><span class="hint">Every other device signs in again with it.</span></span><span style="display:flex;gap:4px"><input id="codeNew" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-label="New 4-digit code" style="width:5.5em;text-align:center;font-size:18px;letter-spacing:.2em"><button class="btn sec" id="codeSave">Save</button></span></div><p class="hint" id="codeMsg" style="margin:4px 0 0" role="status"></p>`;
    const inp = $('#codeNew') as HTMLInputElement, go = $('#codeSave') as HTMLButtonElement, msg = $('#codeMsg');
    inp.focus();
    inp.oninput = () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 4); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
    go.onclick = async () => {
      const code = inp.value;
      if (!/^\d{4}$/.test(code)) { msg.textContent = 'The code is four digits.'; return; }
      go.disabled = true;
      try {
        await changeCode(code);
        codeShown = true;
        msg.textContent = '';
        const cv = document.getElementById('codeV'); if (cv) cv.textContent = code;
        const sc2 = document.getElementById('showCode')?.querySelector('span'); if (sc2) sc2.textContent = 'Hide';
        box.innerHTML = `<p class="hint" style="margin:8px 0 0">Your code is now <b>${code}</b>. Write it down. Other devices will ask for it.</p>`;
      } catch (x) {
        go.disabled = false;
        const b = x instanceof ApiError ? x.body ?? {} : {};
        const left = b.left === undefined ? '' : b.left === 1 ? ' One try left before the gate is barred.' : ` ${b.left} tries left.`;
        msg.textContent = b.error === 'taken' ? `That code can't be used with this name. Choose another.${left}`
          : b.error === 'locked' ? `Too many tries. Wait ${Math.ceil((b.wait ?? 180) / 60)} min and try again.`
          : b.error === 'wrong' ? 'This device has an old code. Sign out and sign in again first.'
          : b.error === 'signed-out' ? 'This device was signed out. Sign in again first.'
          : "Can't reach your archive. Try again online.";
      }
    };
  };
  const so = document.getElementById('signOutBtn');
  if (so) so.onclick = async () => {
    if (!so.dataset.armed) { so.dataset.armed = '1'; so.textContent = 'Tap again to sign out'; return; }
    so.textContent = 'Saving first…';
    save(); await sync.push(snapshot);
    if (sync.st.dirty || local.list().some((r) => r.pending)) {
      delete so.dataset.armed; so.textContent = "Can't reach your archive yet. Try again online";
      return;
    }
    await signOut(); goTo(RACE);
  };
}

/** The Saves sheet: the city in play, then every other save, newest first. */
async function fillSaves() {
  const { rows, online } = await allSaves();
  const el = document.getElementById('savesList');
  if (sheet !== 'saves' || !el) return;
  const list = rows.filter((r) => r.slot !== sync.st.slot).sort((a, b) => b.updated - a.updated);
  const art = (m: SlotMeta) => `url(${m.thumb ?? `art/${m.race ?? 'humans'}_art.jpg`})`;
  const line = (m: SlotMeta, t: number) => `${SEASONS[m.season]}, Year ${m.year} · ${fmt(m.people)} people · ${when(t)}`;
  const me = metaOf();
  el.innerHTML = (!account() ? '<p class="hint">Saves are kept on this device. Create a login in Settings to reach them from any device.</p>'
    : !online ? '<p class="hint">Offline: showing the saves kept on this device.</p>' : '')
    + `<div class="slot"><i style="background-image:${art(me)}"></i><div><b>${esc(sync.st.label ?? CITY)}</b><span class="tag2">Playing now</span><span>${line(me, sync.st.saved ?? Date.now())}</span></div></div>`
    + list.map((r) => `<div class="slot" data-slot="${esc(r.slot)}"><i style="background-image:${art(r.meta)}"></i><div><b>${esc(r.meta.label ?? r.meta.city)}</b>${r.slot.startsWith('auto') || !r.meta.label ? '<span class="tag2">Autosave</span>' : ''}${r.pending ? '<span class="tag2">Not uploaded yet</span>' : ''}<span>${line(r.meta, r.updated)}${r.meta.race && r.meta.race !== 'humans' ? ' · ' + RULES[r.meta.race].name : ''}</span></div>
      <button class="ibtn del" aria-label="Delete this save">${ico('close', 'i s')}</button><button class="btn sec load">Load</button></div>`).join('')
    + (list.length ? '' : `<p class="hint">No other saves yet. Save as a new slot to keep a copy of ${CITY} as it is now.</p>`);
  el.querySelectorAll<HTMLElement>('[data-slot]').forEach((div) => {
    const row = list.find((r) => r.slot === div.dataset.slot)!;
    const load = div.querySelector<HTMLButtonElement>('.load')!, del = div.querySelector<HTMLButtonElement>('.del')!;
    load.onclick = async () => {
      load.textContent = 'Loading…'; load.disabled = true;
      try { await loadSlot(row); } catch {
        load.textContent = 'Load'; load.disabled = false;
        toast("That save isn't on this device, and your archive can't be reached.");
      }
    };
    del.onclick = async () => {
      if (!del.dataset.armed) { del.dataset.armed = '1'; del.classList.add('armed'); del.setAttribute('aria-label', 'Tap again to delete'); toast('Tap the cross again to delete this save.'); return; }
      try { await deleteSave(row.slot); div.remove(); toast('Save deleted.'); } catch { toast("Can't reach your archive to delete it. Try again online."); }
    };
  });
  const nb = document.getElementById('saveNewBtn') as HTMLButtonElement | null;
  if (nb) nb.onclick = async () => {
    nb.disabled = true;
    try {
      captureThumb(true);
      const r = await saveNew(JSON.stringify(s), { ...metaOf(), label: `${CITY}, ${SEASONS[season(s)]} of Year ${year(s)}` });
      toast(r.online ? 'Saved as a new slot.' : 'Saved as a new slot on this device. It uploads when you are back online.');
    } catch { toast('There is no room left to save on this device.'); }
    nb.disabled = false;
    void fillSaves();
  };
}
/** Loads a save to play: this city is kept safe first, and the page reopens on the loaded one. */
async function loadSlot(row: SlotRow) {
  await secureCity();
  // That race's city in play, if it has unsaved changes, is kept as a save of its own.
  goTo(await adoptRow(row));
}

function goldRows(r: MonthReport) {
  const g = r.gold;
  return row(`Tithe from ${fmt(s.people)} people`, signed(g.tithe), cls(g.tithe))
    + row(`${D('market').name} fees`, signed(g.fees), cls(g.fees))
    + (g.mines !== undefined ? row('Gold from the mines', signed(g.mines), cls(g.mines)) : '')
    + (g.trade ? row('Food bought from the lowlands', signed(-g.trade), 'dn') : '')
    + (g.travellers ? row(`Travellers at the ${D('inn').name.toLowerCase()}s`, signed(g.travellers), cls(g.travellers)) : '')
    + (g.upgrades ? row(`Homes growing (${r.grew})`, signed(-g.upgrades), 'dn') : '')
    + row('Building upkeep', signed(-g.upkeep), cls(-g.upkeep))
    + (g.wages ? row(RACE === 'orcs' ? 'Feeding the warchief’s guard' : RACE === 'dwarves' ? 'Wages: lamplighters, carters, scribes' : 'Wages: clerks, carters, lamplighters', signed(-g.wages), 'dn') : '')
    + row(countOf(s, 'wall') + countOf(s, 'gate') ? `Road and ${D('wall').name.toLowerCase()} repairs` : 'Road repairs', signed(-g.roads), cls(-g.roads))
    + (g.caravans ? row(`Caravans at the ${D('post').name.toLowerCase()}s`, signed(g.caravans), cls(g.caravans)) : '')
    + (g.tolls ? row(`Tolls on the ${D('tollbridge').name.toLowerCase()}s`, signed(g.tolls), cls(g.tolls)) : '')
    + (g.boats ? row(`Boats at the ${D('harbour').name.toLowerCase()}`, signed(g.boats), cls(g.boats)) : '')
    + (g.shadow ? row(`Dark iron from the ${D('shadowforge').name.toLowerCase()}s`, signed(g.shadow), cls(g.shadow)) : '')
    + (g.firewood ? row('Winter firewood', signed(-g.firewood), 'dn') : '')
    + row('Each month', signed(g.net), 'tot');
}

/* ---------- keys ---------- */
addEventListener('keydown', (e) => {
  const tg = e.target as HTMLElement;
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
  if (tg && tg.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.key === 'Escape') { if (tool) setTool(null); else if (!$('#ovl').hidden) $('#ovl').hidden = true; else if (sheet) { closeInfo(); world?.clearMarks(); } else openBuild(false); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
  else if (e.key === ' ') { e.preventDefault(); setSpeed(s.paused ? s.speed : 0); }
  else if (e.key === '1' || e.key === '2' || e.key === '3') setSpeed(Number(e.key) as 1 | 2 | 3);
  else if ((e.key === 'b' || e.key === 'B') && !isBrowser()) openBuild($('#build').hidden);
  else if (e.key === 'r' || e.key === 'R') { tab = 'roads'; setTool(tool === 'road' ? null : 'road'); }
  else if (e.key === 'o' || e.key === 'O') { const o = $('#ovl'); o.hidden = !o.hidden; if (!o.hidden) { closeInfo(); o.querySelector('button')?.focus(); } }
  else if (e.key === 'c' || e.key === 'C') { if (sheet === 'council') closeInfo(); else openStat('council'); }
  else if (e.key === ',' || e.key === 'p' || e.key === 'P') { if (sheet === 'settings') closeInfo(); else openStat('settings'); }
});

/* ---------- not in this build yet ---------- */
$('#councilBtn').onclick = () => openStat('council');
// Home: save this realm and go back to the Hall of Realms.
$<HTMLButtonElement>('#homeBtn').onclick = (e) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; b.classList.add('busy'); void toHall(); };

/** An adviser's painted portrait, in a bronze ring. */
const face = (role: string) => `<i class="face"><img src="art/portraits/${RACE}_${role}.webp" alt="" loading="lazy"></i>`;

// The town crier is a face too, with the bell as a badge.
$('#crier .b').innerHTML = `<img class="cface" src="art/portraits/${RACE}_crier.webp" alt="">${ico('bell', 'cbell')}`;

/** What each adviser says, from next month's forecast. */
function council(r: MonthReport): [string, string, string, string?][] {
  const out: [string, string, string, string?][] = [];
  const g = r.gold;
  // A well-kept treasury holds one to two years of running costs.
  const costs = g.upkeep + (g.wages ?? 0) + g.roads, months = costs ? s.gold / costs : 99;
  // Settlers stay away below their race's mood line; a heavy tithe is the usual cause.
  const S0 = RULES[s.race ?? 'humans'].settlers, gate = !S0 ? 0 : S0.hamlet !== undefined && s.people < 100 ? S0.hamlet : S0.minMood, stalled = !!gate && s.tithe > 8 && s.mood < gate && months >= 3;
  out.push(['coin', 'The Steward', g.net < 0 && months < 12
    ? `We spend ${fmt(-g.net)} gold a month more than we take in, and the treasury holds ${Math.max(0, Math.floor(months))} months of costs. Raise the tithe a little, or build market stalls near the homes.`
    : stalled ? `No new ${RACE === 'humans' ? 'settlers' : RACE} will come while the tithe is ${s.tithe}%: the mood is ${Math.round(s.mood)}%, and settlers only come above ${gate}%. Lower the tithe, even if the coffers grow slowly.`
    : months > 24 && s.race === 'orcs' ? `The war chest holds ${fmt(s.gold)} gold, more than two years of costs. Spend it on pits, larders and war posts.`
    : months > 24 && s.tithe > 0 ? `The coffers hold ${fmt(s.gold)} gold, more than two years of costs. We could lower the tithe and the people would thank you.`
    : months < 6 && g.net >= 0 ? `The treasury holds only ${Math.floor(months)} months of costs. A wise lord keeps a year or two in hand.`
    : g.net < 0 ? `We spend ${fmt(-g.net)} gold a month more than we take in, but hold ${Math.floor(months)} months of costs. The treasury can bear it for a while.`
    : `We take in ${signed(g.net)} gold a month, and hold ${Math.floor(months)} months of costs. The treasury is steady.`]);
  const f = r.food;
  const perYear = (f.farms * (1 + f.toolBonus) + f.millBonus + (f.bakeBonus ?? 0)) * 30 * f.soil * r.staffing * 10.2 // 3 months of each season
    + (f.mushrooms ?? 0) * 12 + (f.wildYear ?? 0);
  const need = f.eaten * 12, bought = (f.bought ?? 0) * 12;
  const ratio = f.eaten ? perYear / need : 2;
  const more = Math.max(1, Math.ceil((need - perYear - bought) / (30 * Math.max(0.6, f.soil) * 10.2)));
  out.push(['food', 'The Reeve', ratio < 1 && perYear + bought >= need * 0.98
    ? `Over a year our own food feeds about ${pct(ratio)} of the town, and the ${D('market').name.toLowerCase()}s buy in the rest. It costs gold, but no one goes hungry.`
    : ratio < 1
    ? `Over a year our food feeds about ${pct(ratio)} of the town. We need ${more} more ${D('farm').name.toLowerCase()}${more > 1 ? 's' : ''}, on good soil${s.race === 'dwarves' ? '' : ' by the river'}.`
    : `Our food lasts the whole year, with ${pct(ratio - 1)} to spare.${season(s) === 2 && s.stores < f.eaten * 3 ? ' But the granary is thin for winter.' : ''}`]);
  const watch = s.map.buildings.filter((b) => b.type === 'watch' && !b.ruin).length;
  const coming = threats().list.find((t) => t.stage === 'omen' && RAIDS.includes(t.kind));
  out.push(['shield', 'The Captain of the Watch', coming ? captainOn(coming) : !watch
    ? (isLocked('watch') ? `All is quiet. When ${CITY} becomes a village, raise a Watch house among the homes.` : 'There is no Watch. Raise a Watch house among the homes.')
    : r.reach.safety < 0.75 ? `Only ${pct(r.reach.safety)} of homes are within reach of the Watch. Raise another on the far side of town.`
    : 'The streets are safe and the gates are kept.']);
  const free = r.homes - s.people, d = r.demand;
  const top = d.homes >= d.markets && d.homes >= d.workshops ? 'Families are waiting for cottages.' : d.markets >= d.workshops ? (r.reach.trade < 0.75 ? 'Some homes are far from any market. Build a stall near them.' : 'The markets are crowded. Build another stall.') : 'Idle hands want work. A smithy or a mill would help.';
  // A big city grows by raising its homes to the top level: say what holds most of them back.
  let grow = '';
  if (tierRank(tierOf(s.people)) >= 2) {
    const mid = s.map.buildings.filter((b) => b.type === 'cottage' && !b.ruin && b.lvl === 2);
    const miss: Record<string, number> = {};
    for (const b of mid) for (const [k, ok] of homeNeeds(s, b, 3)) if (!ok && k !== 'town') miss[k] = (miss[k] ?? 0) + 1;
    const [k, n] = Object.entries(miss).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (n >= 5) grow = ` ${n} homes could grow to the top level with a ${D(k as Tool).name.toLowerCase()} in reach.`;
  }
  out.push(['hammer', 'The Master Builder', `We have ${fmt(Math.max(0, free))} free bed${free === 1 ? '' : 's'}. ${top}${grow}`]);
  const rows = r.mood.slice(1).sort((a, b) => a[1] - b[1]);
  const worst = rows[0], best = rows[rows.length - 1];
  if (s.deep) {
    const seams = s.deep.buildings.filter((b) => b.type === 'ore' || b.type === 'gems'), dry = seams.filter((b) => seamLeft(b) <= 0).length;
    const dryLine = dry ? ` ${dry} seam${dry > 1 ? 's have' : ' has'} run dry: dig on to fresh seams${s.deep.opened === undefined ? ', or think on the Sealed Door' : ''}.` : '';
    const shafts = s.deep.buildings.filter((b) => b.type === 'mshaft' && !b.ruin).length, halls = s.deep.buildings.filter((b) => b.type === 'mhall' && !b.ruin).length;
    out.push(['pick', 'The Delve-master', !shafts ? 'The Deep is waiting. Dig a tunnel to the gold seam beside the stair and sink a mine shaft beside it.'
      : `${shafts} shaft${shafts > 1 ? 's' : ''} bring up ${fmt(r.gold.mines ?? 0)} gold a month, and ${halls} mushroom hall${halls === 1 ? '' : 's'} grow ${fmt(r.food.mushrooms ?? 0)} glowcaps.${dryLine}${s.deep.opened === undefined ? (dry ? '' : ' The Sealed Door stays shut, as it should.') : (wonderStage(s) >= 3 ? ' The Throne Hall stands, and the deep is quiet.' : ` Something stirs below the open door${countOf(s, 'barracks') ? '' : tierRank(tierOf(s.people)) >= tierRank('City') ? ': a barracks would keep it at bay' : ': barracks, once we are a City, will keep it at bay'}.`)}`]);
  }
  const shrines = countOf(s, 'shrine') + countOf(s, 'leygrove');
  if (shrines) {
    const a = Math.floor(s.aether ?? 0), on = s.rite && s.rite.until > s.month ? s.rite : null;
    const cheap = (Object.keys(RITES) as RiteKind[]).filter((k) => a >= RITES[k].cost).map((k) => RITES[k].name.toLowerCase());
    out.push(['star', RACE === 'orcs' ? 'The Shaman' : RACE === 'dwarves' ? 'The Runekeeper' : RACE === 'elves' ? 'The Loremaster' : 'The Priest', on
      ? `${RITES[on.kind].name}: the rite holds until ${SEASONS[Math.floor((on.until % 12) / 3)].toLowerCase()}. We hold ${a} aether.`
      : cheap.length ? `The ${D('shrine').name.toLowerCase()}s hold ${a} aether. Enough to ${cheap[0]}. Tap a ${D('shrine').name.toLowerCase()} to hold a rite.`
      : `The ${D('shrine').name.toLowerCase()}s gather ${fmt(r.aether ?? 0)} aether a month, and hold ${a}. A rite needs at least ${Math.min(...Object.values(RITES).map((x) => x.cost))}.`]);
  }
  const w = wonderOf(s);
  if (w && !w.ruin) {
    const next = nextStageCost(s), nm = D('wonder').name;
    out.push(['star', 'The Architect', next === null ? `${nm} is finished. It will be sung of for an age.` : `${nm} stands at stage ${w.stage ?? 1} of 3. The next stage needs ${fmt(next)} gold${s.gold >= next ? ', and the treasury has it.' : '.'}`, 'architect']);
  }
  out.push([RACE === 'orcs' ? 'fear' : 'mood', RACE === 'orcs' ? 'The Overseer' : 'The Elder', worst && worst[1] < 0 ? `Folk grumble most about this: ${worst[0].toLowerCase()}.` : `The people are content. What cheers them most: ${(best ? best[0] : 'life in the realm').toLowerCase()}.`]);
  const FACE: Record<string, string> = { coin: 'steward', food: 'reeve', shield: 'captain', hammer: 'builder' };
  return out.map(([i, who, text, f]) => [i, V(who), V(text), f ?? FACE[i]]);
}

/* ---------- threats: omens, danger cards, raids and reports ---------- */
const threats = () => (s.threats ??= { level: 'standard', list: [], seen: [], nextId: 1, last: {} });
const ICON: Record<ThreatKind, string> = { fire: 'flame', flood: 'drop', winter: 'snow', wolves: 'fear', bandits: 'swords', raiders: 'swords' };
const where = (t: Threat) => t.from ?? { x: t.x, y: t.y };

function captainOn(t: Threat) {
  const d = defenceAt(s, t.x, t.y), need = t.size * 0.35, side = t.from ? sideOf(s.map, t.from.x, t.from.y) : 'far';
  const target = s.map.buildings.find((b) => b.x === t.x && b.y === t.y);
  const what = target ? D(target.type).name.toLowerCase() : 'homes';
  const kind = foeName(RACE, t.kind);
  if (d.strength >= need) return `${t.size} ${kind} are coming from the ${side}. We have ${d.fighters} fighters near the ${what}. That should be enough.`;
  const more = Math.ceil((need - d.strength) / rules(s).watch);
  return `${t.size} ${kind} are coming from the ${side}, and only ${d.fighters} of ours stand near the ${what}. Raise ${more} more Watch house${more > 1 ? 's' : ''} within reach of it.`;
}

let crierReport: number | null = null;
function onThreats(ev: ThreatEvent[]) {
  // Omens first, then what is over, then what strikes: the most urgent ends up on the crier.
  const order = { omen: 0, over: 1, strike: 2 };
  ev.sort((a, b) => order[a.type] - order[b.type]);
  for (const e of ev) {
    const t = e.threat;
    if (e.type === 'over') {
      for (const [x, y] of t.result?.burned ?? []) land?.refresh([y * s.map.size + x]);
      announce(e.text, t.result?.outcome === 'driven' ? '' : 'danger', { x: t.x, y: t.y });
      if (t.result?.outcome === 'driven' && t.kind !== 'winter') play('cheer');
      crierReport = t.id;
      if (!sheet && !tool && !cardOpen) openReport(t.id);
    } else {
      announce(e.text, e.type === 'strike' ? 'danger' : 'omen', where(t));
      crierThreat = t;
      play(threatSound(t.kind, e.type));
      crierReport = null;
      if (e.first) dangerCard(t);
    }
  }
  if (ev.some((e) => e.type === 'over')) { fc = forecast(); save(); }
  land?.setThreats(threats().list);
  marks();
  sound();
}

/* ---------- sound ---------- */
/** Stone-built things ring a chisel; the rest a hammer. Dwarves build everything in stone. */
const STONE = new Set<string>(['keep', 'wall', 'tower', 'quarry', 'well', 'wonder', 'chapel', 'shrine', 'barracks', 'smithy', 'mhall', 'mshaft']);
const buildSound = (t: string): Sfx => (RACE === 'dwarves' || STONE.has(t) ? 'build_stone' : 'build_wood');
function threatSound(k: ThreatKind, stage: 'omen' | 'strike' | 'over'): Sfx {
  if (stage === 'omen') return RAIDS.includes(k) ? 'wardrum' : RACE === 'orcs' ? 'crow' : 'bell';
  return k === 'fire' ? 'fire' : k === 'flood' ? 'flood' : k === 'winter' ? 'bell' : k === 'wolves' ? 'roar' : 'battle';
}
/** Music and ambience follow the season, the Deep and any danger that is striking now. */
function sound() {
  const danger = threats().list.some((t) => t.stage === 'strike' && t.kind !== 'winter');
  setScene({ race: RACE, deep: inDeep(s), season: season(s), danger, people: s.people });
}

/** The crier follows a raid as it happens. */
const told = new Set<string>();
function raidNews(p: number) {
  for (const t of threats().list) {
    if (t.stage !== 'strike' || !t.result) continue;
    const say = (k: string, text: string, kind: '' | 'danger' = 'danger') => { const key = `${t.id}:${k}`; if (!told.has(key)) { told.add(key); announce(text, kind, { x: t.x, y: t.y }); } };
    const r = t.result, side = t.from ? sideOf(s.map, t.from.x, t.from.y) : '';
    if (RAIDS.includes(t.kind)) {
      if (p > RAID.arrive && r.defenders) {
        const falls = r.outcome === 'driven' ? 0.45 : r.outcome === 'held' ? 0.25 : 0.1;
        say('fight', `The Watch is fighting! ${Math.max(1, Math.round(t.size * (1 - falls * Math.min(1, (p - RAID.arrive) / 0.2))))} ${t.kind} still standing.`);
      } else if (p > RAID.arrive) say('fight', `The ${t.kind} are in the streets and no one stands against them!`);
      if (p > RAID.fight) say('end', r.outcome === 'driven' ? `The ${t.kind} are running ${side}!` : `The ${t.kind} broke through and are plundering the homes!`, r.outcome === 'driven' ? '' : 'danger');
    } else if (t.kind === 'fire' && p > 0.45) say('end', r.outcome === 'driven' ? 'The bucket line is winning. The fire is nearly out.' : 'The fire is spreading from roof to roof!', r.outcome === 'driven' ? '' : 'danger');
  }
}

let cardOpen = false, cardWasPaused = false;
function dangerCard(t: Threat) {
  const d = DANGER[t.kind];
  const foe = FOES[RACE][t.kind];
  $('#cardT').textContent = `A new danger: ${foe?.name ?? d.name}`;
  $('#cardP').textContent = news[news.length - 1]?.text ?? '';
  $('#cardL').innerHTML = V(`<li><b>What:</b> ${foe?.what ?? d.what}</li><li><b>When:</b> ${d.when}</li><li><b>What helps:</b> ${foe?.helps ?? d.helps}</li>`);
  $('#cardS .ic').innerHTML = ico(ICON[t.kind], 'i l');
  $('#cardS').hidden = false;
  if (!cardOpen) { cardWasPaused = s.paused; setSpeed(0); }
  cardOpen = true;
  const close = () => { $('#cardS').hidden = true; cardOpen = false; if (!cardWasPaused) setSpeed(s.speed); };
  $('#cardOk').onclick = close;
  $('#cardGo').onclick = () => { close(); if (inDeep(s)) setLayer('surface'); const w = where(t); world?.camera.centerOn(w.x, w.y); };
  ($('#cardGo') as HTMLButtonElement).focus();
}

function setLevel(k: ThreatLevel) {
  const ts = threats();
  ts.level = k;
  // Peaceful calls off any raid still on its way.
  if (!LEVELS[k].raids) ts.list = ts.list.filter((t) => !(RAIDS.includes(t.kind) && t.stage === 'omen'));
  land?.setThreats(ts.list); marks(); save(); renderSheet();
}

/** Markers over what is coming, and a darker edge to the map while danger is near. */
let markEls: { el: HTMLElement; x: number; y: number }[] = [];
function marks() {
  const host = $('#marks');
  host.innerHTML = '';
  markEls = [];
  const live = threats().list.filter((t) => t.stage !== 'done' && t.kind !== 'winter');
  for (const t of live) {
    const w = t.stage === 'omen' ? where(t) : { x: t.x, y: t.y };
    const el = document.createElement('div');
    el.className = `marker ${t.stage === 'omen' ? 'omen pulse' : 'red pulse'}`;
    const label = t.stage === 'omen' ? (RAIDS.includes(t.kind) ? `${t.size} ${foeName(RACE, t.kind)}` : foeName(RACE, t.kind) === t.kind ? DANGER[t.kind].name : foeName(RACE, t.kind)) : t.kind === 'flood' ? 'flood' : t.kind === 'fire' ? 'fire!' : t.kind;
    el.innerHTML = `<i>${ico(ICON[t.kind])}</i><em></em><b>${label}</b>`;
    host.appendChild(el);
    markEls.push({ el, ...w });
  }
  const raid = live.find((t) => RAIDS.includes(t.kind) || t.kind === 'fire');
  $('#vignette').classList.toggle('danger', !!raid);
  $('#vignette').classList.toggle('strike', !!raid && raid.stage === 'strike');
  placeMarks();
}
function placeMarks() {
  $('#marks').hidden = inDeep(s);
  if (!world || inDeep(s)) return;
  for (const m of markEls) {
    const p = world.tileToScreen(m.x, m.y);
    m.el.style.left = `${p.x}px`; m.el.style.top = `${p.y - 30 * world.camera.s.z}px`;
  }
}

/* ---------- overlays ---------- */
type Overlay = 'trade' | 'safety' | 'faith' | 'soil';
let overlay: Overlay | null = null;
const OVL: Record<Overlay, { types: BuildingType[]; color: number; css: string; label: string; none: string }> = {
  trade: { types: ['market'], color: 0xe0b354, css: '#E0B354', label: 'Within reach of a market', none: 'Homes too far from a market' },
  safety: { types: ['watch'], color: 0x5b8fd9, css: '#5B8FD9', label: 'Kept safe by the Watch', none: 'Homes beyond the Watch' },
  faith: { types: ['chapel', 'shrine'], color: 0xb58ae0, css: '#B58AE0', label: 'Near a chapel or shrine', none: 'Homes without' },
  soil: { types: [], color: 0x6fcf4a, css: '', label: '', none: '' },
};
const forTool: Partial<Record<BuildingType, Overlay>> = { market: 'trade', watch: 'safety', chapel: 'faith', shrine: 'faith' };
$('#ovlBtn').onclick = () => { const o = $('#ovl'); o.hidden = !o.hidden; if (!o.hidden) closeInfo(); };
$$('[data-ovl]').forEach((b) => (b.onclick = () => { setOverlay(overlay === b.dataset.ovl ? null : (b.dataset.ovl as Overlay)); if (!isBrowser()) $('#ovl').hidden = true; }));
function setOverlay(k: Overlay | null) {
  overlay = k;
  $$('[data-ovl]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ovl === k)));
  $('#ovlBtn .ibtn').setAttribute('aria-pressed', String(!!k));
  drawOverlay();
  if (k) tipOnce('overlay');
}
/** Shades the map for the chosen overlay, plus the reach of a building being placed. */
function drawOverlay(placing?: { type: BuildingType; x: number; y: number }) {
  if (!world) return;
  if (inDeep(s)) { world.showOverlay(null); $('#legend').hidden = true; return; }
  const k = placing ? forTool[placing.type] ?? overlay : overlay;
  const lg = $('#legend');
  if (!k) { world.showOverlay(null); lg.hidden = true; return; }
  const n = s.map.size, cells: { i: number; color: number; alpha: number; mark?: 'dot' | 'cross' | 'hatch' }[] = [];
  const cb = prefs.colorblind, sw = (css: string, mark: string) => `<span class="sw ${mark}" style="background-color:${css}"></span>`;
  if (k === 'soil') {
    const f = fertility(s.map);
    const [poor, rich] = cb ? [0xe69f00, 0x0072b2] : [0x9a6a3a, 0x6fcf4a];
    s.map.tiles.forEach((t, i) => {
      if (t.g === 'water' || t.g === 'bridge' || t.g === 'road') return;
      const v = Math.max(0, Math.min(1, (f[i] - 0.72) / 0.6));
      cells.push({ i, color: mix(poor, rich, v), alpha: cb ? 0.5 : 0.42, ...(v < 0.35 ? { mark: 'hatch' as const } : v > 0.7 ? { mark: 'dot' as const } : {}) });
    });
    lg.innerHTML = `<span class="li">${sw(hex(poor), 'hatch')}Poor soil</span><span class="li">${sw(hex(rich), 'dot')}Rich soil</span>`;
  } else {
    const o = OVL[k], cov = coverage(s.map, ...o.types);
    const yes = cb ? 0x0072b2 : o.color, no = cb ? 0xe69f00 : 0xd0604a;
    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0;
      const fresh = !!placing && !cov[i] && inReach(placing.type, placing.x, placing.y, x, y);
      if (cov[i] || fresh) cells.push({ i, color: yes, alpha: fresh ? 0.5 : cb ? 0.42 : 0.34, mark: 'dot' });
    }
    for (const b of s.map.buildings) if (D(b.type).homes && !b.ruin && !cov[b.y * n + b.x] && !(placing && inReach(placing.type, placing.x, placing.y, b.x, b.y))) cells.push({ i: b.y * n + b.x, color: no, alpha: 0.6, mark: 'cross' });
    lg.innerHTML = `<span class="li">${sw(hex(yes), 'dot')}${o.label}</span><span class="li">${sw(hex(no), 'cross')}${o.none}</span>`;
  }
  world.showOverlay(cells);
  lg.hidden = false;
}
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const mix = (a: number, b: number, t: number) => {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) + ((((b >> sh) & 255) - ((a >> sh) & 255)) * t));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

/* ---------- the Deep, the Warlord, newcomers ---------- */
/** Seams and the door found by digging. */
function foundInDeep(list: { type: BuildingType; x: number; y: number }[]) {
  for (const b of list) {
    if (b.type === 'gems') announce('The miners struck a seam of gems! Sink a mine shaft beside it.', 'omen');
    else if (b.type === 'ore') announce('The miners struck a gold seam. Sink a mine shaft beside it.');
    else if (b.type === 'sdoor') announce('The miners found a door of black stone, carved with runes: “Let what sleeps below stay sleeping.”', 'omen');
  }
}
/** Dwarves: look at, and build on, the surface or the Deep below it. */
function setLayer(l: 'surface' | 'deep') {
  if (!s.deep || (s.layer ?? 'surface') === l) return;
  setTool(null); closeInfo();
  if (l === 'deep') landTab = tab;
  s.layer = l;
  play('stone_door'); sound();
  if (l === 'deep') setTimeout(() => tipOnce('deep'), 600);
  tab = l === 'deep' ? 'deep' : landTab;
  renderTabs();
  $$('#layerSw button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layer === l)));
  if (l === 'deep' && !deepView) {
    const gate = s.deep.tiles.findIndex((t) => t.g === 'road'), size = s.deep.size;
    deepView = new WorldView({ host: $('#mapHost'), map: s.deep, race: RACE, paint: 'deep', viewport, onTap, tool: toolHooks,
      onCamera: (c) => { c.s.z = land?.camera.s.z ?? 1; c.centerOn(gate % size + 3, ((gate / size) | 0) + 3); } });
    deepView.onFrame = () => placeTag();
    void deepView.init().then(() => {
      deepReady = true;
      const cv = deepView!.app.canvas;
      cv.hidden = !inDeep(s);
      cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (tool) setTool(null); });
    });
  }
  land!.app.canvas.hidden = l === 'deep';
  if (deepReady) deepView!.app.canvas.hidden = l !== 'deep';
  world = l === 'deep' ? deepView : land;
  world?.invalidate();
  $('#ovlBtn').toggleAttribute('disabled', l === 'deep');
  drawOverlay(); placeMarks();
  if (isBrowser() || !$('#build').hidden) renderCards();
  toast(l === 'deep' ? 'The Deep: dig tunnels into the dark, mine the seams, grow glowcaps.' : `Back up to ${CITY}.`);
}
if (s.deep) {
  $('#city').insertAdjacentHTML('beforeend', `<div class="layersw" id="layerSw" role="group" aria-label="Level"><button data-layer="surface" aria-pressed="true">${ico('home', 'i s')}Surface</button><button data-layer="deep" aria-pressed="false">${ico('pick', 'i s')}The Deep</button></div>`);
  $$('#layerSw button').forEach((b) => (b.onclick = () => setLayer(b.dataset.layer as 'surface' | 'deep')));
}
/** A home's sheet: what it needs to grow to the next level, ticked off where it has it. */
function homeLadder(b: { x: number; y: number }, lvl: number) {
  const names = HOUSE_NAMES[RACE];
  if (lvl >= 3) return `<p class="hint" style="margin:0">${names[2]}: the finest home in ${CITY}. It pays the most tithe, and keeps its level while its needs stay in reach.</p>`;
  const next = (lvl + 1) as 2 | 3, label: Record<string, string> = { well: D('well').name, market: D('market').name, chapel: D('chapel').name, inn: D('inn').name, school: D('school').name, town: `${CITY} a Town (500 people)` };
  const needs = homeNeeds(s, b, 3).filter(([k]) => next === 3 || k === 'well' || k === 'market');
  return `<div><div class="slab"><span>To grow into a ${names[next - 1].toLowerCase()}</span></div>
    <ul class="needs">${needs.map(([k, ok]) => `<li class="${ok ? 'ok' : ''}">${ico(ok ? 'check' : 'close', 'i s')}${k === 'town' ? label[k] : `${label[k]} in reach`}</li>`).join('')}</ul>
    <p class="hint" style="margin:4px 0 0">Room for ${[6, 9, 12][next - 1]}, and more tithe. It grows by itself for ${UPGRADE_COST[next]} gold once the town is full and content.</p></div>`;
}
/** How a food, craft or trade building is doing where it stands. */
function workNote(b: { type: BuildingType; x: number; y: number; at?: number }) {
  const m = s.map, say = (t: string, ok = true) => `<p class="hint" style="margin:0;color:${ok ? 'var(--goodL)' : 'var(--dangerL)'}">${t}</p>`;
  if (b.type === 'orchard') {
    const left = ORCHARD_BEARS - (s.month - (b.at ?? -ORCHARD_BEARS));
    return left > 0 ? say(`Still young: bears fruit in ${left} month${left > 1 ? 's' : ''}.`, false) : say('Bearing fruit every summer and autumn.');
  }
  if (b.type === 'post') return roadToEdge(m, b) ? say('Its road runs to the edge of the map: caravans are coming.') : say('No road runs from here to the edge of the map, so no caravans come.', false);
  if (b.type === 'bakery') return m.buildings.some((o) => o.type === 'mill' && !o.ruin && Math.max(Math.abs(o.x - b.x), Math.abs(o.y - b.y)) <= 2) ? say(`Beside a ${D('mill').name.toLowerCase()}: its farms feed 15% more.`) : say(`No ${D('mill').name.toLowerCase()} within 2 tiles, so it only lifts the mood.`, false);
  if (b.type === 'hunt') {
    let k = 0; for (let y = b.y - 4; y <= b.y + 4; y++) for (let x = b.x - 4; x <= b.x + 4; x++) { const t = tileAt(m, x, y); if (t && t.g === 'forest' && (x - b.x) ** 2 + (y - b.y) ** 2 <= 16.5) k++; }
    const share = Math.min(1, k / 16);
    return say(`${k} forest tiles in reach: about ${Math.round(HUNT * share)} food a month.`, share >= 0.5);
  }
  return '';
}
/** The green's sheet: hold a feast once a year. */
function feastButton() {
  const why = feastBlock(s);
  return `<button class="btn sec wide" id="feastBtn"${why ? ' disabled' : ''}>${ico('star', 'i s')}${why ?? `Hold a feast · ${feastCost(s)} gold`}</button>
    <p class="hint" style="margin:4px 0 0">Lifts mood by ${FEAST.mood} for ${FEAST.months} months. One a year.</p>`;
}
/** What the crier says when each race's Wonder is finished. */
const WONDER_DONE: Record<Race, string> = {
  humans: 'Its bells ring out over the valley: they will warn of every danger a month sooner.',
  elves: 'The Starbloom Tree is in full bloom, and the forest wakes across the land.',
  dwarves: 'The lost clans have heard, and are coming home to the mountain.',
  orcs: 'A champion of the horde climbs the Spire. He will fight in every raid.',
};
const RITE_SAY: Record<RiteKind, string> = {
  harvest: 'The fields are blessed for a season.',
  fire: 'The roofs are warded against fire for a season.',
  winter: 'The cold will be gentle this season.',
  omens: 'The signs will come a month sooner this season.',
};
/** A Wonder's sheet: how far it has risen, and the next stage. */
function wonderPanel(b: { stage?: 1 | 2 | 3 }) {
  const st = b.stage ?? 1, next = nextStageCost(s);
  return `<div><div class="slab"><span>Stage ${st} of 3</span><b>${st === 3 ? 'Finished' : `${fmt(WONDER_COST.slice(0, st).reduce((a, c) => a + c, 0))} of ${fmt(WONDER_COST.reduce((a, c) => a + c, 0))} gold`}</b></div>
    <div class="meter"><i style="width:${(st / 3) * 100}%"></i></div></div>
    ${next === null ? '' : `<button class="btn pri wide" id="wonderBtn"${s.gold < next ? ' disabled' : ''}>${ico('star', 'i s')}Raise the next stage · ${fmt(next)} gold</button>
    <p class="hint" style="margin:4px 0 0">Each stage lifts the whole city. A stage once raised cannot be undone.</p>`}`;
}
/** A shrine's sheet: the aether gathered, and the rites it pays for. */
function ritePanel() {
  const a = Math.floor(s.aether ?? 0), on = s.rite && s.rite.until > s.month ? s.rite : null;
  return `<div><div class="slab"><span>Aether</span><b>${a} / ${AETHER.cap}</b></div><div class="meter"><i style="width:${Math.min(100, (a / AETHER.cap) * 100)}%;background:#9C8BD8"></i></div></div>
    <div class="rites">${(Object.keys(RITES) as RiteKind[]).map((k) => { const why = riteBlock(s, k), on = riteOn(s, k);
      return `<button class="btn sec wide" data-rite="${k}"${why ? ' disabled' : ''}><span>${on ? ico('check', 'i s') : ico('star', 'i s')}${RITES[k].name} · ${RITES[k].cost}</span><small>${on ? why : RITES[k].does}</small></button>`; }).join('')}</div>
    ${on ? `<button class="btn ${on.standing ? 'pri' : 'sec'} wide" id="standBtn">${ico(on.standing ? 'check' : 'star', 'i s')}${on.standing ? 'Held each season · tap to stop' : 'Keep it up each season'}</button>` : ''}
    <p class="hint" style="margin:4px 0 0">A rite holds for one season, and only one at a time. Kept up, it is held again each season while the aether lasts.</p>`;
}
/** News from the month just past: warbands, clans, rites running out, blight and regrowth. */
function stepNews(r: MonthReport, rite0: RiteKind | null, away0: boolean) {
  if (r.tiles?.length) land?.refresh(r.tiles);
  const wb = r.people.warband;
  if (!away0 && s.warband) announce(`A warband of ${s.warband.n} marches out of ${CITY} to raid the far lands.`, 'omen');
  if (wb) announce(`The warband is back with ${fmt(wb.loot)} gold and ${wb.taken} captive${wb.taken === 1 ? '' : 's'}${wb.lost ? `. ${wb.lost} did not return` : ''}.`);
  if (r.people.clans) announce(`${r.people.clans} dwarves of the lost clans come home through the gates.`, 'omen');
  if (rite0 && !riteOn(s, rite0)) announce(`The rite is over: ${RITES[rite0].name.toLowerCase()} no longer holds.`);
}
/** Orcs: the Warlord walks the pits, and Fear follows him. */
function summonWarlord() {
  const cost = warlordCost(s);
  if (s.gold < cost || (s.warlord ?? -1) > s.month) return;
  s.gold -= cost; s.warlord = s.month + WARLORD.months;
  s.mood = Math.min(100, s.mood + WARLORD.fear);
  play('roar', { rate: 0.8 }); play('wardrum', { delay: 0.3 });
  fc = forecast(); hud(); save(); renderSheet();
  announce(`The Warlord walks the pits. Every orc in ${CITY} bows its head.`, 'omen');
}
/** A band of another race asks to settle: the player says yes or no. */
function newcomers() {
  const o = s.offer;
  if (!o) return;
  const wasPaused = s.paused;
  setSpeed(0);
  const I = INFO[o.race], free = Math.max(0, fc.homes - s.people);
  const gift = { humans: 'Human traders would bring more custom to every market.', elves: 'Elven songs would lift the mood of the whole town.', dwarves: `Dwarf smiths would make every tool better while a ${D('smithy').name} burns.` }[o.race as 'humans' | 'elves' | 'dwarves'];
  const grumble = RACE === 'elves' && o.race === 'dwarves' ? 'Our folk will grumble that dwarves cut the trees for their forges.'
    : RACE === 'elves' && o.race === 'humans' ? 'Our folk will grumble about men and their axes.'
    : RACE === 'dwarves' && o.race === 'elves' ? 'Old grudges run deep: some in the hold will grumble.' : 'Some of our folk may look at them sideways.';
  const sc = $('#syncS');
  sc.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="kinT"><div class="kinart" style="background-image:url(art/${o.race}_art.jpg)"></div><h3 id="kinT">Travellers at the gate</h3>
    <p>A band of ${o.n} ${I.tag.toLowerCase()} asks to settle in ${CITY}. ${gift} ${grumble}</p>
    <p class="hint">${free >= o.n ? `We have ${free} free homes for them.` : `We have only ${free} free home${free === 1 ? '' : 's'}: build more, or they will crowd in with our families.`}</p>
    <button class="btn pri wide" id="kinYes">Welcome them</button><button class="btn sec wide" id="kinNo">Turn them away</button></div>`;
  sc.hidden = false;
  play('horn');
  const close = () => { sc.hidden = true; if (!wasPaused) setSpeed(s.speed); fc = forecast(); hud(); save(); };
  $('#kinYes').onclick = () => { const n = welcome(s); close(); land?.setTown(s.people, season(s)); announce(`${n} ${I.tag.toLowerCase()} have settled in ${CITY}.`, 'omen'); };
  $('#kinNo').onclick = () => { s.offer = null; close(); crier(`The ${I.tag.toLowerCase()} move on down the road.`); };
}

/* ---------- the map ---------- */
($('#crest') as HTMLElement).style.backgroundImage = `url(art/crests/${RACE}.webp)`;
document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = `art/${RACE}_art.jpg`;
$('#cityName').textContent = CITY;
$('#loading span').textContent = INFO[RACE].painting;
if (RACE === 'orcs') {
  $('[data-stat=mood]').setAttribute('aria-label', 'Fear');
  $('[data-stat=mood] .i').outerHTML = ico('fear');
  $('[data-ovl=safety]').lastChild!.textContent = 'Fear';
  Object.assign(OVL.safety, { label: 'Under the overseers’ eyes', none: 'Beyond the overseers' });
} else if (RACE !== 'humans') {
  OVL.safety.label = V('Kept safe by the Watch'); OVL.safety.none = V('Homes beyond the Watch');
}
OVL.trade.label = `Within reach of a ${D('market').name.toLowerCase()}`;
OVL.faith.label = `Near a ${D('chapel').name.toLowerCase()} or ${D('shrine').name.toLowerCase()}`;
let world: WorldView | null = null, land: WorldView | null = null, deepView: WorldView | null = null, deepReady = false;
applyLayout();
setSpeed(s.speed);
hud();
const crossroads = Math.floor(s.map.size / 2) - 1;
land = world = new WorldView({
  host: $('#mapHost'), map: s.map, race: RACE, viewport, onTap, tool: toolHooks,
  onProgress: (d, t) => {
    $('#loadBar').style.width = `${(d / t) * 100}%`;
    if (d === t) {
      $('#loading').classList.add('done');
      running = true; lastT = performance.now();
      if (s.guide >= 0) showGuide();
      else crier(loaded.resumed ? `Welcome back to ${CITY}.` : `Welcome to ${CITY}.`);
      if (!account() && !localOnly()) void askLogin();
      else if (joined) { void sync.push(snapshot); toast(joined === 'created' ? 'Your realm is founded. It saves across your devices now.' : `Welcome back, ${account()?.name}.`); }
      else if (booted === 'clash' && sync.clash) showClash(sync.clash);
      else if (booted === 'adopted') toast(`Loaded the newest ${CITY} from your archive.`);
    }
  },
});
/** Cloud shadows and light over the land follow the camera, so they lie on the ground as you pan. */
const atmo = $<HTMLElement>('#atmo');
/** Cloud shadows pan and zoom with the map, and a soft mask keeps them on the land, fading out where the mist begins. */
const followAtmo = () => {
  const c = world?.camera?.s; if (!c || atmo.classList.contains("deep")) return;
  const n = s.map.size, h = n * 16 * c.z, st = atmo.style;
  st.setProperty('--cx', `${-c.x}px`); st.setProperty('--cy', `${-c.y}px`); st.setProperty('--z', String(c.z));
  st.setProperty('--lx', `${-n * 32 * c.z - c.x}px`); st.setProperty('--ly', `${-c.y}px`);
  st.setProperty('--lw', `${4 * h}px`); st.setProperty('--lh', `${2 * h}px`); st.setProperty('--tile', `${50 / n}%`);
};
world.onFrame = () => { placeTag(); placeMarks(); followAtmo(); };
world.clock = () => ({ pace: s.paused ? 0 : s.speed, progress: acc / MONTH_MS });
world.setSeason(season(s));
world.init().then(() => {
  const cv = world!.app.canvas;
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (tool) setTool(null); });
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && tool && !drag && !pending) { world!.clearMarks(); setTag(null); } });
  world!.camera.s.z = isBrowser() ? 1.1 : 0.85;
  world!.camera.centerOn(crossroads, crossroads - 1);
  world!.setTown(s.people, season(s));
  world!.setThreats(threats().list);
  marks();
}).catch((err) => {
  console.error(err);
  $('#loading').innerHTML = '<span>Realmforge needs WebGL. Try another browser.</span>';
});
crier(loaded.resumed ? `Welcome back to ${CITY}.` : `Welcome to ${CITY}. Drag to look around.`);

// Sound may only start from a gesture: the first touch, click or key turns it on.
const wake = () => { unlock(); warm(); sound(); };
for (const ev of ['pointerdown', 'keydown'] as const) document.addEventListener(ev, wake, { capture: true, passive: true });
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest?.('button');
  if (b && !b.disabled) play(b.classList.contains('tog') ? 'ui_toggle' : 'ui_tap');
}, { capture: true, passive: true });

// For automated tests and screenshots.
(window as unknown as { realmforge: unknown }).realmforge = {
  get world() { return world; }, get deepView() { return deepView; }, state: s, undo, month, setTool, build, whyNot: (t: Tool, x: number, y: number) => whyNot(s, t, x, y),
  setLayer, summonWarlord, newcomers, changed, openBuilding, renderCards, audio: audioState,
  guide: () => ({ step: s.guide, of: GUIDE.length, tool: GUIDE[s.guide]?.tool ?? null, tips: s.tips ?? [] }), advanceGuide,
  /** Homes an overlay marks as left out (for screenshots of the pattern). */
  uncovered: (k: Exclude<Overlay, 'soil'>) => { const cov = coverage(s.map, ...OVL[k].types); return s.map.buildings.filter((b) => D(b.type).homes && !b.ruin && !cov[b.y * s.map.size + b.x]).map((b) => ({ x: b.x, y: b.y })); },
  raiseWonder: () => { const why = raiseWonder(s); if (!why) { undo.length = 0; const w = wonderOf(s)!; (s.deep?.buildings.includes(w) ? deepView : land)?.refresh([w.y * mapOf(s).size + w.x]); fc = forecast(); hud(); } return why; },
  holdRite: (k: RiteKind) => { const why = holdRite(s, k); if (!why) { fc = forecast(); hud(); } return why; },
  /** Lays road along a path, as the drag tool does. */
  road(path: { x: number; y: number }[]) { const ch = placeRoad(s, path, undo); if (ch) changed(ch, null); return ch?.tiles.length ?? 0; },
  /** Raises a wall along a path, as the drag tool does. */
  wall(path: { x: number; y: number }[]) { const ch = placeWall(s, path, undo); if (ch) changed(ch, null); return ch?.tiles.length ?? 0; },
  /** Brings a threat on now (for tests): warned this month, strikes next month. */
  threaten(kind: ThreatKind, size = 12) {
    const ts = threats(), m = s.map;
    const target = m.buildings.find((b) => (kind === 'bandits' || kind === 'raiders' ? b.type === 'market' : kind === 'wolves' ? b.type === 'farm' : b.type === 'cottage') && !b.ruin)!;
    const edge = m.tiles.findIndex((t, i) => t.g === 'road' && i % m.size >= m.size - 2);
    const from = kind === 'wolves' ? { x: target.x + 4, y: target.y - 3 } : { x: edge % m.size, y: (edge / m.size) | 0 };
    const t: Threat = { id: ts.nextId++, kind, omen: s.month, strike: s.month + 1, span: kind === 'winter' ? 3 : 1, x: target.x, y: target.y, from, size, stage: 'omen' };
    ts.list.push(t);
    const first = !ts.seen.includes(kind); if (first) ts.seen.push(kind);
    onThreats([{ type: 'omen', threat: t, text: `Omen: ${kind}`, first }]);
    return t.id;
  },
  /** Shows the rank ceremony (for screenshots and tests). */
  ceremony: (title: string) => ceremony({ race: RACE, kicker: `${CITY} is now a`, title, line: 'New to build: Watch house, Chapel' }),
  /** Jumps to a point in the current month, 0 to 1 (for tests and screenshots). */
  setProgress(p: number) { acc = p * MONTH_MS; },
  announce, sync, push: () => sync.push(snapshot), save, essence: () => essence(),
};
