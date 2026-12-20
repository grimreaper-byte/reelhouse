// Home's Coming soon row: what's in it, for whom, and how it does when TMDB is slow or away; and the pages of, and
// requests for, shows that aren't on the server. TMDB is answered from canned responses (no network); the server is real.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-soon-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, all, run } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { getSetting, updateSettings } = await import('../server/settings.js');
const { createApp } = await import('../server/app.js');
const { clearComingSoon, dayOf } = await import('../server/coming-soon.js');
const { clearFilmsCache } = await import('../server/films.js');
const { fulfilRequests } = await import('../server/requests.js');

const inDays = (n) => dayOf(Date.now() + n * 24 * 3600e3);
const film = (id, title, day, more = {}) => ({ id, title, release_date: inDays(day), poster_path: `/f${id}.jpg`, overview: 'About it.', ...more });
const show = (id, name, day, more = {}) => ({ id, name, first_air_date: inDays(day), poster_path: `/s${id}.jpg`, overview: 'About it.', ...more });

let TMDB;
const freshTmdb = () => ({
  '/3/discover/movie': { results: [
    film(1, 'Big Film', 10), film(2, 'Out Today', 0), film(3, 'Sooner Film', 3), film(4, 'No Poster', 5, { poster_path: null }),
    film(5, 'Not Described', 5, { overview: '' }), film(6, 'Here Already', 6), film(7, 'Previewed', -4),
  ] },
  '/3/discover/tv': { results: [show(1, 'New Show', 7), show(50, 'Show Here', 8), show(51, 'Far Off', 400)] },
  '/3/tv/1': {
    ...show(1, 'New Show', 7), original_name: 'Neue Serie', tagline: 'It starts.', vote_average: 0, genres: [{ name: 'Drama' }], created_by: [{ name: 'Jo Maker' }],
    networks: [{ name: 'Channel 9' }], backdrop_path: '/b1.jpg', credits: { cast: [{ id: 8, name: 'Sam Star', character: 'Hero' }], crew: [] },
    content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-14' }, { iso_3166_1: 'GB', rating: '15' }] },
  },
  '/3/tv/50': show(50, 'Show Here', 8),
  '/3/movie/1': {
    ...film(1, 'Big Film', 12),
    release_dates: { results: [{ iso_3166_1: 'GB', release_dates: [
      { type: 1, release_date: `${inDays(2)}T00:00:00.000Z` }, // a premiere
      { type: 4, release_date: `${inDays(60)}T00:00:00.000Z` },
      { type: 3, release_date: `${inDays(10)}T00:00:00.000Z` },
    ] }] },
  },
});

let server;
let base;
let realFetch;
let asked = [];
let failing = false;
let held = null; // a promise TMDB's answers wait for
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
const tokens = {};

async function call(who, method, p, body) {
  const headers = who ? { ...H, authorization: `Bearer ${tokens[who]}` } : H;
  const res = await realFetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const rowOf = async (who, query = '?soon=1') => (await call(who, 'GET', `/api/hubs/home${query}`)).data.hubs.find((h) => h.id === 'soon');
const titles = (hub) => hub?.items.map((i) => i.title);

before(async () => {
  openDb(':memory:');
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url);
    if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
    asked.push(u);
    if (held) await held;
    if (failing) return new Response('{}', { status: 503 });
    const body = u.searchParams.get('page') === '2' ? { results: [] } : TMDB[u.pathname];
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
  };
  const t = Date.now();
  run(`INSERT INTO libraries (id, name, type, paths, created_at) VALUES
       (1, 'Movies', 'movie', '[]', ?), (2, 'Shows', 'show', '[]', ?), (3, 'Empty', 'movie', '[]', ?)`, t, t, t);
  run(`INSERT INTO items (id, library_id, type, title, sort_title, file_path, tmdb_id, added_at, updated_at) VALUES
       (1, 1, 'movie', 'Here Already', 'here', 'C:/m/here.mkv', 6, ?, ?), (2, 2, 'show', 'Show Here', 'show', NULL, 50, ?, ?)`, t, t, t, t);
  run(`INSERT INTO items (id, library_id, type, title, sort_title, parent_id, show_id, season_number, episode_number, file_path, added_at, updated_at) VALUES
       (3, 2, 'season', 'Season 1', 's1', 2, 2, 1, NULL, NULL, ?, ?), (4, 2, 'episode', 'One', 'one', 3, 2, 1, 1, 'C:/s/one.mkv', ?, ?)`, t, t, t, t);
  const pw = await hashPassword('a long password');
  run(`INSERT INTO users (id, username, password_hash, is_admin, library_access, created_at) VALUES
       (1, 'owner', ?, 1, NULL, ?), (2, 'sam', ?, 0, NULL, ?), (3, 'jo', ?, 0, '[1]', ?), (4, 'kid', ?, 0, NULL, ?), (5, 'new', ?, 0, '[3]', ?)`,
    pw, t, pw, t, pw, t, pw, t, pw, t);
  run('UPDATE users SET max_age = 12, allow_unrated = 1 WHERE id = 4');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['owner', 'sam', 'jo', 'kid', 'new']) {
    tokens[who] = (await call(null, 'POST', '/api/auth/device', { username: who, password: 'a long password', device: 'Test' })).data.token;
  }
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

