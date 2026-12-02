// Buildings step 2 check: every race builds its food, craft, trade and defense buildings, raises a wall
// with a gate across a road, and the food and gold sheets count what they bring.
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
const NEW = ['hunt', 'fishery', 'orchard', 'bakery', 'timber', 'quarry', 'post', 'barracks'];
const SKIP = { elves: ['timber'], orcs: ['hunt', 'barracks'] };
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
    s.gold = 20000; s.people = 2000; s.kids = 600; s.elders = s.race === 'elves' ? 0 : 60;
    const home = m.buildings.find((b) => b.type === 'cottage');
    const got = [];
    for (const t of NEW) {
      let done = false;
      for (let d = 1; d < 22 && !done; d++) for (let y = home.y - d; y <= home.y + d && !done; y++) for (let x = home.x - d; x <= home.x + d && !done; x++)
        if (!R.whyNot(t, x, y)) { R.build(t, x, y); done = true; got.push(t); }
    }
    // Show the grown homes: a level-2 and a level-3 home side by side.
    const homes = m.buildings.filter((b) => b.type === 'cottage');
    if (homes[1]) homes[1].lvl = 2;
    if (homes[2]) homes[2].lvl = 3;
    R.world.setTown(s.people, 0);
    R.world.camera.centerOn(home.x, home.y); R.world.camera.zoomBy(1.6);
    return got;
  }, NEW.filter((t) => !(SKIP[r] ?? []).includes(t))).catch((e) => (errs.push(String(e)), []));
  const r_ = r;
  check(placed.length === NEW.length - (SKIP[r] ?? []).length, `${r_}: built ${placed.join(', ')}`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/s2_${r_}_town.png` });
  // A month passes: the sim runs with the new rules.
  await page.evaluate(() => window.realmforge.month());
  const rep = await page.evaluate(() => window.realmforge.state.report);
  check(!!rep && Array.isArray(rep.levels), `${r_}: the month's report counts home levels ${JSON.stringify(rep?.levels)} and wages ${rep?.gold?.wages}`);
  // A wall across the main road, with a gate where it crosses.
  const w = await page.evaluate(() => {
    const R = window.realmforge, s = R.state, m = s.map, n = m.size;
    const keep = m.buildings.find((b) => b.type === 'keep');
    for (let y = keep.y + 6; y < n - 2; y++) {
      const row = Array.from({ length: 13 }, (_, k) => ({ x: keep.x - 6 + k, y }));
      if (row.some((p) => m.tiles[p.y * n + p.x]?.g === 'road')) {
        const k = R.wall(row);
        R.world.camera.centerOn(keep.x, y);
        return { k, gates: m.buildings.filter((b) => b.type === 'gate').length };
      }
    }
    return { k: 0, gates: 0 };
  });
  check(w.k > 5 && w.gates >= 1, `${r_}: raised ${w.k} tiles of wall with ${w.gates} gate${w.gates === 1 ? '' : 's'}`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/s2_${r_}_wall.png` });
  await page.click('[data-stat=food]').catch(() => {});
  await page.waitForTimeout(400);
  const food = await page.textContent('#infoB').catch(() => '');
  check(/Catch from the|Game from the/.test(food), `${r_}: the food sheet counts the wild food`);
  await page.screenshot({ path: `${out}/s2_${r_}_food.png` });
  await page.click('#infoClose').catch(() => {});
  await ctx.close();
}
await b.close();
check(errs.length === 0, `no page errors${errs.length ? ':\n  ' + errs.join('\n  ') : ''}`);
process.exit(failed ? 1 : 0);
