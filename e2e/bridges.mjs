// Bridges: the Bridge card in the Roads tab, a drag across the river, the bridge it builds, and its sheet,
// for each race on a phone.   node e2e/bridges.mjs <outdir>   (URL=... for the live site)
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
for (const r of (process.env.ONLY ?? 'humans,elves,dwarves,orcs').split(',')) {
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${r}: ${e.message}`));
  await page.goto(base); await page.waitForSelector('#race');
  await page.click(`.crest[data-r=${r}]`); await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(1500);
  await page.evaluate(() => { const R = window.realmforge; R.state.gold = 2000; R.state.guide = -1; R.state.paused = true; document.querySelectorAll('#guide,.guide').forEach((e) => e.remove()); const st = document.createElement('style'); st.textContent = '#crier{display:none!important}'; document.head.appendChild(st); });
  // Nearest crossing to the town: 1 to 4 tiles of river with open land at both ends, along x or y.
  const cross = await page.evaluate(() => {
    const R = window.realmforge, m = R.state.map, n = m.size, c = n / 2, at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? null : m.tiles[y * n + x]);
    const open = (x, y) => { const w = R.whyNot('road', x, y); return w === '' || w === 'Not enough gold'; };
    let best = null;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      if (!open(x, y) || at(x + dx, y + dy)?.g !== 'water') continue;
      let k = 1; while (k <= 5 && at(x + dx * k, y + dy * k)?.g === 'water' && !at(x + dx * k, y + dy * k).pool) k++;
      if (k > 5 || k < 2 || !open(x + dx * k, y + dy * k)) continue;
      const d = Math.hypot(x - c, y - c) - (k - 1) * 8; // a wider crossing shows the bridge better
      if (!best || d < best.d) best = { d, a: { x, y }, b: { x: x + dx * k, y: y + dy * k }, span: k - 1 };
    }
    if (best) { R.world.camera.s.z = 1.3; R.world.camera.centerOn((best.a.x + best.b.x) / 2, (best.a.y + best.b.y) / 2); R.world.invalidate(); }
    return best;
  });
  check(!!cross, `${r}: found a river crossing ${cross ? `of ${cross.span} tiles` : ''}`);
  if (!cross) { await ctx.close(); continue; }
  await page.click('#buildBtn'); await page.click('[data-tab=roads]'); await page.waitForTimeout(600);
  check(await page.isVisible('[data-b=bridge]'), `${r}: Bridge card in the Roads tab`);
  await page.screenshot({ path: `${out}/${r}_1_roads_tab.png` });
  await page.click('[data-b=bridge]'); await page.waitForTimeout(500);
  check((await page.textContent('#pbName')).startsWith('Bridge'), `${r}: placebar names the bridge`);
  const pt = (t) => page.evaluate((t) => window.realmforge.world.tileToScreen(t.x, t.y), t);
  const A = await pt(cross.a), B = await pt(cross.b);
  await page.mouse.move(A.x, A.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(A.x + ((B.x - A.x) * i) / 12, A.y + ((B.y - A.y) * i) / 12);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${r}_2_dragging.png` });
  const gold0 = await page.evaluate(() => window.realmforge.state.gold);
  await page.mouse.up(); await page.waitForTimeout(1500);
  const built = await page.evaluate(() => window.realmforge.state.map.tiles.filter((t) => t.g === 'bridge').length);
  const gold1 = await page.evaluate(() => window.realmforge.state.gold);
  check(gold0 - gold1 >= cross.span * 25, `${r}: bridge built (${built} bridge tiles, ${gold0 - gold1} gold)`);
  await page.click('#pbCancel').catch(() => {}); await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${r}_3_bridge.png` });
  // Zoomed in on the new bridge.
  await page.evaluate((c) => { const R = window.realmforge; R.world.camera.s.z = 2.6; R.world.camera.centerOn((c.a.x + c.b.x) / 2 - 0.5, (c.a.y + c.b.y) / 2 - 0.5); R.world.invalidate(); }, cross);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${r}_4_close.png` });
  const mid = await pt({ x: Math.round((cross.a.x + cross.b.x) / 2), y: Math.round((cross.a.y + cross.b.y) / 2) });
  await page.mouse.click(mid.x, mid.y); await page.waitForTimeout(700);
  check(/Bridge/.test(await page.textContent('#infoB').catch(() => '')) || /Bridge/.test(await page.textContent('.sheet').catch(() => '')), `${r}: tapping it opens the Bridge sheet`);
  await page.screenshot({ path: `${out}/${r}_5_sheet.png` });
  await ctx.close();
}
check(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
await b.close();
process.exit(failed ? 1 : 0);
