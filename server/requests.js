// Requests: films and TV shows people would like on the server, picked from TMDB. One request per title (whoever
// asked first); everyone sees the list, people remove their own and admins any or all. A request goes by itself once
// its film or show is in a library the person who asked can open (fulfilRequests: after each scan's metadata, and
// whenever the list is read). It's off until a TMDB API key is set up (a fresh install), which finding films needs,
// and an admin can turn it off (Settings → General): either way it's hidden everywhere and the list is kept for
// later.
import { all, get, run } from './db.js';
import { canAccessLibrary, loadUser } from './auth.js';
import { requestsChanged } from './events.js';
import { titleSummary, search, tmdbConfigured } from './metadata/tmdb.js';
import { getSetting } from './settings.js';
import { logger } from './lib/log.js';
import { limitOf } from './ratings.js';

const log = logger('requests');

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const posterUrl = (path) => (path ? `/api/tmdb-image/poster${path}` : null);
const avatarUrl = (row) => (row.avatar_at ? `/api/users/${row.user_id}/avatar?v=${row.avatar_at}` : null);

export const requestCount = () => get('SELECT COUNT(*) AS n FROM requests').n;

/** Whether Requests is on: a TMDB API key is set up (it comes on by itself once one is), and an admin hasn't turned it off. */
export const requestsOn = () => !!getSetting('requestsEnabled') && tmdbConfigured();

/** Websites an admin can have the Search button on each request open (Settings → General); a title goes on the end. */
export const REQUEST_SITES = [
  { id: 'imdb', label: 'IMDb', url: 'https://www.imdb.com/find/?q=' },
  { id: 'tmdb', label: 'TMDB', url: 'https://www.themoviedb.org/search?query=' },
  { id: 'tvdb', label: 'TheTVDB', url: 'https://thetvdb.com/search?query=' },
  { id: 'rottentomatoes', label: 'Rotten Tomatoes', url: 'https://www.rottentomatoes.com/search?search=' },
];

/**
 * An admin's own search address, checked: http or https (https when it doesn't say), and going on after the site's
 * name, as a title put straight onto "https://example.com" would make another site's.
 */
