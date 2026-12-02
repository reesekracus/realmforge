// Plays the first five minutes on a phone and a laptop: build a cottage, a farm, lay a road, undo, open breakdowns.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const p = join('dist', decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { const body = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(body); }
  catch { console.log('missing', p); res.writeHead(404); res.end(); }
}).listen(4174);

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed = true; };

/** Screen point of the nearest buildable tile for `type`, searching out from the crossroads. */
const spotFor = (page, type) => page.evaluate((type) => {
  const r = window.realmforge, w = r.world, n = r.state.map.size, c = Math.floor(n / 2) - 1;
  const box = document.querySelector('#map').getBoundingClientRect();
  for (let d = 1; d < 12; d++) for (let y = c - d; y <= c + d; y++) for (let x = c - d; x <= c + d; x++) {
    if (r.whyNot(type, x, y)) continue;
    const p = w.tileToScreen(x, y);
    const el = document.elementFromPoint(box.left + p.x, box.top + p.y);
    if (el && el.id === 'map') return { x: box.left + p.x, y: box.top + p.y, tx: x, ty: y };
  }
  return null;
}, type);
const st = (page) => page.evaluate(() => { const s = window.realmforge.state; return { gold: s.gold, n: s.map.buildings.length, guide: s.guide, roads: s.map.tiles.filter((t) => t.g === 'road').length }; });

