// Small protections found by the audit of 31 December 2026: what may be set as ffmpeg, names that would fake a line in
// the log, keys kept out of it, odd values answered as mistakes, and the database readable by Reelhouse only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-hardening-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get, all } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { getSetting } = await import('../server/settings.js');
const { logger, recentLogs } = await import('../server/lib/log.js');
const { cardColumns, cardRows, serializeItem } = await import('../server/items.js');
const { ratingSql } = await import('../server/ratings.js');
const { watchedByOthers } = await import('../server/hubs.js');

let server;
let base;
let token;
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
async function call(method, p, body, as = token) {
  const res = await fetch(base + p, { method, headers: { ...H, ...(as ? { authorization: `Bearer ${as}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const signIn = (device) => call('POST', '/api/auth/device', { username: 'alex', password: 'correct horse', device }, null);

before(async () => {
  openDb(':memory:');
  const t = Date.now();
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'alex', ?, 1, ?)", await hashPassword('correct horse'), t);
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (2, 'sam', 'x', 0, ?)", t);
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'Films', 'movie', '[]', ?), (2, 'TV', 'show', '[]', ?)", t, t);
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await signIn('test')).data.token;
});

after(() => {
  server?.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('only ffmpeg can be set as ffmpeg', async () => {
  const put = (update) => call('PUT', '/api/settings', update);
  // Another program, by its own name: it isn't even started.
  let r = await put({ ffmpegPath: process.execPath });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /must end in the program itself/);
  // Another program, called ffmpeg.
  const fake = path.join(dataDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  fs.copyFileSync(process.execPath, fake);
  fs.chmodSync(fake, 0o755);
  r = await put({ ffmpegPath: fake });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /isn't ffmpeg/);
  // One that isn't there.
  r = await put({ ffprobePath: path.join(dataDir, 'nowhere', 'ffprobe') });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /couldn't be run/);
  if (process.platform === 'win32') {
    r = await put({ ffmpegPath: '\\\\192.0.2.10\\tools\\ffmpeg.exe' });
    assert.match(r.data.error, /not on a network share/);
  }
  assert.equal(getSetting('ffmpegPath'), '');

  let real;
  try {
    real = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
  } catch {
    return; // not installed here
  }
  r = await put({ ffmpegPath: ` ${real} `, ffprobePath: '' });
  assert.equal(r.status, 200, r.data.error);
  assert.equal(getSetting('ffmpegPath'), real);
  assert.equal((await put({ ffmpegPath: 'ffmpeg' })).status, 200, 'by its name, found on the PATH');
  assert.equal((await put({ ffmpegPath: '' })).status, 200);
});

test('a line break in a device’s name doesn’t make a line of its own', async () => {
  const r = await signIn('TV\r\n2026-12-31 12:00:00 INFO  [auth] made up\u0007');
  assert.equal(r.status, 200);
  const names = all('SELECT device FROM sessions').map((s) => s.device);
  assert.ok(names.includes('TV 2026-12-31 12:00:00 INFO [auth] made up'), JSON.stringify(names));
  assert.equal((await signIn('\n\t ')).status, 400, 'nothing left of it');
});

test('the log: further lines are indented, control characters go', () => {
  logger('test').info('User "a\n2026-12-31 12:00:00 INFO  [auth] made up" \u001b[2Jstarted', new Error('one\r\ntwo'));
  const { msg } = recentLogs(1)[0];
  assert.ok(msg.split('\n').slice(1).every((line) => line.startsWith('    ')), msg);
  assert.doesNotMatch(msg, /[\u0000-\u0009\u000b-\u001f]/);
  assert.match(msg, /two/);
});

test('a key in a media address stays out of the log when something goes wrong', () => {
  const answer = createApp().router.stack.find((l) => l.handle.length === 4).handle; // the one errors end up at
  answer(new Error('on purpose'), { method: 'GET', originalUrl: '/api/stream/1?token=secret-one&x=1&X-Reelhouse-Token=secret-two' }, { headersSent: true }, () => {});
  const { msg } = recentLogs(1)[0];
  assert.match(msg, /\/api\/stream\/1\?token=…&x=1&X-Reelhouse-Token=…/);
  assert.doesNotMatch(msg, /secret/);
});

test('odd values are answered as mistakes, not as server errors', async () => {
  for (const username of [5, { a: 1 }, ['x'], null, true]) {
    const r = await call('PATCH', '/api/users/2', { username });
    assert.equal(r.status, 400, JSON.stringify(username));
  }
  assert.equal(get('SELECT username FROM users WHERE id = 2').username, 'sam');
  assert.equal((await call('PATCH', '/api/users/2', { username: ' sam ' })).status, 200);
  assert.equal((await call('POST', '/api/libraries', { name: 5, type: 'movie', paths: [path.join(dataDir, 'nowhere')] })).status, 400);
  assert.equal((await call('POST', '/api/libraries', { type: 'movie', paths: [dataDir] })).status, 400);
});

test('cards made from a list’s columns are the same as from whole rows', () => {
  const t = 1000;
  const add = (fields) => {
    const row = { library_id: 2, sort_title: fields.title.toLowerCase(), added_at: t, updated_at: t, overview: 'About it', year: 2001, rating: 7.5,
      content_rating: 'PG', backdrop: 'tmdb:/b.jpg', width: 1920, height: 800, duration: 1500, air_date: '2001-01-02', cast_json: '[{"name":"A"}]', media_json: '{}', ...fields };
    run(`INSERT INTO items (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
  };
  add({ id: 1, library_id: 1, type: 'movie', title: 'Film', file_path: 'C:/m/1.mkv' });
  add({ id: 2, library_id: 1, type: 'movie', title: 'Film', file_path: 'C:/m/2.mkv', version_of: 1 });
  add({ id: 3, type: 'show', title: 'Show' });
  add({ id: 4, type: 'season', title: 'Season 1', parent_id: 3, show_id: 3, season_number: 1 });
  add({ id: 5, type: 'episode', title: 'One', parent_id: 4, show_id: 3, season_number: 1, episode_number: 1, episode_end: 2, file_path: 'C:/m/5.mkv' });
  for (const id of [1, 2, 3, 4, 5]) {
    const whole = serializeItem(get('SELECT * FROM items WHERE id = ?', id));
    assert.deepEqual(serializeItem(get(`SELECT ${cardColumns('i')} FROM items i WHERE id = ?`, id)), whole);
  }
  assert.deepEqual(cardRows([5, 99, 1, 3]).map((r) => r.id), [5, 1, 3]);
  assert.deepEqual(cardRows([]), []);
});

test('removing a title finds its watch history by an index; counts and title searches use theirs', () => {
  const plan = (sql, ...args) => all(`EXPLAIN QUERY PLAN ${sql}`, ...args).map((r) => r.detail).join(' | ');
  assert.match(plan('SELECT * FROM user_state WHERE item_id = ?', 1), /USING INDEX user_state_item/);
  assert.match(plan("SELECT show_id, COUNT(*) FROM items WHERE type = 'episode' AND show_id IN (3) GROUP BY show_id"), /COVERING INDEX items_counts/);
  const titles = (rated) => plan(`SELECT id FROM items i WHERE +library_id IN (1, 2) AND +type IN ('movie', 'show', 'episode') AND +version_of IS NULL
    AND (title LIKE ? OR original_title LIKE ?) AND ${rated} ORDER BY sort_title LIMIT 150`, '%a%', '%a%');
  assert.match(titles('1'), /COVERING INDEX items_titles/);
  assert.match(titles(ratingSql({ contentLimit: { maxAge: 12, allowUnrated: false } })), /COVERING INDEX items_titles/, 'with a content rating limit too');
  // The lists it isn't for keep theirs.
  for (const order of ['i.sort_title', 'i.added_at DESC LIMIT 24']) {
    assert.match(plan(`SELECT * FROM items i WHERE i.library_id = 1 AND i.type = 'movie' AND i.version_of IS NULL ORDER BY ${order}`), /items_lib_type_added/);
  }
});

test('Watched by Others starts from what was watched, not from every title', () => {
  const seen = [];
  const prepare = DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare = function spy(sql) {
    seen.push(sql);
    return prepare.call(this, sql);
  };
  try {
    watchedByOthers({ id: 1 }, [1, 2]);
  } finally {
    DatabaseSync.prototype.prepare = prepare;
  }
  const sql = seen.find((s) => s.includes('share_watching'));
  assert.match(all(`EXPLAIN QUERY PLAN ${sql}`, 1, 1, 2, 0)[0].detail, /us USING INDEX user_state_updated/);
});

test('the database is for Reelhouse’s own user only', { skip: process.platform === 'win32' }, () => {
  const file = path.join(dataDir, 'made.db');
  const mode = (f) => (fs.statSync(f).mode & 0o777).toString(8);
  const again = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `
    import fs from 'node:fs';
    const { openDb, run } = await import(${JSON.stringify(new URL('../server/db.js', import.meta.url).href)});
    process.umask(0o022);
    const modes = () => ['', '-wal', '-shm'].map((x) => (fs.statSync(${JSON.stringify(file)} + x).mode & 0o777).toString(8)).join(' ');
    openDb(${JSON.stringify(file)});
    run("INSERT INTO settings (key, value) VALUES ('a', '1')");
    console.log(modes());
    for (const x of ['', '-wal', '-shm']) fs.chmodSync(${JSON.stringify(file)} + x, 0o644); // one from before
    openDb(${JSON.stringify(file)});
    console.log(modes());
  `], { encoding: 'utf8' });
  assert.equal(again.trim(), '600 600 600\n600 600 600');
  assert.equal(mode(file), '600');
});
