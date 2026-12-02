// A long session on a mid-range phone: a grown city plays at 3× for MINUTES (default 30) with the
// CPU slowed 4× (Chrome's mid-range phone setting), while the player pans, zooms and opens sheets.
// Reports frame rate, long tasks, the main-thread cost of each month, script time (a stand-in for
// heat and battery) and memory growth.  node e2e/session.mjs <save.json> <race> <out.json>
// The container draws WebGL in software, so frame rates here are a floor, not what a phone's GPU gives.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const [file, race, outFile] = process.argv.slice(2);
const MIN = Number(process.env.MINUTES || 30);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ ...devices['Pixel 5'] });
const g = JSON.parse(readFileSync(file, 'utf8')); g.guide = -1; g.speed = 3; g.paused = false;
await ctx.addInitScript(([k, v, r]) => {
  try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); if (!localStorage.getItem('rf.seeded')) { localStorage.setItem(k, v); localStorage.setItem('rf.seeded', '1'); } localStorage.setItem('realmforge.race', r); } catch { /* blocked */ }
  // Long tasks and the cost of each month, gathered inside the page.
  window.__perf = { long: [] };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
}, ['realmforge.save.v1' + (race === 'humans' ? '' : '.' + race), JSON.stringify(g), race]);
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
const cdp = await ctx.newCDPSession(page);
await page.goto(base);
await page.waitForSelector('#loading.done', { timeout: 180000 });
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const fpsFor = (ms) => page.evaluate((ms) => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < ms) requestAnimationFrame(f); else res(n / ((performance.now() - t) / 1000)); }; requestAnimationFrame(f); }), ms);
const samples = [];
const m0 = await metrics(), month0 = await page.evaluate(() => window.realmforge.state.month), t0 = Date.now();
let k = 0;
while (Date.now() - t0 < MIN * 60000) {
  // A minute of play: pan, zoom, open a sheet, watch.
  const vp = page.viewportSize();
  await page.mouse.move(vp.width / 2, vp.height / 2);
  await page.evaluate((k) => { const c = window.realmforge.world.camera; c.s.x += (k % 2 ? 140 : -140); c.s.y += (k % 3 ? 60 : -60); window.realmforge.world.invalidate(); }, k);
  if (k % 3 === 0) { await page.click('[data-stat=gold]').catch(() => {}); await page.waitForTimeout(1500); await page.click('#infoClose').catch(() => {}); }
  if (k % 4 === 1) await page.evaluate((z) => window.realmforge.world.camera.zoomBy(z), k % 8 === 1 ? 0.7 : 1.4);
  const fps = await fpsFor(5000);
  const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0));
  const people = await page.evaluate(() => window.realmforge.state.people);
  samples.push({ min: +((Date.now() - t0) / 60000).toFixed(1), fps: +fps.toFixed(1), heap, people });
  console.log(JSON.stringify(samples.at(-1)));
  k++;
  await page.waitForTimeout(Math.max(0, 55000 - 6500));
}
const m1 = await metrics(), month1 = await page.evaluate(() => window.realmforge.state.month);
const wall = (Date.now() - t0) / 1000;
const perf = await page.evaluate(() => window.__perf);
const long = perf.long;
// Cost of one month on the main thread at 4× slowdown: step the city once on a copy, timed in the page.
const monthCost = await page.evaluate(() => {
  const R = window.realmforge, s = R.state, keep = JSON.stringify(s), ts = [];
  for (let i = 0; i < 3; i++) { const t = performance.now(); R.month(); ts.push(performance.now() - t); Object.assign(s, JSON.parse(keep)); }
  return ts.map((x) => Math.round(x));
});
const res = {
  minutes: +(wall / 60).toFixed(1), months: month1 - month0, fpsAvg: +(samples.reduce((a, x) => a + x.fps, 0) / samples.length).toFixed(1), fpsMin: Math.min(...samples.map((x) => x.fps)),
  longTasks: long.length, longTasksOver100ms: long.filter((d) => d > 100).length, longestTaskMs: Math.max(0, ...long),
  monthMainThreadMs: monthCost, scriptShare: +(((m1.ScriptDuration - m0.ScriptDuration) / wall) * 100).toFixed(1), taskShare: +(((m1.TaskDuration - m0.TaskDuration) / wall) * 100).toFixed(1),
  heapStartMB: samples[0]?.heap, heapEndMB: samples.at(-1)?.heap, errors: errs, samples,
};
writeFileSync(outFile, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, samples: undefined }));
await b.close();