for (const [name, opts] of [
  ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }],
  ['laptop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  // These checks play on this device only; e2e/saves.mjs covers the login and cloud saves.
  await ctx.addInitScript(() => { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', 'true'); localStorage.setItem('realmforge.start', 'hamlet'); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.URL || 'http://localhost:4174/');
  // A first launch asks which people to found; these checks play the humans.
  await page.waitForSelector('#race', { timeout: 20000 });
  await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 60000 });
  await page.waitForTimeout(400);
  const touch = name === 'phone';
  await page.keyboard.press('Space'); // pause time so gold only moves when we act
  const tap = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));

  // 1. The crier leads to the cottage.
  await page.click('#crier');
  await page.waitForTimeout(200);
  let a = await st(page);
  let p = await spotFor(page, 'cottage');
  check(!!p, `${name}: found a cottage spot`);
  if (touch) { await tap(p.x, p.y); await page.waitForTimeout(300); await page.screenshot({ path: `${out}/${name}_ghost.png` }); await page.click('#pbOk'); }
  else { await page.mouse.move(p.x, p.y); await page.waitForTimeout(300); await page.screenshot({ path: `${out}/${name}_ghost.png` }); await page.mouse.click(p.x, p.y); }
  await page.waitForTimeout(300);
  let b = await st(page);
  check(b.n === a.n + 1 && b.gold < a.gold && b.guide === 1, `${name}: cottage built (${a.gold} → ${b.gold} gold), guide moved on`);

  // 2. Farm, via the crier again.
  await page.click('#crier'); await page.waitForTimeout(200);
  p = await spotFor(page, 'farm');
  if (touch) { await tap(p.x, p.y); await page.waitForTimeout(200); await tap(p.x, p.y); } else await tap(p.x, p.y);
  await page.waitForTimeout(300);
  const c = await st(page);
  check(c.n === b.n + 1 && c.guide === 2, `${name}: farmstead built`);

  // 3. Road by dragging.
  await page.click('#crier'); await page.waitForTimeout(200);
  const r0 = await page.evaluate(() => { const w = window.realmforge.world, n = window.realmforge.state.map.size, c = Math.floor(n / 2) - 1; const box = document.querySelector('#map').getBoundingClientRect(); const a = w.tileToScreen(c + 3, c + 4), b = w.tileToScreen(c + 3, c + 8); return { ax: box.left + a.x, ay: box.top + a.y, bx: box.left + b.x, by: box.top + b.y }; });
  if (touch) {
    const cdp = await ctx.newCDPSession(page);
    const pt = (x, y) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(r0.ax, r0.ay) });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(r0.ax + ((r0.bx - r0.ax) * i) / 8, r0.ay + ((r0.by - r0.ay) * i) / 8) }); await page.waitForTimeout(30); }
    await page.screenshot({ path: `${out}/${name}_road.png` });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(r0.ax, r0.ay); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(r0.ax + ((r0.bx - r0.ax) * i) / 8, r0.ay + ((r0.by - r0.ay) * i) / 8); await page.waitForTimeout(30); }
    await page.screenshot({ path: `${out}/${name}_road.png` });
    await page.mouse.up();
  }
  await page.waitForTimeout(400);
  const d = await st(page);
  check(d.roads > c.roads && d.guide === 3, `${name}: road laid by dragging (${d.roads - c.roads} tiles)`);

  // 4. Undo takes the road back exactly.
  await page.click('#undoBtn'); await page.waitForTimeout(300);
  const e = await st(page);
  check(e.roads === c.roads && e.gold === c.gold, `${name}: undo restored ${d.roads - c.roads} roads and their ${e.gold - d.gold} gold`);

  // 5. A few months pass; breakdowns open.
  await page.evaluate(() => { for (let i = 0; i < 4; i++) window.realmforge.month(); });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${name}_built.png` });
  await page.click('[data-stat=gold]'); await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${name}_gold.png` });
  await page.click('[data-stat=mood]'); await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${name}_mood.png` });
  await page.click('#infoClose');
  // Tap a building for its card.
  const hall = await page.evaluate(() => { const r = window.realmforge, k = r.state.map.buildings.find((b) => b.type === 'cottage'); const box = document.querySelector('#map').getBoundingClientRect(); const p = r.world.tileToScreen(k.x, k.y); return { x: box.left + p.x, y: box.top + p.y }; });
  await tap(hall.x, hall.y); await page.waitForTimeout(300);
  check(await page.isVisible('#demoBtn'), `${name}: tapping a building opens its card`);
  await page.screenshot({ path: `${out}/${name}_building.png` });
  const title = await page.textContent('#infoT');
  check(title.includes('family'), `${name}: a cottage card tells its family's story (${title})`);
  await page.click('#infoClose');
  // The Council and an overlay.
  await page.click('#councilBtn'); await page.waitForTimeout(250);
  check((await page.$$('#infoB .adv')).length === 5, `${name}: the Council has five advisers`);
  await page.screenshot({ path: `${out}/${name}_council.png` });
  await page.click('#infoClose');
  await page.click('#ovlBtn'); await page.click('[data-ovl=trade]'); await page.waitForTimeout(300);
  check(await page.isVisible('#legend'), `${name}: the trade overlay shows its legend`);
  await page.screenshot({ path: `${out}/${name}_overlay.png` });
  if (!(await page.isVisible('#ovl'))) await page.click('#ovlBtn');
  await page.click('[data-ovl=trade]');
  // A threat: warned with a danger card, strikes the next month, then a report.
  await page.evaluate(() => window.realmforge.threaten('bandits', 8));
  await page.waitForTimeout(300);
  check(await page.isVisible('#cardS'), `${name}: a new danger shows its card`);
  await page.screenshot({ path: `${out}/${name}_danger.png` });
  await page.click('#cardOk');
  check(!(await page.isVisible('#cardS')) && (await page.$$('#marks .marker')).length > 0, `${name}: the omen is marked on the map`);
  await page.evaluate(() => { const r = window.realmforge; r.month(); r.setProgress(0.55); });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}_raid.png` });
  await page.evaluate(() => window.realmforge.month());
  await page.waitForTimeout(400);
  check((await page.textContent('#infoT')).includes('over'), `${name}: a report follows the raid (${await page.textContent('#infoB .verdict')})`);
  await page.screenshot({ path: `${out}/${name}_report.png` });
  await page.click('#infoClose');
  // Peaceful calls off raids on their way.
  await page.evaluate(() => window.realmforge.threaten('wolves', 4));
  if (await page.isVisible('#cardS')) await page.click('#cardOk');
  await page.click('#setBtn'); await page.click('[data-pref=level][data-v=peaceful]');
  check(await page.evaluate(() => !window.realmforge.state.threats.list.some((t) => t.stage === 'omen' && t.kind === 'wolves')), `${name}: Peaceful calls off raids on their way`);
  await page.click('[data-pref=level][data-v=standard]'); await page.click('#infoClose');
  // Townsfolk walk the roads.
  await page.keyboard.press('Space'); await page.waitForTimeout(3000);
  const walking = await page.evaluate(() => window.realmforge.world.walkers.out);
  await page.keyboard.press('Space');
  check(walking > 0, `${name}: townsfolk are out walking (${walking})`);
  // Saved and restored on reload.
  const before = await st(page);
  await page.reload(); await page.waitForSelector('#loading.done', { timeout: 60000 });
  const after = await st(page);
  check(after.n === before.n && after.gold === before.gold, `${name}: reload restores the saved realm`);
  check(!errors.length, `${name}: no console errors ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
