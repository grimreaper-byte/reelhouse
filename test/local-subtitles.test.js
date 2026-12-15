// Subtitle files added next to a video after it was scanned: a rescan picks them up, though the video itself hasn't
// changed, and a replaced file's own text is shown. Scans real (tiny, generated) video files; skipped when ffmpeg
// isn't installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reelhouse-subs-'));
process.env.REELHOUSE_DATA = path.join(tmp, 'data');
const { openDb, closeDb, run, get } = await import('../server/db.js');
const { queueScan, scanStatus } = await import('../server/scanner/index.js');
const { DirCache, sidecarSubtitles } = await import('../server/scanner/local.js');
const { subtitleVtt } = await import('../server/transcode/subtitles.js');

let hasFfmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  hasFfmpeg = false;
}
const skip = !hasFfmpeg && 'ffmpeg not installed';

const films = path.join(tmp, 'Movies');
const tv = path.join(tmp, 'TV');
const filmDir = path.join(films, 'Late Subs (2020)');
const seasonDir = path.join(tv, 'Some Show (2020)', 'Season 01');

function makeVideo(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file]);
}
const srt = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `1\n00:00:00,000 --> 00:00:01,000\n${text}\n`);
};

async function scan(libraryId) {
  queueScan(libraryId);
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 50));
    const s = scanStatus();
    if (!s.running && !s.queue.length) return;
  }
  throw new Error('scan did not finish');
}

const row = (type) => get('SELECT * FROM items WHERE type = ?', type);
const subs = (type) => JSON.parse(row(type).subs_json || '[]').map((s) => [path.basename(s.path), s.language, s.forced]);
const shown = async (key) => fs.readFileSync(await subtitleVtt(row('movie'), key), 'utf8');

before(async () => {
  if (!hasFfmpeg) return;
  openDb(':memory:');
  makeVideo(path.join(filmDir, 'Late Subs (2020).mp4'));
  makeVideo(path.join(seasonDir, 'Some Show - S01E01 - Pilot.mp4'));
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'Movies', 'movie', ?, ?)", JSON.stringify([films]), Date.now());
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (2, 'TV', 'show', ?, ?)", JSON.stringify([tv]), Date.now());
  await scan(1);
  await scan(2);
});

after(() => {
  if (hasFfmpeg) closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a film scanned before its subtitles were added gets them on the next scan', { skip }, async () => {
  assert.deepEqual(subs('movie'), []);
  srt(path.join(filmDir, 'Late Subs (2020).en.srt'), 'English words');
  await scan(1);
  assert.deepEqual(subs('movie'), [['Late Subs (2020).en.srt', 'en', false]]);
  assert.match(await shown('x0'), /English words/);

  // Nothing new: nothing written again.
  const before = row('movie').updated_at;
  await scan(1);
  assert.equal(row('movie').updated_at, before);
});

test('another file before it, a corrected one and a deleted one each show their own text', { skip }, async () => {
  srt(path.join(filmDir, 'Late Subs (2020).de.forced.srt'), 'Deutsche Worte');
  await scan(1);
  assert.deepEqual(subs('movie').map((s) => s[1]), ['de', 'en']);
  assert.match(await shown('x0'), /Deutsche Worte/);
  assert.match(await shown('x1'), /English words/);

  const english = path.join(filmDir, 'Late Subs (2020).en.srt');
  srt(english, 'Corrected words');
  fs.utimesSync(english, new Date(), new Date(Date.now() + 5000));
  assert.match(await shown('x1'), /Corrected words/);

  fs.rmSync(path.join(filmDir, 'Late Subs (2020).de.forced.srt'));
  await scan(1);
  assert.deepEqual(subs('movie').map((s) => s[1]), ['en']);
  assert.match(await shown('x0'), /Corrected words/);
});

test('an episode picks up subtitles added after it, also in a Subs folder', { skip }, async () => {
  assert.deepEqual(subs('episode'), []);
  srt(path.join(seasonDir, 'Some Show - S01E01 - Pilot.srt'), 'One');
  srt(path.join(seasonDir, 'Subs', 'Some Show - S01E01 - Pilot.fr.srt'), 'Deux');
  await scan(2);
  assert.deepEqual(subs('episode').map((s) => s[1]), [null, 'fr']);
});

test("a folder that can't be read says nothing about its subtitles", async () => {
  assert.equal(await sidecarSubtitles(new DirCache(), path.join(tmp, 'gone', 'Film.mkv')), null);
});
