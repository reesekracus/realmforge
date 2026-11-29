import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './ui/style.css';
import icons from './ui/icons.svg.html?raw';
import { BUILD, CATEGORIES, Category, TIERS, nextTier, tierOf, tierRank } from './game/catalog';
import { BuildingType, tileAt } from './game/map';
import { stepMonth } from './game/sim';
import {
  Change, GameState, MonthReport, SEASONS, Tool, UndoStep, costAt, demolish, newGame, placeBuilding, placeRoad,
  refund, roadPath, season, undoLast, whyNot, year,
} from './game/state';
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
const SAVE_KEY = 'realmforge.save.v1';
function loadGame(): { s: GameState; resumed: boolean } {
  try {
    const j = localStorage.getItem(SAVE_KEY);
    if (j) { const s = JSON.parse(j) as GameState; if (s?.version === 1 && s.map?.tiles?.length === s.map.size * s.map.size) return { s, resumed: true }; }
  } catch { /* private mode or a damaged save: start fresh */ }
  return { s: newGame(), resumed: false };
}
const loaded = loadGame();
const s = loaded.s;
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
const soon = (what: string) => toast(`${what} arrive in a later test build.`);

/* ---------- town crier: guided start and news ---------- */
interface Step { text: string; tab?: Category; tool?: Tool }
const GUIDE: Step[] = [
  { text: 'Families need homes. Tap here, then place a cottage beside a road.', tab: 'homes', tool: 'cottage' },
  { text: 'More mouths need more bread. Place a farmstead beside a road.', tab: 'homes', tool: 'farm' },
  { text: 'Now lay a road: choose Road and drag across the meadow.', tab: 'roads', tool: 'road' },
  { text: `${CITY} will grow by itself now. Tap gold, people, food or mood at the top to see why.` },
];
let newsTimer = 0;
function crier(text: string, kind: '' | 'danger' | 'omen' = '', hold = 12000) {
  const c = $('#crier');
  c.classList.remove('danger', 'omen', 'pulse');
  if (kind) c.classList.add(kind);
  c.querySelector('b')!.textContent = text;
  clearTimeout(newsTimer);
  if (s.guide >= 0) newsTimer = window.setTimeout(showGuide, hold);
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
  world?.clearMarks(); setTag(null);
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
  fc = forecast(); hud(); save();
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
  const t = tileAt(s.map, x, y);
  if (t && t.b >= 0) { world.select(x, y); openBuilding(x, y); }
  else if (t && t.g === 'road') { world.select(x, y); openRoad(x, y); }
  else { world.clearMarks(); closeInfo(); }
}

/* ---------- time ---------- */
const MONTH_MS = 5000;
let acc = 0, lastT = performance.now(), running = false;
function frame(now: number) {
  const dt = Math.min(250, now - lastT); lastT = now;
  if (running && !s.paused && !document.hidden) {
    acc += dt * s.speed;
    if (acc >= MONTH_MS) { acc -= MONTH_MS; month(); }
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
    crier(`${CITY} is now a ${tier1}!${opened.length ? ' New to build: ' + opened.join(', ') + '.' : ''}`, 'omen', 20000);
  } else if (r.food.fed < 1) crier('People are going hungry. Build farmsteads, or a mill on the river.', 'danger');
  else if (s.gold < 0) crier('The treasury is empty. Raise the tithe or build market stalls.', 'danger');
  else if (sn1 !== sn0 && sn1 === 3) {
    const months = s.people ? s.stores / s.people : 9;
    crier(months >= 3 ? 'Winter has come. Nothing grows, but the granary is full enough.' : 'Winter has come and the granary is low. Build farmsteads before spring.', months >= 3 ? '' : 'danger');
  } else if (sn1 !== sn0 && sn1 === 0) crier(`Spring returns to ${CITY}. The fields are being sown.`);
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
  $('#date').textContent = `${tierOf(s.people)} · ${SEASONS[season(s)]}, Year ${year(s)}`;
  const bars = $$('#needBtn .tr i'), d = fc.demand;
  [d.homes, d.markets, d.workshops].forEach((v, i) => (bars[i].style.height = `${Math.max(6, v)}%`));
}

