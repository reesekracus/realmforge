/**
 * The login screen: a name and a 4-digit code, no email. Creating a login shows the pair on
 * a "write this down" card; five wrong codes bar the gate for a while. The player can always
 * choose to play on this device only and sign in later from Settings.
 */
import '@fontsource/cinzel-decorative/700.css';
import { ApiError, join, setLocalOnly } from './cloud';
import { logo } from './ui/logo';

const ico = (n: string, c = 'i') => `<svg class="${c}"><use href="#i-${n}"/></svg>`;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type LoginResult = 'created' | 'signed-in' | 'local';

export function showLogin(opt: { canClose?: boolean; mode?: 'create' | 'signin' } = {}): Promise<LoginResult | 'closed'> {
  const app = document.getElementById('app')!;
  app.classList.toggle('browser', matchMedia('(min-width: 900px)').matches);
  document.getElementById('login')?.remove();
  app.insertAdjacentHTML('beforeend', `
  <section class="screen" id="login" role="dialog" aria-modal="true" aria-labelledby="lTitle">
    <div class="hero">
      <img class="scene" src="art/login.jpg" alt="" style="object-fit:cover">
      <h1 class="lh">${logo('llogo')}</h1>
      <p class="tag">Found a realm. Raise a city.</p>
    </div>
    <form class="panel" id="loginPanel" novalidate>
      ${opt.canClose ? `<button type="button" class="ibtn" id="lClose" aria-label="Close" style="position:absolute;right:16px;top:16px">${ico('close')}</button>` : ''}
      <div class="switch" role="group" aria-label="Login mode"><button type="button" id="mCreate">Create a login</button><button type="button" id="mSign">Sign in</button></div>
      <div id="formArea" style="display:flex;flex-direction:column;gap:16px">
        <h2 id="lTitle"></h2>
        <p id="lSub"></p>
        <div><label class="lbl cap" for="lName">Your name</label><div class="field">${ico('user', 'i s')}<input id="lName" autocomplete="username" autocapitalize="words" spellcheck="false" maxlength="20" enterkeyhint="next"></div></div>
        <div><span class="lbl cap" id="lCodeL">4-digit code</span><div class="code" id="lCode" role="group" aria-labelledby="lCodeL">${[1, 2, 3, 4].map((i) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="one-time-code" aria-label="Digit ${i}">`).join('')}</div></div>
        <div class="msg" id="lErr" hidden role="alert">${ico('alert', 'i s')}<span></span></div>
        <button type="submit" class="btn pri wide" id="lGo" disabled></button>
        <button type="button" class="btn ghost wide" id="lLocal" hidden>Play on this device for now</button>
        <p class="hint" id="lHint"></p>
      </div>
      <div class="lock" id="lockArea" hidden>
        <div class="ring">${ico('lock', 'i l')}</div>
        <h2>The gate is barred</h2>
        <p>Too many wrong codes for this name. Try again in</p>
        <div class="timer" id="lTimer" aria-live="polite">5:00</div>
        <p class="hint">Each lockout lasts longer than the last. Lost your code? Open Settings on a device that is still signed in to see it.</p>
        <button type="button" class="btn sec wide" id="lLockLocal">Play on this device offline</button>
        <button type="button" class="btn ghost wide" id="lBack">Try another name</button>
      </div>
    </form>
    <div class="scrim" id="reveal" hidden>
      <div class="card" role="dialog" aria-modal="true" aria-labelledby="rvT">
        <div class="seal">${ico('star')}</div>
        <h3 id="rvT">Write this down</h3>
        <p>There is no email to recover it. Keep it somewhere safe to load your cities on another device.</p>
        <div class="plate"><b id="rvName"></b><span id="rvCode"></span></div>
        <button type="button" class="btn copy" id="rvCopy">${ico('copy', 'i s')}<span>Copy name and code</span></button>
        <label class="chk"><input type="checkbox" id="rvWrote"> I've written it down</label>
        <button type="button" class="btn pri wide" id="rvGo" disabled>Continue</button>
      </div>
    </div>
  </section>`);

  const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
  const root = q('#login'), nameI = q<HTMLInputElement>('#lName'), digits = [...root.querySelectorAll<HTMLInputElement>('#lCode input')];
  const go = q<HTMLButtonElement>('#lGo'), err = q('#lErr');
  let mode: 'create' | 'signin' = opt.mode ?? 'create', busy = false, lockTimer = 0;

  return new Promise((resolve) => {
    const done = (r: LoginResult | 'closed') => { clearInterval(lockTimer); root.remove(); resolve(r); };
    const code = () => digits.map((d) => d.value).join('');
    const valid = () => nameI.value.trim().length >= 2 && /^\d{4}$/.test(code());
    const refresh = () => { go.disabled = busy || !valid(); };
    const say = (text: string | null, bad = true) => {
      err.hidden = !text;
      if (text) err.querySelector('span')!.textContent = text;
      q('#lCode').classList.toggle('err', !!text && bad);
    };
    const setMode = (m: typeof mode) => {
      mode = m;
      q('#mCreate').setAttribute('aria-pressed', String(m === 'create'));
      q('#mSign').setAttribute('aria-pressed', String(m === 'signin'));
      q('#lTitle').textContent = m === 'create' ? 'Create your login' : 'Welcome back';
      q('#lSub').textContent = m === 'create'
        ? 'Your name and a 4-digit code are your key to your cities on any phone or browser. No email needed.'
        : 'Enter the name and code you chose to load your cities on this device.';
      go.textContent = m === 'create' ? 'Found my realm' : 'Enter my realm';
      q('#lHint').textContent = m === 'create' ? 'Pick a code you will remember. Others may share your name, but never your name and code together.' : 'You have five tries before the gate is barred for a few minutes.';
      say(null); refresh();
    };
    q('#mCreate').onclick = () => setMode('create');
    q('#mSign').onclick = () => setMode('signin');
    setMode(mode);

    nameI.oninput = refresh;
    nameI.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); digits[0].focus(); } };
    digits.forEach((d, i) => {
      d.oninput = () => {
        const v = d.value.replace(/\D/g, '');
        if (v.length > 1) { // a pasted code
          v.slice(0, 4 - i).split('').forEach((c, k) => (digits[i + k].value = c));
          digits[Math.min(3, i + v.length - 1)].focus();
        } else { d.value = v; if (v && i < 3) digits[i + 1].focus(); }
        say(null); refresh();
      };
      d.onkeydown = (e) => {
        if (e.key === 'Backspace' && !d.value && i > 0) { digits[i - 1].value = ''; digits[i - 1].focus(); e.preventDefault(); refresh(); }
        if (e.key === 'ArrowLeft' && i > 0) digits[i - 1].focus();
        if (e.key === 'ArrowRight' && i < 3) digits[i + 1].focus();
      };
      d.onfocus = () => d.select();
    });
    q<HTMLButtonElement>('#lLocal').onclick = q<HTMLButtonElement>('#lLockLocal').onclick = () => { setLocalOnly(true); done('local'); };
    const close = document.getElementById('lClose');
    if (close) close.onclick = () => done('closed');
    q('#lBack').onclick = () => { clearInterval(lockTimer); q('#lockArea').hidden = true; q('#formArea').hidden = false; nameI.value = ''; digits.forEach((d) => (d.value = '')); nameI.focus(); refresh(); };

    const lock = (wait: number) => {
      q('#formArea').hidden = true; q('#lockArea').hidden = false;
      const until = Date.now() + wait * 1000;
      const tick = () => {
        const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        q('#lTimer').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        if (!left) { clearInterval(lockTimer); q('#lockArea').hidden = true; q('#formArea').hidden = false; digits.forEach((d) => (d.value = '')); digits[0].focus(); say(null); refresh(); }
      };
      tick(); clearInterval(lockTimer); lockTimer = window.setInterval(tick, 1000);
    };
    const shake = () => { const c = q('#lCode'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); };

    q<HTMLFormElement>('#loginPanel').onsubmit = async (e) => {
      e.preventDefault();
      if (!valid() || busy) return;
      busy = true; refresh(); go.textContent = mode === 'create' ? 'Founding…' : 'Opening the gate…';
      try {
        const a = await join(mode, nameI.value, code());
        if (mode === 'signin') return done('signed-in');
        // Creation: show the pair to write down before going on.
        q('#rvName').textContent = a.name.toUpperCase();
        q('#rvCode').textContent = a.code;
        q('#reveal').hidden = false;
        const wrote = q<HTMLInputElement>('#rvWrote'), cont = q<HTMLButtonElement>('#rvGo');
        wrote.onchange = () => (cont.disabled = !wrote.checked);
        q('#rvCopy').onclick = async () => {
          try { await navigator.clipboard.writeText(`Realmforge login: ${a.name}, code ${a.code}`); q('#rvCopy span').textContent = 'Copied'; } catch { q('#rvCopy span').textContent = 'Copy blocked: write it down'; }
        };
        cont.onclick = () => done('created');
        wrote.focus();
      } catch (x) {
        const e2 = x as ApiError, b = e2.body ?? {};
        const left = (n?: number) => (n === undefined ? '' : n === 1 ? ' One try left before the gate is barred.' : ` ${n} tries left.`);
        if (b.error === 'locked' || b.error === 'too-many') lock(b.wait ?? 300);
        else if (b.error === 'wrong') { say(`That name and code don't match.${left(b.left)}`); shake(); digits.forEach((d) => (d.value = '')); digits[0].focus(); }
        else if (b.error === 'taken') { say(`That name and code are already taken. Choose a different code.${left(b.left)}`); shake(); digits.forEach((d) => (d.value = '')); digits[0].focus(); }
        else if (b.error === 'bad-name') { say('Names are 2 to 20 letters.', false); nameI.focus(); }
        else if (b.error === 'bad-code') say('The code is four digits.');
        else if (b.error === 'too-many-logins') say('Too many new logins were made from this connection today. Sign in to one you have, or try again tomorrow.', false);
        else { say("Can't reach the realm's archive. Check your connection, or play on this device for now.", false); q('#lLocal').hidden = false; }
      } finally {
        busy = false; setModeLabel(); refresh();
      }
    };
    const setModeLabel = () => { go.textContent = mode === 'create' ? 'Found my realm' : 'Enter my realm'; };
    nameI.value = '';
    setTimeout(() => nameI.focus(), 50);
  });
}

/** Shows the name and code (Settings, "Show"). */
export const codePlate = (name: string, code: string) => `<div class="plate"><b>${esc(name.toUpperCase())}</b><span>${esc(code)}</span></div>`;
