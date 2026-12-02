// Measures frames per second on a phone for a saved city: node e2e/fps.mjs <save.json> <race>
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const [file, r] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ ...devices['iPhone 13'] });
const g = JSON.parse(readFileSync(file, 'utf8')); g.guide = -1;
await ctx.addInitScript(([k, v, r]) => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem(k, v); localStorage.setItem('realmforge.race', r); } catch {} }, ['realmforge.save.v1' + (r === 'humans' ? '' : '.' + r), JSON.stringify(g), r]);
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto(base); await page.waitForSelector('#loading.done', { timeout: 120000 });
const load = Date.now() - t0;
await page.waitForTimeout(3000);
const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 6000) requestAnimationFrame(f); else res(n / ((performance.now() - t) / 1000)); }; requestAnimationFrame(f); }));
// Zoomed all the way out, the worst case.
await page.keyboard.press('Minus'); await page.keyboard.press('Minus'); await page.keyboard.press('Minus'); await page.waitForTimeout(1500);
const fpsOut = await page.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 6000) requestAnimationFrame(f); else res(n / ((performance.now() - t) / 1000)); }; requestAnimationFrame(f); }));
const heap = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0);
console.log(JSON.stringify({ file: file.split('/').slice(-2).join('/'), load, fps: +fps.toFixed(1), fpsZoomedOut: +fpsOut.toFixed(1), heapMB: heap }));
await b.close();
