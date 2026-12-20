// Home's "Coming soon" row: films and shows out in the next three months, from TMDB, for an admin who turns it on
// (Settings → General). Each opens its page (server/films.js), where it can be asked for.
import { comingTitles, tmdbConfigured, tmdbImageUrl } from './metadata/tmdb.js';
import { homeChanged } from './events.js';
import { itemFor } from './requests.js';
import { limitOf } from './ratings.js';
import { getSetting } from './settings.js';
import { logger } from './lib/log.js';

const log = logger('tmdb');

const DAY = 24 * 3600e3;
const DAYS_AHEAD = 90;
const OF_EACH = 12; // the most films, and the most shows
const FRESH_MS = 6 * 3600e3;
const RETRY_MS = 10 * 60e3; // after TMDB couldn't be reached
const WAIT_MS = 3000; // how long Home waits for the first list

/** A moment (ms) as its day here, "2026-12-16": TMDB's dates compare with it as text. */
export function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let list = null; // { choice, titles, until }: the last one TMDB gave, kept while it can't be reached
let loading = null; // { choice, done, missed } while TMDB is being asked

export function clearComingSoon() {
  list = null;
  loading = null;
}

/** What the list depends on, as text: one fetched for another choice is no use, nor is what a wrong TMDB key got. */
const choiceNow = () => `${getSetting('metadataLanguage') || 'en-US'}${getSetting('comingSoonAllLanguages') ? ' and all others' : ''} ${getSetting('tmdbApiKey')}`;

async function fetchTitles() {
  const from = dayOf(Date.now() + DAY);
  const to = dayOf(Date.now() + DAYS_AHEAD * DAY);
  const allLanguages = !!getSetting('comingSoonAllLanguages');
  const [films, shows] = await Promise.all(['movie', 'show'].map(async (type) =>
    (await comingTitles(type, from, to, { allLanguages })).map((t) => ({ type, ...t }))));
  return { films, shows };
}

function load() {
  const choice = choiceNow();
  if (loading?.choice === choice) return loading;
  const run = { choice, missed: false };
  run.done = fetchTitles().then((titles) => {
    if (loading === run) list = { choice, titles, until: Date.now() + FRESH_MS };
  }, (err) => {
    log.warn(`Coming soon: ${err.message}`);
    const old = list?.choice === choice ? list.titles : { films: [], shows: [] };
    if (loading === run) list = { choice, titles: old, until: Date.now() + RETRY_MS };
  }).then(() => {
    if (loading !== run) return;
    loading = null;
    // A Home opened without the row, as this took too long for it: it looks again now there's something to show.
    if (run.missed && (list.titles.films.length || list.titles.shows.length)) homeChanged();
  });
  loading = run;
  return run;
}

/**
 * The row's titles for this user, the next one out first: { type: movie | show, tmdbId, title, year, airDate, images },
 * the most popular films and shows still to come that aren't on the server for them. None when it's off, without a TMDB
 * key, and for an account with a content rating limit (TMDB's titles can't be checked against one). Home doesn't wait
 * long for TMDB: an old list does while a new one is fetched, and the row comes later when there is none yet.
 */
export async function comingSoon(user) {
  if (!getSetting('comingSoon') || !tmdbConfigured() || limitOf(user)) return [];
  const choice = choiceNow();
  if (list?.choice !== choice) {
    const run = load();
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => {
        run.missed = true;
        resolve();
      }, WAIT_MS);
      timer.unref();
    });
    await Promise.race([run.done, late]);
    clearTimeout(timer);
    if (list?.choice !== choice) return [];
  } else if (list.until < Date.now()) {
    void load();
  }
  const today = dayOf(Date.now());
  const toCome = (titles) => titles.filter((t) => t.airDate > today && !itemFor(user, t.type, t.tmdbId)).slice(0, OF_EACH);
  return [...toCome(list.titles.films), ...toCome(list.titles.shows)]
    .sort((a, b) => a.airDate.localeCompare(b.airDate) || a.title.localeCompare(b.title))
    .map(({ poster, ...t }) => ({ ...t, images: { poster: tmdbImageUrl('poster', poster), backdrop: null, thumb: null } }));
}
