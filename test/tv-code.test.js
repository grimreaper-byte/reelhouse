// Signing in a TV by approving it on a phone (server/devicecodes.js) and TVs finding Reelhouse on the home network
// (server/remote/discovery.js).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dgram from 'node:dgram';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-tvcode-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get, all } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { updateSettings, serverId } = await import('../server/settings.js');
const { clearTvCodesForTests, MAX_PER_ADDRESS } = await import('../server/devicecodes.js');
const { startDiscovery, stopDiscovery, discoveryPort, answerFor, QUESTION } = await import('../server/remote/discovery.js');
const { recentLogs } = await import('../server/lib/log.js');

let server;
let base;
let dave;
let kid;
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
const KEY = 'A'.repeat(43) + '=';

async function call(method, p, { token, body, from } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...H, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(from ? { 'x-forwarded-for': from } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, data };
}

before(async () => {
  openDb(':memory:');
  const t = Date.now();
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'dave', ?, 1, ?)", await hashPassword('correct horse'), t);
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (2, 'kid', ?, 0, ?)", await hashPassword('kid password'), t);
  // Addresses come from X-Forwarded-For, so each test can say where a phone or TV is.
  updateSettings({ trustProxy: true });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  dave = (await call('POST', '/api/auth/device', { body: { username: 'dave', password: 'correct horse', device: 'phone' } })).data.token;
  kid = (await call('POST', '/api/auth/device', { body: { username: 'kid', password: 'kid password', device: 'tablet' } })).data.token;
});

after(() => {
  server?.close();
  stopDiscovery();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  clearTvCodesForTests();
  updateSettings({ appTunnel: { enabled: false } });
});

test('a TV on the home network shows a code, a phone at home sees it and approves it, the TV collects its sign-in once', async () => {
  const started = await call('POST', '/api/auth/tv-code', { body: { device: 'Reelhouse on Living Room TV' }, from: '192.168.0.40' });
  assert.equal(started.status, 200);
  const { code, poll, interval, expiresAt, server: srv } = started.data;
  assert.match(code, /^[2-9A-HJKMNP-TV-Z]{3}-[2-9A-HJKMNP-TV-Z]{3}$/);
  assert.ok(poll.length >= 40);
  assert.equal(interval, 2);
  assert.ok(expiresAt > Date.now() + 9 * 60 * 1000);
  assert.equal(started.data.expiresIn, 600, 'what a TV goes by: its clock may not agree with the server');
  assert.equal(srv.id, serverId());

  assert.deepEqual((await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '192.168.0.40' })).data, { status: 'waiting' });

  // A phone at home (another private address) lists it, with the code to compare.
  const listed = await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.12' });
  assert.equal(listed.data.tvs.length, 1);
  const tv = listed.data.tvs[0];
  assert.equal(tv.code, code);
  assert.equal(tv.device, 'Reelhouse on Living Room TV');
  assert.equal(tv.home, true);
  assert.equal(tv.poll, undefined, 'the secret never goes to the phone');

  const approved = await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { id: tv.id }, from: '192.168.0.12' });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.tv.device, 'Reelhouse on Living Room TV');
  assert.equal((await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.12' })).data.tvs.length, 0, 'no longer waiting');

  const got = await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '192.168.0.40' });
  assert.equal(got.data.status, 'approved');
  assert.equal(got.data.user.username, 'dave');
  assert.equal(got.data.tunnel, null);
  assert.ok(got.data.server.name);
  // The TV's own sign-in: it works, and it's listed under Apps and devices with the TV's address.
  assert.equal((await call('GET', '/api/me', { token: got.data.token })).data.user.username, 'dave');
  const devices = (await call('GET', '/api/me/devices', { token: dave })).data.devices;
  const signedIn = devices.find((d) => d.name === 'Reelhouse on Living Room TV');
  assert.equal(signedIn.ip, '192.168.0.40');
  assert.ok(recentLogs().some((l) => l.msg.includes('approved "Reelhouse on Living Room TV"')));

  // Collected once: the next look says to start again.
  assert.deepEqual((await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '192.168.0.40' })).data, { status: 'expired' });
  assert.deepEqual((await call('POST', '/api/auth/tv-code/poll', { body: { poll: 'nonsense' } })).data, { status: 'expired' });
});

