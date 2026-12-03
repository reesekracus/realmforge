// Stone & bronze kit check: the Hall, the city with the build menu, the Treasury, Settings and a threat card,
// on a laptop and a phone; rolling gold, coins flying in, buildings dropping in, and no page errors.
// Run against `npx wrangler dev` or URL=...
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
for (const [who, opts] of [['laptop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['phone', { ...devices['iPhone 13'] }]]) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errs.push(`${who}: ${m.text()}`));
  page.on('response', (res) => res.status() >= 400 && errs.push(`${who}: ${res.status()} ${res.url()}`));
  await page.goto(base);
  await page.waitForSelector('#race');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/forge_${who}_race.png` });
  check(await page.$$eval('#race img[src*="crests/"]', (els) => els.length >= 4 && els.every((e) => e.complete && e.naturalWidth > 0)), `${who}: each people has its painted crest`);
  await page.click(who === 'laptop' ? '.rcard[data-r=humans]' : '.crest[data-r=humans]').catch(() => {});
  await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(1500);
  await page.evaluate(() => { const R = window.realmforge; R.state.guide = -1; if (R.state.threats) { R.state.threats.level = 'peaceful'; R.state.threats.list = []; } for (let k = 0; k < 10; k++) R.month(); });
  for (let i = 0; i < 4 && await page.isVisible('#cardS'); i++) { await page.click('#cardOk'); await page.waitForTimeout(300); }
  await page.waitForTimeout(800);
  if (await page.isVisible('#info')) await page.click('#infoClose');
  // Frames carry the stone and the bronze corners.
  const bg = await page.$eval('#dock', (e) => getComputedStyle(e).backgroundImage + '|' + getComputedStyle(document.querySelector('.chip')).backgroundImage);
  check(/stone\.webp/.test(bg), `${who}: chips are cut stone`);
  // Gold rolls up and coins fly in at the month's end.
  await page.evaluate(() => { window.realmforge.state.gold += 400; window.realmforge.month(); });
  await page.waitForTimeout(120);
  const coins = await page.$$eval('.fcoin', (e) => e.length);
  check(coins > 0, `${who}: coins fly to the treasury (${coins})`);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${out}/forge_${who}_city.png` });
  // The build menu, with locked cards and a line on what each does.
  if (await page.isVisible('#info')) await page.click('#infoClose');
  if (who === 'phone') await page.click('#buildBtn');
  await page.waitForTimeout(500);
  const cards = await page.$$eval('#bcards .bcard', (els) => els.map((e) => [e.classList.contains('locked'), e.querySelector('em')?.textContent ?? '']));
  check(cards.length > 0 && cards.every(([, em]) => em.length > 3), `${who}: every build card says what it does (${cards.length} cards)`);
  await page.click('[data-tab=village]').catch(() => {});
  await page.waitForTimeout(300);
  const locked = await page.$$eval('#bcards .bcard.locked span', (els) => els.map((e) => e.textContent));
  check(locked.length > 0 && locked.every((t) => /Unlocks at/.test(t)), `${who}: upcoming buildings say when they unlock (${locked[0]})`);
  await page.screenshot({ path: `${out}/forge_${who}_build.png` });
  if (who === 'phone') await page.click('#buildBtn').catch(() => {});
  await page.click('[data-stat=gold]');
  await page.waitForSelector('#info:not([hidden])');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/forge_${who}_treasury.png` });
  await page.click('#infoClose');
  await page.click('#setBtn'); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/forge_${who}_settings.png` });
  await page.click('#infoClose');
  // To the Hall.
  // The Council's advisers and the crier have painted faces.
  await page.click('#councilBtn'); await page.waitForSelector('#info:not([hidden]) .adv .face img');
  await page.waitForTimeout(800);
  check(await page.$$eval('#info .adv .face img, #crier .cface', (els) => els.length >= 5 && els.every((e) => e.complete && e.naturalWidth > 0)), `${who}: advisers and crier have portraits`);
  await page.screenshot({ path: `${out}/forge_${who}_council.png` });
  await page.click('#infoClose');
  // The map has cloud shadows and light, and a tier-up raises a standard.
  check(await page.$eval('#atmo', (e) => /^s\d$/.test(e.className) && getComputedStyle(e.querySelector('.shade')).backgroundImage.includes('cloudshade')), `${who}: cloud shadows and light over the map`);
  await page.evaluate(() => window.realmforge.ceremony('Village'));
  await page.waitForTimeout(900);
  check(await page.$eval('#cer', (e) => !!e.querySelector('.cer-plq') && /Village/.test(e.textContent)), `${who}: the tier-up ceremony shows`);
  await page.screenshot({ path: `${out}/forge_${who}_ceremony.png` });
  await page.mouse.click(5, 5); await page.waitForTimeout(900);
  await page.click('#setBtn'); await page.click('#hallBtn');
  await page.waitForSelector('#hall .hcard', { timeout: 30000 }); await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/forge_${who}_hall.png` });
  check(await page.$$eval('#hall .hlive .hl-img', (els) => els.length === 1), `${who}: the Hall painting is alive`);
  check(await page.$$eval('#hall img.hstd', (els) => els.length > 0 && els.every((e) => e.complete && e.naturalWidth > 0)), `${who}: Hall cards carry their people's banner`);
  check(await page.$$eval('img.pi', (els) => els.every((e) => e.naturalWidth > 0)), `${who}: painted icons load`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check(wide, `${who}: no sideways scroll`);
  await page.click('#hSet'); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/forge_${who}_hallset.png` });
  await ctx.close();
}
await b.close();
check(errs.length === 0, `no page errors${errs.length ? ':\n  ' + errs.join('\n  ') : ''}`);
process.exit(failed ? 1 : 0);
