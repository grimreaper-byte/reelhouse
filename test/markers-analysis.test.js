// Skip intro from start to finish with real ffmpeg (skipped without ffmpeg, or one without chromaprint): made-up
// episodes (scripts/skip-fixtures.mjs) listened to, the show's intros and credits worked out, what players are sent,
// watching up to the credits counting as watched, a changed file listened to again, and a deleted one cleared away.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const muxers = spawnSync('ffmpeg', ['-hide_banner', '-muxers'], { encoding: 'utf8' });
const skip = muxers.status !== 0 ? 'no ffmpeg' : !/\schromaprint\s/.test(muxers.stdout) ? 'ffmpeg without chromaprint' : false;

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-markers-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get, all } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { probe } = await import('../server/media/ffmpeg.js');
const { analyseEpisode, markerCounts, nextEpisode, recomputeShow, staleShows, stillToDo } = await import('../server/markers/analyse.js');
const { markersFor, creditsStart, fingerprintPath, sweepFingerprints } = await import('../server/markers/store.js');
const { makeEpisodes } = await import('../scripts/skip-fixtures.mjs');

let server;
let base;
let token;
let eps = [];
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
const call = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { ...H, authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
};
const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual}, expected ${expected} ± ${within}`);

before(async () => {
  openDb(':memory:');
  fs.mkdirSync(path.join(dataDir, 'cache', 'fingerprints'), { recursive: true });
  const t = Date.now();
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'TV', 'show', '[]', ?), (2, 'Movies', 'movie', '[]', ?)", t, t);
  run("INSERT INTO items (id, library_id, type, title, sort_title, added_at, updated_at) VALUES (100, 1, 'show', 'Made Up Show', 'made up show', ?, ?)", t, t);
  run("INSERT INTO items (id, library_id, type, parent_id, show_id, title, sort_title, season_number, added_at, updated_at) VALUES (101, 1, 'season', 100, 100, 'Season 1', 'season 1', 1, ?, ?)", t, t);
  const pw = await hashPassword('a long password');
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'admin', ?, 1, ?)", pw, t);
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await (await fetch(`${base}/api/auth/device`, { method: 'POST', headers: H, body: JSON.stringify({ username: 'admin', password: 'a long password', device: 'test' }) })).json()).token;
  if (skip) return;
  eps = await makeEpisodes(path.join(dataDir, 'media'));
  for (const ep of eps) {
    const media = await probe(ep.file);
    const st = fs.statSync(ep.file);
    ep.id = ep.n;
    run(
      `INSERT INTO items (id, library_id, type, parent_id, show_id, title, sort_title, season_number, episode_number, file_path, file_size,
         file_mtime, duration, media_json, added_at, updated_at)
       VALUES (?, 1, 'episode', 101, 100, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ep.id, `Episode ${ep.n}`, `episode ${ep.n}`, ep.n, ep.file, st.size, Math.round(st.mtimeMs), media.duration, JSON.stringify(media), t, t,
    );
  }
  // A film: never given markers.
  run(`INSERT INTO items (id, library_id, type, title, sort_title, file_path, file_size, file_mtime, duration, media_json, added_at, updated_at)
       VALUES (50, 2, 'movie', 'A Film', 'a film', ?, 1, 1, 400, ?, ?, ?)`, eps[0].file, get('SELECT media_json FROM items WHERE id = 1').media_json, t, t);
});