test('a TV elsewhere is not listed to a phone at home, but its typed code approves it', async () => {
  const { code, poll } = (await call('POST', '/api/auth/tv-code', { body: { device: 'Hotel TV' }, from: '81.2.3.4' })).data;
  assert.equal((await call('GET', '/api/me/tv-codes', { token: kid, from: '192.168.0.12' })).data.tvs.length, 0);
  // The same address (the phone beside it) does list it.
  const beside = (await call('GET', '/api/me/tv-codes', { token: kid, from: '81.2.3.4' })).data.tvs;
  assert.equal(beside.length, 1);
  assert.equal(beside[0].home, false);
  // Approving by id from somewhere it isn't listed fails.
  assert.equal((await call('POST', '/api/me/tv-codes/approve', { token: kid, body: { id: beside[0].id }, from: '192.168.0.12' })).status, 404);

  // Typed with any spacing or case.
  const typed = code.toLowerCase().replace('-', ' ');
  const ok = await call('POST', '/api/me/tv-codes/approve', { token: kid, body: { code: typed }, from: '192.168.0.12' });
  assert.equal(ok.status, 200);
  assert.equal((await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { code }, from: '192.168.0.12' })).status, 404, 'approved already');
  const got = (await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '81.2.3.4' })).data;
  assert.equal(got.user.username, 'kid', 'signed in as whoever approved it');
});

test('a phone through the app tunnel or WireGuard is not at home', async () => {
  updateSettings({ wireguard: { enabled: true, subnet: '10.66.0.0/24' } });
  try {
    await call('POST', '/api/auth/tv-code', { body: { device: 'TV' }, from: '192.168.0.40' });
    assert.equal((await call('GET', '/api/me/tv-codes', { token: dave, from: '10.66.0.2' })).data.tvs.length, 0);
    assert.equal((await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.9' })).data.tvs.length, 1);
  } finally {
    updateSettings({ wireguard: { enabled: false } });
  }
});

test('through a reverse proxy Reelhouse isn’t set to trust, no TV is at home or beside a phone', async () => {
  // A proxy on the same machine: everything comes from 127.0.0.1, and its X-Forwarded-For isn't believed.
  updateSettings({ trustProxy: false });
  try {
    assert.equal((await call('POST', '/api/auth/tv-code', { body: { device: 'Stranger TV' }, from: '81.2.3.4' })).status, 200);
    const { code } = (await call('POST', '/api/auth/tv-code', { body: { device: 'Hotel TV' }, from: '81.2.3.5' })).data;
    await call('POST', '/api/auth/tv-code', { body: { device: 'Living Room TV' } }); // straight, at home
    const names = async (from) => (await call('GET', '/api/me/tv-codes', { token: dave, from })).data.tvs.map((t) => t.device);
    assert.deepEqual(await names(), ['Living Room TV'], 'a phone straight at home: only the TV straight at home');
    assert.deepEqual(await names('81.2.3.4'), [], 'through the proxy: not at home, and not beside anyone (all have its address)');
    // Typed, a code still approves from anywhere.
    assert.equal((await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { code }, from: '81.9.9.9' })).status, 200);
  } finally {
    updateSettings({ trustProxy: true });
  }
});

test('wrong typed codes count as failed sign-ins, per person', async () => {
  for (let i = 0; i < 8; i++) {
    assert.equal((await call('POST', '/api/me/tv-codes/approve', { token: kid, body: { code: 'ZZZ-ZZZ' } })).status, 404);
  }
  const blocked = await call('POST', '/api/me/tv-codes/approve', { token: kid, body: { code: 'ZZZ-ZZZ' } });
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.error, /Too many wrong codes/);
  // Someone else on the same address isn't blocked.
  assert.equal((await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { code: 'ZZZ-ZZZ' } })).status, 404);
});

test('needs a device name, a signed-in approver, and a proper key', async () => {
  assert.equal((await call('POST', '/api/auth/tv-code', { body: {} })).status, 400);
  assert.equal((await call('POST', '/api/auth/tv-code', { body: { device: 'TV', publicKey: 'nope' } })).status, 400);
  assert.equal((await call('GET', '/api/me/tv-codes')).status, 401);
  assert.equal((await call('POST', '/api/me/tv-codes/approve', { body: { code: 'ABC-DEF' } })).status, 401);
  const r = await fetch(`${base}/api/auth/tv-code`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"device":"TV"}' });
  assert.equal(r.status, 403, 'the usual request header is needed');
});

