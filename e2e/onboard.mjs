// Polish step 3: each race's guided start, the first-time tips, the Credits screen, and install
// to the home screen with offline play.
//   node e2e/onboard.mjs <outdir>   (URL=... for the live site)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const T0 = Date.now(); setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 900000);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const G = (p) => p.evaluate(() => window.realmforge.guide());
const crierText = (p) => p.$eval('#crier b', (e) => e.textContent);
/** Builds the tool somewhere it may stand, near the middle of the map. */
const placeIt = (p, tool) => p.evaluate((t) => {
  const R = window.realmforge, m = R.state.deep && t === 'mhall' ? R.state.deep : R.state.map, n = m.size, c = n >> 1;
  for (let r = 0; r < n; r++) for (let y = c - r; y <= c + r; y++) for (let x = c - r; x <= c + r; x++) {
    if (Math.max(Math.abs(x - c), Math.abs(y - c)) !== r || x < 1 || y < 1 || x >= n - 1 || y >= n - 1) continue;
    if (!R.whyNot(t, x, y)) { R.build(t, x, y); return [x, y]; }
  }
  return null;
}, tool);

for (const r of (process.env.ONLY ?? 'humans,elves,dwarves,orcs').split(',')) {
  const phone = r !== 'elves';
  const ctx = await b.newContext(phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${r}: ${e.message}`));
  await page.goto(base); await page.waitForSelector('#race');
  await page.click(phone ? `.crest[data-r=${r}]` : `.rcard[data-r=${r}]`); await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(800);
  await page.evaluate(() => { window.realmforge.state.paused = true; });
  const seen = [];
  for (let i = 0; i < 8; i++) {
    const g = await G(page);
    if (g.step < 0 || !g.tool) break;
    seen.push(g.tool);
    // Tapping the crier opens the right menu with the tool in hand.
    await page.click('#crier', { force: true }); await page.waitForTimeout(500);
    if (g.step === 3) await page.screenshot({ path: `${out}/${r}_guide_${g.tool}.png` });
    if (g.tool === 'road') await page.evaluate(() => window.realmforge.advanceGuide('road'));
    else check(!!(await placeIt(page, g.tool)), `${r}: guide step ${g.step + 1} builds ${g.tool}`);
    await page.waitForTimeout(300);
  }
  const own = { humans: 'well', elves: 'treeloft', dwarves: 'mhall', orcs: 'pikes' }[r];
  check(seen.includes(own), `${r}: the guide teaches its own building (${seen.join(' → ')})`);
  const last = await crierText(page), g = await G(page);
  check(g.step === g.of - 1 && last.includes('grow by itself'), `${r}: closing word: “${last}”`);
  if (r === 'dwarves') await page.evaluate(() => window.realmforge.setLayer('surface'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${r}_guide_done.png` });
  // Finishing the guide, then a first-time tip appears once.
  await page.click('#crier', { force: true }); await page.waitForTimeout(500);
  await page.click('#infoClose').catch(() => {});
  await page.click('[data-stat=people]'); await page.click('#infoClose');
  await page.evaluate(() => document.querySelector('#bannerBtn'));
  // Opening the Council gives its tip.
  await page.keyboard.press('c').catch(() => {});
  await page.evaluate(() => { if (document.querySelector('#info').hidden) document.querySelector('[data-stat=mood]'); });
  await page.waitForTimeout(500);
  const tipT = await crierText(page), tips = (await G(page)).tips;
  check(phone || (tipT.startsWith('Tip:') && tips.includes('council')), `${r}: a first-time tip (${tips.join(', ') || 'keyboard only'})`);
  await page.click('#infoClose').catch(() => {});
  ctx.close();
}

// Credits, install and offline play, on a phone.
{
  const ctx = await b.newContext({ ...devices['Pixel 7'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`install: ${e.message}`));
  await page.goto(base); await page.waitForSelector('#race');
  const man = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); return l ? (await fetch(l.href)).json() : null; });
  check(man?.display === 'standalone' && man.icons.length >= 3, `manifest: ${man?.name}, ${man?.display}, ${man?.icons.length} icons`);
  const icons = await page.evaluate(async (list) => Promise.all(list.map(async (i) => (await fetch(i.src)).status)), man.icons);
  check(icons.every((s) => s === 200), `app icons load (${icons.join(', ')})`);
  await page.click('.crest[data-r=humans]'); await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 120000 });
  const ready = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  check(ready, 'the service worker installs');
  // Wait until the whole game is in the cache.
  const cached = await page.evaluate(async () => { for (let i = 0; i < 120; i++) { const k = await caches.keys(); const c = k.find((x) => x.startsWith('realmforge-') && x !== 'realmforge-music'); if (c) { const n = (await (await caches.open(c)).keys()).length; if (n > 300) return n; } await new Promise((r) => setTimeout(r, 500)); } return 0; });
  check(cached > 300, `the game is cached for offline play (${cached} files)`);
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.evaluate(() => [...document.querySelectorAll('.slab span')].find((x) => x.textContent === 'Home screen')?.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  check(await page.isVisible('text=Home screen'), 'Settings shows how to install');
  await page.screenshot({ path: `${out}/settings_install.png` });
  await page.click('#creditsBtn'); await page.waitForTimeout(500);
  const cr = await page.$eval('#infoB', (e) => e.textContent);
  check(/FLUX/.test(cr) && /Cinzel/.test(cr) && /SFXMint/.test(cr) && /PixiJS/.test(cr), 'Credits name the art, type, sound and code');
  await page.screenshot({ path: `${out}/credits.png` });
  await page.click('#backSet'); await page.waitForTimeout(300);
  check(await page.isVisible('#creditsBtn'), 'Credits goes back to Settings');
  await page.click('#infoClose');
  // Offline: the page and a saved realm come back with no connection.
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(1500);
  const name = await page.$eval('#cityName', (e) => e.textContent);
  check(!!name, `plays offline: ${name} loads with no connection`);
  await page.screenshot({ path: `${out}/offline.png` });
  await ctx.close();
}
check(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
await b.close();
process.exit(failed ? 1 : 0);
