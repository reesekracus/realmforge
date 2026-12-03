/**
 * A short ceremony when the city rises to a new rank or a Wonder stage is raised: the screen dims,
 * the race's banner unfurls with the new title, and petals, leaves or embers fall by race.
 * It never blocks play: taps pass through, and it fades on its own or at the next tap.
 */
import type { Race } from '../game/races';

const still = () => document.documentElement.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
/** What falls (or rises) for each people: colours and whether it climbs like embers. */
const BITS: Record<Race, { colors: string[]; up: boolean; shape: 'petal' | 'leaf' | 'spark' }> = {
  humans: { colors: ['#f6d77a', '#e9b44c', '#fff1c8', '#d9534f'], up: false, shape: 'petal' },
  elves: { colors: ['#d8eed0', '#a9d39b', '#f4f1e1', '#c9e7f2'], up: false, shape: 'leaf' },
  dwarves: { colors: ['#ffd27a', '#ffae3c', '#fff0b0'], up: true, shape: 'spark' },
  orcs: { colors: ['#ff6a2a', '#ff3b1f', '#ffb04a'], up: true, shape: 'spark' },
};

export function ceremony(o: { race: Race; kicker: string; title: string; line?: string }) {
  const app = document.getElementById('app') ?? document.body;
  document.getElementById('cer')?.remove();
  const calm = still();
  app.insertAdjacentHTML('beforeend', `<div id="cer" class="cer${calm ? ' calm' : ''}" role="status" aria-live="polite">
    <div class="cer-dim"></div>
    <div class="cer-mid">
      <img class="cer-std" src="art/crests/standard_${o.race}.webp" alt="">
      <div class="cer-plq"><small>${o.kicker}</small><b>${o.title}</b>${o.line ? `<span>${o.line}</span>` : ''}</div>
    </div>
    <div class="cer-bits"></div>
  </div>`);
  const el = document.getElementById('cer')!;
  if (!calm) {
    const k = BITS[o.race], host = el.querySelector<HTMLElement>('.cer-bits')!, W = app.clientWidth, H = app.clientHeight;
    for (let i = 0; i < 46; i++) {
      const b = document.createElement('i');
      b.className = `cb ${k.shape}`; b.style.background = k.colors[i % k.colors.length];
      host.appendChild(b);
      const x = Math.random() * W, drift = (Math.random() - 0.5) * 160, spin = (Math.random() - 0.5) * 720;
      const y0 = k.up ? H + 20 : -30, y1 = k.up ? H * (0.1 + Math.random() * 0.4) : H + 30;
      b.animate([
        { transform: `translate(${x}px,${y0}px) rotate(0deg)`, opacity: 0 },
        { opacity: 1, offset: 0.1 },
        { opacity: k.up ? 0.9 : 1, offset: 0.75 },
        { transform: `translate(${x + drift}px,${y1}px) rotate(${spin}deg)`, opacity: 0 },
      ], { duration: (k.up ? 2600 : 3800) + Math.random() * 1800, delay: 300 + Math.random() * 1400, easing: k.up ? 'cubic-bezier(.2,.6,.4,1)' : 'linear', fill: 'backwards' });
    }
  }
  let done = false;
  const close = () => {
    if (done) return; done = true;
    document.removeEventListener('pointerdown', close, true);
    el.classList.add('out'); setTimeout(() => el.remove(), 500);
  };
  setTimeout(() => document.addEventListener('pointerdown', close, true), 600);
  setTimeout(close, calm ? 3500 : 5200);
}