export function searchAddress(value) {
  const typed = String(value ?? '').trim();
  if (!typed) return '';
  const address = typed.includes('://') ? typed : `https://${typed}`;
  if (!URL.canParse(address) || !/^https?:\/\/[^/?#]+[/?#]/i.test(address) || address.length > 500) {
    throw new Error('The search address must be a web address with its search part, like https://www.example.com/search?q=');
  }
  return address;
}

/** What the Search button opens, for the Requests page: { name, url, year }, or null when there's no button. */
export function requestSearch() {
  const { site, url, year } = getSetting('requestsSearch');
  if (site === 'custom') return url ? { name: new URL(url).hostname.replace(/^www\./, ''), url, year } : null;
  const preset = REQUEST_SITES.find((s) => s.id === site);
  return preset ? { name: preset.label, url: preset.url, year } : null;
}

/**
 * How many requests this person may have waiting at once (Settings → General), and how many they have: { max, open },
 * or null when there's no limit for them (none set, or an admin). A request stops counting once its film arrives or
 * it's removed.
 */
export function requestLimit(user) {
  const max = Number(getSetting('requestsLimit')) || 0;
  if (!max || user.isAdmin) return null;
  return { max, open: get('SELECT COUNT(*) AS n FROM requests WHERE user_id = ?', user.id).n };
}

const atLimit = (user) => {
  const limit = requestLimit(user);
  return limit && limit.open >= limit.max ? limit : null;
};
const limitMessage = ({ max }) => `You already have ${max} request${max === 1 ? '' : 's'} waiting, the most each person can have. `
  + 'You can ask for another once one of them arrives, or if you remove one of your requests.';

/**
 * What pages and apps are told (/api/me, the "requests" event): whether Requests is on, how many titles are asked for,
 * and whether films can be found to ask for (TMDB is set up). Off, it's nothing and no count, so apps that don't know
 * the switch hide it too. filmPages: a title that isn't on the server has a page to open (server/films.js), so the Vega
 * app, where asking is done on those, leaves Requests out on a server without them.
 */
export const requestsAccess = (user = null) => (requestsOn() && requestsFor(user)
  ? { enabled: true, count: requestCount(), available: true, filmPages: true }
  : { enabled: false, count: 0, available: false });

/**
 * Whether Requests is there for [user]: not for an account with a content rating limit (server/ratings.js), as
 * finding films to ask for and the list of what others asked for show TMDB's films, which can't be checked.
 */
export const requestsFor = (user) => !limitOf(user);

/** Tells everyone's pages and apps (the sidebar's row and count, an open Requests page), each their own. */
export const announceRequests = () => requestsChanged((user) => requestsAccess(user));

/** The film or show ([type]: movie | show) with this TMDB id in a library this user can open (a film's main copy's item id), or null. */
export function itemFor(user, type, tmdbId) {
  const rows = all('SELECT id, library_id, version_of FROM items WHERE type = ? AND tmdb_id = ?', type, tmdbId);
  const row = rows.find((r) => canAccessLibrary(user, r.library_id));
  return row ? row.version_of || row.id : null;
}

const SELECT = `SELECT r.*, u.username, u.avatar_at FROM requests r JOIN users u ON u.id = r.user_id`;

// Your own, or any for an admin.
const canRemove = (row, user) => row.user_id === user.id || user.isAdmin;

/** Who asked for the film or show with this TMDB id, as this user sees it: { id, username, mine, canRemove }, or null. */
export function requestFor(user, type, tmdbId) {
  const row = get(`${SELECT} WHERE r.type = ? AND r.tmdb_id = ?`, type, tmdbId);
  return row ? { id: row.id, username: row.username, mine: row.user_id === user.id, canRemove: canRemove(row, user) } : null;
}

function serialize(row, user) {
  return {
    id: row.id,
    type: row.type,
    tmdbId: row.tmdb_id,
    title: row.title,
    year: row.year,
    poster: posterUrl(row.poster),
    overview: row.overview,
    requestedAt: row.created_at,
    user: { id: row.user_id, username: row.username, avatar: avatarUrl(row) },
    canRemove: canRemove(row, user),
  };
}

/** Every request, newest first, as this user sees them. */
export function listRequests(user) {
  return all(`${SELECT} ORDER BY r.created_at DESC, r.id DESC`).map((row) => serialize(row, user));
}

const SEARCH_LIMIT = 12; // of films, and of shows

/** Films and shows in one list: each keeps TMDB's own order (how well it matches), the more popular of the two next. */
function merged(films, shows) {
  const out = [];
  let [f, s] = [0, 0];
  while (f < films.length || s < shows.length) {
    const film = s >= shows.length || (f < films.length && (films[f].popularity || 0) >= (shows[s].popularity || 0));
    out.push(film ? films[f++] : shows[s++]);
  }
  return out;
}

/**
 * Films matching a search, from TMDB, and TV shows with [shows] (only for pages and apps that ask: older ones would
 * ask for the film with a show's number). Each comes with what's already true of it for this user: on the server (the
 * item to open) or requested (by whom). A trailing year ("Heat 1995" or "Heat (1995)") narrows it down.
 */
export async function searchTitles(user, query, { shows = false } = {}) {
  if (!tmdbConfigured()) throw fail(503, 'Requests need a TMDB API key (Settings → Metadata)');
  const m = /^(.*?)\s*\(?((?:19|20)\d\d)\)?$/.exec(query.trim());
  const [title, year] = m && m[1] ? [m[1], Number(m[2])] : [query.trim(), undefined];
  const found = await Promise.all((shows ? ['movie', 'show'] : ['movie']).map(async (type) =>
    (await search(type, title, year)).slice(0, SEARCH_LIMIT).map((r) => ({ type, ...r }))));
  const requested = new Map(all(SELECT).map((row) => [`${row.type}:${row.tmdb_id}`, row]));
  return merged(found[0], found[1] || []).map((r) => {
    const path = /^\/[\w-]+\.(jpe?g|png|webp)$/i.test(r.raw.poster_path || '') ? r.raw.poster_path : null;
    const req = requested.get(`${r.type}:${r.tmdbId}`);
    return {
      type: r.type,
      tmdbId: r.tmdbId,
      title: r.title,
      year: r.year,
      poster: posterUrl(path),
      overview: r.overview || null,
      onServer: itemFor(user, r.type, r.tmdbId),
      request: req ? { id: req.id, username: req.username, mine: req.user_id === user.id } : null,
    };
  });
}

/**
 * Asks for a film, or a show ([type]: movie | show). Refused when it's already on the server for this user or someone
 * already asked for it.
 */
export async function addRequest(user, tmdbId, type = 'movie') {
  if (type !== 'movie' && type !== 'show') throw fail(400, 'A request is for a movie or a show');
  const kind = type === 'show' ? 'show' : 'film';
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw fail(400, `Which ${kind}? (a TMDB id)`);
  if (!tmdbConfigured()) throw fail(503, 'Requests need a TMDB API key (Settings → Metadata)');
  const asked = get(`${SELECT} WHERE r.type = ? AND r.tmdb_id = ?`, type, tmdbId);
  if (asked) throw fail(409, asked.user_id === user.id ? 'You’ve already asked for it' : `${asked.username} has already asked for it`);
  const itemId = itemFor(user, type, tmdbId);
  if (itemId) throw fail(409, 'It’s already on the server', { itemId });
  let limit = atLimit(user);
  if (limit) throw fail(403, limitMessage(limit), { limit: true });
  const title = await titleSummary(type, tmdbId);
  if (!title) throw fail(404, `TMDB doesn’t know that ${kind}`);
  // Counted again now: another request of theirs may have been made while TMDB was answering.
  limit = atLimit(user);
  if (limit) throw fail(403, limitMessage(limit), { limit: true });
  try {
    run('INSERT INTO requests (type, tmdb_id, title, year, poster, overview, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      type, title.tmdbId, title.title, title.year, title.posterPath, title.overview, user.id, Date.now());
  } catch (err) {
    // Someone else asked for it while TMDB was answering.
    if (/UNIQUE/.test(err.message)) throw fail(409, 'Someone has just asked for it');
    throw err;
  }
  log.info(`User "${user.username}" asked for ${type === 'show' ? 'the show ' : ''}"${title.title}"${title.year ? ` (${title.year})` : ''}`);
  announceRequests();
  return serialize(get(`${SELECT} WHERE r.type = ? AND r.tmdb_id = ?`, type, title.tmdbId), user);
}

/** Removes a request: your own, or any for an admin. */
export function removeRequest(user, id) {
  const row = get(`${SELECT} WHERE r.id = ?`, Number(id));
  if (!row) throw fail(404, 'No such request');
  if (!canRemove(row, user)) throw fail(403, 'Only the person who asked, or an admin, can remove it');
  run('DELETE FROM requests WHERE id = ?', row.id);
  const whose = row.user_id === user.id ? 'their' : `${row.username}'s`;
  log.info(`User "${user.username}" removed ${whose} request for "${row.title}"`);
  announceRequests();
}

/** Removes every request (admins). How many there were. */
export function removeAllRequests(user) {
  const n = Number(run('DELETE FROM requests').changes);
  if (n) {
    log.info(`User "${user.username}" removed all ${n} request${n === 1 ? '' : 's'}`);
    announceRequests();
  }
  return n;
}

/** Removes the requests whose film or show is now in a library the person who asked can open. How many went. */
export function fulfilRequests() {
  const rows = all(`SELECT r.id, r.title, r.user_id, u.username, i.library_id, l.name AS library
                      FROM requests r
                      JOIN users u ON u.id = r.user_id
                      JOIN items i ON i.tmdb_id = r.tmdb_id AND i.type = r.type
                      JOIN libraries l ON l.id = i.library_id`);
  const users = new Map();
  const done = new Set();
  for (const r of rows) {
    if (done.has(r.id)) continue;
    if (!users.has(r.user_id)) users.set(r.user_id, loadUser(r.user_id));
    if (!canAccessLibrary(users.get(r.user_id), r.library_id)) continue;
    run('DELETE FROM requests WHERE id = ?', r.id);
    done.add(r.id);
    log.info(`"${r.title}", asked for by ${r.username}, is now in ${r.library}: the request is done`);
  }
  if (done.size) announceRequests();
  return done.size;
}
