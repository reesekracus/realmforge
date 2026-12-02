// Buildings step 1 check: every race builds the well, green, healer, inn, school and granary,
// homes show their levels, the lord's hall grows with the town, and the green holds a feast.
// Run against `npx wrangler dev` (default http://127.0.0.1:8787/) or the live site with URL=...
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const NEW = ['well', 'green', 'healer', 'inn', 'school', 'granary'];
for (const r of (process.env.ONLY ?? 'humans,elves,dwarves,orcs').split(',')) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${r}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errs.push(`${r}: ${m.text()}`));
  await page.goto(base);
  await page.waitForSelector('#race');
  await page.click(`.rcard[data-r=${r}]`);
  await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 90000 });
  await page.waitForTimeout(1000);
  // A town of 600 with plenty of gold: place one of each new building as close to the homes as the rules allow.
  const placed = await page.evaluate((NEW) => {
    const R = window.realmforge, s = R.state, m = s.map;
    s.gold = 20000; s.people = 600; s.kids = 180; s.elders = s.race === 'elves' ? 0 : 60;
    const home = m.buildings.find((b) => b.type === 'cottage');
    const got = [];
    for (const t of NEW) {
      let done = false;
      for (let d = 1; d < 12 && !done; d++) for (let y = home.y - d; y <= home.y + d && !done; y++) for (let x = home.x - d; x <= home.x + d && !done; x++)
        if (!R.whyNot(t, x, y)) { R.build(t, x, y); done = true; got.push(t); }
    }
    // Show the grown homes: a level-2 and a level-3 home side by side.
    const homes = m.buildings.filter((b) => b.type === 'cottage');
    if (homes[1]) homes[1].lvl = 2;
    if (homes[2]) homes[2].lvl = 3;
    R.world.setTown(s.people, 0);
    R.world.camera.centerOn(home.x, home.y); R.world.camera.zoomBy(1.6);
    return got;
  }, NEW).catch((e) => (errs.push(String(e)), []));
  const r_ = r;
  check(placed.length === NEW.length, `${r_}: built ${placed.join(', ')}`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/s1_${r_}_town.png` });
  // A month passes: the sim runs with the new rules.
  await page.evaluate(() => window.realmforge.month());
  const rep = await page.evaluate(() => window.realmforge.state.report);
  check(!!rep && Array.isArray(rep.levels), `${r_}: the month's report counts home levels ${JSON.stringify(rep?.levels)} and wages ${rep?.gold?.wages}`);
  // The green's sheet holds a feast.
  const green = await page.evaluate(() => { const R = window.realmforge, s = R.state; const b = s.map.buildings.find((b) => b.type === 'green'); if (!b) return null; R.world.camera.centerOn(b.x, b.y); return { x: b.x, y: b.y }; });
  if (green) {
    await page.waitForTimeout(400);
    const p = await page.evaluate(({ x, y }) => { const q = window.realmforge.world.tileToScreen(x, y); const box = document.querySelector('#map').getBoundingClientRect(); return { x: box.left + q.x, y: box.top + q.y }; }, green);
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('#feastBtn', { timeout: 5000 }).catch(() => {});
    const g0 = await page.evaluate(() => window.realmforge.state.gold);
    if (await page.isVisible('#feastBtn')) await page.click('#feastBtn');
    const st = await page.evaluate(() => ({ gold: window.realmforge.state.gold, feast: window.realmforge.state.feast }));
    check(st.gold < g0 && st.feast > 0, `${r_}: the feast on the green cost ${g0 - st.gold} gold`);
    await page.screenshot({ path: `${out}/s1_${r_}_feast.png` });
    await page.click('#infoClose');
  }
  // A home's sheet shows its level and what it needs to grow.
  const home = await page.evaluate(() => { const R = window.realmforge, s = R.state; const b = s.map.buildings.filter((b) => b.type === 'cottage')[0]; R.world.camera.centerOn(b.x, b.y); return { x: b.x, y: b.y }; });
  await page.waitForTimeout(400);
  const hp = await page.evaluate(({ x, y }) => { const q = window.realmforge.world.tileToScreen(x, y); const box = document.querySelector('#map').getBoundingClientRect(); return { x: box.left + q.x, y: box.top + q.y }; }, home);
  await page.mouse.click(hp.x, hp.y);
  await page.waitForSelector('#info:not([hidden])', { timeout: 5000 }).catch(() => {});
  const txt = await page.textContent('#infoB').catch(() => '');
  check(/in reach|finest home/.test(txt), `${r_}: the home's sheet shows what it needs to grow`);
  await page.screenshot({ path: `${out}/s1_${r_}_home.png` });
  await ctx.close();
}
await b.close();
check(errs.length === 0, `no page errors${errs.length ? ':\n  ' + errs.join('\n  ') : ''}`);
process.exit(failed ? 1 : 0);
