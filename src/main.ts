import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './ui/style.css';
import icons from './ui/icons.svg.html?raw';
import { BUILD, CATEGORIES, Category, TIERS, nextTier, tierOf, tierRank } from './game/catalog';
import { BuildingType, tileAt } from './game/map';
import { migrate, stepMonth } from './game/sim';
import { REACH, coverage, fertility, inReach } from './game/reach';
import { storyFor } from './game/stories';
import {
  Change, GameState, MonthReport, SEASONS, Tool, UndoStep, costAt, demolish, newGame, placeBuilding, placeRoad,
  rebuild, rebuildCost, refund, roadPath, season, undoLast, whyNot, year,
} from './game/state';
import { DANGER, LEVELS, RAIDS, Threat, ThreatEvent, ThreatKind, ThreatLevel, defenceAt, reportOf, sideOf, stepThreats } from './game/threats';
import { RAID } from './render/walkers';
import { RACES, Race, rules } from './game/races';
import { PathMark, WorldView } from './render/world';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const ico = (n: string, c = 'i') => `<svg class="${c}"><use href="#i-${n}"/></svg>`;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const pct = (f: number) => `${Math.round(f * 100)}%`;

document.body.insertAdjacentHTML('afterbegin', icons);
const app = $('#app');
const RACE = 'humans';
const CITY = 'Riverhold';

/* ---------- the realm, saved on this device ---------- */
/** A realm of another race can be tried with ?race=dwarves (elves, orcs); it keeps its own save. Race select arrives with the races milestone. */
const ASKED = new URLSearchParams(location.search).get('race') as Race | null;
const START_RACE: Race = ASKED && RACES.includes(ASKED) ? ASKED : 'humans';
const SAVE_KEY = 'realmforge.save.v1' + (START_RACE === 'humans' ? '' : '.' + START_RACE);
function loadGame(): { s: GameState; resumed: boolean } {
  try {
    const j = localStorage.getItem(SAVE_KEY);
    if (j) { const s = JSON.parse(j) as GameState; if (s?.version === 1 && s.map?.tiles?.length === s.map.size * s.map.size) return { s, resumed: true }; }
  } catch { /* private mode or a damaged save: start fresh */ }
  return { s: newGame(7, START_RACE), resumed: false };
}
const loaded = loadGame();
const s = loaded.s;
migrate(s);
const news = (s.log ??= []);
s.paused = false;
const undo: UndoStep[] = [];
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }
addEventListener('visibilitychange', () => { if (document.hidden) save(); });
addEventListener('pagehide', save);

/** What next month looks like if nothing changes: drives the breakdowns and the demand meter. */
let fc: MonthReport = forecast();
function forecast() { return stepMonth(JSON.parse(JSON.stringify(s)) as GameState); }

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
  $('#toastT').textContent = text;
  const b = $<HTMLButtonElement>('#toastBtn');
  b.hidden = !action;
  if (action) { b.textContent = action.label; b.onclick = () => { action.run(); $('#toast').hidden = true; }; }
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($('#toast').hidden = true), action ? 4500 : 2800);
}

/* ---------- town crier: guided start and news ---------- */
interface Step { text: string; tab?: Category; tool?: Tool }
const GUIDE: Step[] = [
  { text: 'Families need homes. Tap here, then place a cottage beside a road.', tab: 'homes', tool: 'cottage' },
  { text: 'More mouths need more bread. Place a farmstead beside a road.', tab: 'homes', tool: 'farm' },
  { text: 'Now lay a road: choose Road and drag across the meadow.', tab: 'roads', tool: 'road' },
  { text: `${CITY} will grow by itself now. Tap gold, people, food or mood at the top to see why.` },
];
let newsTimer = 0;
let crierAt: { x: number; y: number } | null = null;
function crier(text: string, kind: '' | 'danger' | 'omen' = '', hold = 12000) {
  crierAt = null;
  const c = $('#crier');
  c.classList.remove('danger', 'omen', 'pulse');
  if (kind) c.classList.add(kind);
  c.querySelector('b')!.textContent = text;
  clearTimeout(newsTimer);
  if (s.guide >= 0) newsTimer = window.setTimeout(showGuide, hold);
}
/** Announces news through the crier and keeps it for the Council's record. Tapping it goes to the place. */
function announce(text: string, kind: '' | 'danger' | 'omen' = '', at?: { x: number; y: number }) {
  news.push({ m: s.month, text, kind, ...(at ?? {}) });
  if (news.length > 30) news.shift();
  crier(text, kind);
  crierAt = at ?? null;
}
function showGuide() {
  if (s.guide < 0) return;
  crier(GUIDE[s.guide].text);
  $('#crier').classList.toggle('pulse', s.guide < 3);
}
function advanceGuide(did: Tool) {
  if (s.guide < 0 || GUIDE[s.guide].tool !== did) return;
  s.guide++;
  showGuide();
}
$('#crier').onclick = () => {
  if (s.guide >= 0 && s.guide < GUIDE.length) {
    const g = GUIDE[s.guide];
    if (g.tool) { tab = g.tab!; openBuild(true); setTool(g.tool); return; }
    s.guide = -1; save();
    crier('Tap any building to see what it does.');
    openStat('gold');
    return;
  }
  if (crierReport != null && threats().list.some((t) => t.id === crierReport && t.result)) { openReport(crierReport); return; }
  if (crierAt && world) {
    world.camera.centerOn(crierAt.x, crierAt.y); world.select(crierAt.x, crierAt.y);
    if ((tileAt(s.map, crierAt.x, crierAt.y)?.b ?? -1) >= 0) openStat({ ...crierAt });
    return;
  }
  world?.camera.centerOn(crossroads, crossroads - 1);
};

