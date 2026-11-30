// Which episodes a scan calls new (server/scanner, for Skip intro's "Also listen to new episodes as soon as they're
// added"): those it finds in a library folder that had media before the scan. A new library's first scan, a folder
// newly added to a library (a newly mapped drive) and a new server's first scan find none: what's in them waits for
// the window or Analyse now. Scans real (tiny, generated) videos; skipped when ffmpeg isn't installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openDb, closeDb, run, get } from '../server/db.js';
import { onScanComplete, queueScan, scanStatus } from '../server/scanner/index.js';

let skip = false;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  skip = 'no ffmpeg';
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reelhouse-new-eps-'));
const driveA = path.join(tmp, 'TV');
const driveB = path.join(tmp, 'TV on a new drive');
const episode = (drive, show, name) => path.join(drive, show, 'Season 01', `${show} - ${name}.mkv`);

function makeVideo(f) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]);
}

let reported = null;
/** Scans the library; resolves the titles of the episodes the scan called new. */
async function scan() {
  reported = null;
  queueScan(1);
  for (let i = 0; i < 400 && reported == null; i++) await new Promise((r) => setTimeout(r, 25));
  for (let i = 0; i < 200 && (scanStatus().running || scanStatus().queue.length); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(reported, 'the scan finished');
  return reported.map((id) => path.basename(get('SELECT file_path FROM items WHERE id = ?', id).file_path)).sort();
}

before(() => {
  if (skip) return;
  openDb(':memory:');
  onScanComplete(async (libraryId, progress, newEpisodes) => {
    reported = newEpisodes;
  });
  makeVideo(episode(driveA, 'Show X', 'S01E01'));
  makeVideo(episode(driveA, 'Show X', 'S01E02'));
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'TV', 'show', ?, ?)", JSON.stringify([driveA]), Date.now());
});

after(() => {
  onScanComplete(null);
  if (!skip) closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('only what turns up in a folder that already had media counts as new episodes', { skip }, async () => {
  assert.deepEqual(await scan(), [], "a new library's first scan: nothing new, all of it waits for the window");
  makeVideo(episode(driveA, 'Show X', 'S01E03'));
  makeVideo(episode(driveA, 'Show Z', 'S01E01'));
  assert.deepEqual(await scan(), ['Show X - S01E03.mkv', 'Show Z - S01E01.mkv'], 'added to the same drive: new (a new show too)');
  assert.deepEqual(await scan(), [], 'found again: not new again');
  // A newly mapped drive added to the library: what's on it waits.
  makeVideo(episode(driveB, 'Show Y', 'S01E01'));
  run('UPDATE libraries SET paths = ? WHERE id = 1', JSON.stringify([driveA, driveB]));
  assert.deepEqual(await scan(), [], 'a new folder in the library: nothing new');
  makeVideo(episode(driveB, 'Show Y', 'S01E02'));
  assert.deepEqual(await scan(), ['Show Y - S01E02.mkv'], 'after its first scan, that drive is known too');
});
