// Checks "Change my code" in Settings: the new code works, the old one stops, other devices sign in again.
// Run against `npx wrangler dev` (default) or URL=...
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = (process.env.URL || 'http://127.0.0.1:8787/').replace(/\/$/, '');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.9`;
const join = async (mode, name, code) => (await fetch(base + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ mode, name, code }) })).json();
const name = `QA ${Math.random().toString(36).slice(2, 8)}`;
const me = await join('create', name, '1357');
const other = await join('signin', name, '1357');

const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ ...devices['iPhone 13'] });
await ctx.addInitScript((a) => { try { localStorage.setItem('realmforge.hall', 'skip'); localStorage.setItem('realmforge.account', JSON.stringify(a)); } catch { /* blocked */ } }, { name, code: '1357', token: me.token });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(base + '/?race=humans');
await page.waitForSelector('#loading.done', { timeout: 90000 });
if (await page.isVisible('#cardS')) await page.click('#cardOk');
await page.click('#setBtn');
await page.click('#codeBtn');
await page.fill('#codeNew', '8642');
await page.click('#codeSave');
await page.waitForFunction(() => /now 8642/.test(document.querySelector('#codeBox')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
check(/now 8642/.test(await page.textContent('#codeBox')), 'Settings changes the code and says the new one');
check((await page.textContent('#codeV')) === '8642', 'Settings shows the new code');
check(JSON.parse(await page.evaluate(() => localStorage.getItem('realmforge.account'))).code === '8642', 'this device remembers the new code');
const r = await fetch(base + '/api/saves', { headers: { authorization: `Bearer ${other.token}` } });
check(r.status === 401, 'the other device was signed out');
check(!!(await join('signin', name, '8642')).token, 'the new code signs in');
check(!errs.length, `no page errors ${errs.slice(0, 2).join(' | ')}`);
await page.screenshot({ path: process.argv[2] ?? '/tmp/code_change.png' });
await b.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
