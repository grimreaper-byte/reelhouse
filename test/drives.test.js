// Asking about files on a drive or share that has gone away (server/lib/drives.js): the server goes on answering, one
// question at a time is left hanging per drive, and nobody waits longer than the limit.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { driveOf, statSoon } from '../server/lib/drives.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-drives-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a file that’s there, a folder, one that isn’t there, and no path at all', async () => {
  const file = path.join(dir, 'film.mkv');
  fs.writeFileSync(file, 'xxxx');
  assert.equal((await statSoon(file)).size, 4);
  assert.equal((await statSoon(dir)).isDirectory(), true);
  assert.equal(await statSoon(path.join(dir, 'gone.mkv')), null);
  assert.equal(await statSoon(null), null);
  assert.equal((await Promise.all(Array.from({ length: 50 }, () => statSoon(file)))).every((st) => st?.size === 4), true);
});

test('a drive that doesn’t answer: the first waits the limit, the rest hear at once, and it’s asked one thing only', async () => {
  let asked = 0;
  let answer;
  const stat = () => {
    asked++;
    return new Promise((resolve) => { answer = resolve; });
  };
  const file = path.join(dir, 'film.mkv');
  const timed = async (waitMs) => {
    const t = performance.now();
    const st = await statSoon(file, { waitMs, stat });
    return { st, ms: performance.now() - t };
  };
  // Several at the same moment (a page of pictures).
  const first = await Promise.all([timed(150), timed(150), timed(150)]);
  assert.deepEqual(first.map((r) => r.st), [null, null, null]);
  assert.ok(first.every((r) => r.ms > 100 && r.ms < 2000), JSON.stringify(first));
  const later = await timed(150);
  assert.equal(later.st, null);
  assert.ok(later.ms < 50, `${later.ms} ms`);
  assert.equal(asked, 1);

  // It answers after all: questions are asked again.
  answer({ size: 1 });
  await new Promise((r) => setImmediate(r));
  assert.equal((await statSoon(file, { waitMs: 150, stat: async () => ({ size: 9 }) })).size, 9);
});

test('a slow drive (a disk waking up) is waited for, and those who asked meanwhile get their own answers', async () => {
  const slow = (size) => () => new Promise((r) => { setTimeout(() => r({ size }), 80); });
  const file = path.join(dir, 'film.mkv');
  const [a, b] = await Promise.all([statSoon(file, { waitMs: 2000, stat: slow(1) }), statSoon(file, { waitMs: 2000, stat: slow(2) })]);
  assert.deepEqual([a.size, b.size], [1, 2]);
});

test('which drive a file is on', { skip: process.platform !== 'win32' }, () => {
  assert.equal(driveOf('C:/Films/a.mkv'), 'c:\\');
  assert.equal(driveOf('\\\\NAS\\Films\\Heat (1995)\\a.mkv'), '\\\\nas\\films\\');
  assert.equal(driveOf('\\\\nas\\films\\b.mkv'), driveOf('\\\\NAS\\Films\\c.mkv'));
});

test('which mount a file is on', { skip: process.platform !== 'linux' }, () => {
  assert.equal(driveOf('/proc/self/status'), '/proc');
  assert.equal(driveOf('/no-such-folder/a.mkv'), '/');
});