/* ---------- build menu ---------- */
let tab: Category = 'homes';
$('#btabs').innerHTML = CATEGORIES.map(([k, i, l]) => `<button data-tab="${k}">${ico(i)}${l}</button>`).join('');
$$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Category; renderCards(); }));
const art = (k: Tool) => (k === 'road' ? `art/${RACE}_t_road.jpg` : `art/${RACE}_b_${k}.webp`);
const isLocked = (k: Tool) => { const d = BUILD[k]; return !!d.tier && tierRank(tierOf(s.people)) < tierRank(d.tier); };
function renderCards() {
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  const items = (Object.keys(BUILD) as Tool[]).filter((k) => k !== 'keep' && (tab === 'village' ? k !== 'road' : BUILD[k].cat === tab));
  $('#bcards').innerHTML = items.map((k) => {
    const d = BUILD[k], locked = isLocked(k), poor = !locked && s.gold < d.cost;
    const price = locked ? ico('lock') + d.tier : ico('coin') + d.cost;
    return `<button class="bcard${locked ? ' locked' : ''}${poor ? ' poor' : ''}" data-b="${k}" aria-pressed="${tool === k}" title="${d.does}"><img src="${art(k)}" alt=""><b>${d.name}</b><span>${price}</span></button>`;
  }).join('');
  $$('[data-b]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.b as Tool;
    if (isLocked(k)) { const t = TIERS.find(([n]) => n === BUILD[k].tier)!; toast(`${BUILD[k].name} unlocks when ${CITY} reaches ${t[1]} people.`); return; }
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
let pending: { x: number; y: number } | null = null;
let drag: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;
let tag: { x: number; y: number; text: string; bad: boolean } | null = null;

function setTool(t: Tool | null) {
  tool = t; pending = null; drag = null;
  world?.clearMarks(); setTag(null); drawOverlay();
  if (world) world.camera.placing = !!t;
  $('#placebar').hidden = !t;
  if (t) {
    closeInfo();
    if (!isBrowser()) openBuild(false);
    $<HTMLImageElement>('#pbImg').src = art(t);
    $('#pbName').textContent = `${BUILD[t].name} · ${BUILD[t].cost} gold`;
    hint(t === 'road'
      ? (isBrowser() ? 'Drag across the map to lay road.' : 'Drag your finger across the map to lay road.')
      : (isBrowser() ? 'Click beside a road to build. Esc to stop.' : 'Tap the map where it should go.'));
    $<HTMLButtonElement>('#pbOk').disabled = true;
    $('#pbOk').style.display = t === 'road' ? 'none' : '';
    $('#fab').innerHTML = ico('close', 'i l'); $('#buildL').textContent = 'Done';
  } else if (!isBrowser()) { openBuild(false); }
  if (isBrowser() || !$('#build').hidden) renderCards();
}
function hint(text: string, bad = false) { const h = $('#pbHint'); h.textContent = text; h.classList.toggle('bad', bad); }
$('#pbCancel').onclick = () => setTool(null);
$('#pbOk').onclick = () => { if (pending && tool && tool !== 'road') build(tool, pending.x, pending.y); };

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
  if (!tileAt(s.map, x, y)) { world!.clearMarks(); setTag(null); return false; }
  world!.showGhost(t, x, y, !why);
  if (REACH[t]) drawOverlay({ type: t, x, y });
  setTag({ x, y, text: why || `${costAt(s, t, x, y)}`, bad: !!why });
  return !why;
}

function roadMarks(a: { x: number; y: number }, b: { x: number; y: number }) {
  let gold = s.gold, n = 0, cost = 0, last = '';
  const marks: PathMark[] = [];
  for (const p of roadPath(a, b)) {
    const why = whyNot(s, 'road', p.x, p.y);
    if (why === 'Already a road' || why === 'Off the map') continue;
    const c = costAt(s, 'road', p.x, p.y);
    const ok = (!why || why === 'Not enough gold') && c <= gold;
    if (ok) { gold -= c; n++; cost += c; } else last = why || 'Not enough gold';
    marks.push({ ...p, ok });
  }
  return { marks, n, cost, last };
}
function showRoad() {
  if (!drag || !world) return;
  const r = roadMarks(drag.a, drag.b);
  world.showPath(r.marks);
  setTag(r.marks.length ? { ...drag.b, text: r.n ? `${r.n} road${r.n > 1 ? 's' : ''} · ${r.cost}` : r.last, bad: !r.n } : null);
}

const toolHooks = {
  down(sx: number, sy: number) {
    if (tool !== 'road') return false;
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
    const path = roadPath(drag.a, drag.b).filter((p) => tileAt(s.map, p.x, p.y));
    const r = roadMarks(drag.a, drag.b);
    drag = null; world!.clearMarks(); setTag(null);
    const ch = placeRoad(s, path, undo);
    if (!ch) { toast(r.last || 'Nothing to build there'); return; }
    changed(ch, ch.tiles.length > 1 ? `${ch.tiles.length} roads laid` : 'Road laid');
    advanceGuide('road');
  },
  cancel() { drag = null; world?.clearMarks(); setTag(null); },
  hover(sx: number, sy: number) {
    if (!tool || drag || !world) return;
    const t = world.tileAtScreen(sx, sy);
    if (tool === 'road') {
      const r = roadMarks(t, t);
      world.showPath(r.marks);
      setTag(r.marks.length ? { ...t, text: r.n ? `${r.cost}` : r.last, bad: !r.n } : null);
    } else preview(tool, t.x, t.y);
  },
};

function build(t: BuildingType, x: number, y: number) {
  const why = whyNot(s, t, x, y);
  const ch = why ? null : placeBuilding(s, t, x, y, undo);
  if (!ch) { toast(why || 'Can’t build there'); return; }
  pending = null;
  $<HTMLButtonElement>('#pbOk').disabled = true;
  hint(isBrowser() ? 'Click to build another, or Esc to stop.' : 'Tap to place another, or ✕ when done.');
  changed(ch, `${BUILD[t].name} built`);
  advanceGuide(t);
}

/** After anything on the map changed: redraw, recount, save, offer undo. */
function changed(ch: Change, msg: string | null) {
  world?.refresh(ch.tiles);
  world?.clearMarks(); setTag(null);
  if (undo.length > 60) undo.shift();
  if (msg) toast(msg, { label: 'Undo', run: doUndo });
  fc = forecast(); hud(); save(); drawOverlay();
  world?.setTown(s.people, season(s));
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
  const folk = world.walkerAt(sx, sy);
  if (folk) { world.select(folk.x, folk.y); openBuilding(folk.x, folk.y); return; }
  const t = tileAt(s.map, x, y);
  if (t && t.b >= 0) { world.select(x, y); openBuilding(x, y); }
  else if (t && t.g === 'road') { world.select(x, y); openRoad(x, y); }
  else { world.clearMarks(); closeInfo(); }
}

/* ---------- time ---------- */
/** One month at 1×: 20 seconds, so a year takes about four minutes (in line with other city builders). */
const MONTH_MS = 20000;
let acc = 0, lastT = performance.now(), running = false;
function frame(now: number) {
  const dt = Math.min(250, now - lastT); lastT = now;
  if (running && !s.paused && !document.hidden) {
    acc += dt * s.speed;
    if (acc >= MONTH_MS) { acc -= MONTH_MS; month(); }
    raidNews(acc / MONTH_MS);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function month() {
  const tier0 = tierOf(s.people), sn0 = season(s);
  const r = stepMonth(s);
  fc = forecast();
  const tier1 = tierOf(s.people), sn1 = season(s);
  if (tierRank(tier1) > tierRank(tier0)) {
    const opened = (Object.keys(BUILD) as Tool[]).filter((k) => BUILD[k].tier === tier1).map((k) => BUILD[k].name);
    announce(`${CITY} is now a ${tier1}!${opened.length ? ' New to build: ' + opened.join(', ') + '.' : ''}`, 'omen');
  } else if (r.food.fed < 1) announce('People are going hungry. Build farmsteads, or a mill on the river.', 'danger');
  else if (s.gold < 0) announce('The treasury is empty. Raise the tithe or build market stalls.', 'danger');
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
  if (r.people.revolt) {
    const [x, y] = r.people.revolt;
    world?.refresh([y * s.map.size + x]);
    announce('The orcs have turned on their masters and put a building to the torch! Raise their Fear.', 'danger', { x, y });
  }
  if (sn1 !== sn0) world?.setSeason(sn1);
  onThreats(stepThreats(s));
  world?.setTown(s.people, sn1);
  hud();
  if (sheet) renderSheet();
  if (isBrowser() || !$('#build').hidden) renderCards();
  if (s.month % 3 === 0) save();
}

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
  $('#sGold').textContent = fmt(s.gold);
  $('#bGold').textContent = fmt(s.gold);
  $('#sPeople').textContent = fmt(s.people);
  $('#sFood').textContent = pct(fc.food.fed);
  $('#sMood').textContent = `${s.mood}%`;
  $('[data-stat=gold]').classList.toggle('bad', s.gold < 0);
  $('[data-stat=food]').classList.toggle('bad', fc.food.fed < 1);
  $('[data-stat=mood]').classList.toggle('bad', s.mood < 40);
  $('#date').textContent = `${tierOf(s.people)}${s.race && s.race !== 'humans' ? ' of ' + rules(s).name : ''} · ${SEASONS[season(s)]}, Year ${year(s)}`;
  const bars = $$('#needBtn .tr i'), d = fc.demand;
  [d.homes, d.markets, d.workshops].forEach((v, i) => (bars[i].style.height = `${Math.max(6, v)}%`));
}

/* ---------- sheets: stat breakdowns, buildings, settings ---------- */
type SheetKind = 'gold' | 'people' | 'food' | 'mood' | 'need' | 'settings' | 'council' | { x: number; y: number } | { report: number };
let sheet: SheetKind | null = null;
function openStat(k: SheetKind) { if (!isBrowser()) openBuild(false); if (tool) setTool(null); sheet = k; renderSheet(); }
function closeInfo() { sheet = null; $('#info').hidden = true; }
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
      <div><div class="slab"><span>Tithe</span><b id="titheV">${s.tithe}%</b></div>
      <input type="range" id="titheR" min="0" max="20" step="1" value="${s.tithe}" aria-label="Tithe rate"></div>
      <p class="hint" style="margin:0">People accept a tithe up to 8%. Above that their mood falls; below it they cheer.</p>`;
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
        ${s.race === 'orcs' ? row('Captives in the pens', fmt(s.captives ?? 0)) + row('Captives taken / escaped', `${signed(r.people.taken ?? 0)} / ${signed(-(r.people.escaped ?? 0))}`) : row('Settlers arriving', signed(r.people.settlers), cls(r.people.settlers))}
        ${row('Deaths', signed(-r.people.deaths), cls(-r.people.deaths))}
        ${row('Children coming of age', fmt(r.people.grownUp))}
        ${row('Leaving', signed(-r.people.leaving), cls(-r.people.leaving))}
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
        ${row('Smithy tools', r.food.toolBonus ? `+${pct(r.food.toolBonus)}` : 'none')}
      </div>
      ${tip(r.food.season === 3 ? 'Nothing grows in winter. The town lives on what the granary holds.' : 'Autumn brings the biggest harvest. Store enough for three winter months.')}`;
  } else if (sheet === 'mood') {
    const total = Math.max(5, Math.min(100, r.mood.reduce((n, [, v]) => n + v, 0)));
    const fear = rules(s).spirit === 'fear';
    title = fear ? 'Fear' : 'Mood';
    body = `<div class="big">${s.mood}% <small>${fear ? 'fear of the warchief' : 'content'}</small></div>
      <div class="rows">${r.mood.map(([l, v], i) => row(l, i === 0 ? `${v}` : signed(v), i === 0 ? '' : cls(v))).join('')}
      ${row('Heading towards', `${total}%`, 'tot')}</div>
      ${tip(({ humans: 'Below 35% families start to leave. Above 50% settlers arrive.', elves: 'Elves are slow to change their minds. Below 45% they begin to sail West, and never return. Above 55% others come out of the woods.', dwarves: 'Dwarves remember: ruins and raids weigh twice as long. Below 30% they leave. A full treasury and mood above 50% draw kin from other holds.', orcs: 'Above 50% orcs work and breed. Below 30% they fight each other and captives escape. Below 15% they rise up and burn.' } as Record<Race, string>)[s.race ?? 'humans'])}`;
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
    title = 'The Council';
    body = council(r).map(([i, who, text]) => `<div class="adv"><i>${ico(i)}</i><div><b>${who}</b><p>${text}</p></div></div>`).join('')
      + (news.length ? `<div class="slab" style="margin-top:6px"><span>The crier’s record</span></div><div class="rows">${news.slice(-6).reverse().map((n) => row(n.text, `${SEASONS[Math.floor((n.m % 12) / 3)]} ${Math.floor(n.m / 12) + 1}`)).join('')}</div>` : '');
  } else if (sheet === 'settings') {
    title = 'Settings';
    body = `<div><div class="slab"><span>Speed</span><b>${s.paused ? 'Paused' : s.speed + '×'}</b></div>
      <div class="seg" style="margin-top:8px">${[0, 1, 2, 3].map((v) => `<button data-sp="${v}" aria-pressed="${v === 0 ? s.paused : !s.paused && s.speed === v}">${v ? v + '×' : 'Pause'}</button>`).join('')}</div></div>
      <div><div class="slab"><span>Threats</span><b>${LEVELS[threats().level].name}</b></div>
      <div class="seg" style="margin-top:8px">${(Object.keys(LEVELS) as ThreatLevel[]).map((k) => `<button data-lv="${k}" aria-pressed="${threats().level === k}">${LEVELS[k].name}</button>`).join('')}</div>
      <p class="hint" style="margin:8px 0 0">${threats().level === 'peaceful' ? 'Peaceful turns off raids and wolves. Fires, floods and hard winters still happen, gently.' : threats().level === 'gentle' ? 'Gentle: threats come half as often and bands are smaller.' : threats().level === 'harsh' ? 'Harsh: threats come more often and bands are bigger.' : 'Every threat is warned before it arrives. Peaceful turns raids off.'}</p></div>
      <p class="hint" style="margin:0">${CITY} saves on this device by itself. Saving across phone and browser with your name and code arrives in a later build.</p>
      <div class="btnrow"><button class="btn sec" id="guideBtn">Show the guide again</button><button class="btn sec" id="resetBtn">Start a new realm</button></div>`;
  } else if ('report' in sheet) {
    const id = sheet.report, th = threats().list.find((t) => t.id === id);
    if (!th?.result) return closeInfo();
    const rp = reportOf(th), bad = th.result.outcome !== 'driven' && th.kind !== 'winter';
    title = rp.title;
    body = `<div class="verdict${bad ? ' bad' : ''}">${rp.head}</div>
      <div class="rows">${rp.rows.map(([l, v]) => row(l, v, v !== '0' && v !== '0 gold' ? 'dn' : '')).join('')}</div>
      <div><div class="slab"><span>What helped</span></div><ul class="helped">${rp.helped.map((h) => `<li>${h}</li>`).join('')}</ul></div>
      <div class="adv"><i>${ico('shield')}</i><div><b>The Captain of the Watch</b><p>${rp.advice}</p></div></div>
      <div class="btnrow">${th.result.burned.some(([x, y]) => s.map.buildings.some((b) => b.x === x && b.y === y && b.ruin)) ? '<button class="btn pri" id="rebuildAll">Rebuild</button>' : ''}<button class="btn sec" id="showIt">Show it</button></div>`;
  } else {
    const { x, y } = sheet, t = tileAt(s.map, x, y);
    if (!t) return closeInfo();
    if (t.b >= 0 && s.map.buildings[t.b].ruin) {
      const b = s.map.buildings[t.b], d = BUILD[b.type], st = storyFor(s, b), cost = rebuildCost(b.type);
      title = d.homes && st.title !== d.name ? `Ruins of ${st.title.replace(/^The /, 'the ')}’s home` : `Ruins of the ${d.name.toLowerCase()}`;
      body = `<div class="story"><img class="ruinimg" src="art/${RACE}_ruin.webp" alt=""><div><p class="fam" style="margin:0 0 4px">Burned, and standing empty.</p><p class="hint" style="margin:0">A ruin houses no one and does no work. Rebuilding costs half the price of new.</p></div></div>
        <div class="btnrow"><button class="btn pri" id="rebuildBtn"${s.gold < cost ? ' disabled' : ''}>Rebuild · ${cost} gold</button><button class="btn sec" id="demoBtn">Clear ruins</button></div>`;
    } else if (t.b >= 0) {
      const b = s.map.buildings[t.b], d = BUILD[b.type], st = storyFor(s, b);
      title = st.title;
      body = `<div class="story"><img src="${art(b.type)}" alt=""><div>${st.people ? `<p class="fam" style="margin:0 0 4px">${st.people}</p>` : ''}<p class="hint" style="margin:0">${st.people && st.title !== d.name ? d.name + '. ' : ''}${d.does}</p></div></div>
        <div class="lines">${st.lines.map((l) => `<p>${l}</p>`).join('')}</div>
        <dl class="kv">
          ${d.homes ? `<dt>Houses</dt><dd>${d.homes} people</dd>` : ''}
          ${d.jobs ? `<dt>Workers</dt><dd>${d.jobs} needed, ${pct(r.staffing)} staffed</dd>` : ''}
          <dt>Upkeep</dt><dd>${d.upkeep ? `${d.upkeep} gold a month` : 'none'}</dd>
        </dl>
        ${b.type === 'keep' ? '' : `<div class="btnrow"><button class="btn sec" id="demoBtn">Demolish · +${refund(b.type)} gold</button></div>`}`;
    } else if (t.g === 'road') {
      title = 'Road';
      body = `<p class="fam" style="margin:0">${BUILD.road.does}</p><p class="hint" style="margin:0">Every 25 road tiles cost 1 gold a month to keep up.</p>
        <div class="btnrow"><button class="btn sec" id="demoBtn">Remove road · +${refund('road')} gold</button></div>`;
    } else return closeInfo();
  }
  $('#infoT').textContent = title;
  $('#infoB').innerHTML = body;
  $('#info').hidden = false;

  // Wire the controls inside.
  const range = document.getElementById('titheR') as HTMLInputElement | null;
  if (range) range.oninput = () => {
    s.tithe = Number(range.value); fc = forecast();
    $('#titheV').textContent = `${s.tithe}%`; $('#goldRows').innerHTML = goldRows(fc); hud(); save();
  };
  $$('[data-sp]').forEach((b) => (b.onclick = () => setSpeed(Number(b.dataset.sp) as 0 | 1 | 2 | 3)));
  $$('[data-lv]').forEach((b) => (b.onclick = () => setLevel(b.dataset.lv as ThreatLevel)));
  const rb = document.getElementById('rebuildBtn');
  if (rb && typeof sheet === 'object' && 'x' in sheet) {
    const { x, y } = sheet;
    rb.onclick = () => { const ch = rebuild(s, x, y, undo); if (ch) changed(ch, `${ch.label} rebuilt`); else toast('Not enough gold'); };
  }
  const ra = document.getElementById('rebuildAll');
  if (ra && typeof sheet === 'object' && 'report' in sheet) {
    const th = threats().list.find((t) => sheet && typeof sheet === 'object' && 'report' in sheet && t.id === sheet.report);
    ra.onclick = () => {
      const done: number[] = [];
      for (const [x, y] of th?.result?.burned ?? []) { const ch = rebuild(s, x, y, undo); if (ch) done.push(...ch.tiles); }
      if (done.length) changed({ tiles: done, label: 'Rebuilt' }, `${done.length} rebuilt`); else toast('Not enough gold to rebuild');
    };
  }
  const si = document.getElementById('showIt');
  if (si && typeof sheet === 'object' && 'report' in sheet) {
    const th = threats().list.find((t) => sheet && typeof sheet === 'object' && 'report' in sheet && t.id === sheet.report);
    si.onclick = () => { if (!th) return; closeInfo(); world?.camera.centerOn(th.x, th.y); world?.select(th.x, th.y); };
  }
  const demo = document.getElementById('demoBtn');
  if (demo && typeof sheet === 'object' && 'x' in sheet) {
    const { x, y } = sheet;
    demo.onclick = () => { const ch = demolish(s, x, y, undo); if (ch) { closeInfo(); changed(ch, `${ch.label} removed`); } };
  }
  const reset = document.getElementById('resetBtn');
  if (reset) reset.onclick = () => {
    if (reset.dataset.armed) { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } removeEventListener('pagehide', save); location.reload(); return; }
    reset.dataset.armed = '1'; reset.textContent = 'Tap again to start over';
  };
  const gb = document.getElementById('guideBtn');
  if (gb) gb.onclick = () => { s.guide = 0; closeInfo(); showGuide(); save(); };
}

