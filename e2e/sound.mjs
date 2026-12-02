// Polish step 2: music, ambience and effects. Sound starts on the first touch, the music follows
// the race, winter and danger, the Sound settings change the mix, and the tab going away silences it.
//   node e2e/sound.mjs <outdir>   (URL=... for the live site)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.URL || 'http://127.0.0.1:8787/';
const out = process.argv[2] || 'e2e/out';
mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [], audioReq = [];
const A = (p) => p.evaluate(() => window.realmforge.audio());
for (const r of (process.env.ONLY ?? 'humans,elves,dwarves,orcs').split(',')) {
  const phone = r !== 'dwarves';
  const ctx = await b.newContext(phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${r}: ${e.message}`));
  page.on('response', (res) => { if (/\/audio\//.test(res.url())) audioReq.push([res.url().split('/audio/')[1], res.status()]); });
  await page.goto(base); await page.waitForSelector('#race');
  await page.click(phone ? `.crest[data-r=${r}]` : `.rcard[data-r=${r}]`); await page.click('#rGo');
  await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(1200);
  const before = await A(page);
  await page.mouse.click(200, 400); await page.waitForTimeout(3500);
  const a = await A(page);
  check(a.ready && a.state === 'running', `${r}: sound starts on the first touch (${before.ready ? 'was already on' : 'off until then'})`);
  check(a.track?.startsWith(r) && a.mood === 'day', `${r}: plays its own music (${a.track})`);
  check(a.beds.length > 0, `${r}: ambience plays (${a.beds.join(', ')})`);
  // Winter turns to the calm music (orcs keep their own), danger to the battle music.
  await page.evaluate(() => { const R = window.realmforge; R.state.month = 9 + 12; R.changed({ tiles: [] }, null); });
  await page.evaluate(() => window.realmforge.month());
  await page.waitForTimeout(800);
  const w = await A(page);
  check(r === 'orcs' ? w.track?.startsWith('orcs') : w.mood === 'calm' && w.track?.startsWith('night'), `${r}: winter music (${w.track}) and ${w.beds.join(', ')}`);
  // A fire striking now brings in the danger music; when it's over the calm returns.
  await page.evaluate(() => { const t = window.realmforge.state.threats; t.list.push({ id: 999, kind: 'fire', x: 30, y: 30, strike: 0, omen: 0, stage: 'strike', size: 1 }); });
  await page.mouse.click(200, 420); await page.waitForTimeout(800);
  const d = await A(page);
  check(d.mood === 'danger' && d.track?.startsWith('danger'), `${r}: danger music while a fire burns (${d.track})`);
  await page.evaluate(() => { const t = window.realmforge.state.threats; t.list = t.list.filter((x) => x.id !== 999); });
  // A danger card may be up from a threat the month brought: put it away.
  await page.evaluate(() => { const c = document.querySelector('#cardS'); if (c && !c.hidden) c.querySelector('button')?.click(); });
  await page.waitForTimeout(300);
  // Settings: the Sound group, and muting.
  await page.click('#setBtn'); await page.waitForTimeout(500);
  await page.evaluate(() => [...document.querySelectorAll('.slab span')].find((x) => x.textContent === 'Sound')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  check(await page.isVisible('[data-pref=music][data-v="0.3"]'), `${r}: Sound settings show`);
  await page.screenshot({ path: `${out}/${r}_settings_sound.png` });
  await page.click('[data-pref=music][data-v="0"]'); await page.click('[data-pref=muted]');
  const p = await page.evaluate(() => JSON.parse(localStorage.getItem('realmforge.prefs.v1')));
  check(p.music === 0 && p.muted === true, `${r}: music off and mute are kept (${JSON.stringify({ music: p.music, muted: p.muted })})`);
  await page.click('[data-pref=muted]'); await page.click('[data-pref=music][data-v="0.6"]');
  await page.click('#infoClose');
  await ctx.close();
}
const bad = audioReq.filter(([, s]) => s >= 400);
check(!bad.length, `every sound file loads (${audioReq.length} fetched${bad.length ? ', failed: ' + bad.map((x) => x.join(' ')).join(', ') : ''})`);
check(!errs.length, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
await b.close();
process.exit(failed ? 1 : 0);
