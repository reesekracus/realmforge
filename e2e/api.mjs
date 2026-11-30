// Checks the save service: logins, the lockout, saves and the two-device rule.
// Run against `npx wrangler dev` (default) or the live site: URL=https://... node e2e/api.mjs
const base = (process.env.URL || 'http://127.0.0.1:8787/').replace(/\/$/, '');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const call = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const name = `Test ${Math.random().toString(36).slice(2, 8)}`;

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

check((await call('DELETE', '/api/saves/auto', null, token)).status === 200, 'a save can be deleted');
check((await call('POST', '/api/signout', null, token)).status === 200, 'sign out');
check((await call('GET', '/api/saves', null, token)).status === 401, 'a signed-out token no longer works');
check((await fetch(base + '/')).status === 200, 'the game itself still loads');
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