beforeEach(() => {
  clearComingSoon();
  clearFilmsCache();
  run('DELETE FROM requests');
  TMDB = freshTmdb();
  asked = [];
  failing = false;
  held = null;
  updateSettings({ tmdbApiKey: '0123456789abcdef0123456789abcdef', metadataLanguage: 'en-GB', requestsEnabled: true, requestsLimit: 0, comingSoon: true, comingSoonAllLanguages: false });
});

test('off until an admin turns it on, and then only for pages and apps that ask for it', async () => {
  updateSettings({ comingSoon: false });
  assert.equal(await rowOf('sam'), undefined);
  assert.deepEqual(asked, [], 'TMDB isn’t asked while it’s off');
  assert.equal((await call('sam', 'PUT', '/api/settings', { comingSoon: true })).status, 403, 'admins only');
  assert.equal((await call('owner', 'PUT', '/api/settings', { comingSoon: true })).status, 200);
  assert.equal(getSetting('comingSoon'), true);
  assert.ok(await rowOf('sam'));
  assert.equal(await rowOf('sam', ''), undefined, 'an older app isn’t sent cards it can’t open');
  assert.equal(await rowOf('sam', '?channels=1'), undefined);
});

test('films and shows still to come that aren’t on the server, the next one out first', async () => {
  const row = await rowOf('sam');
  assert.deepEqual([row.title, row.style], ['Coming soon', 'poster']);
  assert.deepEqual(titles(row), ['Sooner Film', 'New Show', 'Big Film']);
  assert.deepEqual(row.items[1], {
    type: 'show', tmdbId: 1, title: 'New Show', year: Number(inDays(7).slice(0, 4)), airDate: inDays(7),
    images: { poster: '/api/tmdb-image/poster/s1.jpg', backdrop: null, thumb: null },
  });
  // Jo can't open the shows library, so for them its show isn't there. It goes last on Home.
  const jo = (await call('jo', 'GET', '/api/hubs/home?soon=1')).data.hubs;
  assert.equal(jo.at(-1).id, 'soon');
  assert.deepEqual(titles(jo.at(-1)), ['Sooner Film', 'New Show', 'Show Here', 'Big Film']);
});

test('TMDB is asked for the country’s cinemas and for new shows, once for everyone', async () => {
  await Promise.all([rowOf('sam'), rowOf('jo')]);
  await rowOf('owner');
  assert.equal(asked.length, 4, 'two pages each of films and shows');
  const films = asked.find((u) => u.pathname === '/3/discover/movie').searchParams;
  assert.deepEqual(['region', 'with_release_type', 'release_date.gte', 'language'].map((k) => films.get(k)), ['GB', '2|3', inDays(1), 'en-GB']);
  const shows = asked.find((u) => u.pathname === '/3/discover/tv').searchParams;
  assert.equal(shows.get('first_air_date.gte'), inDays(1));
  assert.ok(shows.get('first_air_date.lte') > inDays(80));
});

test('at most twelve of each, the most popular ones', async () => {
  TMDB['/3/discover/movie'].results = Array.from({ length: 20 }, (_, i) => film(100 + i, `Film ${i}`, 40 - i));
  const row = await rowOf('sam');
  assert.equal(row.items.filter((i) => i.type === 'movie').length, 12);
  assert.ok(titles(row).includes('Film 0') && !titles(row).includes('Film 12'));
});

test('a title is found by its TMDB id without reading the whole library', () => {
  const plan = all('EXPLAIN QUERY PLAN SELECT id, library_id, version_of FROM items WHERE type = ? AND tmdb_id = ?', 'movie', 6);
  assert.deepEqual(plan.map((r) => r.detail), ['SEARCH items USING INDEX items_tmdb (tmdb_id=?)']);
});