/* ---------- sheets: stat breakdowns, buildings, settings ---------- */
type SheetKind = 'gold' | 'people' | 'food' | 'mood' | 'need' | 'settings' | { x: number; y: number };
let sheet: SheetKind | null = null;
function openStat(k: SheetKind) { if (!isBrowser()) openBuild(false); if (tool) setTool(null); sheet = k; renderSheet(); }
function closeInfo() { sheet = null; $('#info').hidden = true; }
$('#infoClose').onclick = () => { closeInfo(); world?.clearMarks(); };
$$('[data-stat]').forEach((b) => (b.onclick = () => openStat(b.dataset.stat as SheetKind)));
$('#needBtn').onclick = () => openStat('need');
$('#bannerBtn').onclick = () => openStat('people');
$('#setBtn').onclick = () => openStat('settings');
function openBuilding(x: number, y: number) { openStat({ x, y }); }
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
        ${row('Homes', `${fmt(r.homes)} beds`)}
        ${row('Working age', `${fmt(r.workers)} for ${fmt(r.jobs)} jobs`)}
        ${row('Births next month', signed(r.people.births), cls(r.people.births))}
        ${row('Settlers arriving', signed(r.people.settlers), cls(r.people.settlers))}
        ${row('Deaths', signed(-r.people.deaths), cls(-r.people.deaths))}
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
        ${row('Mill bonus', r.food.millBonus ? `+${Math.round((r.food.millBonus / Math.max(1, r.food.farms)) * 100)}%` : 'none')}
        ${row('Smithy tools', r.food.toolBonus ? `+${pct(r.food.toolBonus)}` : 'none')}
      </div>
      ${tip(r.food.season === 3 ? 'Nothing grows in winter. The town lives on what the granary holds.' : 'Autumn brings the biggest harvest. Store enough for three winter months.')}`;
  } else if (sheet === 'mood') {
    const total = Math.max(5, Math.min(100, r.mood.reduce((n, [, v]) => n + v, 0)));
    title = 'Mood';
    body = `<div class="big">${s.mood}% <small>content</small></div>
      <div class="rows">${r.mood.map(([l, v], i) => row(l, i === 0 ? `${v}` : signed(v), i === 0 ? '' : cls(v))).join('')}
      ${row('Heading towards', `${total}%`, 'tot')}</div>
      ${tip('Below 35% families start to leave. Above 50% settlers arrive.')}`;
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
  } else if (sheet === 'settings') {
    title = 'Settings';
    body = `<div><div class="slab"><span>Speed</span><b>${s.paused ? 'Paused' : s.speed + '×'}</b></div>
      <div class="seg" style="margin-top:8px">${[0, 1, 2, 3].map((v) => `<button data-sp="${v}" aria-pressed="${v === 0 ? s.paused : !s.paused && s.speed === v}">${v ? v + '×' : 'Pause'}</button>`).join('')}</div></div>
      <p class="hint" style="margin:0">${CITY} saves on this device by itself. Saving across phone and browser with your name and code arrives in a later build.</p>
      <div class="btnrow"><button class="btn sec" id="guideBtn">Show the guide again</button><button class="btn sec" id="resetBtn">Start a new realm</button></div>`;
  } else {
    const { x, y } = sheet, t = tileAt(s.map, x, y);
    if (!t) return closeInfo();
    if (t.b >= 0) {
      const b = s.map.buildings[t.b], d = BUILD[b.type];
      title = d.name;
      body = `<div class="story"><img src="${art(b.type)}" alt=""><p class="fam" style="margin:0">${d.does}</p></div>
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
  const demo = document.getElementById('demoBtn');
  if (demo && typeof sheet === 'object') {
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
$('#ovlBtn').onclick = () => soon('Map overlays');
$('#councilBtn').onclick = () => soon('The Council and its advisers');

/* ---------- the map ---------- */
($('#crest') as HTMLElement).style.backgroundImage = `url(art/${RACE}_art.jpg)`;
$('#cityName').textContent = CITY;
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
world.onFrame = placeTag;
world.init().then(() => {
  const cv = world!.app.canvas;
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (tool) setTool(null); });
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && tool && !drag && !pending) { world!.clearMarks(); setTag(null); } });
  world!.camera.s.z = isBrowser() ? 1.1 : 0.85;
  world!.camera.centerOn(crossroads, crossroads - 1);
}).catch((err) => {
  console.error(err);
  $('#loading').innerHTML = '<span>Realmforge needs WebGL. Try another browser.</span>';
});
crier(loaded.resumed ? `Welcome back to ${CITY}.` : `Welcome to ${CITY}. Drag to look around.`);

// For automated tests and screenshots.
(window as unknown as { realmforge: unknown }).realmforge = {
  get world() { return world; }, state: s, undo, month, setTool, build, whyNot: (t: Tool, x: number, y: number) => whyNot(s, t, x, y),
};
