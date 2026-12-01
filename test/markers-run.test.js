// A run of Skip intro's listening over files it can't use (server/markers/analyse.js), without needing ffmpeg's
// chromaprint: a show whose folder can't be reached (a drive or share offline: the scanner keeps its episodes) is
// passed over after its first episode, a file that can't be read is tried once a run (up to MAX_ATTEMPTS runs), and a
// file that's gone from a folder that's still there costs only itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-markers-run-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get } = await import('../server/db.js');
const { analyseNext, finishRun, markerCounts, prepareRun } = await import('../server/markers/analyse.js');
const { MAX_ATTEMPTS } = await import('../server/markers/store.js');

const media = JSON.stringify({ duration: 1400, audio: [{ index: 1, codec: 'aac', channels: 2, default: true }], chapters: [] });
const offline = path.join(dataDir, 'offline'); // never made: the drive isn't there
const online = path.join(dataDir, 'media', 'Show B', 'Season 1');

before(() => {
  openDb(':memory:');
  fs.mkdirSync(online, { recursive: true });
  // Two episodes that can't be read (not media), and one gone from its folder.
  fs.writeFileSync(path.join(online, 'b2.mkv'), 'not a video');
  fs.writeFileSync(path.join(online, 'b3.mkv'), 'not a video');
  const t = Date.now();
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'TV', 'show', '[]', ?)", t);
  const show = (id, title, added) => run(
    "INSERT INTO items (id, library_id, type, title, sort_title, added_at, updated_at) VALUES (?, 1, 'show', ?, ?, ?, ?)", id, title, title, added, t,
  );
  const episode = (id, showId, n, file, added) => run(
    `INSERT INTO items (id, library_id, type, show_id, title, sort_title, season_number, episode_number, file_path, file_size,
       file_mtime, duration, media_json, added_at, updated_at) VALUES (?, 1, 'episode', ?, ?, ?, 1, ?, ?, 1, 1, 1400, ?, ?, ?)`,
    id, showId, `E${n}`, `e${n}`, n, file, media, added, t,
  );
  show(1, 'Show A', t + 2); // the newest: first
  for (let n = 1; n <= 6; n++) episode(10 + n, 1, n, path.join(offline, 'Show A', `a${n}.mkv`), t + 2);
  show(2, 'Show B', t + 1);
  episode(21, 2, 1, path.join(online, 'b1.mkv'), t + 1);
  episode(22, 2, 2, path.join(online, 'b2.mkv'), t + 1);
  episode(23, 2, 3, path.join(online, 'b3.mkv'), t + 1);
});

after(() => {
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** One run as the scheduler does it: the ids it looked at, and what happened to each. */
async function oneRun() {
  await prepareRun();
  const seen = [];
  for (;;) {
    let id = null;
    const result = await analyseNext({ onCurrent: (c) => { id = c.itemId; } });
    if (result === false) break;
    seen.push([id, result]);
    assert.ok(seen.length <= 20, 'the run goes round in circles');
  }
  await finishRun();
  return seen;
}

test('an offline show is passed over after one look; an unreadable file is tried once a run, a gone one costs itself', async () => {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const seen = await oneRun();
    assert.deepEqual(seen, [[11, 'missing'], [21, 'missing'], [22, 'failed'], [23, 'failed']], `run ${attempt}`);
    assert.equal(get('SELECT attempts FROM fingerprints WHERE item_id = 22').attempts, attempt);
  }
  // Tried MAX_ATTEMPTS times: not again until the file changes. The others wait for their drive.
  assert.deepEqual(await oneRun(), [[11, 'missing'], [21, 'missing']]);
  const counts = markerCounts();
  assert.equal(counts.failed, 2);
  assert.equal(counts.toDo, 7);
});

test('Settings counts intros and credits named by chapters, and shows to work out again after a better matcher', async () => {
  // Seen on a real library: 11 end credits from chapter names played fine but weren't counted (8 shown, 19 there).
  const t = Date.now();
  const chaptered = JSON.stringify({
    duration: 1400, audio: [{ index: 1, codec: 'aac', channels: 2, default: true }],
    chapters: [{ start: 0, end: 1300, title: 'Chapter 1' }, { start: 1300, end: 1400, title: 'End Credits' }],
  });
  run(
    `INSERT INTO items (id, library_id, type, show_id, title, sort_title, season_number, episode_number, file_path, file_size,
       file_mtime, duration, media_json, added_at, updated_at) VALUES (24, 1, 'episode', 2, 'E4', 'e4', 1, 4, ?, 1, 1, 1400, ?, ?, ?)`,
    path.join(online, 'b4.mkv'), chaptered, t, t,
  );
  const before = markerCounts();
  assert.equal(before.credits, 1, 'its chapters name its end credits');
  assert.equal(before.intros, 0);
  run("INSERT INTO marker_shows (show_id, signature, version, computed_at) VALUES (2, '21:1,22:1', 1, ?) ON CONFLICT(show_id) DO UPDATE SET version = 1, signature = '21:1,22:1'", t);
  assert.equal(markerCounts().recompute, 1, 'worked out with an older matcher');
});
