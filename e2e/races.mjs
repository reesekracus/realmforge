// Milestone 6 check: the race screen, then each race founded on its own land, with its own
// buildings, voice and rules on screen; the dwarves' Deep, orc Fear and the Warlord, newcomers.
// Run against `npx wrangler dev` (default http://127.0.0.1:8787/) or the live site with URL=...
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
async function open(kind) {
  const ctx = await b.newContext(kind === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${kind}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(`${kind}: ${m.text()}`));
  await page.goto(base);
  return { ctx, page };
}
const ready = (p) => p.waitForSelector('#loading.done', { timeout: 90000 });
const RACES = ['humans', 'elves', 'dwarves', 'orcs'];
const CITY = { humans: 'Riverhold', elves: 'Silverglade', dwarves: 'Stonedeep', orcs: 'Ashgrip' };
const only = process.env.ONLY ? process.env.ONLY.split(',') : RACES;

if (!process.env.SKIP_SELECT) for (const kind of ['phone', 'laptop']) {
  const { ctx, page } = await open(kind);
  await page.waitForSelector('#race', { timeout: 20000 });
  check(true, `${kind}: a new player is asked to choose their people`);
  for (const r of RACES) {
    await page.click(kind === 'phone' ? `.crest[data-r=${r}]` : `.rcard[data-r=${r}]`);
    await page.waitForTimeout(600);
    const legend = await page.textContent('#rLegend');
    check(legend.length > 100 && (await page.$$('#rTraits .trait')).length === 4, `${kind}: ${r} shows its legend, three strengths and a weakness`);
    await page.screenshot({ path: `${out}/m6_${kind}_race_${r}.png` });
  }
  await ctx.close();
}

// Found each race, on a phone and a laptop.
for (const r of only) for (const kind of ['phone', 'laptop']) {
  const { ctx, page } = await open(kind);
  await page.waitForSelector('#race');
  await page.click(kind === 'phone' ? `.crest[data-r=${r}]` : `.rcard[data-r=${r}]`);
  await page.click('#rGo');
  await ready(page);
  await page.waitForTimeout(1500);
  const st = await page.evaluate(() => { const s = window.realmforge.state; return { race: s.race, city: s.city, seed: s.map.seed, n: s.map.buildings.length, deep: !!s.deep }; });
  check(st.race === r && st.city === CITY[r] && st.n === 16, `${kind}: ${r} founded ${st.city} on its own land (seed ${st.seed}, ${st.n} buildings)`);
  check((await page.textContent('#cityName')) === CITY[r], `${kind}: the banner reads ${CITY[r]}`);
  await page.screenshot({ path: `${out}/m6_${kind}_${r}_city.png` });
  if (kind === 'laptop') {
    const names = await page.$$eval('#bcards .bcard b', (els) => els.map((e) => e.textContent));
    check(names.length > 0 && (r === 'humans' || !names.includes('Cottage')), `${kind}: ${r} builds ${names.join(', ')}`);
    await page.evaluate(() => { const r = window.realmforge, s = r.state; const b = s.map.buildings.find((b) => b.type === 'cottage'); r.world.camera.centerOn(b.x, b.y); });
    await page.waitForTimeout(400);
    const p = await page.evaluate(() => { const r = window.realmforge, s = r.state; const b = s.map.buildings.find((b) => b.type === 'cottage'); const q = r.world.tileToScreen(b.x, b.y); const box = document.querySelector('#map').getBoundingClientRect(); return { x: box.left + q.x, y: box.top + q.y }; });
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('#info:not([hidden])', { timeout: 5000 }).catch(() => {});
    check(await page.isVisible('#info'), `${kind}: ${r} home story: ${await page.textContent('#infoT').catch(() => '')}`);
    await page.screenshot({ path: `${out}/m6_${kind}_${r}_story.png` });
    await page.click('#infoClose');
  }
  if (r === 'orcs') {
    await page.click('[data-stat=mood]');
    await page.waitForSelector('#warlordBtn');
    check(await page.isVisible('.band'), `${kind}: orcs see Fear with its three bands`);
    const f0 = await page.evaluate(() => window.realmforge.state.mood);
    await page.click('#warlordBtn');
    const f1 = await page.evaluate(() => window.realmforge.state.mood);
    check(f1 > f0, `${kind}: summoning the Warlord adds Fear (${f0} to ${f1})`);
    await page.screenshot({ path: `${out}/m6_${kind}_orcs_fear.png` });
    await page.click('#infoClose');
  }
  if (r === 'dwarves') {
    await page.click('#layerSw [data-layer=deep]');
    await page.waitForTimeout(3000);
    check(await page.evaluate(() => window.realmforge.state.layer === 'deep'), `${kind}: the dwarves switch to the Deep`);
    await page.screenshot({ path: `${out}/m6_${kind}_deep.png` });
    const dug = await page.evaluate(() => {
      const r = window.realmforge, s = r.state, d = s.deep;
      for (let i = 0; i < d.tiles.length; i++) if (!r.whyNot('mshaft', i % d.size, (i / d.size) | 0)) { r.build('mshaft', i % d.size, (i / d.size) | 0); return 'shaft'; }
      for (let i = 0; i < d.tiles.length; i++) if (!r.whyNot('mhall', i % d.size, (i / d.size) | 0)) { r.build('mhall', i % d.size, (i / d.size) | 0); return 'hall'; }
      return 'none';
    });
    check(dug !== 'none', `${kind}: built in the Deep (${dug})`);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/m6_${kind}_deep_built.png` });
    await page.click('#layerSw [data-layer=surface]');
    await page.waitForTimeout(800);
    check(await page.evaluate(() => window.realmforge.state.layer === 'surface'), `${kind}: and back up to the surface`);
  }
  if (r === 'elves' && kind === 'laptop') {
    await page.evaluate(() => { const s = window.realmforge.state; s.people = 420; s.mood = 80; s.offer = { race: 'dwarves', n: 9, until: s.month + 3 }; window.realmforge.newcomers(); });
    await page.waitForSelector('#kinYes');
    await page.screenshot({ path: `${out}/m6_${kind}_newcomers.png` });
    const before = await page.evaluate(() => window.realmforge.state.people);
    await page.click('#kinYes');
    check(await page.evaluate((p) => window.realmforge.state.people === p + 9 && window.realmforge.state.kin.dwarves === 9, before), `${kind}: welcoming 9 dwarves adds them to Silverglade`);
  }
  await ctx.close();
}
check(!errs.length, `no console errors ${errs.slice(0, 4).join(' | ')}`);
await b.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
