/**
 * Icons: the things of the realm (gold, people, food, the build categories, threats) are painted;
 * the controls (close, back, check, play, undo) stay crisp line glyphs, as in most painted games.
 */
export const PAINTED = new Set(['coin', 'people', 'food', 'mood', 'fear', 'aether', 'home', 'market', 'hammer', 'road', 'shield', 'star', 'pick', 'crown', 'bell', 'flame', 'drop', 'snow', 'swords', 'lock']);
const img = (n: string, c: string) => `<img class="${c} pi" src="art/icons/${n}.webp" alt="" draggable="false">`;
export const ico = (n: string, c = 'i') => (PAINTED.has(n) ? img(n, c) : `<svg class="${c}"><use href="#i-${n}"/></svg>`);

/** Swaps the line icons written into the page's own markup for painted ones, outside the dock. */
export function paintIcons(root: ParentNode = document) {
  root.querySelectorAll<SVGUseElement>('svg.i > use').forEach((u) => {
    const svg = u.parentElement as unknown as SVGSVGElement, n = (u.getAttribute('href') ?? '').replace('#i-', '');
    if (!PAINTED.has(n) || svg.closest('.dock, .ibtn')) return;
    svg.insertAdjacentHTML('beforebegin', img(n, svg.getAttribute('class') ?? 'i'));
    svg.remove();
  });
}