function goldRows(r: MonthReport) {
  const g = r.gold;
  return row(`Tithe from ${fmt(s.people)} people`, signed(g.tithe), cls(g.tithe))
    + row('Market fees', signed(g.fees), cls(g.fees))
    + row('Building upkeep', signed(-g.upkeep), cls(-g.upkeep))
    + row('Road repairs', signed(-g.roads), cls(-g.roads))
    + (g.firewood ? row('Winter firewood', signed(-g.firewood), 'dn') : '')
    + row('Each month', signed(g.net), 'tot');
}

/* ---------- keys ---------- */
addEventListener('keydown', (e) => {
  const tg = e.target as HTMLElement;
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) return;
  if (e.key === 'Escape') { if (tool) setTool(null); else if (sheet) { closeInfo(); world?.clearMarks(); } else openBuild(false); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); doUndo(); }
  else if (e.key === ' ') { e.preventDefault(); setSpeed(s.paused ? s.speed : 0); }
  else if (e.key === '1' || e.key === '2' || e.key === '3') setSpeed(Number(e.key) as 1 | 2 | 3);
  else if ((e.key === 'b' || e.key === 'B') && !isBrowser()) openBuild($('#build').hidden);
  else if (e.key === 'r' || e.key === 'R') { tab = 'roads'; setTool(tool === 'road' ? null : 'road'); }
});

