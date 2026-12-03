/**
 * The Realmforge logo: the carved stone shield above a stone-cut wordmark. The wordmark is drawn
 * as SVG text in Cinzel, grained and lit by filters, so it stays crisp at any size.
 */
import '@fontsource/cinzel/900.css';

let n = 0;
/** The stone wordmark. Each copy gets its own filter id, so two on one page never clash. */
export function wordmark(cls = 'wmk') {
  const id = `rock${++n}`;
  return `<svg class="${cls}" viewBox="30 22 620 116" role="img" aria-label="Realmforge"><defs><filter id="${id}" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="4" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 .42  0 0 0 0 .4  0 0 0 0 .37  0 0 0 2 -.55" result="grain"/><feComposite in="grain" in2="SourceAlpha" operator="in" result="tex"/><feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="b"/><feSpecularLighting in="b" surfaceScale="5" specularConstant=".9" specularExponent="18" lighting-color="#fff" result="sp"><feDistantLight azimuth="235" elevation="38"/></feSpecularLighting><feComposite in="sp" in2="SourceAlpha" operator="in" result="lit"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="tex"/><feMergeNode in="lit"/></feMerge></filter></defs>
  <text x="343" y="107" text-anchor="middle" font-family="Cinzel" font-weight="900" font-size="90" letter-spacing="4" fill="#0b0805" opacity=".8">REALMFORGE</text>
  <text x="340" y="103" text-anchor="middle" font-family="Cinzel" font-weight="900" font-size="90" letter-spacing="4" fill="#8c877b" filter="url(#${id})">REALMFORGE</text>
  <path d="M110 128 H570" stroke="#8fae7a" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/></svg>`;
}
/** The shield and the wordmark together. */
export const logo = (cls = 'logo') => `<div class="${cls}"><span class="shieldw"><img class="shield" src="art/logo_shield.webp" alt="" width="362" height="480"><i class="glint" aria-hidden="true"></i></span>${wordmark()}</div>`;
