/**
 * The Hall's valley comes alive: clouds drift, light falls from the low sun, smoke curls from the
 * castle, birds cross the sky, and the picture moves gently as you scroll. All of it stands still
 * with Reduce motion. Positions are given in the painting's own pixels (1600 x 900).
 */
const IMG = { w: 1600, h: 900, py: 0.4 };
const still = () => document.documentElement.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;

export function livingHall(root: HTMLElement) {
  const hero = root.querySelector<HTMLElement>('.hhero');
  if (!hero) return;
  hero.insertAdjacentHTML('afterbegin', `<div class="hlive" aria-hidden="true">
    <div class="hl-img">
      <i class="hl-sun"></i><i class="hl-rays"></i>
      <span class="hl-smoke">${'<i></i>'.repeat(6)}</span>
      <span class="hl-birds">${'<b></b>'.repeat(5)}</span>
    </div>
    <i class="hl-cloud c1"></i><i class="hl-cloud c2"></i>
  </div>`);
  const box = hero.querySelector<HTMLElement>('.hl-img')!;
  // Keep the living layer exactly over the painting as `cover` crops it.
  const fit = () => {
    const W = hero.clientWidth, H = hero.clientHeight, s = Math.max(W / IMG.w, H / IMG.h);
    Object.assign(box.style, { width: `${IMG.w * s}px`, height: `${IMG.h * s}px`, left: `${(W - IMG.w * s) / 2}px`, top: `${(H - IMG.h * s) * IMG.py}px` });
  };
  fit();
  new ResizeObserver(fit).observe(hero);
  // A gentle parallax as the Hall scrolls: the far valley moves slower than the page.
  const sc = root;
  let raf = 0;
  sc.addEventListener('scroll', () => {
    if (raf || still()) return;
    raf = requestAnimationFrame(() => { raf = 0; hero.style.setProperty('--par', `${Math.min(sc.scrollTop, hero.clientHeight) * 0.35}px`); });
  }, { passive: true });
}
