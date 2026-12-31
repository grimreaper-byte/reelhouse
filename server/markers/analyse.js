// Listening to episodes for Skip intro: which episodes are to be done, fingerprinting one (its first quarter, at most
// 10 minutes, and its last 30 %, at most 6 minutes, of its default sound track), and working out a show's intros and
// credits from the fingerprints of its episodes (server/markers/match.js). The scheduler (scheduler.js) decides when.
import path from 'node:path';
import { all, get, parseJson } from '../db.js';
import { audioFingerprint } from '../media/ffmpeg.js';
import { selectAudio } from '../transcode/profile.js';
import { statSoon } from '../lib/drives.js';
import { logger } from '../lib/log.js';
import {
  FINGERPRINT_VERSION, MAX_ATTEMPTS, isCurrent, loadFingerprints, recordFailure, saveFingerprints, saveShowMarkers,
  sweepFingerprints,
} from './store.js';
import { MATCH_VERSION, showMarkers } from './match.js';
import { chapterMarkers } from './chapters.js';

const log = logger('markers');

export const MIN_DURATION = 180;
const HEAD_SHARE = 0.25;
const HEAD_MAX = 600;
const TAIL_SHARE = 0.3;
const TAIL_MAX = 360;

// Episodes that can be compared: with a file, in a numbered season (not specials), 3 minutes or longer, in a show
// with at least two of them.
const ELIGIBLE = `e.type = 'episode' AND e.file_path IS NOT NULL AND COALESCE(e.season_number, 1) <> 0
  AND COALESCE(e.duration, 0) >= ${MIN_DURATION}`;
const SHOWS = `shows AS (SELECT e.show_id, MAX(e.added_at) AS newest FROM items e WHERE ${ELIGIBLE}
  GROUP BY e.show_id HAVING COUNT(*) >= 2)`;

// Still to be listened to: never, a file replaced since, an older version, or one that couldn't be read (MAX_ATTEMPTS).
const TO_DO = `(f.item_id IS NULL OR f.version <> ? OR f.file_size IS NOT e.file_size OR f.file_mtime IS NOT e.file_mtime
  OR (f.error IS NOT NULL AND f.attempts < ?))`;
const REPLACED = '(f.item_id IS NOT NULL AND (f.file_size IS NOT e.file_size OR f.file_mtime IS NOT e.file_mtime))';

const fpFields = (r) => ({ version: r.f_version, file_size: r.f_size, file_mtime: r.f_mtime });
const doneRow = (r) => r.f_version != null && isCurrent(fpFields(r), r) && r.f_error == null;

/**
 * The next episode to listen to (newest shows first), leaving out [skip] (episode ids) and [skipShows] (show ids), or
 * null. [newOnly] (ids, or null for any): only new ones: those ids (episodes a scan found in a library folder that had
 * media before, see server/markers/index.js), or one whose file was replaced since it was listened to.
 */
export function nextEpisode(skip = new Set(), newOnly = null, skipShows = new Set()) {
  return get(
    `WITH ${SHOWS}
     SELECT e.* FROM items e JOIN shows s ON s.show_id = e.show_id LEFT JOIN fingerprints f ON f.item_id = e.id
     WHERE ${ELIGIBLE} AND ${TO_DO}
       AND (? IS NULL OR e.id IN (SELECT value FROM json_each(?)) OR ${REPLACED})
       AND e.id NOT IN (SELECT value FROM json_each(?)) AND e.show_id NOT IN (SELECT value FROM json_each(?))
     ORDER BY s.newest DESC, e.show_id, COALESCE(e.season_number, 0), COALESCE(e.episode_number, 999999), e.id
     LIMIT 1`,
    FINGERPRINT_VERSION, MAX_ATTEMPTS, newOnly ? 1 : null, JSON.stringify(newOnly ? [...newOnly] : []),
    JSON.stringify([...skip]), JSON.stringify([...skipShows]),
  ) || null;
}

/**
 * Which of [ids] (new episodes) are still to be listened to: not done, not given up on, still there. A show's first
 * episode stays (it's listened to with the second).
 */
export function stillToDo(ids) {
  if (!ids.length) return [];
  return all(
    `SELECT e.id FROM items e LEFT JOIN fingerprints f ON f.item_id = e.id
     WHERE ${ELIGIBLE} AND ${TO_DO} AND e.id IN (SELECT value FROM json_each(?))`,
    FINGERPRINT_VERSION, MAX_ATTEMPTS, JSON.stringify([...ids]),
  ).map((r) => r.id);
}

/**
 * Fingerprints one episode. Resolves 'done', 'failed' (noted; tried again later) or 'missing' (its file can't be
 * reached now: a drive or share offline); rejects with an AbortError when stopped.
 */
