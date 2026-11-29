// Screenshots of the built game on a phone and a laptop. Usage: node e2e/shots.mjs [outDir]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const p = join('dist', decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  try { res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(4173);

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const cases = [
  ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }],
  ['laptop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
];
let failed = false;
for (const [name, opts] of cases) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(process.env.URL || 'http://localhost:4173/');
  await page.waitForSelector('#loading.done', { timeout: 60000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${name}_start.png` });
  // Zoom in on the hamlet.
  await page.evaluate(() => { const w = window.realmforge.world; w.camera.zoomBy(2.2); });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${name}_zoomed.png` });
  // Zoom all the way out.
  await page.evaluate(() => { const w = window.realmforge.world; w.camera.zoomBy(0.1); });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/${name}_wide.png` });
  if (name === 'phone') { await page.click('#buildBtn'); await page.waitForTimeout(300); await page.screenshot({ path: `${out}/${name}_build.png` }); }
  console.log(`${name}: loaded in ${loadMs} ms, ${errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors'}`);
  if (errors.length) failed = true;
  await ctx.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
