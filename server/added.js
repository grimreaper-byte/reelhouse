// "New film", "New episode": what the apps show in the corner of the screen when something is added (Settings there,
// off unless switched on), like Kodi's. After each scan's metadata is in, so the poster and the content rating are
// known, everyone's open apps hear of what that scan added that they may see: an 'added' event with a few notes,
// worded here so every app says the same.
//
// Only what's new to watch counts. Not a library's first scan or a folder just added to it (the scanner leaves those
// out), a better copy taking a file's place, a file renamed or moved, or another copy of a film that's here already.
import { all, get } from './db.js';
import { titlesAdded } from './events.js';
import { ratingAllowsRow } from './items.js';

/** The most notes about one scan: with more new titles than this, the last note counts the rest. */
export const MOST_NOTES = 4;

const image = (row) => `/api/images/${row.id}/poster?v=${row.updated_at}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * What identifies a film or episode whichever file it's in: by its TMDB match, its show's, or its names. Any of them
 * the same: the same title.
 */
function identities(row) {
  if (row.type === 'movie') {
    return [row.tmdb_id && `film:tmdb:${row.tmdb_id}`, row.year && `film:${row.sort_title}|${row.year}`].filter(Boolean);
  }
  const which = `${row.season_number}|${row.episode_number ?? row.air_date ?? row.sort_title}`;
  return [`show:${row.show_id}|${which}`, row.show_tmdb && `show:tmdb:${row.show_tmdb}|${which}`, `show:${row.show_sort}|${which}`].filter(Boolean);
}

const withShow = (id) => get(
  `SELECT i.*, s.title AS show_title, s.sort_title AS show_sort, s.tmdb_id AS show_tmdb, s.updated_at AS show_updated
     FROM items i LEFT JOIN items s ON s.id = i.show_id WHERE i.id = ?`,
  id,
);

/** What these items are (identities), noted before they're deleted: one that comes back as another file isn't new. */
export function identitiesOf(ids) {
  const out = new Set();
  for (const id of ids) {
    const row = withShow(id);
    if (row && (row.type === 'movie' || row.type === 'episode')) for (const key of identities(row)) out.add(key);
  }
  return out;
}

/** Whether the library had this film or episode already, in a file that isn't one of the new ones. */
function hadAlready(row, added) {
  const files = row.type === 'movie'
    // The film's main copy and its other copies (server/versions.js).
    ? all('SELECT id FROM items WHERE id = ?1 OR version_of = ?1', row.version_of ?? row.id)
    : row.episode_number == null ? [] : all(
      "SELECT id FROM items WHERE type = 'episode' AND show_id = ? AND season_number = ? AND episode_number = ?",
      row.show_id, row.season_number, row.episode_number,
    );
  return files.some(({ id }) => !added.has(id));
}

/** The films and episodes of [ids] (new rows) that are new to watch; [gone]: identitiesOf what the scan removed. */
export function newToWatch(ids, gone = new Set()) {
  const added = new Set(ids);
  const episodes = new Set(); // one that came in two files at once counts once
  return ids.map(withShow).filter((row) => {
    if (!row || (row.type === 'movie' && row.version_of)) return false; // another copy: the film's main one speaks for it
    if (identities(row).some((key) => gone.has(key)) || hadAlready(row, added)) return false;
    if (row.type === 'movie' || row.episode_number == null) return true;
    const which = `${row.show_id}|${row.season_number}|${row.episode_number}`;
    if (episodes.has(which)) return false;
    episodes.add(which);
    return true;
  });
}

// "S1 · E3", as everywhere.
function episodeLabel(row) {
  if (row.episode_number == null) return null;
  const season = row.season_number === 0 ? 'Special' : `S${row.season_number}`;
  return `${season} · E${row.episode_number}${row.episode_end ? `–${row.episode_end}` : ''}`;
}

/** A film's note, or a show's for all its new episodes together. */
function noteFor(rows) {
  const [row] = rows;
  if (row.type === 'movie') {
    return { heading: 'New film', title: row.title, text: row.year ? String(row.year) : '', image: image(row) };
  }
  const seasons = [...new Set(rows.map((r) => r.season_number))];
  const show = { title: row.show_title, image: `/api/images/${row.show_id}/poster?v=${row.show_updated}` };
  // Any of its episodes here before these (a second file of one of these isn't).
  const isNew = new Set(rows.map((r) => `${r.season_number}|${r.episode_number}`));
  const ids = new Set(rows.map((r) => r.id));
  const before = all("SELECT id, season_number, episode_number FROM items WHERE type = 'episode' AND show_id = ?", row.show_id)
    .some((e) => !ids.has(e.id) && (e.episode_number == null || !isNew.has(`${e.season_number}|${e.episode_number}`)));
  if (!before) {
    const size = [seasons.length > 1 && plural(seasons.length, 'season'), plural(rows.length, 'episode')];
    return { heading: 'New show', ...show, text: size.filter(Boolean).join(' · ') };
  }
  if (rows.length === 1) {
    // "Episode 3" only says what the number does.
    const name = /^Episode \d+$/i.test(row.title) && row.episode_number != null ? null : row.title;
    return { heading: 'New episode', ...show, text: [episodeLabel(row), name].filter(Boolean).join(' · ') };
  }
  const where = seasons.length > 1 ? plural(seasons.length, 'season') : seasons[0] === 0 ? 'Specials' : `Season ${seasons[0]}`;
  return { heading: `${rows.length} new episodes`, ...show, text: where };
}

/**
 * The notes about these new films and episodes (newToWatch), in the order they were added: { heading, title, text,
 * image }. With many, the last says how many more, without an image.
 */
export function notesAbout(rows) {
  const groups = new Map();
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const key = row.type === 'movie' ? `film:${row.id}` : `show:${row.show_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const titles = [...groups.values()];
  const shown = titles.length > MOST_NOTES ? titles.slice(0, MOST_NOTES - 1) : titles;
  const notes = shown.map((group) => noteFor(group));
  const rest = titles.slice(shown.length);
  if (rest.length) {
    const films = rest.filter(([r]) => r.type === 'movie').length;
    const shows = rest.length - films;
    const what = [films && plural(films, 'more film'), shows && plural(shows, films ? 'show' : 'more show')].filter(Boolean).join(' and ');
    notes.push({ heading: 'Also new', title: what, text: '', image: null });
  }
  return notes;
}

/** After a scan: tells everyone's open apps what it added that they may see. */
export function announceAdded(libraryId, ids, gone) {
  if (!ids.length) return;
  const rows = newToWatch(ids, gone);
  if (!rows.length) return;
  titlesAdded(libraryId, (user) => {
    const notes = notesAbout(rows.filter((row) => ratingAllowsRow(user, row)));
    return notes.length ? { libraryId, notes } : null;
  });
}