export async function analyseEpisode(item, { signal = null } = {}) {
  if (!(await statSoon(item.file_path))) return 'missing';
  const media = parseJson(item.media_json, null);
  const audio = media && selectAudio(media, null);
  const duration = media?.duration || item.duration;
  if (!audio || !(duration > 0)) {
    recordFailure(item, audio ? 'Unknown length' : 'No sound track', { final: true });
    return 'failed';
  }
  const headLength = Math.min(duration * HEAD_SHARE, HEAD_MAX);
  const tailStart = Math.max(0, duration - Math.min(duration * TAIL_SHARE, TAIL_MAX));
  try {
    const head = await audioFingerprint(item.file_path, { streamIndex: audio.index, start: 0, length: headLength, signal });
    const tail = await audioFingerprint(item.file_path, { streamIndex: audio.index, start: tailStart, length: duration - tailStart + 5, signal });
    saveFingerprints(item, { head: { start: 0, items: head }, tail: { start: tailStart, items: tail } });
    return 'done';
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    if (!(await statSoon(item.file_path))) return 'missing';
    log.warn(`Couldn't listen to ${label(item)}: ${err.message}`);
    recordFailure(item, err.message);
    return 'failed';
  }
}

/** "Show · S2 E3", for the status line and the log. */
export function label(item) {
  const show = get('SELECT title FROM items WHERE id = ?', item.show_id)?.title || 'An episode';
  const ep = item.season_number != null ? ` · S${item.season_number} E${item.episode_number ?? '?'}` : '';
  return `${show}${ep}`;
}

/**
 * The eligible episodes of all shows (or one) with their fingerprints' rows. [columns]: the episodes' (all of them for
 * working a show out; a few for every show's signature, which would otherwise read every episode's media details).
 */
function episodesWithPrints(showId = null, columns = 'e.*') {
  return all(
    `SELECT ${columns}, f.version AS f_version, f.file_size AS f_size, f.file_mtime AS f_mtime, f.made_at AS f_made,
            f.error AS f_error, f.attempts AS f_attempts, f.head_start AS f_head, f.tail_start AS f_tail
     FROM items e LEFT JOIN fingerprints f ON f.item_id = e.id
     WHERE ${ELIGIBLE}${showId != null ? ' AND e.show_id = ?' : ''}
     ORDER BY e.show_id, COALESCE(e.season_number, 0), COALESCE(e.episode_number, 999999), e.sort_title, e.id`,
    ...(showId != null ? [showId] : []),
  );
}

/** Each show's signature: which fingerprints its markers are worked out from ("id:madeAt,…"; '' for none). */
function signatures(rows) {
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r.show_id)) out.set(r.show_id, []);
    if (doneRow(r)) out.get(r.show_id).push(`${r.id}:${r.f_made}`);
  }
  return new Map([...out].map(([id, list]) => [id, list.join(',')]));
}

/** Shows whose intros and credits are to be worked out again: new or changed fingerprints, or a newer matcher. */
export function staleShows() {
  const sigs = signatures(episodesWithPrints(null, 'e.id, e.show_id, e.file_size, e.file_mtime'));
  const saved = new Map(all('SELECT * FROM marker_shows').map((r) => [r.show_id, r]));
  const out = [];
  for (const [showId, sig] of sigs) {
    const s = saved.get(showId);
    if (s ? s.signature !== sig || s.version !== MATCH_VERSION : sig.includes(',')) out.push(showId);
  }
  // Shows worked out before that have no episodes to compare any more: their findings go.
  for (const showId of saved.keys()) if (!sigs.has(showId) && saved.get(showId).signature !== '') out.push(showId);
  return out;
}

/** Works out a show's intros and credits again from its stored fingerprints. Resolves { episodes, intros, credits }. */
export async function recomputeShow(showId) {
  const rows = episodesWithPrints(showId);
  const list = [];
  rows.forEach((r, order) => {
    if (!doneRow(r)) return;
    const prints = loadFingerprints(r, { head_start: r.f_head, tail_start: r.f_tail });
    if (!prints) {
      r.f_version = null; // its files had gone: listened to again
      return;
    }
    const media = parseJson(r.media_json, null);
    list.push({
      id: r.id, seasonNumber: r.season_number, episodeNumber: r.episode_number, order, duration: media?.duration || r.duration, chapters: media?.chapters || [],
      head: prints.head, tail: prints.tail,
    });
  });
  const found = list.length >= 2 ? await showMarkers(list) : new Map();
  const all_ = new Map(all("SELECT id FROM items WHERE type = 'episode' AND show_id = ?", showId).map((e) => [e.id, found.get(e.id) || {}]));
  saveShowMarkers(showId, signatures(rows).get(showId) || '', all_);
  let intros = 0;
  let credits = 0;
  for (const m of found.values()) {
    if (m.intro) intros++;
    if (m.credits) credits++;
  }
  return { episodes: list.length, intros, credits };
}

