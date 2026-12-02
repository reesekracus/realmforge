// Hall of Realms check: found two realms, go back to the Hall from Settings, see both cards,
// rename one, delete one (with Undo, then for real), play from the Hall, and look at it on a phone.
// Run against `npx wrangler dev` or URL=...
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
const watch = (page, who) => {
  page.on('pageerror', (e) => errs.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errs.push(`${who}: ${m.text()}`));
  page.on('response', (res) => res.status() >= 400 && errs.push(`${who}: ${res.status()} ${res.url()}`));
};
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.localOnly', '1'); localStorage.setItem('realmforge.start', 'hamlet'); } catch { /* blocked */ } });
const page = await ctx.newPage();
watch(page, 'laptop');
const ready = async () => { await page.waitForSelector('#loading.done', { timeout: 120000 }); await page.waitForTimeout(1500); };
const toHall = async () => {
  // A threat card may be up after the months played: close it first.
  for (let i = 0; i < 4 && await page.isVisible('#cardS'); i++) { await page.click('#cardOk'); await page.waitForTimeout(300); }
  await page.click('#setBtn');
  await page.click('#hallBtn');
  await page.waitForSelector('#hall .hcard', { timeout: 30000 });
  await page.waitForTimeout(600);
};

// 1. First launch: no realms yet, so the race choice comes first, as before.
await page.goto(base);
await page.waitForSelector('#race');
check(!(await page.$('#hall')), 'a first launch goes straight to choosing a people');
await page.click('.rcard[data-r=humans]'); await page.click('#rGo');
await ready();
await page.evaluate(() => { const R = window.realmforge; R.state.guide = -1; for (let k = 0; k < 14; k++) R.month(); });
await page.waitForTimeout(800);

// 2. Settings → Hall of Realms shows the realm with a painting of the town.
await toHall();
const one = await page.$$eval('#hall .hcard', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
check(one.length === 1 && /Riverhold/.test(one[0]) && /Humans/.test(one[0]), `the Hall shows Riverhold (${one.length} card)`);
const thumb = await page.$eval('#hall .hcard .th', (e) => e.style.backgroundImage);
check(/data:image/.test(thumb), 'its card shows a painting of the town');
check(/Continue/.test(await page.textContent('#hCont')), 'a Continue card for the realm played last');
check(await page.isVisible('#hall .hlogo .shield') && await page.isVisible('#hall .hlogo svg'), 'the stone shield and wordmark top the Hall');

// 2b. Settings right on the Hall: sound, display, credits.
await page.click('#hSet');
await page.waitForSelector('#hSetS .hpanel');
await page.screenshot({ path: `${out}/hall_settings.png` });
await page.click('#hSetS [data-pref=text][data-v="1.15"]');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('realmforge.prefs.v1')).text === 1.15), 'Hall settings change the text size');
await page.click('#hSetS [data-pref=text][data-v="1"]');
await page.click('#hsCred');
check(/FLUX/.test(await page.textContent('#hSetS')), 'Credits open from the Hall settings');
await page.click('#hsClose');
check(!(await page.$('#hSetS')), 'the settings panel closes');
const hallTrack = await page.evaluate(() => window.realmforgeAudio().track);
check(/night/.test(hallTrack ?? ''), `the Hall plays quiet music after a tap (${hallTrack})`);

// 3. Found a second realm from the Hall; back from the race choice returns to the Hall.
await page.click('#hFound');
await page.waitForSelector('#race');
await page.click('#raceBack');
await page.waitForSelector('#hall .hcard');
check(true, 'back from choosing a people returns to the Hall');
await page.click('#hFound');
await page.waitForSelector('#race');
await page.waitForTimeout(300);
const t1 = await page.evaluate(() => window.realmforgeAudio().track);
await page.click('.rcard[data-r=orcs]'); await page.waitForTimeout(300);
const t2 = await page.evaluate(() => window.realmforgeAudio().track);
check(/^humans_/.test(t1 ?? '') && /^orcs_/.test(t2 ?? ''), `each people's page plays its own music (${t1}, then ${t2})`);
await page.click('.rcard[data-r=elves]'); await page.click('#rGo');
await ready();
await page.evaluate(() => { const R = window.realmforge; R.state.guide = -1; for (let k = 0; k < 4; k++) R.month(); });
await toHall();
const two = await page.$$eval('#hall .hcard h3', (els) => els.map((e) => e.textContent));
check(two.length === 2 && two[0] === 'Silverglade' && two[1] === 'Riverhold', `two realms, newest first: ${two.join(', ')}`);
check(/Silverglade/.test(await page.textContent('#hCont')), 'Continue offers Silverglade');
await page.screenshot({ path: `${out}/hall_laptop.png` });

