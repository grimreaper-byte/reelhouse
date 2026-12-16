// The page of a film that isn't on the server: TMDB's details as a film's page shows them, who asked for it, the rows
// of what is here, and who doesn't get it. TMDB is answered from canned responses (no network); the server is real.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-films-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb, run } = await import('../server/db.js');
const { hashPassword } = await import('../server/auth.js');
const { updateSettings } = await import('../server/settings.js');
const { createApp } = await import('../server/app.js');
const { clearFilmsCache } = await import('../server/films.js');
const { clearPeopleCache } = await import('../server/people.js');

const MOHICANS = {
  id: 9361, title: 'The Last of the Mohicans', original_title: 'The Last of the Mohicans', release_date: '1992-08-26',
  overview: 'Three trappers…', tagline: 'The first American hero.', vote_average: 7.378, runtime: 112,
  genres: [{ id: 28, name: 'Action' }, { id: 10749, name: 'Romance' }], production_companies: [{ name: 'Morgan Creek' }, { name: 'Other' }],
  poster_path: '/mohicans.jpg', backdrop_path: '/forest.jpg',
  credits: {
    cast: [
      { id: 11856, name: 'Daniel Day-Lewis', character: 'Hawkeye', profile_path: '/ddl.jpg' },
      { id: 11150, name: 'Madeleine Stowe', character: 'Cora', profile_path: null },
    ],
    crew: [{ job: 'Director', name: 'Michael Mann' }, { job: 'Producer', name: 'Hunt Lowry' }],
  },
  release_dates: { results: [
    { iso_3166_1: 'US', release_dates: [{ certification: '' }, { certification: 'R' }] },
    { iso_3166_1: 'GB', release_dates: [{ certification: '12' }] },
  ] },
};
const TMDB = {
  '/3/movie/9361': MOHICANS,
  '/3/movie/949': { id: 949, title: 'Heat', release_date: '1995-12-15' },
  '/3/movie/603': { id: 603, title: 'The Matrix', release_date: '1999-03-30' },
  '/3/movie/70': { id: 70, title: 'Ikke', original_title: 'Nicht', release_date: '', poster_path: 'not a path' },
  '/3/movie/66': { id: 66, title: 'Adult Film', adult: true },
  '/3/person/11856': { id: 11856, name: 'Daniel Day-Lewis', profile_path: '/ddl.jpg', combined_credits: { cast: [
    { media_type: 'movie', id: 9361, title: 'The Last of the Mohicans', release_date: '1992-08-26', character: 'Hawkeye', poster_path: '/mohicans.jpg' },
  ] } },
};

let server;
let base;
let realFetch;
let asked = [];
let failing = false;
const H = { 'content-type': 'application/json', 'x-requested-with': 'reelhouse' };
const tokens = {};

async function call(who, method, p, body) {
  const headers = who ? { ...H, authorization: `Bearer ${tokens[who]}` } : H;
  const res = await realFetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null) };
}

before(async () => {
  openDb(':memory:');
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url);
    if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
    asked.push(u.pathname);
    if (failing) return new Response('{}', { status: 503 });
    const body = TMDB[u.pathname];
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404, headers: { 'content-type': 'application/json' } });
  };
  const t = Date.now();
  run("INSERT INTO libraries (id, name, type, paths, created_at) VALUES (1, 'Movies', 'movie', '[]', ?), (2, 'Grown-ups', 'movie', '[]', ?)", t, t);
  run(`INSERT INTO items (id, library_id, type, title, sort_title, year, file_path, tmdb_id, genres, directors, cast_json, added_at, updated_at) VALUES
       (1, 1, 'movie', 'Heat', 'heat', 1995, 'C:/m/heat.mkv', 949, '["Action"]', '["Michael Mann"]', '[]', ?, ?),
       (2, 2, 'movie', 'The Matrix', 'matrix', 1999, 'C:/g/matrix.mkv', 603, '["Action"]', '["Michael Mann"]', '[]', ?, ?),
       (3, 1, 'movie', 'Lincoln', 'lincoln', 2012, 'C:/m/lincoln.mkv', 72976, '["Drama"]', '[]', '[{"name":"Daniel Day-Lewis","role":"Abraham Lincoln"}]', ?, ?)`, t, t, t, t, t, t);
  const pw = await hashPassword('a long password');
  run(`INSERT INTO users (id, username, password_hash, is_admin, library_access, created_at) VALUES
       (1, 'owner', ?, 1, NULL, ?), (2, 'sam', ?, 0, NULL, ?), (3, 'jo', ?, 0, '[1]', ?), (4, 'kid', ?, 0, NULL, ?)`, pw, t, pw, t, pw, t, pw, t);
  run('UPDATE users SET max_age = 12 WHERE id = 4');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const who of ['owner', 'sam', 'jo', 'kid']) {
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
  clearFilmsCache();
  clearPeopleCache();
  run('DELETE FROM requests');
  asked = [];
  failing = false;
  updateSettings({ tmdbApiKey: '0123456789abcdef0123456789abcdef', metadataLanguage: 'en-GB', requestsEnabled: true, requestsLimit: 0 });
});

