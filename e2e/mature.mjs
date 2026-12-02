// Loads a grown city of each race (built by tests/mature.study.test.ts with MATURE=<dir>) and plays it at 3x,
// opening every sheet and a sample of buildings, to look for visual and UI bugs late in the game.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const src = process.argv[2], out = process.argv[3] || 'e2e/out';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const KEY = (r) => 'realmforge.save.v1' + (r === 'humans' ? '' : '.' + r);
for (const r of (process.env.ONLY || 'humans,elves,dwarves,orcs').split(',')) {
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const g = JSON.parse(readFileSync(`${src}/${r}.json`, 'utf8')); g.guide = -1; const save = JSON.stringify(g);
  await ctx.addInitScript(([k, v, r]) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem(k, v); localStorage.setItem('realmforge.race', r); sessionStorage.setItem('seeded', '1'); } } catch {} }, [KEY(r), save, r]);
  const page = await ctx.newPage();
  const shut = async () => { for (let i = 0; i < 3; i++) { const open = await page.evaluate(() => { const c = document.querySelector('#cardS'); return !!c && !c.hidden; }); if (!open) return; await page.evaluate(() => document.querySelector('#cardS button:last-of-type')?.click()); await page.waitForTimeout(300); } };
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await page.goto(base);
  await page.waitForSelector('#loading.done', { timeout: 90000 });
  await page.waitForTimeout(1500);
  const st0 = await page.evaluate(() => { const s = window.realmforge.state; return { month: s.month, people: s.people, gold: s.gold, race: s.race }; });
  console.log(r, 'loaded', JSON.stringify(st0));
  await page.screenshot({ path: `${out}/${r}_0_overview.png` });
  // Play at 3x for about a year.
  await shut(); await page.click('#speedBtn'); await shut(); await page.click('#speedBtn');
  const crier = new Set();
  for (let k = 0; k < 16; k++) { await page.waitForTimeout(5000); await shut(); const t = await page.evaluate(() => document.querySelector('#crier, .crier')?.textContent ?? ''); if (t) crier.add(t.trim().slice(0, 140)); }
  const st1 = await page.evaluate(() => { const s = window.realmforge.state; return { month: s.month, people: s.people, gold: s.gold, mood: s.mood }; });
  console.log(r, 'after play', JSON.stringify(st1));
  for (const c of crier) console.log('   crier:', c);
  await shut(); await page.click('#speedBtn'); // pause (3x -> paused)
  await page.screenshot({ path: `${out}/${r}_1_played.png` });
  for (const k of ['gold', 'food', 'people', 'mood']) {
    await shut(); await page.click(`[data-stat=${k}]`); await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${r}_2_${k}.png` });
    const txt = await page.evaluate(() => document.querySelector('#info')?.innerText ?? '');
    if (/NaN|undefined|Infinity|null/.test(txt)) console.log('   BAD TEXT in', k, txt.match(/.{0,40}(NaN|undefined|Infinity|null).{0,40}/)[0]);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  }
  await shut(); await page.click('#councilBtn'); await page.waitForTimeout(800); await page.screenshot({ path: `${out}/${r}_3_council.png` });
  const ctxt = await page.evaluate(() => document.querySelector('#info')?.innerText ?? '');
  if (/NaN|undefined|Infinity/.test(ctxt)) console.log('   BAD TEXT in council');
  await page.keyboard.press('Escape');
  // Tap one of each building type.
  const types = await page.evaluate(() => { const s = window.realmforge.state, seen = {}; for (const b of s.map.buildings) if (!seen[b.type] && !b.ruin) seen[b.type] = [b.x, b.y]; return seen; });
  let n = 0;
  for (const [t, [x, y]] of Object.entries(types)) {
    await page.evaluate(([x, y]) => window.realmforge.world.camera.centerOn(x, y), [x, y]); await page.waitForTimeout(250);
    const p = await page.evaluate(([x, y]) => { const q = window.realmforge.world.tileToScreen(x, y); const box = document.querySelector('#map').getBoundingClientRect(); return { x: box.left + q.x, y: box.top + q.y }; }, [x, y]);
    await shut(); await page.mouse.click(p.x, p.y); await page.waitForTimeout(450);
    const txt = await page.evaluate(() => document.querySelector('#info:not([hidden])')?.innerText ?? '');
    if (!txt) console.log('   no sheet for', t);
    else if (/NaN|undefined|Infinity|\bnull\b/.test(txt)) console.log('   BAD TEXT in', t, txt.match(/.{0,40}(NaN|undefined|Infinity|null).{0,40}/)[0]);
    if (n++ < 40 && ['cottage', 'market', 'farm', 'post', 'barracks', 'orchard', 'bakery', 'quarry', 'school', 'inn', 'mhall', 'watch'].includes(t)) await page.screenshot({ path: `${out}/${r}_4_${t}.png` });
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  console.log(r, 'tapped', Object.keys(types).length, 'types; errors:', errs.length, errs.slice(0, 5).join(' | '));
  await ctx.close();
}
await b.close();
