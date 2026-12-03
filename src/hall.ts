/**
 * The Hall of Realms: the first screen on every launch. The stone logo above a Continue card for
 * the realm played last, then one card per realm (its painting, people, gold, mood or Fear, Wonder
 * and where it was last played), with Play, Rename and Delete, and a card to found a new realm.
 * Older saves of the same realm fold into its card. Resolves with what the player chose.
 */
import { tierRank } from './game/catalog';
import { INFO } from './game/peoples';
import { RACES, Race } from './game/races';
import { GameState, SEASONS, season, wonderStage, year } from './game/state';
import { tierOf } from './game/catalog';
import { ApiError, SlotRow, Sync, account, allSaves, api, cleanName, deviceName, local, safeThumb, signOut, when } from './cloud';
import { Graphics, TEXT_SIZES, VOLUMES, prefs, setPref } from './prefs';
import { menuMusic, play, unlock } from './audio';
import { creditsHtml } from './ui/credits';
import { showLogin } from './login';
import { POINTER, adoptRow, saveKeyFor, store, thumbKeyFor } from './realms';
import { logo } from './ui/logo';
import { ico } from './ui/icons';
import { livingHall } from './ui/living';

export type HallChoice = { play: Race } | { found: true };

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

interface Realm {
  id: string; race: Race; name: string; tier: string; season: number; year: number;
  people: number; gold?: number; mood?: number; wonder?: number;
  played: number; device: string; thumb: string;
  sync: 'online' | 'waiting' | 'device';
  /** The race's city in play on this device. Otherwise the realm opens from `row`. */
  active: boolean; row?: SlotRow; older: SlotRow[];
}

/** Is there anything for the Hall to show without asking the cloud? */
export function hallHasRealms() {
  return RACES.some((r) => !!store.get(saveKeyFor(r))) || local.list().length > 0;
}

/** Every realm: each race's city in play, then the other saves grouped by the land they were founded on. */
function gather(rows: SlotRow[]): Realm[] {
  const signed = !!account(), here = deviceName();
  const out: Realm[] = [], bySlot = new Set<string>(), byKey = new Map<string, Realm>();
  for (const race of RACES) {
    const json = store.get(saveKeyFor(race));
    if (!json) continue;
    let s: GameState;
    try { s = JSON.parse(json) as GameState; if (!s?.map) continue; } catch { continue; }
    const sy = new Sync(race, saveKeyFor(race));
    const r: Realm = {
      id: 'live:' + race, race, name: cleanName(sy.st.label ?? s.city ?? INFO[race].city) || INFO[race].city, tier: tierOf(s.people), season: season(s), year: year(s),
      people: s.people, gold: s.gold, mood: s.mood, wonder: wonderStage(s), played: sy.st.saved ?? 0, device: here,
      thumb: safeThumb(store.get(thumbKeyFor(race))) ?? `art/${race}_art.jpg`,
      sync: !signed ? 'device' : sy.st.dirty ? 'waiting' : 'online', active: true, older: [],
    };
    out.push(r); bySlot.add(sy.st.slot);
    byKey.set(`${race}:${s.map.seed}`, r); byKey.set(`${race}~${s.city ?? INFO[race].city}`, r);
  }
  // Other saves, newest first: the first of each land becomes its card, the rest its earlier saves.
  for (const row of rows.filter((x) => !bySlot.has(x.slot)).sort((a, b) => b.updated - a.updated)) {
    const m = row.meta, race = m.race ?? 'humans';
    const key = m.seed !== undefined ? `${race}:${m.seed}` : `${race}~${m.city}`;
    const got = byKey.get(key) ?? (m.seed !== undefined ? byKey.get(`${race}~${m.city}`) : undefined);
    if (got && (got.active || got.row)) { got.older.push(row); continue; }
    const r: Realm = {
      id: 'slot:' + row.slot, race, name: m.label ?? m.city, tier: m.tier, season: m.season, year: m.year,
      people: m.people, gold: m.gold, mood: m.mood, wonder: m.wonder, played: row.updated, device: m.device, thumb: m.thumb ?? `art/${race}_art.jpg`,
      sync: row.pending ? (signed ? 'waiting' : 'device') : signed ? 'online' : 'device', active: false, row, older: [],
    };
    out.push(r); byKey.set(key, r);
  }
  return out.sort((a, b) => b.played - a.played);
}