test('who doesn’t get it: a content rating limit, no TMDB key, nothing on Home', async () => {
  assert.equal(await rowOf('kid'), undefined);
  assert.deepEqual((await call('new', 'GET', '/api/hubs/home?soon=1')).data.hubs, [], 'an empty Home says what to do about it');
  updateSettings({ tmdbApiKey: '' });
  assert.equal(await rowOf('sam'), undefined);
  assert.deepEqual(asked, []);
});

test('TMDB away: Home does without the row, and isn’t held up by asking again each time', async () => {
  failing = true;
  const { status, data } = await call('sam', 'GET', '/api/hubs/home?soon=1');
  assert.equal(status, 200);
  assert.ok(data.hubs.length && !data.hubs.some((h) => h.id === 'soon'));
  const before = asked.length;
  await rowOf('sam');
  assert.equal(asked.length, before);
});

test('a TMDB key put right: the row is there straight away, not once the failed try is due again', async () => {
  failing = true; // TMDB refuses the key
  assert.equal(await rowOf('sam'), undefined);
  failing = false;
  assert.equal((await call('owner', 'PUT', '/api/settings', { tmdbApiKey: 'fedcba9876543210fedcba9876543210' })).status, 200);
  assert.deepEqual(titles(await rowOf('sam')), ['Sooner Film', 'New Show', 'Big Film']);
});

test('TMDB slow: Home goes ahead without the row, and looks again once it’s there', { timeout: 15000 }, async () => {
  let letGo;
  held = new Promise((resolve) => {
    letGo = resolve;
  });
  const stop = new AbortController();
  const events = await realFetch(`${base}/api/events`, { headers: { ...H, authorization: `Bearer ${tokens.sam}` }, signal: stop.signal });
  const heard = (async () => {
    const decoder = new TextDecoder();
    let text = '';
    for await (const chunk of events.body) {
      text += decoder.decode(chunk, { stream: true });
      if (/event: library\ndata: .*"order":true/.test(text)) return true;
    }
    return false;
  })();
  try {
    const from = Date.now();
    assert.equal(await rowOf('sam'), undefined);
    assert.ok(Date.now() - from < 6000);
    letGo();
    assert.equal(await heard, true);
    assert.deepEqual(titles(await rowOf('sam')), ['Sooner Film', 'New Show', 'Big Film']);
  } finally {
    letGo();
    stop.abort();
  }
});

test('in another metadata language the list is fetched again', async () => {
  await rowOf('sam');
  updateSettings({ metadataLanguage: 'de-DE' });
  asked = [];
  await rowOf('sam');
  assert.equal(asked.find((u) => u.pathname === '/3/discover/movie').searchParams.get('region'), 'DE');
});

test('only titles made in English or the metadata language, unless an admin includes the others', async () => {
  const languages = () => asked.map((u) => u.searchParams.get('with_original_language'));
  await rowOf('sam');
  assert.deepEqual(languages(), ['en', 'en', 'en', 'en'], 'films and shows alike');
  for (const [setting, codes] of [['de-DE', 'de|en'], ['nb-NO', 'no|nb|nn|en'], ['zh-TW', 'zh|cn|en']]) {
    asked = [];
    updateSettings({ metadataLanguage: setting });
    await rowOf('sam');
    assert.deepEqual([...new Set(languages())], [codes]);
  }

  asked = [];
  assert.equal((await call('sam', 'PUT', '/api/settings', { comingSoonAllLanguages: true })).status, 403, 'admins only');
  assert.equal((await call('owner', 'PUT', '/api/settings', { comingSoonAllLanguages: true })).status, 200);
  await rowOf('sam');
  assert.deepEqual(languages(), [null, null, null, null], 'the list is fetched again, for any language');
});

test('a show’s page: what a show’s page shows, and when it starts', async () => {
  const { status, data } = await call('sam', 'GET', '/api/shows/1');
  assert.equal(status, 200);
  assert.deepEqual(data.film, {
    type: 'show', tmdbId: 1, title: 'New Show', originalTitle: 'Neue Serie', year: Number(inDays(7).slice(0, 4)), airDate: inDays(7), comingOn: inDays(7),
    overview: 'About it.', tagline: 'It starts.', rating: null, contentRating: '15', duration: null,
    genres: ['Drama'], directors: ['Jo Maker'], studio: 'Channel 9', cast: [{ name: 'Sam Star', role: 'Hero', profile: null, tmdbId: 8 }],
    images: { poster: '/api/tmdb-image/poster/s1.jpg', backdrop: '/api/tmdb-image/backdrop/b1.jpg', thumb: null },
  });
  assert.deepEqual([data.itemId, data.request, data.requests], [null, null, { enabled: true, limit: null }]);
  assert.equal((await call('sam', 'GET', '/api/shows/1/related')).status, 200);
  assert.equal((await call('sam', 'GET', '/api/shows/50')).data.itemId, 2, 'on the server: its own page is the one to show');
  assert.equal((await call('jo', 'GET', '/api/shows/50')).data.itemId, null);
  assert.deepEqual([(await call('sam', 'GET', '/api/shows/999')).status, (await call('kid', 'GET', '/api/shows/1')).status], [404, 403]);
});