/* ---------- not in this build yet ---------- */
$('#councilBtn').onclick = () => openStat('council');

/** What each adviser says, from next month's forecast. */
function council(r: MonthReport): [string, string, string][] {
  const out: [string, string, string][] = [];
  const g = r.gold;
  out.push(['coin', 'The Steward', g.net < 0
    ? `We spend ${fmt(-g.net)} gold a month more than we take in. Raise the tithe a little, or build market stalls near the homes.`
    : s.gold > 1500 && s.race === 'orcs' ? `The war chest holds ${fmt(s.gold)} gold. Keep the tribute high, and spend it on pits, larders and war posts.`
    : s.gold > 1500 && s.tithe > 6 ? `The coffers hold ${fmt(s.gold)} gold. We could lower the tithe and the people would thank you.`
    : `We take in ${signed(g.net)} gold a month. The treasury is steady.`]);
  const perYear = (r.food.farms * (1 + r.food.toolBonus) + r.food.millBonus) * 30 * r.food.soil * r.staffing * 10.2; // 3 months of each season
  const ratio = r.food.eaten ? perYear / (r.food.eaten * 12) : 2;
  const more = Math.max(1, Math.ceil((r.food.eaten * 12 - perYear) / (30 * Math.max(0.6, r.food.soil) * 10.2)));
  out.push(['food', 'The Reeve', ratio < 1
    ? `Over a year our farms feed about ${pct(ratio)} of the town. We need ${more} more farmstead${more > 1 ? 's' : ''}, on good soil by the river.`
    : `Our farms grow enough for the whole year, with ${pct(ratio - 1)} to spare.${season(s) === 2 && s.stores < r.food.eaten * 3 ? ' But the granary is thin for winter.' : ''}`]);
  const watch = s.map.buildings.filter((b) => b.type === 'watch' && !b.ruin).length;
  const coming = threats().list.find((t) => t.stage === 'omen' && RAIDS.includes(t.kind));
  out.push(['shield', 'The Captain of the Watch', coming ? captainOn(coming) : !watch
    ? (isLocked('watch') ? `All is quiet. When ${CITY} becomes a village, raise a Watch house among the homes.` : 'There is no Watch. Raise a Watch house among the homes.')
    : r.reach.safety < 0.75 ? `Only ${pct(r.reach.safety)} of homes are within reach of the Watch. Raise another on the far side of town.`
    : 'The streets are safe and the gates are kept.']);
  const free = r.homes - s.people, d = r.demand;
  const top = d.homes >= d.markets && d.homes >= d.workshops ? 'Families are waiting for cottages.' : d.markets >= d.workshops ? (r.reach.trade < 0.75 ? 'Some homes are far from any market. Build a stall near them.' : 'The markets are crowded. Build another stall.') : 'Idle hands want work. A smithy or a mill would help.';
  out.push(['hammer', 'The Master Builder', `We have ${fmt(Math.max(0, free))} free bed${free === 1 ? '' : 's'}. ${top}`]);
  const rows = r.mood.slice(1).sort((a, b) => a[1] - b[1]);
  const worst = rows[0], best = rows[rows.length - 1];
  out.push(['mood', 'The Elder', worst && worst[1] < 0 ? `Folk grumble most about this: ${worst[0].toLowerCase()}.` : `The people are content. What cheers them most: ${(best ? best[0] : 'life in the realm').toLowerCase()}.`]);
  return out;
}

