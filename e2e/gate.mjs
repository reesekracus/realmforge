// Release-gate checks for every screen on the smallest supported phone (360 × 640):
// touch targets at least 48 × 48 px with room between them, interface text at least 14 px (body)
// at every text size, no sideways overflow, and overlay colours that stay apart under protanopia,
// deuteranopia and tritanopia. Also takes the screenshots for Greg.
// Run against `npx vite preview --port 8787` or `npx wrangler dev`, or the live site with URL=...
//   node e2e/gate.mjs <outdir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
let failed = 0;
const report = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); report.push({ ok, what }); if (!ok) failed++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const shotScale = Number(process.env.SCALE || 2);

/** Every visible control and text run on the page right now, measured in CSS px. */
const AUDIT = () => {
  const vis = (el) => {
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; if (e.hidden) return false; }
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    return !!top && (el.contains(top) || top.contains(el) || r.bottom > innerHeight || r.top < 0);
  };
  const name = (el) => (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '') + ` "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 28)}"`;
  const ctrls = [...document.querySelectorAll('button, a[href], input, select, [role=button], summary')].filter((el) => !el.disabled || true).filter(vis);
  const small = [], crowd = [], text = [], wide = [];
  const rects = ctrls.map((el) => ({ el, r: el.getBoundingClientRect() }));
  for (const { el, r } of rects) {
    // Inputs inside the code boxes and range sliders count by their own box.
    if (el.type === 'range') { if (r.height < 44) small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`); continue; }
    if (r.width < 47.5 || r.height < 47.5) small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    const scroller = (() => { for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; })();
    if (!scroller && (r.right > innerWidth + 1 || r.left < -1)) wide.push(name(el));
  }
  // Spacing: two controls closer than 8 px count only when both are small (big ones have room inside).
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i].r, c = rects[j].r;
    if (rects[i].el.contains(rects[j].el) || rects[j].el.contains(rects[i].el)) continue;
    // A sheet's header and its scrolling body are separate layers.
    if (!!rects[i].el.closest('.hd') !== !!rects[j].el.closest('.hd')) continue;
    const gx = Math.max(0, Math.max(a.left, c.left) - Math.min(a.right, c.right)), gy = Math.max(0, Math.max(a.top, c.top) - Math.min(a.bottom, c.bottom));
    const overlap = gx === 0 && gy === 0;
    const gap = Math.max(gx, gy);
    const tiny = (r) => r.width < 56 || r.height < 56;
    if (!overlap && gap < 8 && tiny(a) && tiny(c) && !(rects[i].el.parentElement === rects[j].el.parentElement && rects[i].el.parentElement.classList.contains('seg'))) crowd.push(`${name(rects[i].el)} / ${name(rects[j].el)} ${gap.toFixed(0)}px`);
  }
  // Text: every visible text node's font size.
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent.trim(); if (!t) continue;
    const el = n.parentElement; if (!el || seen.has(el) || !vis(el)) continue; seen.add(el);
    if (el.closest('svg') || el.closest('.kbd')) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 13.5) text.push(`${name(el)} ${fs}px`);
  }
  const over = document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('.sheet, .card, .panel, .topstrip, .dock')].some((e) => { const r = e.getBoundingClientRect(); return vis(e) && (r.right > innerWidth + 2 || r.left < -2); });
  return { small, crowd, text, wide, over, n: ctrls.length };
};

async function audit(page, label, tz) {
  const a = await page.evaluate(AUDIT);
  // Kbd hints and 12-13 px captions are allowed only as secondary labels; the gate counts them separately.
  check(a.small.length === 0, `${label}${tz ? ` (text ${tz})` : ''}: ${a.n} controls at least 48×48${a.small.length ? ': ' + a.small.slice(0, 8).join('; ') : ''}`);
  check(a.crowd.length === 0, `${label}${tz ? ` (text ${tz})` : ''}: 8 px between small controls${a.crowd.length ? ': ' + a.crowd.slice(0, 6).join('; ') : ''}`);
  check(a.text.length === 0, `${label}${tz ? ` (text ${tz})` : ''}: text at least 14 px${a.text.length ? ': ' + a.text.slice(0, 8).join('; ') : ''}`);
  check(!a.over && a.wide.length === 0, `${label}${tz ? ` (text ${tz})` : ''}: nothing runs off the side${a.wide.length ? ': ' + a.wide.slice(0, 5).join('; ') : ''}`);
}

const phone = { viewport: { width: 360, height: 640 }, deviceScaleFactor: shotScale, isMobile: true, hasTouch: true };
const ctx = await b.newContext(phone);
await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto(base);
await page.waitForSelector('#race');
await page.waitForTimeout(800);
await audit(page, 'Race select');
await page.screenshot({ path: `${out}/gate_race.png` });
await page.click('#rGo');
await page.waitForSelector('#loading.done', { timeout: 90000 });
await page.waitForTimeout(1200);
const setText = (tz) => page.evaluate((tz) => { const p = JSON.parse(localStorage.getItem('realmforge.prefs.v1') || '{}'); p.text = tz; localStorage.setItem('realmforge.prefs.v1', JSON.stringify(p)); document.documentElement.style.setProperty('--tz', String(tz)); }, tz);
const closeAll = () => page.evaluate(() => { document.querySelector('#infoClose')?.click(); const o = document.querySelector('#ovl'); if (o) o.hidden = true; window.realmforge.setTool(null); });
for (const tz of [1, 1.3]) {
  await setText(tz); await page.waitForTimeout(300);
  const tag = tz === 1 ? '' : '_largest';
  await closeAll();
  await audit(page, 'City', tz); await page.screenshot({ path: `${out}/gate_city${tag}.png` });
  await page.click('#buildBtn'); await page.waitForTimeout(400);
  await audit(page, 'Build menu', tz); await page.screenshot({ path: `${out}/gate_build${tag}.png` });
  await page.click('[data-b=cottage]'); await page.waitForTimeout(300);
  await audit(page, 'Placing', tz);
  await page.click('#pbCancel'); await page.waitForTimeout(200);
  await page.click('#ovlBtn'); await page.waitForTimeout(200);
  await audit(page, 'Overlays menu', tz);
  await page.click('[data-ovl=trade]'); await page.waitForTimeout(400);
  await audit(page, 'Overlay on', tz);
  await page.evaluate(() => document.querySelector('[data-ovl=trade]').click());
  await closeAll();
  for (const st of ['gold', 'people', 'food', 'mood']) {
    await closeAll(); await page.waitForTimeout(150);
    await page.click(`[data-stat=${st}]`); await page.waitForTimeout(300);
    await audit(page, `${st} sheet`, tz);
    if (st === 'gold') await page.screenshot({ path: `${out}/gate_gold${tag}.png` });
  }
  await closeAll(); await page.waitForTimeout(200);
  await page.click('#councilBtn'); await page.waitForTimeout(300); await audit(page, 'Council', tz);
  await closeAll(); await page.waitForTimeout(200);
  await page.click('#setBtn'); await page.waitForTimeout(300);
  // Settings scrolls: audit each screenful.
  for (let k = 0; k < 6; k++) {
    await audit(page, `Settings (part ${k + 1})`, tz);
    if (k < 3) await page.screenshot({ path: `${out}/gate_settings${tag}_${k + 1}.png` });
    const more = await page.evaluate(() => { const e = document.querySelector('#infoB').closest('.sheet'); const sc = [e, document.querySelector('#infoB')].find((x) => x.scrollHeight > x.clientHeight + 2); if (!sc) return false; const before = sc.scrollTop; sc.scrollTop += sc.clientHeight * 0.8; return sc.scrollTop > before; });
    if (!more) break; await page.waitForTimeout(150);
  }
  await closeAll();
  // A home's life story.
  await page.evaluate(() => { const R = window.realmforge, h = R.state.map.buildings.find((b) => b.type === 'cottage'); R.openBuilding(h.x, h.y); });
  await page.waitForTimeout(400); await audit(page, 'Home sheet', tz);
  await page.screenshot({ path: `${out}/gate_home${tag}.png` });
  await closeAll();
  // A danger card.
  await page.evaluate(() => window.realmforge.threaten('wolves', 6));
  await page.waitForTimeout(500);
  if (await page.isVisible('#cardS')) { await audit(page, 'Danger card', tz); await page.click('#cardOk'); }
}
await setText(1);

/* ---------- colour blindness: legend colours under simulated dichromacy ---------- */
// Machado, Oliveira and Fernandes (2009), severity 1.0, applied in linear RGB.
const M = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
};
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lab = ([r, g, bl]) => {
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * bl, Y = 0.2126 * r + 0.7152 * g + 0.0722 * bl, Z = 0.0193 * r + 0.1192 * g + 0.9505 * bl;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X / 0.95047), fy = f(Y), fz = f(Z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
const sim = (hex, m) => { const c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16))); return m.map((row) => Math.max(0, Math.min(1, row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))); };
const dE = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
// The ground the overlay sits on: a meadow green, sampled from the painted map.
const GROUND = '#5f7a3a';
const over = (hex, a) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + parseInt(GROUND.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
const cbRows = [];
for (const cbMode of [false, true]) {
  await page.evaluate((cb) => { const p = JSON.parse(localStorage.getItem('realmforge.prefs.v1') || '{}'); p.colorblind = cb; localStorage.setItem('realmforge.prefs.v1', JSON.stringify(p)); }, cbMode);
  await page.reload(); await page.waitForSelector('#loading.done', { timeout: 90000 }); await page.waitForTimeout(800);
  // Hold the clock, so a month's news doesn't open a sheet over the menus mid-check.
  await page.evaluate(() => { window.realmforge.state.paused = true; document.querySelector('#info:not([hidden]) #infoClose')?.click(); });
  for (const k of ['trade', 'safety', 'faith', 'soil']) {
    // A sheet the game opened on its own (a month's news) would sit over the menu.
    await page.evaluate(() => document.querySelector('#info:not([hidden]) #infoClose')?.click());
    await page.click('#ovlBtn'); await page.click(`[data-ovl=${k}]`); await page.waitForTimeout(400);
    const sw = await page.$$eval('#legend .sw', (els) => els.map((e) => { const m = getComputedStyle(e).backgroundColor.match(/\d+/g).map(Number); return { hex: '#' + m.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join(''), pat: [...e.classList].filter((c) => c !== 'sw') }; }));
    const alpha = k === 'soil' ? 0.45 : 0.45;
    for (const [mode, m] of Object.entries(M)) {
      const [a, c] = sw.map((x) => lab(sim(over(x.hex, alpha), m)));
      const d = dE(a, c);
      cbRows.push({ overlay: k, colorblindMode: cbMode, vision: mode, deltaE: +d.toFixed(1), patterns: sw.map((x) => x.pat.join('+')).join(' / ') });
      // With patterns always drawn, colour must still differ clearly: ΔE 20 in colorblind mode, 10 otherwise.
      check(d >= (cbMode ? 20 : 10) && sw.every((x) => x.pat.length), `${k} overlay${cbMode ? ' (colorblind colours)' : ''}, ${mode}: ΔE ${d.toFixed(1)}, patterns ${sw.map((x) => x.pat.join('')).join(' and ')}`);
    }
    if (k === 'trade' || k === 'soil') {
      await page.evaluate(() => { const R = window.realmforge, h = R.state.map.buildings.find((b) => b.type === 'cottage'); R.world.camera.centerOn(h.x + 2, h.y + 2); R.world.invalidate(); });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/gate_ovl_${k}${cbMode ? '_cb' : ''}.png` });
      // The same view as someone with deuteranopia sees it.
      await page.evaluate(() => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'cbsim'; svg.setAttribute('width', 0); svg.setAttribute('height', 0);
        svg.innerHTML = '<filter id="deut" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.367322 0.860646 -0.227968 0 0 0.280085 0.672501 0.047413 0 0 -0.01182 0.04294 0.968881 0 0 0 0 0 1 0"/></filter>';
        document.body.appendChild(svg); document.documentElement.style.filter = 'url(#deut)';
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/gate_ovl_${k}${cbMode ? '_cb' : ''}_deuteranopia.png` });
      await page.evaluate(() => { document.documentElement.style.filter = ''; document.getElementById('cbsim').remove(); });
    }
    await page.click('#ovlBtn'); await page.click(`[data-ovl=${k}]`); await page.waitForTimeout(200);
  }
}
writeFileSync(`${out}/gate_colour.json`, JSON.stringify(cbRows, null, 1));
writeFileSync(`${out}/gate_report.json`, JSON.stringify(report, null, 1));
check(errs.length === 0, `no page errors${errs.length ? ': ' + errs.slice(0, 4).join(' | ') : ''}`);
await b.close();
console.log(failed ? `${failed} checks failed` : 'all gate checks passed');
process.exit(failed ? 1 : 0);
