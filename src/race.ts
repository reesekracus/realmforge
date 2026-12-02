/**
 * Choose your people: the four races, each with its key art, founding legend, three strengths,
 * one weakness and the land it starts in. Swipe or tap the crests on a phone; cards and the
 * arrow keys on a browser. Resolves with the race chosen, or null when the player goes back.
 */
import { INFO } from './game/peoples';
import { RACES, Race } from './game/races';
import { menuMusic, unlock } from './audio';
import { ico } from './ui/icons';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const art = (r: Race) => `art/${r}_art.jpg`;

/** Paints the app in a race's colours: accent, deep background, glow and button ink. */
export function wearColours(race: Race) {
  const app = document.getElementById('app')!, I = INFO[race];
  app.style.setProperty('--acc', I.acc); app.style.setProperty('--deep', I.deep); app.style.setProperty('--glow', I.glow); app.style.setProperty('--btnInk', I.ink);
  app.dataset.race = race;
}

export function showRaceSelect(opt: { back?: string; start?: Race } = {}): Promise<Race | null> {
  const app = document.getElementById('app')!;
  app.classList.toggle('browser', matchMedia('(min-width: 900px)').matches);
  document.getElementById('race')?.remove();
  app.insertAdjacentHTML('beforeend', `
  <section class="screen" id="race" role="dialog" aria-modal="true" aria-labelledby="rName">
    <div class="bgart" id="rBg"></div>
    <div class="topbar">${opt.back ? `<button class="round" id="raceBack" aria-label="${esc(opt.back)}">${ico('left')}</button>` : ''}<span class="pill cap">Choose your people</span></div>
    <div class="body">
      <div class="rcards" role="group" aria-label="Races">${RACES.map((r) => `<button class="rcard" data-r="${r}"><div class="frame"><img src="${art(r)}" alt=""></div><img class="rstd" src="art/crests/standard_${r}.webp" alt=""><b>${INFO[r].realm}</b><span>${INFO[r].tag} · ${INFO[r].theme}</span></button>`).join('')}</div>
      <div class="rdetail">
        <div>
          <div class="rtag" id="rTag"></div>
          <h2 class="rname" id="rName"></h2>
          <p class="legend" id="rLegend"></p>
        </div>
        <div>
          <div class="traits" id="rTraits"></div>
          <div class="terrain">${ico('pin', 'i s')}<span id="rTerrain"></span></div>
          <div class="crests" role="group" aria-label="Races">${RACES.map((r) => `<button class="crest" data-r="${r}"><img src="art/crests/${r}.webp" alt="">${INFO[r].tag}</button>`).join('')}</div>
          <button class="btn race wide" id="rGo"></button>
          <p class="hint kbdtip" style="margin:0">Keys: <span class="kbd">←</span> <span class="kbd">→</span> change people, <span class="kbd">Enter</span> to found.</p>
        </div>
      </div>
    </div>
  </section>`);
  const root = document.getElementById('race')!;
  const q = (s: string) => root.querySelector(s) as HTMLElement;
  let i = Math.max(0, RACES.indexOf(opt.start ?? 'humans'));

  const set = (k: number) => {
    i = (k + RACES.length) % RACES.length;
    const r = RACES[i], I = INFO[r];
    wearColours(r);
    // Each people's page plays that people's own music.
    menuMusic(r);
    q('#rBg').style.backgroundImage = `url(${art(r)})`;
    q('#rTag').textContent = I.tag;
    q('#rName').textContent = I.realm;
    q('#rLegend').textContent = I.legend;
    q('#rTerrain').textContent = `Starts in: ${I.terrain}`;
    q('#rGo').textContent = I.cta;
    q('#rTraits').innerHTML = I.pros.map((p) => `<span class="trait">${ico('check', 'i s')}${esc(p)}</span>`).join('') + `<span class="trait bad">${ico('alert', 'i s')}${esc(I.con)}</span>`;
    root.querySelectorAll<HTMLElement>('[data-r]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.r === r)));
  };
  // Every key art loads now, so changing race never waits on a picture.
  for (const r of RACES) { const im = new Image(); im.src = art(r); }
  set(i);

  return new Promise((resolve) => {
    // Sound may only start from a touch or key: the first one here starts the music.
    const wake = () => { unlock(); menuMusic(RACES[i]); };
    root.addEventListener('pointerdown', wake, { capture: true });
    const done = (r: Race | null) => { removeEventListener('keydown', key); root.remove(); if (!r) menuMusic('hall'); resolve(r); };
    const key = (e: KeyboardEvent) => {
      wake();
      if (e.key === 'ArrowRight') set(i + 1);
      else if (e.key === 'ArrowLeft') set(i - 1);
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) done(RACES[i]);
      else if (e.key === 'Escape' && opt.back) done(null);
    };
    addEventListener('keydown', key);
    root.querySelectorAll<HTMLElement>('[data-r]').forEach((b) => (b.onclick = () => set(RACES.indexOf(b.dataset.r as Race))));
    q('#rGo').onclick = () => done(RACES[i]);
    const back = root.querySelector<HTMLElement>('#raceBack');
    if (back) back.onclick = () => done(null);
    // Swipe between races on a phone.
    let sx: number | null = null;
    root.addEventListener('pointerdown', (e) => (sx = e.clientX));
    root.addEventListener('pointerup', (e) => {
      if (sx !== null && Math.abs(e.clientX - sx) > 60 && !app.classList.contains('browser')) set(i + (e.clientX < sx ? 1 : -1));
      sx = null;
    });
    (q('#rGo') as HTMLButtonElement).focus();
  });
}