/* ---------- threats: omens, danger cards, raids and reports ---------- */
const threats = () => (s.threats ??= { level: 'standard', list: [], seen: [], nextId: 1, last: {} });
const ICON: Record<ThreatKind, string> = { fire: 'flame', flood: 'drop', winter: 'snow', wolves: 'fear', bandits: 'swords', raiders: 'swords' };
const where = (t: Threat) => t.from ?? { x: t.x, y: t.y };

function captainOn(t: Threat) {
  const d = defenceAt(s, t.x, t.y), need = t.size * 0.35, side = t.from ? sideOf(s.map, t.from.x, t.from.y) : 'far';
  const target = s.map.buildings.find((b) => b.x === t.x && b.y === t.y);
  const what = target ? BUILD[target.type].name.toLowerCase() : 'homes';
  if (d.strength >= need) return `${t.size} ${t.kind} are coming from the ${side}. We have ${d.fighters} fighters near the ${what}. That should be enough.`;
  const more = Math.ceil((need - d.strength) / rules(s).watch);
  return `${t.size} ${t.kind} are coming from the ${side}, and only ${d.fighters} of ours stand near the ${what}. Raise ${more} more Watch house${more > 1 ? 's' : ''} within reach of it.`;
}

let crierReport: number | null = null;
function onThreats(ev: ThreatEvent[]) {
  // Omens first, then what is over, then what strikes: the most urgent ends up on the crier.
  const order = { omen: 0, over: 1, strike: 2 };
  ev.sort((a, b) => order[a.type] - order[b.type]);
  for (const e of ev) {
    const t = e.threat;
    if (e.type === 'over') {
      for (const [x, y] of t.result?.burned ?? []) world?.refresh([y * s.map.size + x]);
      announce(e.text, t.result?.outcome === 'driven' ? '' : 'danger', { x: t.x, y: t.y });
      crierReport = t.id;
      if (!sheet && !tool && !cardOpen) openReport(t.id);
    } else {
      announce(e.text, e.type === 'strike' ? 'danger' : 'omen', where(t));
      crierReport = null;
      if (e.first) dangerCard(t);
    }
  }
  if (ev.some((e) => e.type === 'over')) { fc = forecast(); save(); }
  world?.setThreats(threats().list);
  marks();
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
  $('#cardT').textContent = `A new danger: ${d.name}`;
  $('#cardP').textContent = news[news.length - 1]?.text ?? '';
  $('#cardL').innerHTML = `<li><b>What:</b> ${d.what}</li><li><b>When:</b> ${d.when}</li><li><b>What helps:</b> ${d.helps}</li>`;
  $('#cardS .ic').innerHTML = ico(ICON[t.kind], 'i l');
  $('#cardS').hidden = false;
  if (!cardOpen) { cardWasPaused = s.paused; setSpeed(0); }
  cardOpen = true;
  const close = () => { $('#cardS').hidden = true; cardOpen = false; if (!cardWasPaused) setSpeed(s.speed); };
  $('#cardOk').onclick = close;
  $('#cardGo').onclick = () => { close(); const w = where(t); world?.camera.centerOn(w.x, w.y); };
  ($('#cardGo') as HTMLButtonElement).focus();
}

