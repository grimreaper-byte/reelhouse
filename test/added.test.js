// "New film", "New episode" (server/added.js): what everyone's open apps are told after a scan, and what isn't new.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { openDb, closeDb, get, run, tx } from '../server/db.js';
import { loadUser } from '../server/auth.js';
import { openEventStream } from '../server/events.js';
import { announceAdded, identitiesOf, MOST_NOTES } from '../server/added.js';
import { onScanComplete, queueScan, scanStatus } from '../server/scanner/index.js';

const t = Date.now();
before(() => {
  openDb(':memory:');
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'Films', 'movie', '[]', ?), (2, 'TV', 'show', '[]', ?)", t, t);
  run(`INSERT INTO users (id, username, password_hash, is_admin, library_access, max_age, allow_unrated, created_at) VALUES
    (1, 'admin', 'x', 1, NULL, NULL, 0, ?), (2, 'telly', 'x', 0, '[2]', NULL, 0, ?), (3, 'kid', 'x', 0, NULL, 12, 0, ?)`, t, t, t);
});
after(() => closeDb());

let next = 100;
function add(fields) {
  const id = next++;
  const row = { id, library_id: 1, type: 'movie', sort_title: String(fields.title || '').toLowerCase(), added_at: t, updated_at: 7, ...fields };
  const cols = Object.keys(row);
  run(`INSERT INTO items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => row[c]));
  return id;
}
const show = (title, more = {}) => add({ library_id: 2, type: 'show', title, ...more });
function episode(showId, season, number, title, more = {}) {
  return add({ library_id: 2, type: 'episode', show_id: showId, parent_id: showId, season_number: season, episode_number: number, title, ...more });
}

/** What each person's apps are told while [fn] runs: their notes, or null. */
function told(fn, users = [1]) {
  const streams = users.map((id) => {
    const req = new EventEmitter();
    const chunks = [];
    openEventStream(req, { writeHead() {}, write: (s) => chunks.push(s), end() {} }, () => loadUser(id));
    return { req, chunks };
  });
  fn();
  const heard = streams.map(({ req, chunks }) => {
    req.emit('close');
    const events = chunks.filter((c) => c.startsWith('event: added\n')).map((c) => JSON.parse(c.split('\ndata: ')[1]));
    assert.ok(events.length <= 1);
    return events[0]?.notes ?? null;
  });
  return users.length === 1 ? heard[0] : heard;
}

test('a film: its name, its year and its poster', () => {
  const id = add({ title: 'Agent 327', year: 2017, tmdb_id: 1 });
  assert.deepEqual(told(() => announceAdded(1, [id])), [
    { heading: 'New film', title: 'Agent 327', text: '2017', image: `/api/images/${id}/poster?v=7` },
  ]);
});

test('an episode goes by its show; several of a show are one note', () => {
  const s = show('Caminandes');
  episode(s, 1, 1, 'Llama Drama');
  const two = episode(s, 1, 2, 'Gran Dillama');
  const image = `/api/images/${s}/poster?v=7`;
  assert.deepEqual(told(() => announceAdded(2, [two])), [
    { heading: 'New episode', title: 'Caminandes', image, text: 'S1 · E2 · Gran Dillama' },
  ]);
  const three = episode(s, 1, 3, 'Episode 3');
  assert.equal(told(() => announceAdded(2, [three]))[0].text, 'S1 · E3', "a name that's only the number isn't repeated");
  const more = [episode(s, 2, 1, 'A'), episode(s, 2, 2, 'B')];
  assert.deepEqual(told(() => announceAdded(2, more)), [{ heading: '2 new episodes', title: 'Caminandes', image, text: 'Season 2' }]);
  const spread = [episode(s, 0, 1, 'C'), episode(s, 3, 1, 'D')];
  assert.equal(told(() => announceAdded(2, spread))[0].text, '2 seasons');
  const special = episode(s, 0, 2, 'E');
  assert.equal(told(() => announceAdded(2, [special]))[0].text, 'Special · E2 · E');
  const daily = episode(s, 2026, null, 'The one of 12 December');
  assert.equal(told(() => announceAdded(2, [daily]))[0].text, 'The one of 12 December');
});

test('a show that had nothing here before is a new show', () => {
  const s = show('Pilot Light');
  const one = episode(s, 1, 1, 'A');
  assert.deepEqual(told(() => announceAdded(2, [one])).map((n) => [n.heading, n.title, n.text]), [['New show', 'Pilot Light', '1 episode']]);
  const other = show('Long Runner');
  const ids = [episode(other, 1, 1, 'A'), episode(other, 1, 2, 'B'), episode(other, 2, 1, 'C')];
  assert.equal(told(() => announceAdded(2, ids))[0].text, '2 seasons · 3 episodes');
});

test('many at once: a few notes, and the last counts the rest', () => {
  const films = Array.from({ length: 6 }, (_, i) => add({ title: `Film ${i}`, year: 2000 + i }));
  const s = show('Extra');
  const notes = told(() => announceAdded(1, [...films]));
  assert.equal(notes.length, MOST_NOTES);
  assert.deepEqual(notes.slice(0, 3).map((n) => n.title), ['Film 0', 'Film 1', 'Film 2']);
  assert.deepEqual(notes.at(-1), { heading: 'Also new', title: '3 more films', text: '', image: null });
  // As many as fit are all named.
  assert.deepEqual(told(() => announceAdded(1, films.slice(0, 4))).map((n) => n.title), ['Film 0', 'Film 1', 'Film 2', 'Film 3']);
  const ep = episode(s, 1, 1, 'A');
  assert.equal(told(() => announceAdded(1, [...films.slice(0, 4), ep])).at(-1).title, '1 more film and 1 show');
});

test('an episode that came in two files at once is one episode', () => {
  const s = show('Twice Told');
  episode(s, 1, 1, 'A');
  assert.equal(told(() => announceAdded(2, [episode(s, 1, 2, 'B'), episode(s, 1, 2, 'B in HD')]))[0].text, 'S1 · E2 · B');
  const other = show('Twice New');
  const ids = [1, 2].flatMap((n) => [episode(other, 1, n, `Part ${n}`), episode(other, 1, n, `Part ${n} in HD`)]);
  assert.equal(told(() => announceAdded(2, ids))[0].text, '2 episodes');
});

test('thousands at once are told of without holding everything else up', () => {
  const ids = [];
  tx(() => {
    for (let n = 0; n < 80; n++) {
      const s = show(`Big ${n}`);
      for (let e = 1; e <= 50; e++) ids.push(episode(s, 1, e, `E${e}`));
    }
  });
  announceAdded(2, ids.slice(0, 10)); // its queries made ready
  const started = performance.now();
  const notes = told(() => announceAdded(2, ids));
  const ms = performance.now() - started;
  assert.equal(notes.at(-1).title, '77 more shows');
  assert.ok(ms < 1000, `4,000 episodes took ${ms.toFixed(0)} ms`);
});

test('everyone hears only of what they may see', () => {
  const grown = add({ title: 'Grown-ups', year: 2020, content_rating: '18' });
  const family = add({ title: 'Family', year: 2020, content_rating: 'PG' });
  const unrated = add({ title: 'Unrated', year: 2020 });
  const heard = told(() => announceAdded(1, [grown, family, unrated]), [1, 2, 3]);
  assert.deepEqual(heard.map((notes) => notes && notes.map((n) => n.title)), [['Grown-ups', 'Family', 'Unrated'], null, ['Family']]);
  assert.equal(told(() => announceAdded(1, [grown]), [3]), null, 'nothing they may see: not told at all');
});

test("another copy, a better one, or a renamed file isn't new", () => {
  const sd = add({ title: 'Cosmos', year: 2015, tmdb_id: 55 });
  const hd = add({ title: 'Cosmos', year: 2015, tmdb_id: 55 });
  // The new copy is the better one, so it's the film's main copy now; or it isn't.
  run('UPDATE items SET version_of = ? WHERE id = ?', hd, sd);
  assert.equal(told(() => announceAdded(1, [hd])), null);
  run('UPDATE items SET version_of = NULL WHERE id = ?', sd);
  run('UPDATE items SET version_of = ? WHERE id = ?', sd, hd);
  assert.equal(told(() => announceAdded(1, [hd])), null);
  assert.deepEqual(told(() => announceAdded(1, [sd, hd])).map((n) => n.title), ['Cosmos'], 'both new: the film, once');

  // Replaced in one scan: the old file went as the new one came.
  const old = add({ title: 'Spring', year: 2019, tmdb_id: 60 });
  const gone = identitiesOf([old]);
  run('DELETE FROM items WHERE id = ?', old);
  assert.equal(told(() => announceAdded(1, [add({ title: 'Spring', year: 2019 })], gone)), null);
  assert.ok(told(() => announceAdded(1, [add({ title: 'Charge', year: 2022 })], gone)), 'a different film is');

  const s = show('Sprites', { tmdb_id: 900 });
  episode(s, 1, 1, 'A');
  assert.equal(told(() => announceAdded(2, [episode(s, 1, 1, 'A again')])), null, 'a second file of an episode');
  const e2 = episode(s, 1, 2, 'B');
  const goneEpisode = identitiesOf([e2]);
  run('DELETE FROM items WHERE id = ?', e2);
  assert.equal(told(() => announceAdded(2, [episode(s, 1, 2, 'B in HD')], goneEpisode)), null);
  // The show's folder renamed: all of it comes back under a new show.
  const renamed = show('Sprites (2024)', { tmdb_id: 900 });
  assert.equal(told(() => announceAdded(2, [episode(renamed, 1, 2, 'B')], goneEpisode)), null);
});

let hasFfmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  hasFfmpeg = false;
}

test('scans: told once the metadata is in, not of a first scan, nor of a file that was renamed', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reelhouse-added-'));
  const makeVideo = (name) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=10:duration=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(tmp, name)]);
  const req = new EventEmitter();
  const heard = [];
  let follow = null; // whether the scan's 'library' event says notes come after it
  const write = (s) => {
    if (s.startsWith('event: added\n')) heard.push(JSON.parse(s.split('\ndata: ')[1]));
    if (s.startsWith('event: library\n')) follow ??= JSON.parse(s.split('\ndata: ')[1]).notes;
  };
  openEventStream(req, { writeHead() {}, write, end() {} }, () => loadUser(1));
  const scan = async () => {
    heard.length = 0;
    follow = null;
    queueScan(9);
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 25));
      if (!scanStatus().running && !scanStatus().queue.length) return heard.flatMap((e) => e.notes.map((n) => [n.heading, n.title, n.text]));
    }
    throw new Error('scan did not finish');
  };
  // Stands in for TMDB: what it calls the film is what's told; failing, the file's own name is.
  let fails = false;
  onScanComplete(async () => {
    if (fails) throw new Error('TMDB is away (this test made it so)');
    run("UPDATE items SET title = 'The Big Match' WHERE library_id = 9 AND year = 2021");
  });
  try {
    makeVideo('First (2001).mp4');
    run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (9, 'Scanned', 'movie', ?, ?)", JSON.stringify([tmp]), t);
    assert.deepEqual(await scan(), [], "a library's first scan");
    assert.equal(follow, false, 'and pages are told that no notes come, so that they say it themselves');
    makeVideo('match (2021).mp4');
    assert.deepEqual(await scan(), [['New film', 'The Big Match', '2021']]);
    assert.equal(follow, true);
    assert.deepEqual(await scan(), [], 'found again');
    fs.renameSync(path.join(tmp, 'First (2001).mp4'), path.join(tmp, 'First (2001) 1080p.mp4'));
    assert.deepEqual(await scan(), [], 'renamed');
    assert.ok(get("SELECT 1 FROM items WHERE file_path LIKE '%1080p.mp4'"), 'and it did come in');
    fails = true;
    makeVideo('Third (2022).mp4');
    assert.deepEqual(await scan(), [['New film', 'Third', '2022']], 'without its metadata');
  } finally {
    onScanComplete(null);
    req.emit('close');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