// Episodes whose chapters name an intro or end credits (players use those first, no listening needed), for the counts:
// worked out again only when the episodes change (a scan), not at every look at Settings.
let chapterCache = { key: null, intro: new Set(), credits: new Set() };
function chapterFound() {
  const key = JSON.stringify(get("SELECT MAX(updated_at) AS u, COUNT(*) AS n FROM items WHERE type = 'episode'"));
  if (chapterCache.key === key) return chapterCache;
  const intro = new Set();
  const credits = new Set();
  const rows = all(
    `WITH ${SHOWS}
     SELECT e.id, e.duration, json_extract(e.media_json, '$.duration') AS d, json_extract(e.media_json, '$.chapters') AS ch
     FROM items e JOIN shows s ON s.show_id = e.show_id
     WHERE ${ELIGIBLE} AND json_valid(e.media_json) AND json_array_length(e.media_json, '$.chapters') > 0`,
  );
  for (const r of rows) {
    for (const m of chapterMarkers(parseJson(r.ch, []), r.d || r.duration)) (m.type === 'intro' ? intro : credits).add(r.id);
  }
  chapterCache = { key, intro, credits };
  return chapterCache;
}

/**
 * Counts for Settings: episodes that can be listened to, done, still to do, failed, the intros and end credits they
 * have (found by listening, or named by their chapters; an episode counts once), and the shows whose findings came
 * from an older matcher (worked out again from their stored fingerprints at the next run: [recompute]).
 */
export function markerCounts() {
  const rows = all(
    `WITH ${SHOWS}
     SELECT e.id, e.file_size, e.file_mtime, f.version AS f_version, f.file_size AS f_size, f.file_mtime AS f_mtime,
            f.error AS f_error, f.attempts AS f_attempts
     FROM items e JOIN shows s ON s.show_id = e.show_id LEFT JOIN fingerprints f ON f.item_id = e.id WHERE ${ELIGIBLE}`,
  );
  let analysed = 0;
  let failed = 0;
  for (const r of rows) {
    if (r.f_version == null || !isCurrent(fpFields(r), r)) continue;
    if (r.f_error == null) analysed++;
    else if (r.f_attempts >= MAX_ATTEMPTS) failed++;
  }
  const chapters = chapterFound();
  const intros = new Set(chapters.intro);
  const credits = new Set(chapters.credits);
  for (const m of all(
    `SELECT m.item_id, m.type FROM markers m JOIN items e ON e.id = m.item_id JOIN fingerprints f ON f.item_id = e.id
     WHERE f.version = ? AND f.file_size IS e.file_size AND f.file_mtime IS e.file_mtime AND f.error IS NULL`,
    FINGERPRINT_VERSION,
  )) (m.type === 'intro' ? intros : credits).add(m.item_id);
  return {
    episodes: rows.length,
    analysed,
    failed,
    toDo: rows.length - analysed - failed,
    intros: intros.size,
    credits: credits.size,
    recompute: get("SELECT COUNT(*) AS n FROM marker_shows WHERE version <> ? AND signature <> ''", MATCH_VERSION).n,
  };
}

// ---------- a run (driven by scheduler.js) ----------

let lastShow = null;
// Passed over for the rest of a run: episodes whose file couldn't be reached or read (tried again in the next run, up
// to MAX_ATTEMPTS times for one that can't be read), and shows whose folder can't be reached (a drive or share offline:
// the scanner keeps their episodes, so without this a run would go through every one of them).
const passed = new Set();
const unreachableShows = new Set();

/** Before a run: old fingerprint files cleared away, and shows with new fingerprints worked out. */
export async function prepareRun() {
  passed.clear();
  unreachableShows.clear();
  lastShow = null;
  const swept = sweepFingerprints();
  if (swept) log.info(`Removed ${swept} fingerprint files no episode needs any more`);
  for (const id of staleShows()) await recomputeShow(id);
}

/**
 * Listens to the next episode (only new ones with [newOnly], see nextEpisode). Resolves false when there's none left,
 * else what happened ('done', 'failed', 'missing'). A show's findings are worked out as soon as the run moves on to
 * another show.
 */
export async function analyseNext({ signal = null, onCurrent = () => {}, newOnly = null } = {}) {
  const row = nextEpisode(passed, newOnly, unreachableShows);
  if (!row) return false;
  if (lastShow != null && lastShow !== row.show_id) await recomputeShow(lastShow);
  lastShow = row.show_id;
  onCurrent({ itemId: row.id, label: label(row) });
  const result = await analyseEpisode(row, { signal });
  if (result !== 'done') passed.add(row.id);
  // Its folder gone too (an unplugged drive; an unmounted share is an empty folder): the rest of the show waits.
  if (result === 'missing' && !(await statSoon(path.dirname(row.file_path)))) unreachableShows.add(row.show_id);
  return result;
}

/** After a run: everything listened to so far is worked out. */
export async function finishRun() {
  lastShow = null;
  for (const id of staleShows()) await recomputeShow(id);
}