const SYNC = { online: 'Saved online', waiting: 'Waiting to upload', device: 'Only on this device' };
const pips = (n = 0) => `<span class="pips">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
function wonderLine(r: Realm) {
  if (r.wonder === 3) return 'Wonder finished';
  if (r.wonder) return `Wonder, stage ${r.wonder} of 3`;
  return tierRank(r.tier as never) >= tierRank('City') ? 'Wonder not begun' : 'Wonder unlocks at City';
}
const playedLine = (r: Realm, here: string) => `Played ${when(r.played).replace(/^([A-Z])/, (c) => c.toLowerCase())} on ${r.device === here ? 'this ' + here : r.device}`;
const dateLine = (r: { season: number; year: number }) => `${SEASONS[r.season]}, Year ${r.year}`;

export function showHall(): Promise<HallChoice> {
  const app = document.getElementById('app')!;
  app.classList.toggle('browser', matchMedia('(min-width: 900px)').matches);
  document.getElementById('hall')?.remove();
  app.insertAdjacentHTML('beforeend', `
  <section class="screen" id="hall" aria-labelledby="hallH">
    <header class="hhero">
      <div class="htop" id="hTop"></div>
      ${logo('hlogo')}
      <div class="hcont" id="hCont"></div>
    </header>
    <main class="hwrap">
      <div class="hhead"><h2 id="hallH">Your realms<span id="hCount"></span></h2><div class="hfilt" id="hFilt" role="group" aria-label="Show realms of"></div></div>
      <p class="hint hnote" id="hNote" hidden></p>
      <div class="hgrid intro" id="hGrid"></div>
    </main>
    <div id="hLayer"></div>
  </section>`);
  const root = document.getElementById('hall')!;
  livingHall(root);
  // The cards rise in one after another the first time the Hall opens, not on every redraw.
  setTimeout(() => document.getElementById('hGrid')?.classList.remove('intro'), 1600);
  const q = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector(s) as T;
  const here = deviceName();
  let realms: Realm[] = gather(local.list());
  let filter: Race | 'all' = 'all', online = !account(), busy = false;
  /** A delete waits out its Undo before it happens. */
  let doomed: { realm: Realm; timer: number } | null = null, toastTimer = 0;

  const say = (html: string, undo?: () => void) => {
    clearTimeout(toastTimer);
    const L = q('#hLayer');
    L.querySelector('.htoast')?.remove();
    L.insertAdjacentHTML('beforeend', `<div class="htoast" role="status"><span>${html}</span>${undo ? '<button class="btn sec" id="hUndo">Undo</button><i class="bar"></i>' : ''}</div>`);
    const t = L.querySelector<HTMLElement>('.htoast')!;
    if (undo) { t.querySelector<HTMLElement>('.bar')!.animate([{ width: '100%' }, { width: '0%' }], { duration: 10000, fill: 'forwards' }); q('#hUndo').onclick = () => { t.remove(); undo(); }; }
    toastTimer = window.setTimeout(() => t.remove(), undo ? 10000 : 4000);
  };

  /** Settings from the Hall: the login, sound, display and credits. */
  let codeShown = false;
  function settings(view: 'main' | 'credits' = 'main') {
    const a = account();
    const seg = (key: string, opts: [string | number, string][], cur: string | number, label: string) =>
      `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button data-pref="${key}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
    const tog = (key: string, on: boolean, label: string, note: string) =>
      `<div class="opt"><span>${label}<br><span class="hint">${note}</span></span><button class="tog" data-pref="${key}" data-v="${on ? 0 : 1}" aria-pressed="${on}" aria-label="${label}"></button></div>`;
    const near = (v: number) => VOLUMES.reduce((x, [w]) => (Math.abs(w - v) < Math.abs(x - v) ? w : x), VOLUMES[0][0]);
    const body = view === 'credits' ? `${creditsHtml()}<div class="btnrow"><a class="btn sec" href="audio/CREDITS.txt" target="_blank" rel="noopener">Sound files</a><button class="btn sec" id="hsBack">Settings</button></div>`
      : `<div class="sgroup"><div class="slab"><span>Login</span></div>
        ${a ? `<div class="opt"><span><b>${esc(a.name)}</b><br><span class="hint">Code <span id="hsCode">${codeShown ? esc(a.code) : '••••'}</span></span></span><button class="btn ghost" id="hsShow">${ico('eye', 'i s')}<span>${codeShown ? 'Hide' : 'Show'}</span></button></div>
          <button class="btn ghost wide" id="hsOut">Sign out of this device</button><p class="hint" id="hsOutNote" hidden></p>`
        : `<p class="hint">Playing on this device only. A login lets you play your realms on any phone or browser.</p><button class="btn sec wide" id="hsIn">${ico('user', 'i s')}Create a login or sign in</button>`}</div>
      <div class="sgroup"><div class="slab"><span>Sound</span></div>
        ${tog('muted', !prefs.muted, 'All sound', prefs.muted ? 'All sound is off.' : 'Music, effects and the sounds of the land.')}
        <div class="opt"><span>Music</span>${seg('music', VOLUMES, near(prefs.music), 'Music volume')}</div>
        <div class="opt"><span>Effects</span>${seg('effects', VOLUMES, near(prefs.effects), 'Effects volume')}</div>
        <div class="opt"><span>Ambience</span>${seg('ambient', VOLUMES, near(prefs.ambient), 'Ambience volume')}</div></div>
      <div class="sgroup"><div class="slab"><span>Display</span></div>
        <div class="opt"><span>Graphics</span>${seg('graphics', [['high', 'High'], ['balanced', 'Balanced'], ['low', 'Low']], prefs.graphics, 'Graphics quality')}</div>
        <div class="opt"><span>Text size</span>${seg('text', TEXT_SIZES, prefs.text, 'Text size')}</div>
        ${tog('battery', prefs.battery, 'Battery saver', 'Fewer frames, lighter weather and smoke.')}
        ${tog('colorblind', prefs.colorblind, 'Colorblind colours', 'Overlays use blue and orange, which stay apart for every kind of colour blindness.')}
        ${tog('reduceMotion', prefs.reduceMotion, 'Reduce motion', 'Stills smoke, trees, water, snow and townsfolk.')}</div>
      <p class="hint">More settings for each city, such as speed and threats, are in its own Settings.</p>
      <button class="btn sec wide" id="hsCred">Credits</button>`;
    root.querySelector('#hSetS')?.remove();
    q('#hLayer').insertAdjacentHTML('beforeend', `<div class="scrim hveil" id="hSetS"><div class="hpanel" role="dialog" aria-modal="true" aria-labelledby="hsT">
      <div class="hd"><h3 id="hsT">${view === 'credits' ? 'Credits' : 'Settings'}</h3><button class="ibtn" id="hsClose" aria-label="Close">${ico('close')}</button></div>
      <div class="bd">${body}</div></div></div>`);
    const S = q('#hSetS'), close = () => S.remove();
    q('#hsClose').onclick = close;
    S.onclick = (e) => { if (e.target === S) close(); };
    S.querySelectorAll<HTMLElement>('[data-pref]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.pref!, v = b.dataset.v!;
      if (k === 'graphics') setPref('graphics', v as Graphics);
      else if (k === 'battery' || k === 'colorblind' || k === 'reduceMotion') setPref(k, v === '1');
      else if (k === 'text') setPref('text', Number(v));
      else if (k === 'music' || k === 'effects' || k === 'ambient') { unlock(); menuMusic('hall'); setPref(k, Number(v)); if (k === 'effects') play('ui_tap', { vol: 2 }); }
      else if (k === 'muted') { unlock(); menuMusic('hall'); setPref('muted', v === '0'); }
      const y = S.querySelector('.bd')!.scrollTop; settings(); q('#hSetS .bd').scrollTop = y;
      root.querySelector<HTMLElement>(`#hSetS [data-pref="${k}"][aria-pressed="true"]`)?.focus();
    }));
    const by = <T extends HTMLElement>(id: string) => S.querySelector<T>('#' + id);
    const cred = by('hsCred'); if (cred) cred.onclick = () => settings('credits');
    const back = by('hsBack'); if (back) back.onclick = () => settings();
    const show = by('hsShow');
    if (show) show.onclick = () => { codeShown = !codeShown; settings(); };
    const sin = by('hsIn');
    if (sin) sin.onclick = async () => {
      close();
      const r = await showLogin({ canClose: true });
      if (r === 'created' || r === 'signed-in') { top(); await refresh(); say(r === 'created' ? 'Your login is made. Your realms save across your devices now.' : `Welcome back, ${esc(account()?.name ?? '')}.`); }
    };
    const out = by<HTMLButtonElement>('hsOut');
    if (out) out.onclick = async () => {
      // Signing out clears this device, so a realm that hasn't reached the archive yet would be lost.
      const unsent = RACES.some((r) => !!store.get(saveKeyFor(r)) && new Sync(r, saveKeyFor(r)).st.dirty) || local.list().some((x) => x.pending);
      const note = by('hsOutNote')!;
      if (unsent) { note.hidden = false; note.textContent = 'Some realms haven’t reached your archive yet. Open them once while online, then sign out, or they would be lost from this device.'; return; }
      if (!out.dataset.armed) { out.dataset.armed = '1'; out.textContent = 'Tap again to sign out'; return; }
      out.disabled = true; out.textContent = 'Signing out…';
      await settle(); await signOut();
      location.href = location.pathname;
    };
  }

  function top() {
    const a = account();
    q('#hTop').innerHTML = (a ? `<span class="hchip"><i class="ok"></i>Signed in as ${esc(a.name)}</span>`
      : `<button class="hchip" id="hSign">${ico('user', 'i s')}Sign in or create a login</button>`)
      + `<button class="hchip hgear" id="hSet" aria-label="Settings">${ico('settings')}</button>`;
    q('#hSet').onclick = () => settings();
    const sb = root.querySelector<HTMLElement>('#hSign');
    if (sb) sb.onclick = async () => {
      const r = await showLogin({ canClose: true });
      if (r === 'created' || r === 'signed-in') { top(); await refresh(); say(r === 'created' ? 'Your login is made. Your realms save across your devices now.' : `Welcome back, ${esc(account()?.name ?? '')}.`); }
    };
  }

  function card(r: Realm) {
    const I = INFO[r.race], fear = r.race === 'orcs';
    const stat = (k: string, v?: number, unit = '') => `<div><small>${k}</small><b>${v === undefined ? '—' : fmt(v) + unit}</b></div>`;
    return `<article class="hcard" data-id="${esc(r.id)}">
      <div class="th" style="background-image:url(${r.thumb})"><img class="hstd" src="art/crests/standard_${r.race}.webp" alt=""><span class="hrace">${I.tag}</span><span class="hsync${r.sync === 'online' ? '' : ' warn'}">${SYNC[r.sync]}</span></div>
      <div class="bd">
        <div class="nm"><h3>${esc(r.name)}</h3><span class="tier">${r.tier}</span></div>
        <p class="when">${dateLine(r)} · ${playedLine(r, here)}</p>
        <div class="st">${stat(fear ? 'Orcs' : 'People', r.people)}${stat('Gold', r.gold)}${stat(fear ? 'Fear' : 'Mood', r.mood, '%')}</div>
        <div class="won">${pips(r.wonder)}${wonderLine(r)}</div>
        ${r.older.length ? `<details><summary>${r.older.length} earlier save${r.older.length > 1 ? 's' : ''}</summary>${r.older.map((o) => `<div class="old"><span>${dateLine(o.meta)} · ${when(o.updated)}</span><button class="btn ghost" data-old="${esc(o.slot)}">Load</button></div>`).join('')}</details>` : ''}
        <div class="act"><button class="btn pri" data-go>Play</button>${r.active ? '<button class="btn sec" data-ren>Rename</button>' : ''}<button class="btn sec del" data-del aria-label="Delete ${esc(r.name)}">Delete</button></div>
      </div></article>`;
  }

  function render() {
    const shown = realms.filter((r) => r !== doomed?.realm);
    const list = shown.filter((r) => filter === 'all' || r.race === filter), first = shown[0];
    q('#hCont').innerHTML = first
      ? `<img src="${first.thumb}" alt=""><div><small>Continue</small><b>${esc(first.name)}</b><small>${dateLine(first)} · ${fmt(first.people)} ${first.race === 'orcs' ? 'orcs' : 'people'}</small></div><button class="btn pri" id="hGo" data-id="${esc(first.id)}">Continue</button>`
      : '<p class="hempty">No realms yet. Found your first below.</p>';
    q('#hCount').textContent = shown.length ? ` (${shown.length})` : '';
    const races = RACES.filter((x) => shown.some((r) => r.race === x));
    if (filter !== 'all' && !races.includes(filter)) filter = 'all';
    q('#hFilt').innerHTML = races.length > 1 ? [['all', 'All'] as const, ...races.map((x) => [x, INFO[x].tag] as const)].map(([k, n]) => `<button data-f="${k}" aria-pressed="${filter === k}">${n}</button>`).join('') : '';
    q('#hNote').hidden = online;
    q('#hNote').textContent = 'Your archive can’t be reached right now: showing the realms kept on this device.';
    q('#hGrid').innerHTML = list.map(card).join('')
      + (filter === 'all' ? `<div class="hnew"><div class="sig">${RACES.map((x) => `<img src="art/crests/${x}.webp" alt="">`).join('')}</div><h3>Found a new realm</h3><p>Choose a people, hear their founding legend, and raise a hall.</p><button class="btn pri" id="hFound">Choose a people</button></div>` : '');
  }

  async function refresh() {
    const got = await allSaves();
    online = got.online || !account();
    realms = gather(got.rows);
    render();
  }

  /** Deletes a realm for good: its city in play, its earlier saves, and every copy in the cloud. */
  async function commit(r: Realm) {
    const slots = r.older.map((o) => o.slot);
    if (r.row) slots.push(r.row.slot);
    if (r.active) {
      const key = saveKeyFor(r.race), sy = new Sync(r.race, key);
      slots.push(sy.st.slot);
      store.del(key); store.del(thumbKeyFor(r.race)); sy.forget();
      if (store.get(POINTER) === r.race) store.del(POINTER);
    }
    for (const s of slots) local.remove(s);
    if (!account()) return true;
    let ok = true;
    await Promise.all(slots.map((s) => api('DELETE', `/api/saves/${s}`, undefined, { keepalive: true }).catch((e) => { if (!(e instanceof ApiError) || e.status !== 404) ok = false; })));
    return ok;
  }
  /** Any delete still waiting on its Undo happens now. */
  async function settle() {
    if (!doomed) return;
    const d = doomed; doomed = null; clearTimeout(d.timer);
    realms = realms.filter((r) => r !== d.realm);
    const ok = await commit(d.realm);
    if (!ok) say(`${esc(d.realm.name)} is gone from this device, but your archive couldn’t be reached. If it comes back, delete it again when you are online.`);
  }
  const onHide = () => { void settle(); };
  addEventListener('pagehide', onHide);

  function askDelete(r: Realm) {
    const n = r.older.length;
    q('#hLayer').insertAdjacentHTML('beforeend', `<div class="scrim hveil" id="hVeil"><div class="card dark hsheet" role="dialog" aria-modal="true" aria-labelledby="hdT">
      <h3 id="hdT">Delete ${esc(r.name)} forever?</h3><img src="${r.thumb}" alt="">
      <p>${INFO[r.race].tag} · ${r.tier} of ${fmt(r.people)} · ${dateLine(r)}${n ? ` · and its ${n} earlier save${n > 1 ? 's' : ''}` : ''}. ${account() ? 'It is removed from every device signed in as you.' : 'It is removed from this device.'}</p>
      <div class="btnrow"><button class="btn sec" id="hKeep">Keep it</button><button class="btn danger" id="hKill">Delete forever</button></div></div></div>`);
    const veil = q('#hVeil'), close = () => veil.remove();
    q('#hKeep').focus();
    q('#hKeep').onclick = close;
    veil.onclick = (e) => { if (e.target === veil) close(); };
    q('#hKill').onclick = async () => {
      close();
      await settle();
      root.querySelector(`.hcard[data-id="${CSS.escape(r.id)}"]`)?.classList.add('gone');
      await new Promise((ok) => setTimeout(ok, 260));
      doomed = { realm: r, timer: window.setTimeout(() => void settle(), 10000) };
      render();
      say(`${esc(r.name)} was deleted.`, () => { if (doomed?.realm === r) { clearTimeout(doomed.timer); doomed = null; render(); } });
    };
  }

  function rename(r: Realm, el: HTMLElement) {
    const h = el.querySelector('.nm h3')!, inp = document.createElement('input');
    inp.value = r.name; inp.maxLength = 24; inp.setAttribute('aria-label', 'Realm name'); inp.spellcheck = false;
    h.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return; done = true;
      const name = cleanName(inp.value, 24).trim().replace(/\s+/g, ' ');
      if (keep && name && name !== r.name) {
        const key = saveKeyFor(r.race), json = store.get(key);
        if (json) {
          const s = JSON.parse(json) as GameState; s.city = name;
          if (store.set(key, JSON.stringify(s))) {
            const sy = new Sync(r.race, key);
            if (sy.st.label) sy.st.label = name;
            sy.touch();
            r.name = name; if (account()) r.sync = 'waiting';
          }
        }
      }
      render();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
    inp.onblur = () => finish(true);
  }

  top(); render();
  return new Promise((resolve) => {
    const leave = async (c: HallChoice) => {
      await settle();
      removeEventListener('pagehide', onHide); removeEventListener('keydown', key);
      root.remove(); resolve(c);
    };
    const open = async (r: Realm, row: SlotRow | undefined, btn: HTMLButtonElement) => {
      if (busy) return; busy = true;
      const was = btn.textContent; btn.textContent = 'Opening…'; btn.disabled = true;
      try { await leave({ play: row ? await adoptRow(row) : r.race }); } catch {
        busy = false; btn.textContent = was; btn.disabled = false;
        say('That save isn’t on this device, and your archive can’t be reached. Try again online.');
      }
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') (root.querySelector('#hSetS') ?? root.querySelector('#hVeil'))?.remove(); };
    addEventListener('keydown', key);
    // Sound may only start from a touch or key: the first one starts the Hall's music.
    const wake = () => { unlock(); menuMusic('hall'); };
    root.addEventListener('pointerdown', wake, { capture: true, passive: true });
    root.addEventListener('keydown', wake, { capture: true });
    menuMusic('hall');
    root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      const el = b.closest<HTMLElement>('.hcard'), r = realms.find((x) => x.id === (el?.dataset.id ?? b.dataset.id));
      if (b.id === 'hFound') void leave({ found: true });
      else if (b.dataset.f) { filter = b.dataset.f as Race | 'all'; render(); }
      else if (r && (b.id === 'hGo' || b.hasAttribute('data-go'))) void open(r, r.active ? undefined : r.row, b);
      else if (r && b.dataset.old) void open(r, r.older.find((o) => o.slot === b.dataset.old), b);
      else if (r && b.hasAttribute('data-ren') && el) rename(r, el);
      else if (r && b.hasAttribute('data-del')) askDelete(r);
    });
    root.querySelector<HTMLElement>('#hGo, #hFound')?.focus({ preventScroll: true });
    if (account()) void refresh();
  });
}
