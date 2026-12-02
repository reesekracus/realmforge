/**
 * Small motions that make the interface feel alive: numbers that roll to their new value,
 * coins that arc into the treasury, and a price that floats off the gold chip when it is spent.
 * Every one of them stands still when Reduce motion is on.
 */
const still = () => document.documentElement.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

const shown = new WeakMap<HTMLElement, { v: number; raf: number }>();
/** Shows a number on an element, rolling up or down to it over about half a second. */
export function roll(el: HTMLElement, to: number, format: (n: number) => string = fmt) {
  const st = shown.get(el);
  if (!st || still() || document.hidden) {
    if (st) cancelAnimationFrame(st.raf);
    shown.set(el, { v: to, raf: 0 }); el.textContent = format(to); return;
  }
  if (st.v === to) { if (!st.raf) el.textContent = format(to); return; }
  cancelAnimationFrame(st.raf);
  const from = st.v, t0 = performance.now(), dur = Math.min(900, 380 + Math.abs(to - from) * 0.6);
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    const v = from + (to - from) * e;
    st.v = k < 1 ? v : to;
    el.textContent = format(k < 1 ? v : to);
    st.raf = k < 1 ? requestAnimationFrame(step) : 0;
  };
  st.v = from; st.raf = requestAnimationFrame(step);
  if (to !== from) pulse(el.closest<HTMLElement>('.chip') ?? el, to > from ? 'up' : 'down');
}

/** A short glow on a chip as its number changes. */
export function pulse(el: HTMLElement, dir: 'up' | 'down') {
  if (still()) return;
  el.classList.remove('bump-up', 'bump-down'); void el.offsetWidth; el.classList.add(dir === 'up' ? 'bump-up' : 'bump-down');
}

/** Coins arc from a point on the screen into the treasury chip. */
export function coinsTo(target: HTMLElement | null, n: number, from?: { x: number; y: number }) {
  if (!target || still() || document.hidden) return;
  const box = target.getBoundingClientRect();
  if (!box.width) return;
  const host = document.getElementById('app') ?? document.body, hb = host.getBoundingClientRect();
  const tx = box.left + 22 - hb.left, ty = box.top + box.height / 2 - hb.top;
  const sx = (from?.x ?? hb.width / 2) - 0, sy = (from?.y ?? hb.height * 0.55) - 0;
  for (let i = 0; i < Math.min(9, Math.max(3, n)); i++) {
    const c = document.createElement('i');
    c.className = 'fcoin';
    host.appendChild(c);
    const ox = sx + (Math.random() - 0.5) * 90, oy = sy + (Math.random() - 0.5) * 50;
    const mx = (ox + tx) / 2 + (Math.random() - 0.5) * 60, my = Math.min(oy, ty) - 60 - Math.random() * 60;
    const a = c.animate([
      { transform: `translate(${ox}px,${oy}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${ox}px,${oy - 10}px) scale(1)`, opacity: 1, offset: 0.12 },
      { transform: `translate(${mx}px,${my}px) scale(1.1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${tx}px,${ty}px) scale(.55)`, opacity: 0.9 },
    ], { duration: 820 + i * 40, delay: i * 70, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'backwards' });
    a.onfinish = () => { c.remove(); if (i === 0) pulse(target, 'up'); };
  }
}

/** A price floats up and fades from a chip when gold is spent. */
export function floatText(target: HTMLElement | null, text: string, cls = 'spent') {
  if (!target || still() || document.hidden) return;
  const box = target.getBoundingClientRect();
  if (!box.width) return;
  const host = document.getElementById('app') ?? document.body, hb = host.getBoundingClientRect();
  const f = document.createElement('b');
  f.className = `ftext ${cls}`; f.textContent = text;
  f.style.left = `${box.left + box.width / 2 - hb.left}px`; f.style.top = `${box.bottom - hb.top}px`;
  host.appendChild(f);
  f.animate([{ transform: 'translate(-50%,0)', opacity: 1 }, { transform: 'translate(-50%,26px)', opacity: 0 }], { duration: 1100, easing: 'ease-out' }).onfinish = () => f.remove();
}