function setLevel(k: ThreatLevel) {
  const ts = threats();
  ts.level = k;
  // Peaceful calls off any raid still on its way.
  if (!LEVELS[k].raids) ts.list = ts.list.filter((t) => !(RAIDS.includes(t.kind) && t.stage === 'omen'));
  world?.setThreats(ts.list); marks(); save(); renderSheet();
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
    const label = t.stage === 'omen' ? (RAIDS.includes(t.kind) ? `${t.size} ${t.kind}` : DANGER[t.kind].name) : t.kind === 'flood' ? 'flood' : t.kind === 'fire' ? 'fire!' : t.kind;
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
  if (!world) return;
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
}
/** Shades the map for the chosen overlay, plus the reach of a building being placed. */
function drawOverlay(placing?: { type: BuildingType; x: number; y: number }) {
  if (!world) return;
  const k = placing ? forTool[placing.type] ?? overlay : overlay;
  const lg = $('#legend');
  if (!k) { world.showOverlay(null); lg.hidden = true; return; }
  const n = s.map.size, cells: { i: number; color: number; alpha: number }[] = [];
  if (k === 'soil') {
    const f = fertility(s.map);
    s.map.tiles.forEach((t, i) => {
      if (t.g === 'water' || t.g === 'bridge' || t.g === 'road') return;
      const v = Math.max(0, Math.min(1, (f[i] - 0.72) / 0.6));
      cells.push({ i, color: mix(0x9a6a3a, 0x6fcf4a, v), alpha: 0.42 });
    });
    lg.innerHTML = `<span class="sw" style="background:#9a6a3a"></span>Poor soil <span class="sw" style="background:#6fcf4a"></span>Rich soil`;
  } else {
    const o = OVL[k], cov = coverage(s.map, ...o.types);
    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0;
      const fresh = !!placing && !cov[i] && inReach(placing.type, placing.x, placing.y, x, y);
      if (cov[i] || fresh) cells.push({ i, color: o.color, alpha: fresh ? 0.5 : 0.34 });
    }
    for (const b of s.map.buildings) if (BUILD[b.type].homes && !b.ruin && !cov[b.y * n + b.x] && !(placing && inReach(placing.type, placing.x, placing.y, b.x, b.y))) cells.push({ i: b.y * n + b.x, color: 0xd0604a, alpha: 0.55 });
    lg.innerHTML = `<span class="sw" style="background:${o.css}"></span>${o.label} <span class="sw" style="background:#D0604A"></span>${o.none}`;
  }
  world.showOverlay(cells);
  lg.hidden = false;
}
const mix = (a: number, b: number, t: number) => {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) + ((((b >> sh) & 255) - ((a >> sh) & 255)) * t));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