// 4. Rename Riverhold.
await page.click('.hcard[data-id="live:humans"] [data-ren]');
await page.fill('.hcard[data-id="live:humans"] .nm input', 'Highmoor');
await page.keyboard.press('Enter');
const renamed = await page.evaluate(() => JSON.parse(localStorage.getItem('realmforge.save.v1')).city);
check(renamed === 'Highmoor', `renamed to ${renamed}`);

// 5. Delete Silverglade: Keep it, then Delete with Undo, then for real.
await page.click('.hcard[data-id="live:elves"] [data-del]');
await page.waitForSelector('#hVeil');
await page.screenshot({ path: `${out}/hall_delete.png` });
await page.click('#hKeep');
check(!(await page.$('#hVeil')) && (await page.$$('#hall .hcard')).length === 2, 'Keep it leaves the realm alone');
await page.click('.hcard[data-id="live:elves"] [data-del]');
await page.click('#hKill');
await page.waitForSelector('#hUndo');
check((await page.$$('#hall .hcard')).length === 1, 'the card goes at once');
await page.screenshot({ path: `${out}/hall_undo.png` });
await page.click('#hUndo');
check((await page.$$('#hall .hcard')).length === 2 && !!(await page.evaluate(() => localStorage.getItem('realmforge.save.v1.elves'))), 'Undo brings it back untouched');
await page.click('.hcard[data-id="live:elves"] [data-del]');
await page.click('#hKill');
await page.waitForTimeout(10800);
const gone = await page.evaluate(() => ({ save: localStorage.getItem('realmforge.save.v1.elves'), slot: JSON.parse(localStorage.getItem('realmforge.sync.v1.elves') || '{}').slot }));
check(!gone.save && gone.slot && !gone.slot.startsWith('auto'), 'after 10 seconds it is deleted, and its save slot is never reused');

// 6. Saves state while the Hall is open, for the phone.
const saved = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));

// 7. Play from the Hall.
await page.click('.hcard[data-id="live:humans"] [data-go]');
await ready();
check((await page.textContent('#cityName')) === 'Highmoor', 'Play opens Highmoor under its new name');

// 8. A reload inside the game (loading a save) skips the Hall; a fresh launch shows it.
await page.goto(base);
await page.waitForSelector('#hall .hcard', { timeout: 30000 });
check(true, 'every launch opens in the Hall');
await page.keyboard.press('Enter');
await ready();
check((await page.textContent('#cityName')) === 'Highmoor', 'Continue (Enter) opens the realm');
await ctx.close();

// 9. On a phone: the Hall with a few realms, and the login screen's new logo.
const phone = await b.newContext({ ...devices['iPhone 13'] });
await phone.addInitScript((kv) => { try { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } } catch { /* blocked */ } }, saved);
const pp = await phone.newPage();
watch(pp, 'phone');
await pp.goto(base);
await pp.waitForSelector('#hall .hcard', { timeout: 30000 });
await pp.waitForTimeout(800);
const wide = await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#hall').scrollWidth <= innerWidth);
check(wide, 'no sideways scroll on a phone');
await pp.screenshot({ path: `${out}/hall_phone.png` });
await pp.evaluate(() => document.querySelector('#hall').scrollTo(0, 99999));
await pp.waitForTimeout(300);
await pp.screenshot({ path: `${out}/hall_phone_cards.png` });
  console.log('buttons', JSON.stringify(await pp.$$eval('.hcard .act .btn', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.textContent, Math.round(r.top), Math.round(r.height)]; }))));
await phone.close();
const fresh = await b.newContext({ ...devices['iPhone 13'] });
const fp = await fresh.newPage();
watch(fp, 'login');
await fp.goto(base);
await fp.waitForSelector('#login .llogo svg');
await fp.waitForTimeout(800);
await fp.screenshot({ path: `${out}/login_phone.png` });
await fresh.close();

await b.close();
check(errs.length === 0, `no page errors${errs.length ? ':\n  ' + errs.join('\n  ') : ''}`);
process.exit(failed ? 1 : 0);