test('a film still to come says when it’s in cinemas there, not at its premiere', async () => {
  assert.equal((await call('sam', 'GET', '/api/films/1')).data.film.comingOn, inDays(10));
});

test('asking for a show; a film with the same TMDB number is another request', async () => {
  const asking = await call('sam', 'POST', '/api/requests', { tmdbId: 1, type: 'show' });
  assert.equal(asking.status, 201);
  assert.deepEqual([asking.data.request.type, asking.data.request.title], ['show', 'New Show']);
  assert.equal((await call('jo', 'GET', '/api/shows/1')).data.request.username, 'sam');
  assert.equal((await call('jo', 'GET', '/api/films/1')).data.request, null);

  assert.equal((await call('jo', 'POST', '/api/requests', { tmdbId: 1, type: 'show' })).status, 409);
  const other = await call('jo', 'POST', '/api/requests', { tmdbId: 1 });
  assert.deepEqual([other.status, other.data.request.type, other.data.request.title], [201, 'movie', 'Big Film']);
  assert.deepEqual((await call('sam', 'GET', '/api/requests')).data.requests.map((r) => [r.type, r.title]), [['movie', 'Big Film'], ['show', 'New Show']]);

  const here = await call('sam', 'POST', '/api/requests', { tmdbId: 50, type: 'show' });
  assert.deepEqual([here.status, here.data.itemId], [409, 2]);
  assert.equal((await call('sam', 'POST', '/api/requests', { tmdbId: 999, type: 'show' })).status, 404);
  assert.equal((await call('sam', 'POST', '/api/requests', { tmdbId: 1, type: 'book' })).status, 400);
});

test('a show’s request goes once the show is in a library the person who asked can open', async () => {
  await call('sam', 'POST', '/api/requests', { tmdbId: 1, type: 'show' });
  const t = Date.now();
  // A film with its number arrives: that isn't it.
  run("INSERT INTO items (id, library_id, type, title, sort_title, file_path, tmdb_id, added_at, updated_at) VALUES (10, 1, 'movie', 'Big Film', 'big', 'C:/m/big.mkv', 1, ?, ?)", t, t);
  assert.equal(fulfilRequests(), 0);
  run("INSERT INTO items (id, library_id, type, title, sort_title, tmdb_id, added_at, updated_at) VALUES (11, 2, 'show', 'New Show', 'new', 1, ?, ?)", t, t);
  try {
    assert.equal(fulfilRequests(), 1);
  } finally {
    run('DELETE FROM items WHERE id IN (10, 11)');
  }
});

test('the upgrade keeps the requests there were, as films', () => {
  closeDb();
  const file = path.join(dataDir, 'old.db');
  openDb(file);
  run("INSERT INTO users (id, username, password_hash, is_admin, created_at) VALUES (1, 'sam', 'x', 1, 1)");
  // As v23 left it: films only, one per TMDB id.
  run('DROP TABLE requests');
  run(`CREATE TABLE requests (id INTEGER PRIMARY KEY, tmdb_id INTEGER NOT NULL UNIQUE, title TEXT NOT NULL, year INTEGER, poster TEXT, overview TEXT,
       user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL)`);
  run('CREATE INDEX requests_user ON requests(user_id)');
  run("INSERT INTO requests VALUES (7, 949, 'Heat', 1995, '/heat.jpg', 'A thief…', 1, 5)");
  run('PRAGMA user_version = 23');
  closeDb();
  openDb(file);
  assert.deepEqual(all('SELECT * FROM requests').map((r) => ({ ...r })), [
    { id: 7, type: 'movie', tmdb_id: 949, title: 'Heat', year: 1995, poster: '/heat.jpg', overview: 'A thief…', user_id: 1, created_at: 5 },
  ]);
  run('DELETE FROM users WHERE id = 1');
  assert.equal(all('SELECT * FROM requests').length, 0, 'still tied to who asked');
});
