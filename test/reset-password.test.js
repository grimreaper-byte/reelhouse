// The server's reset-password command (server/cli/reset-password.js), for a forgotten admin password: run as its own
// process against a made-up data folder, its answers piped in. It changes only the account asked for, signs it out
// everywhere only when told to, refuses a password given on the command line, and changes nothing when the passwords
// don't match, are too short, or the account doesn't exist.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-reset-pw-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run, get, all } = await import('../server/db.js');
const { hashPassword, verifyPassword, setPassword } = await import('../server/auth.js');

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'cli', 'reset-password.js');
const dbFile = path.join(dataDir, 'reelhouse.db');

/** Runs the command with [args], [lines] piped in as its answers; the database is closed meanwhile, as a server's own
 * would be busy elsewhere. Returns { code, out }. */
function reset(args, lines, data = dataDir) {
  closeDb();
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
    input: lines.map((l) => `${l}\n`).join(''), env: { ...process.env, REELHOUSE_DATA: data }, encoding: 'utf8', timeout: 30000,
  });
  openDb(dbFile);
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const hashOf = (name) => get('SELECT password_hash FROM users WHERE username = ?', name).password_hash;
const sessionsOf = (name) => get('SELECT COUNT(*) AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.username = ?', name).n;

before(async () => {
  openDb(dbFile);
  const t = Date.now();
  run('INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, ?, ?, 1, ?)', 'Admin', await hashPassword('the old admin password'), t);
  run('INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (2, ?, ?, 0, ?)', 'viewer', await hashPassword('the old viewer password'), t);
  for (const [token, userId] of [['a1', 1], ['a2', 1], ['v1', 2]]) {
    run('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)', token, userId, t, t, t + 86400000);
  }
});

after(() => {
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('the admin gets a new password; still signed in elsewhere unless asked', async () => {
  const before = hashOf('viewer');
  const r = reset([], ['admin', 'a brand new password', 'a brand new password', 'n']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Accounts on this Reelhouse: Admin \(admin\), viewer/);
  assert.match(r.out, /The password for Admin \(admin\) has been changed/, 'any case of the username, as signing in');
  assert.ok(await verifyPassword('a brand new password', hashOf('Admin')));
  assert.ok(!(await verifyPassword('the old admin password', hashOf('Admin'))));
  assert.equal(sessionsOf('Admin'), 2, 'not signed out');
  assert.equal(hashOf('viewer'), before, 'nobody else changed');
  assert.doesNotMatch(r.out, /a brand new password/, 'the password is never shown');
});

test('signed out on every device when asked (or told with --sign-out); other accounts stay signed in', async () => {
  let r = reset(['Admin'], ['another new password', 'another new password', 'yes']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Signed out on 2 devices/);
  assert.equal(sessionsOf('Admin'), 0);
  assert.equal(sessionsOf('viewer'), 1);
  r = reset(['viewer', '--sign-out'], ['the viewer new one', 'the viewer new one']);
  assert.equal(r.code, 0, r.out);
  assert.equal(sessionsOf('viewer'), 0);
  assert.ok(await verifyPassword('the viewer new one', hashOf('viewer')));
});

test('nothing changes when the passwords differ, are too short, or the account is unknown', async () => {
  const was = hashOf('Admin');
  let r = reset(['Admin'], ['one long password', 'one long passwork']);
  assert.equal(r.code, 1);
  assert.match(r.out, /don't match: nothing changed/);
  r = reset(['Admin'], ['short', 'short']);
  assert.equal(r.code, 1);
  assert.match(r.out, /at least 8 characters/);
  r = reset([], ['nobody']);
  assert.equal(r.code, 1);
  assert.match(r.out, /no account called "nobody"/);
  r = reset(['Admin'], []);
  assert.equal(r.code, 1, 'no answers piped in');
  assert.equal(hashOf('Admin'), was);
});

test('a password on the command line is refused; no database there says where to run it', () => {
  const was = hashOf('Admin');
  let r = reset(['Admin', 'hunter2hunter2'], []);
  assert.equal(r.code, 2);
  assert.match(r.out, /the password is asked for/);
  assert.equal(hashOf('Admin'), was);
  r = reset(['--frobnicate'], []);
  assert.equal(r.code, 2);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-reset-none-'));
  r = reset([], [], empty);
  assert.equal(r.code, 2);
  assert.match(r.out, /no Reelhouse database at/);
  assert.equal(fs.readdirSync(empty).length, 0, 'nothing made there');
  fs.rmSync(empty, { recursive: true, force: true });
});

test('setPassword checks the password and ends sessions only when asked', async () => {
  await assert.rejects(setPassword(1, 'short'), /at least 8 characters/);
  const t = Date.now();
  run('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES (?, 1, ?, ?, ?)', 'a3', t, t, t + 86400000);
  assert.equal(await setPassword(1, 'yet another one', { signOut: false }), 0);
  assert.equal(sessionsOf('Admin'), 1);
  assert.equal(await setPassword(1, 'and one more time', { signOut: true }), 1);
  assert.equal(all('SELECT * FROM sessions WHERE user_id = 1').length, 0);
});

// The hidden prompt reads keys itself (server/cli/keys.js).
test('at a prompt, keys that send escape sequences (arrows, Delete, Home, F keys, Alt) type nothing', async () => {
  const { typeKeys } = await import('../server/cli/keys.js');
  const ESC = String.fromCharCode(27);
  const type = (...chunks) => chunks.reduce((r, c) => (r.end ? r : typeKeys(r.text, c)), { text: '', echo: '', end: null });
  // The audit of 5 December: Left then on typing, at the hidden prompt, made "secret[Dword".
  assert.equal(type('secret', `${ESC}[D`, 'word', '\r').text, 'secretword');
  for (const key of [`${ESC}[A`, `${ESC}[3~`, `${ESC}[H`, `${ESC}OP`, `${ESC}[1;5C`, `${ESC}x`, `${ESC}[200~`]) {
    assert.deepEqual(type('ab', key, 'c', '\r'), { text: 'abc', echo: '', end: 'enter' }, JSON.stringify(key));
  }
  assert.equal(type('abc\b', '\u007f', 'd\r').text, 'ad', 'Backspace (either key) takes one back');
  assert.equal(typeKeys('ab', 'c\u007f').echo, 'c\b \b', 'shown when the prompt isn’t hidden');
  assert.equal(type('pässwörd', '\n').text, 'pässwörd');
  assert.equal(type('x', '\u0003').end, 'cancel');
  assert.equal(type('x', '\u0004').end, null, 'Ctrl+D cancels only an empty line');
  assert.equal(type('\u0004').end, 'cancel');
  assert.equal(type('pw\rmore').text, 'pw', 'what comes after Enter is left');
});