/* ---------- the map ---------- */
($('#crest') as HTMLElement).style.backgroundImage = `url(art/${RACE}_art.jpg)`;
$('#cityName').textContent = CITY;
if (s.race && s.race !== 'humans') { $('[data-stat=mood]').setAttribute('aria-label', rules(s).spirit === 'fear' ? 'Fear' : 'Mood'); }
let world: WorldView | null = null;
applyLayout();
setSpeed(s.speed);
hud();
const crossroads = Math.floor(s.map.size / 2) - 1;
world = new WorldView({
  host: $('#mapHost'), map: s.map, race: RACE, viewport, onTap, tool: toolHooks,
  onProgress: (d, t) => {
    $('#loadBar').style.width = `${(d / t) * 100}%`;
    if (d === t) {
      $('#loading').classList.add('done');
      running = true; lastT = performance.now();
      if (s.guide >= 0) showGuide();
      else crier(loaded.resumed ? `Welcome back to ${CITY}.` : `Welcome to ${CITY}.`);
    }
  },
});
world.onFrame = () => { placeTag(); placeMarks(); };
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

// For automated tests and screenshots.
(window as unknown as { realmforge: unknown }).realmforge = {
  get world() { return world; }, state: s, undo, month, setTool, build, whyNot: (t: Tool, x: number, y: number) => whyNot(s, t, x, y),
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
  /** Jumps to a point in the current month, 0 to 1 (for tests and screenshots). */
  setProgress(p: number) { acc = p * MONTH_MS; },
};
