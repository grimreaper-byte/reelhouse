// Requests through a reverse proxy Reelhouse isn't set to trust (Settings → Server → Behind a reverse proxy): the
// address it sees is the proxy's, so where the device is isn't known, and nobody counts as at home.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-proxy-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb } = await import('../server/db.js');
const { createApp } = await import('../server/app.js');
const { clientIp, isPrivateIp, viaUntrustedProxy } = await import('../server/auth.js');
const { updateSettings } = await import('../server/settings.js');

let server;
let base;
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
// What a proxy on the same machine sends along (Caddy, nginx, Cloudflare's tunnel …).
const PROXIED = [{ 'x-forwarded-for': '81.2.3.4' }, { forwarded: 'for=81.2.3.4' }, { 'x-real-ip': '81.2.3.4' }, { 'cf-connecting-ip': '81.2.3.4' }];

async function call(method, p, { headers = {}, body, token } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...H, ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

before(async () => {
  openDb(':memory:');
  updateSettings({ trustProxy: false });
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server?.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('first-run setup through the proxy is refused; straight from the home network it works', async () => {
  for (const headers of PROXIED) {
    const r = await call('POST', '/api/setup', { headers, body: { username: 'alex', password: 'a long password' } });
    assert.equal(r.status, 403, JSON.stringify(headers));
    assert.match(r.data.error, /not through a reverse proxy/);
  }
  const ok = await call('POST', '/api/setup', { body: { username: 'alex', password: 'a long password' } });
  assert.equal(ok.status, 200);
});

test('through the proxy a device is not local (the web player then picks its quality for away from home)', async () => {
  assert.equal((await call('GET', '/api/server')).data.network.local, true, 'straight from this machine');
  assert.equal((await call('GET', '/api/server', { headers: PROXIED[0] })).data.network.local, false);
  updateSettings({ trustProxy: true });
  const trusting = createApp().listen(0); // the setting takes effect when the server starts
  const listening = new Promise((r) => trusting.once('listening', r));
  try {
    // Switched on but not restarted yet: the address is still the proxy's, so still not local.
    assert.equal((await call('GET', '/api/server', { headers: PROXIED[0] })).data.network.local, false);
    // Restarted: the proxy's word is taken, and the address it gives decides.
    await listening;
    const at = (headers) => fetch(`http://127.0.0.1:${trusting.address().port}/api/server`, { headers: { ...H, ...headers } }).then((r) => r.json());
    assert.equal((await at({ 'x-forwarded-for': '192.168.0.20' })).network.local, true);
    assert.equal((await at({ 'x-forwarded-for': '81.2.3.4' })).network.local, false);
  } finally {
    trusting.closeAllConnections();
    trusting.close();
    updateSettings({ trustProxy: false });
  }
});

test('Settings → Server hears that requests came through a proxy it doesn’t trust', async () => {
  const token = (await call('POST', '/api/auth/device', { body: { username: 'alex', password: 'a long password', device: 'laptop' } })).data.token;
  const r = await call('GET', '/api/settings', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.untrustedProxySeen, true);
});

// ---------- with the setting on ----------

/** A request that reached Reelhouse from [peer] with these headers: { ip, known: whether that's believed to be the device }. */
function arriving(app, peer, headers) {
  const req = Object.assign(Object.create(app.request), { headers, socket: { remoteAddress: peer } });
  return { ip: clientIp(req), known: !viaUntrustedProxy(req) };
}

test('a trusted proxy is believed about the address it saw, not about what the visitor sent along', () => {
  updateSettings({ trustProxy: true });
  try {
    const app = createApp();
    for (const proxy of ['127.0.0.1', '::1', '192.168.0.5', '::ffff:172.17.0.1', '10.8.0.2', '100.101.102.103', 'fd00::5']) {
      assert.deepEqual(arriving(app, proxy, { 'x-forwarded-for': '81.2.3.4' }), { ip: '81.2.3.4', known: true }, proxy);
      assert.deepEqual(arriving(app, proxy, { 'x-forwarded-for': '192.168.0.20' }), { ip: '192.168.0.20', known: true }, proxy);
      // The visitor made up the first address; the proxy added the one it saw after it.
      const forged = arriving(app, proxy, { 'x-forwarded-for': '192.168.0.9, 81.2.3.4' });
      assert.deepEqual(forged, { ip: '81.2.3.4', known: false }, proxy);
      assert.equal(isPrivateIp(forged.ip), false);
    }
    // Two proxies at home, one after the other.
    assert.deepEqual(arriving(app, '127.0.0.1', { 'x-forwarded-for': '81.2.3.4, 192.168.0.5' }), { ip: '81.2.3.4', known: true });
    // Not a proxy at home: someone who reached Reelhouse's own port, or a proxy out on the internet.
    assert.deepEqual(arriving(app, '93.184.216.34', { 'x-forwarded-for': '192.168.0.9' }), { ip: '93.184.216.34', known: false });
    // A proxy that doesn't say in X-Forwarded-For: the address is still the proxy's own.
    assert.deepEqual(arriving(app, '127.0.0.1', { 'x-real-ip': '81.2.3.4' }), { ip: '127.0.0.1', known: false });
    // No proxy on the way: a device on the home network, straight to Reelhouse.
    assert.deepEqual(arriving(app, '192.168.0.20', {}), { ip: '192.168.0.20', known: true });
  } finally {
    updateSettings({ trustProxy: false });
  }
});

test('behind a proxy that adds to the list, made-up addresses don’t count as home nor get more tries at a password', async () => {
  updateSettings({ trustProxy: true });
  const trusting = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => trusting.once('listening', r));
  const at = `http://127.0.0.1:${trusting.address().port}`;
  // As nginx's $proxy_add_x_forwarded_for passes it on.
  const through = (p, visitor, claims, body) => fetch(at + p, {
    method: body ? 'POST' : 'GET', headers: { ...H, 'x-forwarded-for': claims ? `${claims}, ${visitor}` : visitor }, body: body && JSON.stringify(body),
  });
  try {
    assert.equal((await (await through('/api/server', '81.2.3.4', '192.168.0.9')).json()).network.local, false);
    const statuses = [];
    for (let i = 0; i < 12; i++) {
      const r = await through('/api/auth/login', '81.2.3.9', `198.51.100.${i + 1}`, { username: 'alex', password: `wrong guess ${i}` });
      statuses.push(r.status);
      await r.arrayBuffer();
    }
    assert.deepEqual(statuses, [...Array(8).fill(401), ...Array(4).fill(429)]);
  } finally {
    trusting.closeAllConnections();
    trusting.close();
    updateSettings({ trustProxy: false });
  }
});
