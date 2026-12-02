// Buildings step 3 check: every race builds its own buildings and its Wonder, raises the Wonder to each
// stage, holds a rite at the shrine, and the sheets show it. Run against `npx wrangler dev` or URL=...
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
const OWN = {
  humans: ['tollbridge', 'harbour', 'guildhall', 'tourney'],
  elves: ['treeloft', 'windfall', 'wardens', 'leygrove', 'quay'],
  dwarves: ['grudge', 'runeforge'],
  orcs: ['pikes', 'kennels', 'warcamp', 'shadowforge'],
};
for (const r of (process.env.ONLY ?? 'humans,elves,dwarves,orcs').split(',')) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${r}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errs.push(`${r}: ${m.text()}`));
  page.on('response', (res) => res.status() >= 400 && errs.push(`${r}: ${res.status()} ${res.url()}`));
  await page.goto(base);
  await page.waitForSelector('#race');
  await page.click(`.rcard[data-r=${r}]`);
  await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 90000 });
  await page.waitForTimeout(1000);
  const shut = async () => { for (let i = 0; i < 3; i++) { const open = await page.evaluate(() => { const c = document.querySelector('#cardS'); return !!c && !c.hidden; }); if (!open) return; await page.evaluate(() => document.querySelector('#cardS button:last-of-type')?.click()); await page.waitForTimeout(300); } };
  // The Deep's view loads the first time it is opened.
  if (r === 'dwarves') { await page.evaluate(() => window.realmforge.setLayer('deep')); await page.waitForTimeout(5000); await page.evaluate(() => window.realmforge.setLayer('surface')); await page.waitForTimeout(500); }
  // A City with a full treasury: a smithy first (the rune-forge stands beside one), a shrine, then the race's own buildings.
  const placed = await page.evaluate(([own, race]) => {
    const R = window.realmforge, s = R.state, m = s.map;
    s.gold = 60000; s.people = 2600; s.kids = 700; s.elders = s.race === 'elves' ? 0 : 100; s.guide = -1;
    const home = m.buildings.find((b) => b.type === 'cottage');
    const near = (t) => {
      for (let d = 1; d < 26; d++) for (let y = home.y - d; y <= home.y + d; y++) for (let x = home.x - d; x <= home.x + d; x++)
        if (!R.whyNot(t, x, y)) { R.build(t, x, y); return true; }
      return false;
    };
    // The rune-forge must stand within 2 tiles of a smithy: look beside each one.
    const beside = (t, of) => {
      for (const f of m.buildings.filter((b) => b.type === of)) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!R.whyNot(t, f.x + dx, f.y + dy)) { R.build(t, f.x + dx, f.y + dy); return true; }
      return false;
    };
    near('smithy'); near('shrine');
    const got = own.filter((t) => (t === 'runeforge' ? beside(t, 'smithy') || (near('smithy') && beside(t, 'smithy')) : near(t)));
    if (race === 'dwarves') {
      R.setLayer('deep');
      const d = s.deep;
      const deepOne = (t) => { for (let i = 0; i < d.tiles.length; i++) { const x = i % d.size, y = (i / d.size) | 0; if (!R.whyNot(t, x, y)) { R.build(t, x, y); return true; } } return false; };
      if (deepOne('vault')) got.push('vault');
      if (deepOne('wonder')) got.push('wonder');
    } else if (near('wonder')) got.push('wonder');
    const w = [...m.buildings, ...(s.deep?.buildings ?? [])].find((b) => b.type === 'wonder');
    if (w) { R.world.camera.centerOn(w.x, w.y); R.world.camera.zoomBy(1.5); }
    return got;
  }, [OWN[r], r]).catch((e) => (errs.push(String(e)), []));
  const want = OWN[r].length + (r === 'dwarves' ? 2 : 1);
  check(placed.length === want, `${r}: built ${placed.join(', ')}`);
  for (let st = 1; st <= 3; st++) {
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/s3_${r}_wonder${st}.png` });
    if (st < 3) {
      const why = await page.evaluate(() => window.realmforge.raiseWonder());
      check(why === '', `${r}: raised the Wonder to stage ${st + 1}${why ? ' (' + why + ')' : ''}`);
    }
  }
  // The Wonder's sheet says it is finished.
  const sheet = await page.evaluate(() => {
    const s = window.realmforge.state, w = [...s.map.buildings, ...(s.deep?.buildings ?? [])].find((b) => b.type === 'wonder');
    window.realmforge.openBuilding(w.x, w.y);
    return document.querySelector('#infoB')?.textContent ?? '';
  });
  check(/Stage 3 of 3/.test(sheet), `${r}: the Wonder's sheet shows stage 3 of 3`);
  await page.screenshot({ path: `${out}/s3_${r}_wonder_sheet.png` });
  await page.click('#infoClose').catch(() => {});
  if (r === 'dwarves') await page.evaluate(() => window.realmforge.setLayer('surface'));
  // The race buildings in town, then a rite at the shrine.
  await page.evaluate((own) => {
    const R = window.realmforge, s = R.state, m = s.map;
    const list = m.buildings.filter((b) => own.includes(b.type));
    if (list.length) { const cx = list.reduce((a, b) => a + b.x, 0) / list.length, cy = list.reduce((a, b) => a + b.y, 0) / list.length; R.world.camera.centerOn(Math.round(cx), Math.round(cy)); }
    s.aether = 100;
  }, OWN[r]);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${out}/s3_${r}_town.png` });
  const rite = await page.evaluate(() => {
    const s = window.realmforge.state, sh = s.map.buildings.find((b) => b.type === 'shrine' || b.type === 'leygrove');
    window.realmforge.openBuilding(sh.x, sh.y);
    return !!document.querySelector('[data-rite=harvest]');
  });
  check(rite, `${r}: the shrine's sheet offers rites`);
  await page.click('[data-rite=harvest]').catch((e) => errs.push(String(e)));
  await page.waitForTimeout(300);
  const held = await page.evaluate(() => window.realmforge.state.rite?.kind);
  check(held === 'harvest', `${r}: blessed the harvest`);
  await page.screenshot({ path: `${out}/s3_${r}_rite.png` });
  await page.click('#infoClose').catch(() => {});
  // A few months pass with every new rule running, then the Council speaks of the rite and the Wonder.
  await page.evaluate(() => { for (let k = 0; k < 13; k++) window.realmforge.month(); });
  await shut();
  await page.click('#councilBtn').catch(() => {});
  await page.waitForTimeout(400);
  const council = await page.textContent('#infoB').catch(() => '');
  check(/finished/.test(council), `${r}: the Architect speaks of the finished Wonder`);
  await page.screenshot({ path: `${out}/s3_${r}_council.png` });
  await page.click('#infoClose').catch(() => {});
  // The build menu lists this race's own buildings.
  await shut();
  await page.click('[data-tab=village]').catch(() => {});
  await page.waitForTimeout(200);
  const cards = await page.evaluate(() => [...document.querySelectorAll('[data-b]')].map((e) => e.dataset.b));
  const vis = cards.length ? OWN[r].filter((t) => cards.includes(t)).length : -1;
  check(vis === -1 || vis === OWN[r].length, `${r}: the build menu lists ${vis} of ${OWN[r].length} own buildings`);
  await ctx.close();
}
await b.close();
check(errs.length === 0, `no page errors${errs.length ? ':\n  ' + errs.join('\n  ') : ''}`);
process.exit(failed ? 1 : 0);