test('a few codes per address: asking again drops the oldest', async () => {
  const polls = [];
  for (let i = 0; i <= MAX_PER_ADDRESS; i++) polls.push((await call('POST', '/api/auth/tv-code', { body: { device: `TV ${i}` }, from: '192.168.0.50' })).data.poll);
  assert.equal((await call('POST', '/api/auth/tv-code/poll', { body: { poll: polls[0] } })).data.status, 'expired');
  assert.equal((await call('POST', '/api/auth/tv-code/poll', { body: { poll: polls[MAX_PER_ADDRESS] } })).data.status, 'waiting');
  assert.equal((await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.12' })).data.tvs.length, MAX_PER_ADDRESS);
});

test('with the app tunnel on, a TV that sent its own key gets the tunnel; the server keeps only the public half', async () => {
  updateSettings({ appTunnel: { enabled: true, endpoint: 'home.example.net' } });
  const { poll } = (await call('POST', '/api/auth/tv-code', { body: { device: 'Vega TV', publicKey: KEY }, from: '192.168.0.40' })).data;
  const tv = (await call('GET', '/api/me/tv-codes', { token: dave, from: '192.168.0.12' })).data.tvs[0];
  await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { id: tv.id }, from: '192.168.0.12' });
  const got = (await call('POST', '/api/auth/tv-code/poll', { body: { poll }, from: '192.168.0.40' })).data;
  assert.equal(got.status, 'approved');
  assert.ok(got.tunnel, 'tunnel settings');
  assert.match(got.tunnel.endpoint, /^home\.example\.net:\d+$/);
  assert.ok(got.tunnel.publicKey && got.tunnel.presharedKey && got.tunnel.address && got.tunnel.url);
  assert.equal(got.tunnel.privateKey, undefined);
  const peer = get('SELECT * FROM tunnel_peers WHERE public_key = ?', KEY);
  assert.equal(peer.user_id, 1);
  assert.equal(peer.name, 'Vega TV');
  assert.equal(peer.pending_until, null);
  // Tied to the TV's sign-in, as a paired app's is (GET /api/me/tunnel answers the same).
  assert.deepEqual((await call('GET', '/api/me/tunnel', { token: got.token })).data.tunnel, got.tunnel);

  // Kodi sends no key: no tunnel for it.
  const kodi = (await call('POST', '/api/auth/tv-code', { body: { device: 'Kodi on Bedroom TV' }, from: '192.168.0.41' })).data;
  await call('POST', '/api/me/tv-codes/approve', { token: dave, body: { code: kodi.code } });
  assert.equal((await call('POST', '/api/auth/tv-code/poll', { body: { poll: kodi.poll } })).data.tunnel, null);
  assert.equal(all('SELECT id FROM tunnel_peers').length, 1);
});

test('discovery: a question from the home network gets the server and its port; others get nothing', async () => {
  const answer = JSON.parse(answerFor(QUESTION, '192.168.0.40'));
  assert.deepEqual(Object.keys(answer).sort(), ['id', 'name', 'port', 'reelhouse', 'version']);
  assert.equal(answer.reelhouse, 1);
  assert.equal(answer.id, serverId());
  assert.equal(answerFor(QUESTION, '81.2.3.4'), null, 'not from the internet');
  assert.equal(answerFor('hello', '192.168.0.40'), null);
  // Only so many a second.
  const now = Date.now() + 5000;
  let n = 0;
  for (let i = 0; i < 50; i++) if (answerFor(QUESTION, '192.168.0.40', now)) n++;
  assert.equal(n, 20);
});

test('discovery over UDP: a broadcast-style question is answered at the address it came from', async () => {
  await startDiscovery(0);
  const port = discoveryPort();
  assert.ok(port);
  const client = dgram.createSocket('udp4');
  try {
    const reply = await new Promise((resolve, reject) => {
      client.once('message', (msg, rinfo) => resolve({ msg: JSON.parse(msg), rinfo }));
      client.once('error', reject);
      client.send(`${QUESTION} v1`, port, '127.0.0.1');
      setTimeout(() => reject(new Error('no answer')), 2000);
    });
    assert.equal(reply.msg.id, serverId());
    assert.equal(reply.rinfo.address, '127.0.0.1');
  } finally {
    client.close();
  }
});
