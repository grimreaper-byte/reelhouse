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
    const r = await call('POST', '/api/setup', { headers, body: { username: 'dave', password: 'a long password' } });
    assert.equal(r.status, 403, JSON.stringify(headers));
    assert.match(r.data.error, /not through a reverse proxy/);
  }
  const ok = await call('POST', '/api/setup', { body: { username: 'dave', password: 'a long password' } });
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
  const token = (await call('POST', '/api/auth/device', { body: { username: 'dave', password: 'a long password', device: 'laptop' } })).data.token;
  const r = await call('GET', '/api/settings', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.untrustedProxySeen, true);
});
