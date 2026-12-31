// Pictures made from files next to the films (server/media/images.js): only the widths the apps ask for are made, each
// appears under its name once it's whole, and those nobody looks at any more are removed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-pictures-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb } = await import('../server/db.js');
const { resolveLocalImage, resolveItemImage, sweepPictures } = await import('../server/media/images.js');
const { updateSettings } = await import('../server/settings.js');

const poster = path.join(dataDir, 'poster.png');
const made = path.join(dataDir, 'cache', 'images', 'local');
const DAY = 24 * 3600 * 1000;
let skip = false;

before(() => {
  openDb(':memory:');
  try {
    // Noise, so the file is over the size from which pictures are resized.
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'nullsrc=s=800x1200,geq=random(1)*255:128:128', '-frames:v', '1', poster]);
    assert.ok(fs.statSync(poster).size > 150 * 1024);
  } catch (err) {
    if (err.code === 'ENOENT') skip = true;
    else throw err;
  }
});

after(() => {
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('any width gets the next of the apps’ widths, so made-up ones make no more files', async (t) => {
  if (skip) return t.skip('no ffmpeg');
  const files = new Set();
  for (const width of [150, 151.5, 160, 161, 200, 239.99, 240, 1000, 1000.1, 1000.01, 1000.001, 1280, 1281, 1920, 2500, 3840]) {
    files.add(await resolveLocalImage(poster, width));
  }
  assert.equal(files.size, 4, '160, 240, 1280 and 1920');
  assert.deepEqual(fs.readdirSync(made).sort(), [...files].map((f) => path.basename(f)).sort(), 'and nothing half made is left');
  assert.equal(await resolveLocalImage(poster, null), poster);
});

test('a picture that can’t be made leaves nothing under its name', async (t) => {
  if (skip) return t.skip('no ffmpeg');
  const broken = path.join(dataDir, 'broken.png');
  fs.writeFileSync(broken, Buffer.alloc(200 * 1024, 1));
  const before = fs.readdirSync(made).length;
  assert.equal(await resolveLocalImage(broken, 320), broken, 'as it is');
  assert.equal(fs.readdirSync(made).length, before);
});

// A script that stops halfway stands in for ffmpeg; Windows would need a real program for it.
test('a picture cut off halfway isn’t shown from then on: it’s made again', { skip: process.platform === 'win32' }, async (t) => {
  if (skip) return t.skip('no ffmpeg');
  const half = path.join(dataDir, 'ffmpeg-half');
  fs.writeFileSync(half, '#!/bin/sh\nfor last; do :; done\nprintf "half a picture" > "$last"\nexit 1\n', { mode: 0o755 });
  const other = path.join(dataDir, 'other.png');
  fs.copyFileSync(poster, other);
  updateSettings({ ffmpegPath: half });
  try {
    await resolveLocalImage(other, 480);
  } finally {
    updateSettings({ ffmpegPath: '' });
  }
  const file = await resolveLocalImage(other, 480);
  assert.notEqual(file, other);
  assert.ok(fs.statSync(file).size > 1000, 'a whole picture');
  fs.rmSync(file);
});

test('pictures nobody has looked at for 60 days are removed; one that’s looked at stays', async (t) => {
  if (skip) return t.skip('no ffmpeg');
  const [small, big] = [await resolveLocalImage(poster, 160), await resolveLocalImage(poster, 1920)];
  const old = new Date(Date.now() - 100 * DAY);
  for (const name of fs.readdirSync(made)) fs.utimesSync(path.join(made, name), old, old);
  assert.equal(await resolveLocalImage(poster, 160), small); // looked at
  assert.equal(Math.round(fs.statSync(small).mtimeMs / 1000), Math.round(old.getTime() / 1000), 'its date stays, so browsers keep theirs');
  assert.equal(await sweepPictures(), 3);
  assert.deepEqual(fs.readdirSync(made), [path.basename(small)]);
  assert.equal(await resolveLocalImage(poster, 1920), big, 'made again when needed');
  assert.ok(fs.existsSync(big));
});

test('a film’s picture made earlier shows while its drive is away', async () => {
  const frames = path.join(dataDir, 'cache', 'images', 'frames');
  fs.mkdirSync(frames, { recursive: true });
  fs.writeFileSync(path.join(frames, '7-123.jpg'), 'x');
  const film = { id: 7, type: 'movie', file_path: path.join(dataDir, 'unplugged', 'film.mkv'), file_mtime: 123, duration: 60 };
  assert.equal(await resolveItemImage(film, 'poster', 320), path.join(frames, '7-123.jpg'));
  assert.equal(await resolveItemImage({ ...film, id: 8 }, 'poster', 320), null);
});
