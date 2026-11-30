// Where Skip intro's findings are kept (migration v22). An episode's two sound fingerprints (its start and its end)
// are files in cache/fingerprints, about 30 KB an episode; the fingerprints row says which state of the file they
// were made from, so a replaced file is done again. The intros and credits found from them are in markers, and
// marker_shows says which fingerprints each show's were worked out from.
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, tx, parseJson } from '../db.js';
import { dirs } from '../lib/paths.js';
import { chapterMarkers } from './chapters.js';
import { MATCH_VERSION } from './match.js';

// Bumped when fingerprints are made differently: every episode is listened to again.
export const FINGERPRINT_VERSION = 1;
export const MAX_ATTEMPTS = 3;

export const fingerprintPath = (itemId, part) => path.join(dirs.fingerprints, `${itemId}-${part}.fp`);

/** Whether a fingerprints row is for the file as it is now, and this version. */
export const isCurrent = (fp, item) => !!fp && fp.version === FINGERPRINT_VERSION
  && fp.file_size === item.file_size && fp.file_mtime === item.file_mtime;

function writeFile(file, items) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(items.buffer, items.byteOffset, items.byteLength));
  fs.renameSync(tmp, file);
}

/** Keeps an episode's fingerprints: { head: { start, items }, tail: { start, items } }. */
export function saveFingerprints(item, { head, tail }) {
  fs.mkdirSync(dirs.fingerprints, { recursive: true });
  writeFile(fingerprintPath(item.id, 'head'), head.items);
  writeFile(fingerprintPath(item.id, 'tail'), tail.items);
  run(
    `INSERT INTO fingerprints (item_id, file_size, file_mtime, version, head_start, tail_start, made_at, error, attempts)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0)
     ON CONFLICT(item_id) DO UPDATE SET file_size = excluded.file_size, file_mtime = excluded.file_mtime,
       version = excluded.version, head_start = excluded.head_start, tail_start = excluded.tail_start,
       made_at = excluded.made_at, error = NULL, attempts = 0`,
    item.id, item.file_size, item.file_mtime, FINGERPRINT_VERSION, head.start, tail.start, Date.now(),
  );
}

/**
 * Notes why an episode couldn't be fingerprinted; it's tried again next time, up to MAX_ATTEMPTS times for the same
 * file ([final]: not again until the file changes).
 */
export function recordFailure(item, message, { final = false } = {}) {
  const fp = get('SELECT * FROM fingerprints WHERE item_id = ?', item.id);
  const attempts = final ? MAX_ATTEMPTS : isCurrent(fp, item) && fp.error ? fp.attempts + 1 : 1;
  run(
    `INSERT INTO fingerprints (item_id, file_size, file_mtime, version, head_start, tail_start, made_at, error, attempts)
     VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET file_size = excluded.file_size, file_mtime = excluded.file_mtime,
       version = excluded.version, head_start = NULL, tail_start = NULL, made_at = excluded.made_at,
       error = excluded.error, attempts = excluded.attempts`,
    item.id, item.file_size, item.file_mtime, FINGERPRINT_VERSION, Date.now(), String(message).slice(0, 300), attempts,
  );
  for (const part of ['head', 'tail']) fs.rmSync(fingerprintPath(item.id, part), { force: true });
}

function readFile(file) {
  const buf = fs.readFileSync(file);
  return new Uint32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length - (buf.length % 4)));
}

/**
 * An episode's stored fingerprints ({ head, tail } with { start, items }), or null. A row whose files have gone (the
 * cache was cleared) is forgotten, so the episode is listened to again.
 */
export function loadFingerprints(item, fp) {
  try {
    return {
      head: { start: fp.head_start || 0, items: readFile(fingerprintPath(item.id, 'head')) },
      tail: { start: fp.tail_start, items: readFile(fingerprintPath(item.id, 'tail')) },
    };
  } catch {
    run('DELETE FROM fingerprints WHERE item_id = ?', item.id);
    return null;
  }
}

/** Removes fingerprint files no episode has any more (deleted episodes, failures). */
export function sweepFingerprints() {
  let names;
  try {
    names = fs.readdirSync(dirs.fingerprints);
  } catch {
    return 0;
  }
  const kept = new Set(all('SELECT item_id FROM fingerprints WHERE error IS NULL').map((r) => r.item_id));
  let removed = 0;
  for (const name of names) {
    const m = /^(\d+)-(head|tail)\.fp(\.tmp)?$/.exec(name);
    if (m && !m[3] && kept.has(Number(m[1]))) continue;
    fs.rmSync(path.join(dirs.fingerprints, name), { force: true });
    removed++;
  }
  return removed;
}

/** The intro and credits found by listening, while the episode's file is the one they were found in. */
export function storedMarkers(item) {
  const fp = get('SELECT * FROM fingerprints WHERE item_id = ?', item.id);
  if (!isCurrent(fp, item) || fp.error) return [];
  return all('SELECT type, start_sec, end_sec, source FROM markers WHERE item_id = ?', item.id)
    .map((m) => ({ type: m.type, start: m.start_sec, end: m.end_sec, source: m.source }));
}

const round = (t) => Math.round(t * 100) / 100;

/**
 * An episode's intro and end credits for the players: [{ type, start, end, source }] in seconds of the film, sorted.
 * Its chapter names first, else what was found by listening. [] for anything but an episode.
 */
export function markersFor(item, media = parseJson(item.media_json, null)) {
  if (item?.type !== 'episode') return [];
  const duration = media?.duration || item.duration;
  const fromChapters = chapterMarkers(media?.chapters, duration);
  const stored = fromChapters.length === 2 ? [] : storedMarkers(item);
  const out = [];
  for (const type of ['intro', 'credits']) {
    const m = fromChapters.find((x) => x.type === type) || stored.find((x) => x.type === type);
    if (m) out.push({ type, start: round(m.start), end: round(m.end), source: m.source });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Where an episode's end credits start (seconds), or null: watching up to there counts as watching it. */
export function creditsStart(item) {
  return markersFor(item).find((m) => m.type === 'credits')?.start ?? null;
}

/**
 * Keeps what was worked out for a show's episodes ([found]: Map of id → { intro?, credits? }), replacing what was
 * there for them, and which fingerprints it came from.
 */
export function saveShowMarkers(showId, signature, found) {
  tx(() => {
    for (const [id, m] of found) {
      run("DELETE FROM markers WHERE item_id = ? AND source = 'audio'", id);
      for (const type of ['intro', 'credits']) {
        if (m[type]) {
          run('INSERT INTO markers (item_id, type, start_sec, end_sec, source) VALUES (?, ?, ?, ?, ?)', id, type, round(m[type].start), round(m[type].end), 'audio');
        }
      }
    }
    run(
      `INSERT INTO marker_shows (show_id, signature, version, computed_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(show_id) DO UPDATE SET signature = excluded.signature, version = excluded.version, computed_at = excluded.computed_at`,
      showId, signature, MATCH_VERSION, Date.now(),
    );
  });
}
