// Skip intro on the server: the scheduler with its real clock and checks, and what Settings → Intros & credits shows.
import { get } from '../db.js';
import { getSetting, settingsEvents } from '../settings.js';
import { cachedCapabilities } from '../media/ffmpeg.js';
import { activeTranscodeCount } from '../transcode/hls.js';
import { scanStatus } from '../scanner/index.js';
import { anyonePlaying } from '../activity.js';
import { logger } from '../lib/log.js';
import { analyseNext, finishRun, markerCounts, nextEpisode, prepareRun } from './analyse.js';
import { createScheduler, inWindow, nextWindowStart } from './scheduler.js';

const log = logger('markers');

/** Whether this ffmpeg can make sound fingerprints (its chromaprint muxer). */
export const fingerprintsAvailable = () => !!cachedCapabilities()?.muxers?.chromaprint;

/** Why listening waits, or null. */
export function busyReason() {
  if (anyonePlaying()) return 'Someone is watching';
  if (activeTranscodeCount() > 0) return 'Something is being converted';
  if (scanStatus().running) return 'A library is being scanned';
  return null;
}

// The highest item id when Reelhouse started: episodes found after it are new ("new episodes as soon as they're added").
let newAfter = null;

const scheduler = createScheduler({
  config: () => getSetting('markerAnalysis'),
  available: fingerprintsAvailable,
  busy: busyReason,
  prepare: () => prepareRun(),
  next: (opts) => analyseNext({ ...opts, newAfter: opts.scope === 'new' ? newAfter ?? Number.MAX_SAFE_INTEGER : null }),
  finish: () => finishRun(),
  hasNew: () => newAfter != null && nextEpisode(new Set(), newAfter) != null,
  log,
});

let timer = null;
let first = null;

/** Starts the minute-by-minute check (after ffmpeg's abilities are known). */
export function startMarkerAnalysis() {
  if (timer) return;
  newAfter = get('SELECT MAX(id) AS id FROM items')?.id ?? 0;
  first = setTimeout(() => scheduler.tick(), 30 * 1000);
  first.unref();
  timer = setInterval(() => scheduler.tick(), 60 * 1000);
  timer.unref();
  settingsEvents.on('change', onSettings);
}

function onSettings(changed) {
  if ('markerAnalysis' in changed) scheduler.tick();
}

/** Stops it (shutting down): a run in progress ends, its episode is done again next time. */
export function stopMarkerAnalysis() {
  clearTimeout(first);
  clearInterval(timer);
  timer = null;
  settingsEvents.off('change', onSettings);
  return scheduler.stop();
}

export const analyseNow = () => scheduler.analyseNow();
export const stopAnalysis = () => scheduler.stop();
/** A library scan found changes: new episodes may be waiting. */
export const pokeMarkers = () => scheduler.poke();

const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** What Settings → Intros & credits shows. */
export function markerStatus(now = new Date()) {
  const cfg = getSetting('markerAnalysis');
  const s = scheduler.state;
  const available = fingerprintsAvailable();
  const state = !available ? 'unavailable'
    : s.running ? (s.waiting ? 'waiting' : 'running')
      : !cfg.enabled && !s.manual ? 'off' : 'idle';
  return {
    available,
    enabled: !!cfg.enabled,
    from: cfg.from,
    to: cfg.to,
    newEpisodes: cfg.newEpisodes !== false,
    scope: s.scope, // while running: 'all', or 'new' (new episodes only)
    clock: hhmm(now),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    inWindow: inWindow(now, cfg.from, cfg.to),
    nextWindow: nextWindowStart(now, cfg.from, cfg.to)?.getTime() ?? null,
    state,
    why: s.waiting,
    manual: s.manual,
    current: s.current,
    counts: markerCounts(),
    lastRun: s.lastRun,
  };
}
