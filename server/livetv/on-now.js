// What's on a channel, from the guide as it's kept (./guide.js): now and next for the players, and for Settings →
// Activity the programme on each channel being watched, with its cover and how far in it is, as a film's card has them.
import { guideWindow } from './guide.js';
import { postersFor, showKey, tmdbImage } from './recordings.js';
import { recordingTitle } from './tvheadend.js';

const HALF_HOUR = 1800;
const WINDOW = 6 * 3600;
const WAIT_MS = 1500; // how long the activity list waits for the guide and for a new cover: it's asked for every 5 seconds
const ASK_AGAIN_MS = 10 * 60 * 1000; // before asking TMDB again for a cover it couldn't be asked for

const seconds = (ms) => Math.floor(ms / 1000);

/** The guide's entries for what's on a channel [at] (epoch seconds) and what follows: { now, next }, null for none. */
export async function nowAndNext(channelUuid, at = seconds(Date.now())) {
  const from = Math.floor(at / HALF_HOUR) * HALF_HOUR;
  const events = (await guideWindow(from, from + WINDOW).catch(() => [])).filter((e) => e.channelUuid === channelUuid);
  const now = events.find((e) => e.start <= at && e.stop > at) || null;
  return { now, next: events.find((e) => e.start >= (now?.stop ?? at)) || null };
}

const askedAt = new Map(); // show key → when its cover was last asked for

/** A programme's cover from TMDB, by its exact name; null when it has none (or not yet). */
async function coverOf(title, waitMs) {
  const name = recordingTitle(title);
  const key = showKey(name);
  if (!key) return null;
  // TMDB out of reach isn't kept as "no cover", so it would be asked, and the log told, every 5 seconds.
  const now = Date.now();
  for (const [k, at] of askedAt) if (now - at > ASK_AGAIN_MS) askedAt.delete(k);
  const look = !askedAt.has(key);
  if (look) askedAt.set(key, now);
  return tmdbImage('poster', (await postersFor([name], { waitMs, look })).get(key));
}

/** [promise]'s answer, or null when it takes longer than [ms]. */
async function within(promise, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

// playId → the guide's entry last found for that stream, good for as long as it's on: while the guide is being fetched
// again or Tvheadend is down, and for someone who paused (Tvheadend forgets programmes that have finished).
const lastFound = new Map();

async function entryOn({ playId, channelUuid }, at) {
  const now = (await within(nowAndNext(channelUuid, at), WAIT_MS))?.now;
  if (now) lastFound.set(playId, now);
  const last = lastFound.get(playId);
  return last && last.start <= at && last.stop > at ? last : null;
}

async function programmeOf(stream) {
  const started = Date.now();
  // Paused, the picture stands still: so does the programme, where it was.
  const at = seconds(stream.state === 'paused' && stream.pausedAt ? stream.pausedAt : started);
  const e = await entryOn(stream, at);
  if (!e) return null;
  const title = e.title || 'Untitled';
  return {
    title,
    subtitle: e.subtitle || null,
    seasonNumber: e.seasonNumber ?? null,
    episodeNumber: e.episodeNumber ?? null,
    position: at - e.start,
    duration: e.stop - e.start,
    // Not for radio: TMDB has no stations' programmes, only films and TV shows that share their names.
    poster: stream.radio || !e.title ? null : await coverOf(title, Math.max(0, WAIT_MS - (Date.now() - started))).catch(() => null),
  };
}

/**
 * The activity list's streams, each live one with `onNow`: { title, subtitle, seasonNumber, episodeNumber, position,
 * duration, poster }, or null when the guide doesn't say (or not in time: a Tvheadend that's down holds nothing up).
 */
export function withProgrammes(streams) {
  for (const playId of lastFound.keys()) if (!streams.some((s) => s.playId === playId)) lastFound.delete(playId);
  return Promise.all(streams.map(async (s) => (s.mode === 'live' ? { ...s, onNow: await programmeOf(s).catch(() => null) } : s)));
}
