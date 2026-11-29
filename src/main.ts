import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/alegreya-sans/800.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './ui/style.css';
import icons from './ui/icons.svg.html?raw';
import { generateHumanMap } from './game/map';
import { BUILD, CATEGORIES, Category } from './game/catalog';
import { WorldView } from './render/world';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const ico = (n: string, c = 'i') => `<svg class="${c}"><use href="#i-${n}"/></svg>`;

document.body.insertAdjacentHTML('afterbegin', icons);
const app = $('#app');
const RACE = 'humans';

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
function toast(text: string) {
  $('#toastT').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($('#toast').hidden = true), 2800);
}
const soon = (what: string) => toast(`${what} arrives in the next test build.`);

/* ---------- build menu ---------- */
let tab: Category = 'village';
$('#btabs').innerHTML = CATEGORIES.map(([k, i, l]) => `<button data-tab="${k}">${ico(i)}${l}</button>`).join('');
$$('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as Category; renderCards(); }));
function renderCards() {
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  const items = Object.entries(BUILD).filter(([k, d]) => d && (tab === 'village' ? k !== 'road' : d.cat === tab));
  $('#bcards').innerHTML = items.map(([k, d]) => {
    const src = k === 'road' ? `art/${RACE}_t_road.jpg` : `art/${RACE}_b_${k}.webp`;
    const locked = !!d!.tier;
    return `<button class="bcard${locked ? ' locked' : ''}" data-b="${k}" title="${d!.desc}"><img src="${src}" alt=""><b>${d!.name}</b><span>${locked ? ico('lock') + d!.tier : ico('coin') + d!.cost}</span></button>`;
  }).join('');
  $$('[data-b]').forEach((b) => (b.onclick = () => soon('Placing buildings')));
}
function openBuild(on: boolean) {
  const b = isBrowser();
  $('#build').hidden = !on && !b;
  $('#fab').setAttribute('aria-pressed', String(on));
  $('#fab').innerHTML = ico(on ? 'close' : 'hammer', 'i l');
  $('#buildL').textContent = on ? 'Close' : 'Build';
  if (on || b) renderCards();
}
$('#buildBtn').onclick = () => openBuild($('#build').hidden);
$('#buildClose').onclick = () => openBuild(false);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') openBuild(false);
  if ((e.key === 'b' || e.key === 'B') && !isBrowser()) openBuild($('#build').hidden);
});

/* ---------- controls that arrive in milestone 2 ---------- */
$('#undoBtn').onclick = () => soon('Undo');
$('#ovlBtn').onclick = () => soon('Overlays');
$('#councilBtn').onclick = () => soon('The Council');
$('#speedBtn').onclick = () => soon('Time and speed');
$('#setBtn').onclick = () => soon('Settings');
$('#needBtn').onclick = () => soon('City needs');
$('#bannerBtn').onclick = () => soon('The city banner');
$$('[data-stat]').forEach((b) => (b.onclick = () => soon('Stat breakdowns')));

/* ---------- the map ---------- */
($('#crest') as HTMLElement).style.backgroundImage = `url(art/${RACE}_art.jpg)`;
const map = generateHumanMap(7);
let world: WorldView | null = null;
applyLayout();
const crossroads = Math.floor(map.size / 2) - 1;
world = new WorldView({
  host: $('#mapHost'), map, race: RACE, viewport,
  onProgress: (d, t) => {
    $('#loadBar').style.width = `${(d / t) * 100}%`;
    if (d === t) $('#loading').classList.add('done');
  },
});
$('#crier').onclick = () => { world!.camera.centerOn(crossroads, crossroads - 1); };
world.init().then(() => {
  world!.camera.s.z = isBrowser() ? 1.1 : 0.85;
  world!.camera.centerOn(crossroads, crossroads - 1);
}).catch((err) => {
  console.error(err);
  $('#loading').innerHTML = '<span>Realmforge needs WebGL. Try another browser.</span>';
});
// Expose for automated screenshots.
(window as unknown as { realmforge: unknown }).realmforge = { get world() { return world; } };
