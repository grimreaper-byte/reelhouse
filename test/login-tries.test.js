// Wrong sign-in tries (server/auth.js, "login throttling"): 8 lock an address out for 15 minutes, and a sign-in that
// works forgets only the wrong tries on its own account, however it was made.
// Change password's current password has the same limit, per person.
import { test, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-tries-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { updateSettings } = await import('../server/settings.js');

const MINUTE = 60 * 1000;
let server;
let base;
let lastAddress = 0;
/** An address no other test has used, so each starts with nothing counted. */
const newAddress = () => `10.0.0.${++lastAddress}`;

async function call(p, { from, body, token } = {}) {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', 'x-requested-with': 'reelhouse', 'x-forwarded-for': from,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const PASSWORDS = { sam: 'sams own password', alex: 'alexs own password', kim: 'kims own password' };
const signIn = (from, username, password = PASSWORDS[username]) => call('/api/auth/device', { from, body: { username, password, device: 'test' } });
/** [count] wrong tries at [username], one after the other: their answers' statuses. */
async function guess(from, username, count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push((await signIn(from, username, `wrong guess ${i}`)).status);
  return out;
}
const times = (n, status) => Array(n).fill(status);

before(async () => {
  openDb(':memory:');
  for (const [name, password] of Object.entries(PASSWORDS)) {
    run('INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?, ?, 0, ?)', name, await hashPassword(password), Date.now());
  }
  updateSettings({ trustProxy: true }); // addresses come from X-Forwarded-For
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => mock.timers.reset());

after(() => {
  server?.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('8 wrong tries lock the address out for 15 minutes, for every account; other addresses are not affected', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const from = newAddress();
  assert.deepEqual(await guess(from, 'alex', 8), times(8, 401));
  const blocked = await signIn(from, 'alex');
  assert.equal(blocked.status, 429, 'not even the right password');
  assert.match(blocked.data.error, /Too many failed attempts\. Try again in 15 minute/);
  assert.equal((await signIn(from, 'sam')).status, 429);
  assert.equal((await signIn(newAddress(), 'alex')).status, 200);
  mock.timers.tick(15 * MINUTE + 1);
  assert.equal((await signIn(from, 'alex')).status, 200);
});

test('signing in to your own account does not forget your wrong tries on someone else’s', async () => {
  const from = newAddress();
  assert.deepEqual(await guess(from, 'alex', 7), times(7, 401));
  assert.equal((await signIn(from, 'sam')).status, 200);
  assert.deepEqual(await guess(from, 'alex', 2), [401, 429]);
});

test('nor does pairing an app with a code of your own', async () => {
  const from = newAddress();
  const { token } = (await signIn(newAddress(), 'sam')).data;
  const { code } = (await call('/api/me/pairings', { from, token, body: {} })).data;
  assert.deepEqual(await guess(from, 'alex', 7), times(7, 401));
  assert.equal((await call('/api/auth/pair', { from, body: { code, device: 'phone' } })).status, 200);
  assert.deepEqual(await guess(from, 'alex', 2), [401, 429]);
});

test('a name nobody has counts the same, so the lock does not tell which names exist', async () => {
  const from = newAddress();
  assert.deepEqual(await guess(from, 'nobody', 7), times(7, 401));
  assert.equal((await signIn(from, 'sam')).status, 200);
  assert.deepEqual(await guess(from, 'nobody', 2), [401, 429]);
});

test('wrong tries spread over many names, and wrong pairing codes, add up', async () => {
  const from = newAddress();
  assert.deepEqual([...await guess(from, 'alex', 3), ...await guess(from, 'sam', 2), ...await guess(from, 'nobody', 2)], times(7, 401));
  assert.equal((await call('/api/auth/pair', { from, body: { code: 'ZZZZ-ZZZZ', device: 'phone' } })).status, 401);
  assert.equal((await call('/api/auth/pair', { from, body: { code: 'ZZZZ-ZZZZ', device: 'phone' } })).status, 429);
  assert.equal((await signIn(from, 'sam')).status, 429);
});

test('getting your own password right forgets your own wrong tries, whatever the capitals in the name', async () => {
  const from = newAddress();
  for (let round = 0; round < 3; round++) {
    assert.deepEqual([...await guess(from, 'SAM', 4), ...await guess(from, 'sam', 3)], times(7, 401));
    assert.equal((await signIn(from, 'Sam', PASSWORDS.sam)).status, 200);
  }
});

test('so does pairing, for the account the code is for', async () => {
  const from = newAddress();
  const { token } = (await signIn(newAddress(), 'sam')).data;
  const { code } = (await call('/api/me/pairings', { from, token, body: {} })).data;
  await guess(from, 'sam', 7);
  assert.equal((await call('/api/auth/pair', { from, body: { code, device: 'phone' } })).status, 200);
  assert.deepEqual(await guess(from, 'sam', 7), times(7, 401));
});

test('wrong tries are forgotten 15 minutes after the last one', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const from = newAddress();
  assert.deepEqual(await guess(from, 'alex', 7), times(7, 401));
  mock.timers.tick(15 * MINUTE + 1);
  assert.deepEqual(await guess(from, 'alex', 7), times(7, 401));
  mock.timers.tick(14 * MINUTE);
  assert.deepEqual(await guess(from, 'alex', 2), [401, 429]);
});

test('guesses sent all at once are counted too: no more than 8 are looked at', async () => {
  const from = newAddress();
  const answers = await Promise.all(Array.from({ length: 40 }, (_, i) => signIn(from, 'alex', `guess ${i}`)));
  assert.equal(answers.filter((a) => a.status === 401).length, 8);
  assert.equal(answers.filter((a) => a.status === 429).length, 32);
  assert.equal((await signIn(from, 'alex')).status, 429);
});

test('right sign-ins at the same moment all work and leave nothing counted', async () => {
  const from = newAddress();
  const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => signIn(from, i % 2 ? 'sam' : 'alex')));
  assert.deepEqual(answers.map((a) => a.status), times(6, 200));
  assert.deepEqual(await guess(from, 'alex', 9), [...times(8, 401), 429]);
});

test('approving a TV of your own does not forget your wrong TV codes', async () => {
  const from = newAddress();
  const { token } = (await signIn(from, 'sam')).data;
  const approve = (code) => call('/api/me/tv-codes/approve', { from, token, body: { code } });
  for (let i = 0; i < 7; i++) assert.equal((await approve('ZZZ-ZZZ')).status, 404);
  const { code } = (await call('/api/auth/tv-code', { from, body: { device: 'TV' } })).data;
  assert.equal((await approve(code)).status, 200);
  assert.equal((await approve('ZZZ-ZZZ')).status, 404);
  assert.equal((await approve('ZZZ-ZZZ')).status, 429);
});

test('Change password: 8 wrong current passwords stop that person for 15 minutes, wherever they are', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const sam = (await signIn(newAddress(), 'sam')).data.token;
  const alex = (await signIn(newAddress(), 'alex')).data.token;
  // The new password is refused as too short, so the right current one changes nothing either.
  const change = (token, current) => call('/api/me/password', { from: newAddress(), token, body: { current, next: 'short' } });
  const wrong = async (token, count) => {
    const out = [];
    for (let i = 0; i < count; i++) out.push((await change(token, `wrong guess ${i}`)).data.error);
    return out;
  };
  const incorrect = 'Current password is incorrect';
  // Getting it right forgets the wrong ones.
  assert.deepEqual(await wrong(sam, 7), times(7, incorrect));
  assert.match((await change(sam, PASSWORDS.sam)).data.error, /at least 8 characters/);
  assert.deepEqual(await wrong(sam, 8), times(8, incorrect));
  const blocked = await change(sam, PASSWORDS.sam);
  assert.equal(blocked.status, 429, 'not even the right one');
  assert.match(blocked.data.error, /Too many failed attempts\. Try again in 15 minute/);
  // Nobody else is stopped, and the person can still sign in.
  assert.deepEqual(await wrong(alex, 1), [incorrect]);
  assert.equal((await signIn(newAddress(), 'sam')).status, 200);
  mock.timers.tick(15 * MINUTE + 1);
  assert.match((await change(sam, PASSWORDS.sam)).data.error, /at least 8 characters/);
});

test('Change password: guesses sent all at once are counted too', async () => {
  const from = newAddress();
  const { token } = (await signIn(from, 'kim')).data;
  const answers = await Promise.all(Array.from({ length: 30 }, (_, i) => (
    call('/api/me/password', { from, token, body: { current: `guess ${i}`, next: 'a new password' } }))));
  assert.equal(answers.filter((a) => a.status === 400).length, 8);
  assert.equal(answers.filter((a) => a.status === 429).length, 22);
});
