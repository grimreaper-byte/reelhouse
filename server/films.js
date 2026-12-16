// The page of a film or show that isn't on the server, opened from a person's page ("Not on this server", films only)
// or Home's Coming soon: what TMDB knows of it, laid out as a film's page is, with asking for it (server/requests.js) in
// place of playing it. [type] is movie or show throughout, as for items.
import { requestFor, requestLimit, requestsAccess, itemFor } from './requests.js';
import { movieDetails, showDetails, tmdbConfigured, tmdbImageUrl } from './metadata/tmdb.js';
import { dayOf } from './coming-soon.js';
import { expiringCache } from './lib/expiring.js';
import { limitOf } from './ratings.js';
import { getSetting } from './settings.js';
import { relatedFor } from './related.js';

const HOUR = 3600e3;
const films = expiringCache(200); // type, TMDB id and language → its details (null: TMDB doesn't know it)

export const clearFilmsCache = () => films.clear();

const fail = (status, message) => Object.assign(new Error(message), { status });

async function detailsOf(user, type, tmdbId) {
  const kind = type === 'show' ? 'show' : 'film';
  // TMDB's titles can't be checked against a content rating limit, so such an account gets none of them, as on a
  // person's page and in Requests.
  if (limitOf(user)) throw fail(403, `${type === 'show' ? 'Shows' : 'Films'} that aren’t on the server aren’t shown for this account`);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw fail(400, `Which ${kind}? (a TMDB id)`);
  if (!tmdbConfigured()) throw fail(503, 'This needs a TMDB API key (Settings → Metadata)');
  const key = `${type}:${tmdbId}:${getSetting('metadataLanguage') || 'en-US'}`;
  let film = films.get(key);
  if (film === undefined) {
    film = await (type === 'show' ? showDetails : movieDetails)(tmdbId);
    films.set(key, film, film ? 12 * HOUR : HOUR);
  }
  if (!film) throw fail(404, `TMDB doesn’t know that ${kind}`);
  return film;
}

/**
 * @returns {{ film, itemId, request, requests: { enabled, limit } }}
 *   film:     the film or show as one on the server is sent (serializeItem), without an id, a file or a watched state;
 *             comingOn is the day it's out, when that's still to come
 *   itemId:   its item when it's on the server after all, in a library this user can open (it has arrived since, say):
 *             that page is the one to show
 *   request:  who asked for it, { id, username, mine, canRemove }, or null
 *   requests: whether this user can ask for it here, and their limit ({ max, open }, or null with none)
 */
export async function filmPage(user, type, tmdbId) {
  const f = await detailsOf(user, type, tmdbId);
  const { enabled } = requestsAccess(user);
  return {
    film: {
      type,
      tmdbId: f.tmdbId,
      title: f.title,
      originalTitle: f.originalTitle,
      year: f.year,
      airDate: f.airDate,
      comingOn: f.released > dayOf(Date.now()) ? f.released : null,
      overview: f.overview,
      tagline: f.tagline,
      rating: f.rating,
      contentRating: f.contentRating,
      duration: f.duration,
      genres: f.genres,
      directors: f.directors,
      studio: f.studio,
      cast: f.cast.map((c) => ({ ...c, profile: tmdbImageUrl('profile', c.profile) })),
      images: { poster: tmdbImageUrl('poster', f.poster), backdrop: tmdbImageUrl('backdrop', f.backdrop), thumb: null },
    },
    itemId: itemFor(user, type, f.tmdbId),
    request: enabled ? requestFor(user, type, f.tmdbId) : null,
    requests: { enabled, limit: enabled ? requestLimit(user) : null },
  };
}

/** The "Related" and "More with <actor>" rows for it: films and shows that are on the server, as on a film's page. */
export async function filmRelated(user, type, tmdbId) {
  const f = await detailsOf(user, type, tmdbId);
  return relatedFor(user, {
    id: 0, // no item's
    type,
    year: f.year,
    rating: f.rating,
    studio: f.studio,
    genres: JSON.stringify(f.genres),
    directors: JSON.stringify(f.directors),
    cast_json: JSON.stringify(f.cast),
  });
}
