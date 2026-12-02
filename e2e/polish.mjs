// Polish step 1 screenshots: settings on phone and laptop, overlays with their patterns (normal and
// colorblind colours, with a deuteranopia view), the largest text size, and battery saver.
//   node e2e/polish.mjs <save.json> <race> <outdir>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const [file, race, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const g = JSON.parse(readFileSync(file, 'utf8')); g.guide = -1; g.paused = true;
const errs = [];
async function open(ctxOpt, prefs = {}) {
  const ctx = await b.newContext(ctxOpt);
  await ctx.addInitScript(([k, v, r, p]) => {
    try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem(k, v); localStorage.setItem('realmforge.race', r); localStorage.setItem('realmforge.prefs.v1', p); } catch { /* blocked */ }
  }, ['realmforge.save.v1' + (race === 'humans' ? '' : '.' + race), JSON.stringify(g), race, JSON.stringify(prefs)]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(base); await page.waitForSelector('#loading.done', { timeout: 180000 }); await page.waitForTimeout(2500);
  return { ctx, page };
}
/** Centres on the edge of an overlay: a home it leaves out, or else the last market. */
const toMarket = async (page, dx = 3, dy = 3, k = 'trade') => {
  // A well-run city covers every home: pull down one Watch house (as a player would) so the cross pattern shows.
  if (k === 'safety' && !(await page.evaluate(() => window.realmforge.uncovered('safety').length))) {
    await page.evaluate(() => { const R = window.realmforge, w = R.state.map.buildings.filter((b) => b.type === 'watch'); const h = w[Math.floor(w.length / 2)]; R.openBuilding(h.x, h.y); });
    await page.waitForTimeout(300); await page.click('#demoBtn'); await page.waitForTimeout(300);
    await page.click('#ovlBtn'); await page.click('[data-ovl=safety]'); await page.click('#ovlBtn'); await page.click('[data-ovl=safety]');
  }
  return page.evaluate(([dx, dy, k]) => {
  const R = window.realmforge, left = R.uncovered(k), m = R.state.map.buildings.filter((b) => b.type === 'market');
  const h = left.length ? left[Math.floor(left.length / 2)] : m[m.length - 1];
  R.world.camera.centerOn(h.x + (left.length ? 0 : dx), h.y + (left.length ? 0 : dy)); R.world.invalidate();
  return left.length;
}, [dx, dy, k]);
};
const deut = (page, on) => page.evaluate((on) => {
  if (!on) { document.documentElement.style.filter = ''; document.getElementById('cbsim')?.remove(); return; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'cbsim'; svg.setAttribute('width', 0); svg.setAttribute('height', 0);
  svg.innerHTML = '<filter id="deut" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.367322 0.860646 -0.227968 0 0 0.280085 0.672501 0.047413 0 0 -0.01182 0.04294 0.968881 0 0 0 0 0 1 0"/></filter>';
  document.body.appendChild(svg); document.documentElement.style.filter = 'url(#deut)';
}, on);

// Phone: settings, a scrolled view of Display, overlays.
{
  const { ctx, page } = await open({ ...devices['iPhone 13'] });
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/phone_settings_top.png` });
  await page.evaluate(() => { const e = document.querySelector('#infoB'); const sc = [e.closest('.sheet'), e].find((x) => x.scrollHeight > x.clientHeight + 2); [...document.querySelectorAll('.slab span')].find((x) => x.textContent === 'Display')?.scrollIntoView({ block: 'start' }); void sc; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/phone_settings_display.png` });
  await page.click('#infoClose');
  await page.click('#ovlBtn'); await page.click('[data-ovl=safety]'); await toMarket(page, 6, 6, 'safety'); await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/phone_overlay_safety.png` });
  await ctx.close();
}
// Phone, colorblind colours: the same overlay, and how it looks with deuteranopia.
{
  const { ctx, page } = await open({ ...devices['iPhone 13'] }, { colorblind: true });
  await page.click('#ovlBtn'); await page.click('[data-ovl=safety]'); await toMarket(page, 6, 6, 'safety'); await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/phone_overlay_safety_cb.png` });
  await deut(page, true); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/phone_overlay_safety_cb_deuteranopia.png` });
  await deut(page, false);
  await page.click('#ovlBtn'); await page.click('[data-ovl=soil]'); await page.waitForTimeout(800);
  await page.evaluate(() => { const R = window.realmforge, f = R.state.map.buildings.find((b) => b.type === 'farm'); R.world.camera.centerOn(f.x, f.y); R.world.invalidate(); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/phone_overlay_soil_cb.png` });
  await ctx.close();
}
// Phone, largest text.
{
  const { ctx, page } = await open({ ...devices['iPhone 13'] }, { text: 1.3 });
  await page.screenshot({ path: `${out}/phone_text_largest_city.png` });
  await page.evaluate(() => { const R = window.realmforge, h = R.state.map.buildings.find((b) => b.type === 'cottage' && (b.lvl ?? 1) > 1) ?? R.state.map.buildings.find((b) => b.type === 'cottage'); R.openBuilding(h.x, h.y); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/phone_text_largest_home.png` });
  await ctx.close();
}
// Laptop: settings panel with the keys list.
{
  const { ctx, page } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/laptop_settings.png` });
  await page.evaluate(() => [...document.querySelectorAll('.slab span')].find((x) => x.textContent === 'Keys')?.scrollIntoView({ block: 'end' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/laptop_settings_keys.png` });
  await page.click('#infoClose');
  await page.keyboard.press('o'); await page.click('[data-ovl=safety]'); await toMarket(page, 4, 4, 'safety'); await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/laptop_overlay_safety.png` });
  await ctx.close();
}
console.log(errs.length ? 'errors: ' + errs.join(' | ') : 'shots done, no page errors');
await b.close();
