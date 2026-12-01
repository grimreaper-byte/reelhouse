// Settings → Intros & credits: what players are sent (/api/me's defaults and the live "defaults" event), the checks
// on what an admin saves, the status Settings shows, and Analyse now refused when ffmpeg can't make fingerprints.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-marker-settings-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');

let server;
let base;
const tokens = {};
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };

async function call(who, method, p, body) {
  const res = await fetch(base + p, { method, headers: { ...H, authorization: `Bearer ${tokens[who]}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const save = (patch) => call('admin', 'PUT', '/api/settings', patch);

before(async () => {
  openDb(':memory:');
  const t = Date.now();
  const pw = await hashPassword('a long password');
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'admin', ?, 1, ?), (2, 'viewer', ?, 0, ?)", pw, t, pw, t);
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['admin', 'viewer']) {
    tokens[who] = (await (await fetch(`${base}/api/auth/device`, { method: 'POST', headers: H, body: JSON.stringify({ username: who, password: 'a long password', device: `test ${who}` }) })).json()).token;
  }
});

after(() => {
  server.closeAllConnections();
  server.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** The next "defaults" event on a viewer's event stream, after [action]. */
async function defaultsEventAfter(action) {
  const controller = new AbortController();
  const res = await fetch(`${base}/api/events`, { headers: { authorization: `Bearer ${tokens.viewer}` }, signal: controller.signal });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let acted = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return null;
      buffer += decoder.decode(value, { stream: true });
      if (!acted && buffer.includes('event: hello')) {
        acted = true;
        await action();
      }
      const m = /event: defaults\ndata: (.*)\n/.exec(buffer);
      if (m) return JSON.parse(m[1]);
    }
  } finally {
    controller.abort();
  }
}

test('a new server: Skip intro buttons and Up next at the credits, listening between 02:00 and 06:00', async () => {
  const me = await call('viewer', 'GET', '/api/me');
  assert.deepEqual(me.data.defaults.markers, { intro: 'button', credits: 'upnext' });
  const settings = await call('admin', 'GET', '/api/settings');
  assert.deepEqual(settings.data.settings.markerAnalysis, { enabled: true, from: '02:00', to: '06:00', newEpisodes: true });
  assert.deepEqual(settings.data.options.introModes, ['button', 'auto', 'off']);
  assert.deepEqual(settings.data.options.creditsModes, ['upnext', 'off']);
});

test('an admin changes them: players hear at once; nonsense is refused; viewers can\'t', async () => {
  const heard = await defaultsEventAfter(() => save({ introMode: 'auto', creditsMode: 'off' }));
  assert.deepEqual(heard.markers, { intro: 'auto', credits: 'off' });
  assert.deepEqual((await call('viewer', 'GET', '/api/me')).data.defaults.markers, { intro: 'auto', credits: 'off' });

  assert.equal((await save({ introMode: 'sometimes' })).status, 400);
  assert.equal((await save({ creditsMode: 'skip' })).status, 400);
  const badTime = await save({ markerAnalysis: { from: '2am' } });
  assert.equal(badTime.status, 400);
  assert.match(badTime.data.error, /02:00/);
  assert.equal((await save({ markerAnalysis: 'yes' })).status, 400);
  const saved = await save({ markerAnalysis: { from: '23:30', enabled: 0, newEpisodes: '' } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.settings.markerAnalysis, { enabled: false, from: '23:30', to: '06:00', newEpisodes: false }, 'merged with what was there');
  assert.equal((await call('viewer', 'PUT', '/api/settings', { introMode: 'off' })).status, 403);
  await save({ introMode: 'button', creditsMode: 'upnext', markerAnalysis: { enabled: true, from: '02:00', to: '06:00', newEpisodes: true } });
});

test('the status Settings shows; Analyse now needs fingerprints; viewers see none of it', async () => {
  const s = await call('admin', 'GET', '/api/admin/markers');
  assert.equal(s.status, 200);
  assert.equal(s.data.available, false, 'ffmpeg not checked in tests: no chromaprint known');
  assert.equal(s.data.state, 'unavailable');
  assert.match(s.data.clock, /^\d\d:\d\d$/);
  assert.deepEqual(s.data.counts, { episodes: 0, analysed: 0, failed: 0, toDo: 0, intros: 0, credits: 0, recompute: 0 });
  assert.equal(typeof s.data.nextWindow, 'number');
  assert.equal(s.data.newEpisodes, true);
  const runNow = await call('admin', 'POST', '/api/admin/markers/run');
  assert.equal(runNow.status, 409);
  assert.match(runNow.data.error, /chromaprint/);
  assert.equal((await call('admin', 'POST', '/api/admin/markers/stop')).status, 200);
  for (const [method, p] of [['GET', '/api/admin/markers'], ['POST', '/api/admin/markers/run'], ['POST', '/api/admin/markers/stop']]) {
    assert.equal((await call('viewer', method, p)).status, 403, p);
  }
});