after(() => {
  server?.closeAllConnections();
  server?.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('each episode is listened to once; the show then has every intro and the credits', { skip }, async () => {
  // Episode 2's chapters name its intro: counted before anything is listened to.
  assert.deepEqual(markerCounts(), { episodes: 4, analysed: 0, failed: 0, toDo: 4, intros: 1, credits: 0, recompute: 0 });
  // New ones only: those a scan said were new (and files replaced).
  assert.equal(nextEpisode(new Set(), [4])?.id, 4);
  assert.equal(nextEpisode(new Set(), []), null);
  assert.deepEqual(stillToDo([4, 2, 999]).sort(), [2, 4]);
  const order = [];
  for (let row = nextEpisode(); row; row = nextEpisode()) {
    order.push(row.id);
    assert.equal(await analyseEpisode(row), 'done');
  }
  assert.deepEqual(order, [1, 2, 3, 4]);
  assert.deepEqual(stillToDo([1, 2, 3, 4]), [], 'listened to: no longer waiting as new');
  for (const ep of eps) assert.ok(fs.existsSync(fingerprintPath(ep.id, 'head')) && fs.existsSync(fingerprintPath(ep.id, 'tail')));
  const before = get('SELECT updated_at FROM items WHERE id = 1').updated_at;
  assert.deepEqual(staleShows(), [100]);
  const result = await recomputeShow(100);
  assert.equal(result.episodes, 4);
  assert.deepEqual(staleShows(), [], 'worked out: nothing new');
  assert.equal(get('SELECT updated_at FROM items WHERE id = 1').updated_at, before, 'items.updated_at untouched');
  assert.deepEqual(markerCounts(), { episodes: 4, analysed: 4, failed: 0, toDo: 0, intros: 4, credits: 4, recompute: 0 });

  for (const ep of eps) {
    const row = get('SELECT * FROM items WHERE id = ?', ep.id);
    const m = markersFor(row);
    const intro = m.find((x) => x.type === 'intro');
    const credits = m.find((x) => x.type === 'credits');
    if (ep.introChapter) {
      assert.deepEqual(intro, { type: 'intro', start: ep.introChapter[0], end: ep.introChapter[1], source: 'chapters' }, 'the chapter wins');
    } else {
      assert.equal(intro.source, 'audio');
      near(intro.start, ep.introAt, 1.5, `episode ${ep.n} intro start`);
      near(intro.end, ep.introAt + 30, 1.5, `episode ${ep.n} intro end`);
    }
    near(credits.start, ep.creditsAt, 1.5, `episode ${ep.n} credits start`);
    // The end errs early (it only says when the card goes); the scene after them is never taken for credits.
    if (ep.after) near(credits.end, ep.creditsAt + 40 - 1, 1, `episode ${ep.n} credits end (a scene after them)`);
    else near(credits.end, JSON.parse(row.media_json).duration, 0.01, `episode ${ep.n} credits to the end of the file`);
  }
});

test('players are sent the markers; reaching the credits counts as watched', { skip }, async () => {
  const play = await call('POST', '/api/playback/3', { direct: true, caps: {}, quality: 'original' });
  assert.equal(play.status, 200);
  assert.deepEqual(play.data.markers.map((m) => m.type), ['intro', 'credits']);
  near(play.data.markers[1].start, 330, 1.5, 'credits start');
  const film = await call('POST', '/api/playback/50', { direct: true, caps: {}, quality: 'original' });
  assert.deepEqual(film.data.markers, [], 'films get none');

  const credits = creditsStart(get('SELECT * FROM items WHERE id = 3'));
  const early = await call('POST', '/api/progress', { itemId: 3, position: credits - 30, duration: 400, state: 'paused' });
  assert.equal(early.data.watched, false);
  const reached = await call('POST', '/api/progress', { itemId: 3, position: credits + 2, duration: 400, state: 'stopped' });
  assert.equal(reached.data.watched, true, `${credits + 2} of 400 is under 90 %, but past the credits`);
});

test('a replaced file is listened to again; a deleted episode is cleared away', { skip }, async () => {
  const row = get('SELECT * FROM items WHERE id = 1');
  run('UPDATE items SET file_mtime = ? WHERE id = 1', row.file_mtime + 1000);
  const changed = get('SELECT * FROM items WHERE id = 1');
  assert.equal(markersFor(changed).length, 0, 'what was found in the old file is ignored');
  assert.equal(nextEpisode().id, 1);
  assert.equal(nextEpisode(new Set(), [])?.id, 1, 'a replaced file counts as new');
  assert.equal(markerCounts().toDo, 1);
  assert.equal(await analyseEpisode(changed), 'done');
  assert.deepEqual(staleShows(), [100]);
  await recomputeShow(100);
  assert.equal(markersFor(get('SELECT * FROM items WHERE id = 1')).length, 2);

  run('DELETE FROM items WHERE id = 4');
  assert.equal(get('SELECT COUNT(*) AS n FROM fingerprints WHERE item_id = 4').n, 0);
  assert.equal(get('SELECT COUNT(*) AS n FROM markers WHERE item_id = 4').n, 0);
  assert.equal(sweepFingerprints(), 2, 'its two files');
  assert.ok(!fs.existsSync(fingerprintPath(4, 'head')));
  assert.deepEqual(staleShows(), [100], 'the show changed');
  await recomputeShow(100);
  assert.equal(all("SELECT * FROM markers WHERE source = 'audio'").length, 6, 'three episodes, an intro and credits each');
});

test('a file that can\'t be read is noted and tried again later, at most three times', { skip }, async () => {
  const row = get('SELECT * FROM items WHERE id = 2');
  const broken = path.join(dataDir, 'broken.mkv');
  fs.writeFileSync(broken, 'not a video');
  run('UPDATE items SET file_path = ?, file_size = 11 WHERE id = 2', broken);
  const item = { ...row, file_path: broken, file_size: 11 };
  for (let i = 1; i <= 3; i++) {
    assert.equal(nextEpisode()?.id, 2, `try ${i}`);
    assert.equal(await analyseEpisode(item), 'failed');
  }
  assert.equal(nextEpisode(), null, 'not a fourth time');
  assert.equal(markerCounts().failed, 1);
  run('UPDATE items SET file_path = ?, file_size = ? WHERE id = 2', row.file_path, row.file_size);
});
