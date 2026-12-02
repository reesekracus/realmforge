// Milestone 5 check: a city started on the phone continues on the laptop and back, with
// nothing lost; the login, the "write this down" card, the lockout, Saves, and the
// saved-on-another-device choice. Needs the save service: run against `npx wrangler dev`
// (default http://127.0.0.1:8787/) or the live site with URL=...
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
async function open(kind) {
  const ctx = await b.newContext(kind === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  // The Hall of Realms has its own check (hall.mjs); here each launch goes straight into the city.
  await ctx.addInitScript(() => { try { localStorage.setItem('realmforge.hall', 'skip'); } catch { /* blocked */ } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${kind}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(`${kind}: ${m.text()}`));
  await page.goto(base);
  return { ctx, page };
}
// A threat card can come up while the test plays months; it is closed before the next step.
const dismiss = async (p) => { if (await p.isVisible('#cardS')) await p.click('#cardOk'); };
const ready = (p) => p.waitForSelector('#loading.done', { timeout: 90000 });
const state = (p) => p.evaluate(() => { const s = window.realmforge.state; return { month: s.month, people: s.people, buildings: s.map.buildings.length, gold: s.gold }; });
async function typeLogin(p, name, code) {
  await p.fill('#lName', name);
  for (const [i, d] of [...code].entries()) await p.fill(`#lCode input:nth-child(${i + 1})`, d);
}
async function play(p, months) {
  await p.evaluate((n) => {
    const r = window.realmforge, s = r.state, c = Math.floor(s.map.size / 2);
    for (const t of ['cottage', 'farm', 'cottage']) {
      outer: for (let d = 1; d < 14; d++) for (let y = c - d; y <= c + d; y++) for (let x = c - d; x <= c + d; x++)
        if (!r.whyNot(t, x, y)) { r.build(t, x, y); break outer; }
    }
    for (let i = 0; i < n; i++) r.month();
    s.paused = true; r.save();
  }, months);
  await p.evaluate(() => window.realmforge.push());
}

const name = `QA ${Math.random().toString(36).slice(2, 6)}`, code = '4719';

// 1. Phone, first launch: the login.
const phone = await open('phone');
await phone.page.waitForSelector('#login', { timeout: 20000 });
check(await phone.page.isVisible('#login'), 'phone: first launch asks for a name and code');
await phone.page.screenshot({ path: `${out}/m5_phone_login.png` });
await typeLogin(phone.page, name, code);
await phone.page.click('#lGo');
await phone.page.waitForSelector('#reveal:not([hidden])', { timeout: 15000 });
check((await phone.page.textContent('#rvCode')) === code, 'phone: the "write this down" card shows the code');
check(await phone.page.isDisabled('#rvGo'), 'phone: Continue waits until "I\'ve written it down" is ticked');
await phone.page.screenshot({ path: `${out}/m5_phone_write_down.png` });
await phone.page.check('#rvWrote');
await phone.page.click('#rvGo');
await phone.page.waitForSelector('#login', { state: 'detached' });
// Then the player chooses their people, and the realm is founded.
await phone.page.waitForSelector('#race', { timeout: 15000 });
await phone.page.click('#rGo');
await ready(phone.page);
// The login finishes by uploading the new realm and resuming time.
await phone.page.waitForFunction(() => document.querySelector('#toastT')?.textContent.includes('founded'), null, { timeout: 20000 });
await play(phone.page, 9);
const p1 = await state(phone.page);
const ess1 = await phone.page.evaluate(() => window.realmforge.essence());
const synced = (p, rev = 1) => p.waitForFunction((r) => window.realmforge.sync.st.rev >= r && !window.realmforge.sync.st.dirty, rev, { timeout: 15000 }).then(() => true, () => false);
check(await synced(phone.page), `phone: the city reached the archive (month ${p1.month}, ${p1.buildings} buildings)`);

// 2. Laptop: sign in, and the phone's city opens.
const laptop = await open('laptop');
await laptop.page.waitForSelector('#login', { timeout: 60000 }).catch(async (e) => { await laptop.page.screenshot({ path: `${out}/signout_fail.png` }); throw e; });
await laptop.page.click('#mSign');
await typeLogin(laptop.page, name.toLowerCase(), '4718');
await laptop.page.click('#lGo');
await laptop.page.waitForSelector('#lErr:not([hidden])');
check((await laptop.page.textContent('#lErr')).includes('4 tries left'), `laptop: a wrong code is refused (${(await laptop.page.textContent('#lErr')).trim()})`);
await laptop.page.screenshot({ path: `${out}/m5_laptop_wrong_code.png` });
await typeLogin(laptop.page, name.toLowerCase(), code);
await laptop.page.click('#lGo');
await ready(laptop.page);
const l1 = await state(laptop.page);
check(l1.month === p1.month && l1.buildings === p1.buildings && l1.people === p1.people && l1.gold === p1.gold, `laptop: the phone's city continues here (month ${l1.month}, ${l1.buildings} buildings, ${l1.people} people)`);
await laptop.page.waitForTimeout(800);
await laptop.page.screenshot({ path: `${out}/m5_laptop_continues.png` });

// 3. Laptop plays on, then the phone picks it back up.
if (process.env.DEBUG) console.log('phone before', JSON.stringify(await phone.page.evaluate(() => ({ st: window.realmforge.sync.st, status: window.realmforge.sync.status }))));
await play(laptop.page, 12);
const l2 = await state(laptop.page);
if (process.env.DEBUG) console.log('diff', await phone.page.evaluate((e1) => { const a = JSON.parse(e1), b = JSON.parse(window.realmforge.essence()); const d = (x, y, p) => { if (JSON.stringify(x) === JSON.stringify(y)) return []; if (x && y && typeof x === 'object' && typeof y === 'object') return Object.keys({ ...x, ...y }).flatMap((k) => d(x[k], y[k], p + '.' + k)); return [p + ':' + JSON.stringify(x)?.slice(0, 60) + '→' + JSON.stringify(y)?.slice(0, 60)]; }; return d(a, b, '').slice(0, 12).join('\n'); }, ess1));
await phone.page.reload();
await ready(phone.page);
const p2 = await state(phone.page);
if (process.env.DEBUG) console.log('phone after reload', JSON.stringify(await phone.page.evaluate(() => ({ st: window.realmforge.sync.st, status: window.realmforge.sync.status, ess: Object.keys(window.realmforge.state) })))) ;
check(p2.month === l2.month && p2.buildings === l2.buildings && p2.gold === l2.gold, `phone: and back again, nothing lost (month ${p2.month}, ${p2.buildings} buildings)`);

// 4. Both play at once: the phone is offline, the laptop saves; the phone is told before it overwrites anything.
await phone.ctx.setOffline(true);
await play(phone.page, 3);
check(await phone.page.evaluate(() => window.realmforge.sync.st.dirty), 'phone: offline, it keeps saving on the phone');
await play(laptop.page, 6);
const l3 = await state(laptop.page);
await phone.ctx.setOffline(false);
await phone.page.evaluate(() => window.realmforge.push());
await phone.page.waitForSelector('#syncS:not([hidden])', { timeout: 30000 });
check(await phone.page.isVisible('#syncNew'), 'phone: "Saved on another device" offers to load the newer city');
await phone.page.screenshot({ path: `${out}/m5_phone_saved_elsewhere.png` });
const p3 = await state(phone.page);
await phone.page.click('#syncKeep');
await phone.page.evaluate(() => window.realmforge.push());
check(await synced(phone.page) && await phone.page.evaluate(() => window.realmforge.sync.st.slot.startsWith('s')), 'phone: "Keep this one as a separate save" uploads it beside the other');
// The laptop's city is untouched in the archive. (A threat card may have come up while playing.)
await dismiss(phone.page); await phone.page.click('#setBtn');
await phone.page.click('#savesBtn');
await phone.page.waitForSelector('#savesList .slot[data-slot]', { timeout: 10000 });
const rows = await phone.page.$$eval('#savesList .slot', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
check(rows.length === 2 && rows[1].includes('Autosave'), `phone: Saves lists both cities (${rows.join(" | ").slice(0, 200)})`);
await phone.page.screenshot({ path: `${out}/m5_phone_saves.png` });
// Save a named slot, then load the laptop's city here.
await phone.page.click('#saveNewBtn');
await phone.page.waitForFunction(() => document.querySelectorAll('#savesList .slot[data-slot]').length === 2, null, { timeout: 10000 });
check(true, 'phone: "Save as a new slot" adds a slot');
const autoRow = phone.page.locator('#savesList .slot[data-slot^=auto] .load');
await Promise.all([phone.page.waitForNavigation({ timeout: 30000 }), autoRow.click()]);
await ready(phone.page);
const p4 = await state(phone.page);
check(p4.month === l3.month && p4.buildings === l3.buildings, `phone: loading the laptop's city works (month ${p4.month})`);
await dismiss(phone.page); await phone.page.click('#setBtn');
await phone.page.click('#savesBtn');
await phone.page.waitForSelector('#savesList .slot[data-slot]');
const rows2 = await phone.page.$$eval('#savesList .slot[data-slot]', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
check(rows2.length === 2 && rows2.some((t) => t.includes(`${p3.people} people`)), `phone: the phone's own city is still there to load (${rows2.join(' | ').slice(0, 160)})`);
await phone.page.waitForTimeout(400);
await phone.page.screenshot({ path: `${out}/m5_phone_saves_after.png` });

// 5. Settings shows the login, and the code on request.
await phone.page.click('#infoClose');
await dismiss(phone.page); await phone.page.click('#setBtn');
await phone.page.click('#showCode');
check((await phone.page.textContent('#codeV')) === code, `phone: Settings shows the code on a signed-in device (${await phone.page.textContent('#codeV')})`);
await phone.page.screenshot({ path: `${out}/m5_phone_settings.png` });

// 6. Five wrong codes bar the gate.
const thief = await open('laptop');
await thief.page.waitForSelector('#login', { timeout: 20000 });
await thief.page.click('#mSign');
for (let i = 0; i < 5; i++) {
  await typeLogin(thief.page, name, String(1000 + i));
  await thief.page.click('#lGo');
  await thief.page.waitForFunction((n) => !document.querySelector('#lockArea').hidden || document.querySelector('#lErr').textContent.includes(`${4 - n} tr`) || document.querySelector('#lErr').textContent.includes('One try'), i, { timeout: 10000 });
}
await thief.page.waitForSelector('#lockArea:not([hidden])', { timeout: 10000 }).catch(() => {});
check(await thief.page.isVisible('#lockArea'), `five wrong codes bar the gate (${await thief.page.textContent('#lTimer')})`);
await thief.page.screenshot({ path: `${out}/m5_laptop_lockout.png` });
await thief.page.click('#lLockLocal');
await thief.page.waitForSelector('#race', { timeout: 15000 });
check(!(await thief.page.isVisible('#login')), 'the barred player can still play on this device');

// 7. Sign out on the laptop.
await dismiss(laptop.page); await laptop.page.click('#setBtn');
await laptop.page.click('#signOutBtn'); await laptop.page.click('#signOutBtn');
await laptop.page.waitForNavigation({ timeout: 30000 });
await laptop.page.waitForSelector('#login', { timeout: 60000 }).catch(async (e) => { await laptop.page.screenshot({ path: `${out}/signout_fail.png` }); throw e; });
check(await laptop.page.isVisible('#login'), 'laptop: after signing out the login shows again');

check(!errs.length, `no console errors ${errs.slice(0, 3).join(' | ')}`);
await b.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
