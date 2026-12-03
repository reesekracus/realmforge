// Checks the save service: logins, the lockout, saves and the two-device rule.
// Run against `npx wrangler dev` (default) or the live site: URL=https://... node e2e/api.mjs
const base = (process.env.URL || 'http://127.0.0.1:8787/').replace(/\/$/, '');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
// Locally each run plays from its own made-up address, so the daily limit on new logins doesn't trip
// on reruns (Cloudflare replaces this header with the real address on the live site).
const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const call = async (method, path, body, token, from = ip) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': from, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const name = `QA ${Math.random().toString(36).slice(2, 8)}`;

const made = await call('POST', '/api/join', { mode: 'create', name, code: '1234' });
check(made.status === 201 && made.body.token, 'a new name and code makes a login');
const token = made.body.token;
check((await call('POST', '/api/join', { mode: 'create', name: name.toUpperCase(), code: '5678' })).status === 201, 'the same name with another code is a separate login');
const taken = await call('POST', '/api/join', { mode: 'create', name, code: '1234' });
check(taken.status === 409 && taken.body.left === 4, 'a taken pair asks for another code, and counts as a try');
check((await call('POST', '/api/join', { mode: 'signin', name: `  ${name.toLowerCase()} `, code: '1234' })).status === 200, 'sign in ignores case and spaces (and clears the tries)');
check((await call('POST', '/api/join', { mode: 'signin', name, code: '12a4' })).status === 400, 'a code must be 4 digits');

const save1 = await call('PUT', '/api/saves/auto', { base: null, meta: { city: 'Riverhold', people: 40 }, data: 'H4sI-one' }, token);
check(save1.status === 200 && save1.body.rev === 1, 'first save is rev 1');
const save2 = await call('PUT', '/api/saves/auto', { base: 1, meta: { city: 'Riverhold', people: 52 }, data: 'H4sI-two' }, token);
check(save2.body.rev === 2, 'next save is rev 2');
const stale = await call('PUT', '/api/saves/auto', { base: 1, meta: { city: 'Riverhold', people: 45 }, data: 'H4sI-old' }, token);
check(stale.status === 409 && stale.body.meta.people === 52, 'an older device is told of the newer city instead of overwriting it');
const list = await call('GET', '/api/saves', null, token);
check(list.body.saves.length === 1 && list.body.saves[0].rev === 2 && !('data' in list.body.saves[0]), 'the list shows each save without its data');
const got = await call('GET', '/api/saves/auto', null, token);
check(got.body.data === 'H4sI-two', 'loading returns the newest city');
check((await call('GET', '/api/saves/auto', null, 'f'.repeat(48))).status === 401, 'another token cannot read it');

const wrong = [];
for (let i = 0; i < 5; i++) wrong.push(await call('POST', '/api/join', { mode: 'signin', name, code: String(9000 + i) }));
check(wrong[0].status === 401 && wrong[0].body.left === 4, 'a wrong code says how many tries are left');
check(wrong[4].status === 423 && wrong[4].body.wait > 100, `five wrong tries lock the name (${wrong[4].body.wait} s)`);
check((await call('POST', '/api/join', { mode: 'signin', name, code: '1234' })).status === 423, 'even the right code waits out the lock');
check((await call('GET', '/api/saves', null, token)).status === 200, 'a device already signed in keeps playing');

check((await call('PUT', '/api/saves/evil', { base: null, meta: { city: '<svg onload=alert(1)>' }, data: 'x' }, token)).status === 400, 'a save whose details carry markup is refused');
check((await call('DELETE', '/api/saves/auto', null, token)).status === 200, 'a save can be deleted');

// Making a new login under a name never clears that name's wrong tries.
const other = `QA ${Math.random().toString(36).slice(2, 8)}`;
await call('POST', '/api/join', { mode: 'create', name: other, code: '4321' });
for (let i = 0; i < 4; i++) await call('POST', '/api/join', { mode: 'signin', name: other, code: String(9100 + i) });
const fresh = await call('POST', '/api/join', { mode: 'create', name: other, code: '0007' });
check(fresh.status === 201, 'a new login with a free code is still made');
const after = await call('POST', '/api/join', { mode: 'signin', name: other, code: '9105' });
check(after.status === 423, 'and the next wrong try still locks the name (no reset by making a login)');

// A burst of guesses sent at once gets no more than five codes checked.
const burst = `QA ${Math.random().toString(36).slice(2, 8)}`;
await call('POST', '/api/join', { mode: 'create', name: burst, code: '8888' });
const many = await Promise.all(Array.from({ length: 40 }, (_, i) => call('POST', '/api/join', { mode: 'signin', name: burst, code: String(8000 + i) }, null, `10.9.${i}.1`)));
const checked = many.filter((r) => r.status !== 423).length;
check(checked <= 5, `40 guesses at once: ${checked} checked, the rest refused`);

// One address can make only a few new logins a day.
const maker = `10.200.${Math.floor(Math.random() * 250)}.7`;
const made6 = [];
for (let i = 0; i < 6; i++) made6.push((await call('POST', '/api/join', { mode: 'create', name: `QA ${Math.random().toString(36).slice(2, 8)}`, code: '1111' }, null, maker)).status);
check(made6.slice(0, 5).every((x) => x === 201) && made6[5] === 429, `the sixth new login in a day from one address is refused (${made6.join(' ')})`);

// Each login's archive has a size limit.
const big = 'x'.repeat(990_000);
const ups = [];
for (let i = 0; i < 7; i++) ups.push((await call('PUT', `/api/saves/big${i}`, { base: null, meta: { city: 'Big' }, data: big }, token)).status);
check(ups.slice(0, 6).every((x) => x === 200) && ups[6] === 400, `an archive stops taking saves past 6 MB (${ups.join(' ')})`);
for (let i = 0; i < 7; i++) await call('DELETE', `/api/saves/big${i}`, null, token);
// A new code: the old one is asked for, other devices are signed out, and only the new code signs in.
const cc = `QA ${Math.random().toString(36).slice(2, 8)}`;
const ccA = (await call('POST', '/api/join', { mode: 'create', name: cc, code: '1234' }, null, `10.78.${Math.floor(Math.random() * 250)}.1`)).body.token;
const ccB = (await call('POST', '/api/join', { mode: 'signin', name: cc, code: '1234' })).body.token;
check((await call('POST', '/api/code', { old: '1111', code: '2468' }, ccA)).status === 401, 'changing the code needs the current code');
check((await call('POST', '/api/code', { old: '1234', code: '2468' }, ccA)).status === 200, 'the code can be changed');
check((await call('GET', '/api/saves', null, ccB)).status === 401, 'other devices are signed out by the change');
check((await call('GET', '/api/saves', null, ccA)).status === 200, 'this device stays signed in');
check((await call('POST', '/api/join', { mode: 'signin', name: cc, code: '1234' })).status === 401, 'the old code no longer signs in');
check((await call('POST', '/api/join', { mode: 'signin', name: cc, code: '2468' })).status === 200, 'the new code does');
check((await call('POST', '/api/signout', null, token)).status === 200, 'sign out');
check((await call('GET', '/api/saves', null, token)).status === 401, 'a signed-out token no longer works');
check((await fetch(base + '/')).status === 200, 'the game itself still loads');
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