test('a film that isn’t on the server: what a film’s page shows, from TMDB', async () => {
  const { status, data } = await call('sam', 'GET', '/api/films/9361');
  assert.equal(status, 200);
  assert.deepEqual(data.film, {
    type: 'movie', tmdbId: 9361, title: 'The Last of the Mohicans', originalTitle: null, year: 1992, airDate: '1992-08-26', comingOn: null,
    overview: 'Three trappers…', tagline: 'The first American hero.', rating: 7.4, contentRating: '12', duration: 6720,
    genres: ['Action', 'Romance'], directors: ['Michael Mann'], studio: 'Morgan Creek',
    cast: [
      { name: 'Daniel Day-Lewis', role: 'Hawkeye', profile: '/api/tmdb-image/profile/ddl.jpg', tmdbId: 11856 },
      { name: 'Madeleine Stowe', role: 'Cora', profile: null, tmdbId: 11150 },
    ],
    images: { poster: '/api/tmdb-image/poster/mohicans.jpg', backdrop: '/api/tmdb-image/backdrop/forest.jpg', thumb: null },
  });
  assert.equal(data.itemId, null);
  assert.equal(data.request, null);
  assert.deepEqual(data.requests, { enabled: true, limit: null });
  await call('jo', 'GET', '/api/films/9361');
  assert.deepEqual(asked, ['/3/movie/9361'], 'TMDB is asked once');
});

test('a film TMDB knows little about', async () => {
  const { data } = await call('sam', 'GET', '/api/films/70');
  assert.equal(data.film.originalTitle, 'Nicht');
  assert.deepEqual([data.film.year, data.film.rating, data.film.contentRating, data.film.duration, data.film.overview, data.film.studio], [null, null, null, null, null, null]);
  assert.deepEqual([data.film.genres, data.film.cast, data.film.directors], [[], [], []]);
  assert.deepEqual(data.film.images, { poster: null, backdrop: null, thumb: null }, 'only real image paths');
});

test('asked for from its page: each person sees whose it is, and who may remove it', async () => {
  assert.equal((await call('sam', 'POST', '/api/requests', { tmdbId: 9361 })).status, 201);
  const seen = async (who) => {
    const { username, mine, canRemove } = (await call(who, 'GET', '/api/films/9361')).data.request;
    return [username, mine, canRemove];
  };
  assert.deepEqual(await seen('sam'), ['sam', true, true]);
  assert.deepEqual(await seen('jo'), ['sam', false, false]);
  assert.deepEqual(await seen('owner'), ['sam', false, true]);
  const { id } = (await call('sam', 'GET', '/api/films/9361')).data.request;
  assert.equal((await call('sam', 'DELETE', `/api/requests/${id}`)).status, 200);
  assert.equal((await call('sam', 'GET', '/api/films/9361')).data.request, null);
});

test('the limit on requests comes with it; an admin has none', async () => {
  updateSettings({ requestsLimit: 1 });
  await call('sam', 'POST', '/api/requests', { tmdbId: 9361 });
  assert.deepEqual((await call('sam', 'GET', '/api/films/70')).data.requests, { enabled: true, limit: { max: 1, open: 1 } });
  assert.deepEqual((await call('owner', 'GET', '/api/films/70')).data.requests, { enabled: true, limit: null });
});

test('with Requests turned off the page is still there, with nothing to ask for and nobody named', async () => {
  await call('sam', 'POST', '/api/requests', { tmdbId: 9361 });
  updateSettings({ requestsEnabled: false });
  const { status, data } = await call('jo', 'GET', '/api/films/9361');
  assert.equal(status, 200);
  assert.equal(data.request, null);
  assert.deepEqual(data.requests, { enabled: false, limit: null });
});

test('one that’s on the server says which item, only to people who can open its library', async () => {
  assert.equal((await call('jo', 'GET', '/api/films/949')).data.itemId, 1);
  assert.equal((await call('sam', 'GET', '/api/films/603')).data.itemId, 2);
  assert.equal((await call('jo', 'GET', '/api/films/603')).data.itemId, null);
});

test('the rows under it are what’s on the server, in the libraries this person can open', async () => {
  const titles = (list) => list.map((i) => i.title);
  const sam = (await call('sam', 'GET', '/api/films/9361/related')).data;
  assert.deepEqual(titles(sam.similar).sort(), ['Heat', 'Lincoln', 'The Matrix']);
  assert.deepEqual(sam.byCast.map((p) => [p.name, titles(p.items), p.items[0].role]), [['Daniel Day-Lewis', ['Lincoln'], 'Abraham Lincoln']]);
  assert.deepEqual(titles((await call('jo', 'GET', '/api/films/9361/related')).data.similar).sort(), ['Heat', 'Lincoln']);
});

test('someone in its cast opens their page by their TMDB id, with no title on the server to find them by', async () => {
  const { data } = await call('sam', 'GET', '/api/people?name=Daniel%20Day-Lewis&tmdb=11856');
  assert.deepEqual(asked, ['/3/person/11856'], 'no search by name');
  assert.deepEqual(data.others.items.map((f) => f.tmdbId), [9361]);
  assert.equal(data.filmPages, true, 'apps link those to their pages');
  assert.deepEqual(data.items.map((i) => i.title), ['Lincoln']);
});

test('who doesn’t get it: not signed in, a content rating limit, no TMDB key, no such film, TMDB down', async () => {
  assert.equal((await call(null, 'GET', '/api/films/9361')).status, 401);
  for (const p of ['/api/films/9361', '/api/films/9361/related']) assert.equal((await call('kid', 'GET', p)).status, 403);
  assert.deepEqual(asked, [], 'TMDB isn’t asked for them');
  assert.equal((await call('sam', 'GET', '/api/films/1')).status, 404);
  assert.equal((await call('sam', 'GET', '/api/films/66')).status, 404, 'adult films are left out, as on people’s pages');
  for (const bad of ['abc', '-4', '0', '1.5']) assert.equal((await call('sam', 'GET', `/api/films/${bad}`)).status, 400);
  failing = true;
  assert.equal((await call('sam', 'GET', '/api/films/9361')).status, 502);
  failing = false;
  assert.equal((await call('sam', 'GET', '/api/films/9361')).status, 200, 'a failure isn’t remembered');
  updateSettings({ tmdbApiKey: '' });
  assert.equal((await call('sam', 'GET', '/api/films/9361')).status, 503);
});
