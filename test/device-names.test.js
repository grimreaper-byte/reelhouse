// Names of app sign-ins (server/auth.js): a second app with a name already in use gets "(2)", and a person can rename
// their apps (PATCH /api/me/devices/:id), which /api/me tells each app about and its app tunnel key follows.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-devnames-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get } = await import('../server/db.js');
const { hashPassword, uniqueDeviceName, DEVICE_NAME_MAX } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { updateSettings } = await import('../server/settings.js');
const { clearTvCodesForTests } = await import('../server/devicecodes.js');

let server;
let base;
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
const KEY = 'B'.repeat(43) + '=';

async function call(method, p, { token, body, from, cookie } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: {
      ...H,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(from ? { 'x-forwarded-for': from } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null), headers: res.headers };
}

const signIn = async (username, device) => (await call('POST', '/api/auth/device', {
  body: { username, password: 'a long password', device },
})).data.token;
const devices = async (token) => (await call('GET', '/api/me/devices', { token })).data.devices;
const named = async (token, name) => (await devices(token)).find((d) => d.name === name);

before(async () => {
  openDb(':memory:');
  const t = Date.now();
  const pw = await hashPassword('a long password');
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'dave', ?, 1, ?), (2, 'sam', ?, 0, ?)", pw, t, pw, t);
  updateSettings({ trustProxy: true });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  run('DELETE FROM sessions');
  run('DELETE FROM tunnel_peers');
  clearTvCodesForTests();
  updateSettings({ appTunnel: { enabled: false } });
});

after(() => {
  server?.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('two TVs of the same model: the second is numbered, a third too, and a freed name is used again', async () => {
  const first = await signIn('dave', 'Amazon AFTCA002');
  await signIn('dave', 'Amazon AFTCA002');
  await signIn('dave', 'amazon aftca002'); // the same name, whatever the case (each keeps the case it sent)
  const names = async () => (await devices(first)).map((d) => d.name).sort();
  assert.deepEqual(await names(), ['Amazon AFTCA002', 'Amazon AFTCA002 (2)', 'amazon aftca002 (3)']);
  // Someone else's TV of that model keeps the plain name: names are each person's own.
  const sams = await signIn('sam', 'Amazon AFTCA002');
  assert.deepEqual((await devices(sams)).map((d) => d.name), ['Amazon AFTCA002']);
  // The second signed out: the next TV of that model takes its number.
  const second = await named(first, 'Amazon AFTCA002 (2)');
  assert.equal((await call('DELETE', `/api/me/devices/${second.id}`, { token: first })).status, 200);
  const fourth = await signIn('dave', 'Amazon AFTCA002');
  assert.deepEqual(await names(), ['Amazon AFTCA002', 'Amazon AFTCA002 (2)', 'amazon aftca002 (3)']);
  // The first signed out (from itself, as an app does): the plain name is free again.
  assert.equal((await call('POST', '/api/auth/logout', { token: first })).status, 200);
  await signIn('dave', 'Amazon AFTCA002');
  assert.deepEqual((await devices(fourth)).map((d) => d.name).sort(), ['Amazon AFTCA002', 'Amazon AFTCA002 (2)', 'amazon aftca002 (3)']);
});

test('a long name keeps its number within the longest a name may be', () => {
  const long = 'x'.repeat(DEVICE_NAME_MAX);
  run("INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, device) VALUES (?, 1, 0, 0, ?, ?)", 'a'.repeat(64), Date.now() + 1e9, long);
  const second = uniqueDeviceName(1, long);
  assert.equal(second.length, DEVICE_NAME_MAX);
  assert.ok(second.endsWith(' (2)'));
});

test('/api/me tells an app its own name, as numbered; a browser has none', async () => {
  await signIn('dave', 'Amazon AFTCA002');
  const second = await signIn('dave', 'Amazon AFTCA002');
  const me = (await call('GET', '/api/me', { token: second })).data;
  assert.equal(me.device.name, 'Amazon AFTCA002 (2)');
  assert.equal(me.device.id, (await named(second, 'Amazon AFTCA002 (2)')).id);
  const login = await call('POST', '/api/auth/login', { body: { username: 'dave', password: 'a long password' } });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('GET', '/api/me', { cookie })).data.device, null);
});

test('renaming: the name is kept as given, the lists and /api/me show it, and two apps may not share one', async () => {
  const phone = await signIn('dave', 'Pixel 8');
  const tv = await signIn('dave', 'Amazon AFTCA002');
  const id = (await named(phone, 'Amazon AFTCA002')).id;
  // Anyone of the person's apps (or the web app) may rename any of them.
  const renamed = await call('PATCH', `/api/me/devices/${id}`, { token: phone, body: { name: '  Bedroom\nTV  ' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.name, 'Bedroom TV', 'line breaks and spaces tidied');
  assert.ok(await named(phone, 'Bedroom TV'));
  assert.equal((await call('GET', '/api/me', { token: tv })).data.device.name, 'Bedroom TV');
  // Its own name in other letters is fine; another app's name isn't.
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: { name: 'bedroom tv' } })).data.name, 'bedroom tv');
  const clash = await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: { name: 'PIXEL 8' } });
  assert.equal(clash.status, 409);
  assert.equal(clash.data.error, 'Another of your apps is already called that');
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: { name: '  ' } })).status, 400);
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: { name: 'x'.repeat(DEVICE_NAME_MAX + 1) } })).status, 400);
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: {} })).status, 400);
  // A name someone else uses is theirs, not in the way; someone else's app can't be renamed.
  const sams = await signIn('sam', 'Sam’s TV');
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { token: tv, body: { name: 'Sam’s TV' } })).status, 200);
  const samsId = (await devices(sams))[0].id;
  assert.equal((await call('PATCH', `/api/me/devices/${samsId}`, { token: tv, body: { name: 'Mine now' } })).status, 404);
  assert.equal((await call('PATCH', '/api/me/devices/nonsense', { token: tv, body: { name: 'A' } })).status, 404);
  assert.equal((await call('PATCH', `/api/me/devices/${id}`, { body: { name: 'A' } })).status, 401);
});

test('the app tunnel key carries the sign-in’s name: numbered when it signs in, renamed with it', async () => {
  updateSettings({ appTunnel: { enabled: true, endpoint: 'home.example.net' } });
  const dave = await signIn('dave', 'Amazon AFTCA002');
  const { poll } = (await call('POST', '/api/auth/tv-code', { body: { device: 'Amazon AFTCA002', publicKey: KEY }, from: '192.168.0.40' })).data;
  const waiting = (await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.12' })).data.tvs[0];
  await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { id: waiting.id }, from: '192.168.0.12' });
  const tv = (await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '192.168.0.40' })).data;
  assert.equal(tv.status, 'approved');
  assert.equal(get('SELECT name FROM tunnel_peers WHERE public_key = ?', KEY).name, 'Amazon AFTCA002 (2)');
  const id = (await call('GET', '/api/me', { token: tv.token })).data.device.id;
  await call('PATCH', `/api/me/devices/${id}`, { token: tv.token, body: { name: 'Living room' } });
  assert.equal(get('SELECT name FROM tunnel_peers WHERE public_key = ?', KEY).name, 'Living room');
});
