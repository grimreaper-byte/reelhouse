// Skip intro on the server: the scheduler with its real clock and checks, and what Settings → Intros & credits shows.
import { getSetting, settingsEvents } from '../settings.js';
import { cachedCapabilities } from '../media/ffmpeg.js';
import { activeTranscodeCount } from '../transcode/hls.js';
import { scanStatus } from '../scanner/index.js';
import { anyonePlaying } from '../activity.js';
import { logger } from '../lib/log.js';
import { analyseNext, finishRun, markerCounts, nextEpisode, prepareRun, stillToDo } from './analyse.js';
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

// New episodes ("Also listen to new episodes as soon as they're added"): those a scan found in a library folder that
// had media before it (server/scanner), not a new library's, a newly added folder's or a new server's first scan, which
// wait for the window or Analyse now. Kept until listened to (in memory: after a restart they wait for the window too).
// Files replaced in place count as new as well (nextEpisode).
const fresh = new Set();

const scheduler = createScheduler({
  config: () => getSetting('markerAnalysis'),
  available: fingerprintsAvailable,
  busy: busyReason,
  prepare: () => prepareRun(),
  next: (opts) => analyseNext({ ...opts, newOnly: opts.scope === 'new' ? [...fresh] : null }),
  finish: async () => {
    await finishRun();
    // Done, given up on, or gone: no longer waiting.
    const left = new Set(stillToDo([...fresh]));
    for (const id of fresh) if (!left.has(id)) fresh.delete(id);
  },
  hasNew: () => nextEpisode(new Set(), [...fresh]) != null,
  log,
});

let timer = null;
let first = null;

/** Starts the minute-by-minute check (after ffmpeg's abilities are known). */
export function startMarkerAnalysis() {
  if (timer) return;
  first = setTimeout(() => scheduler.tick(), 30 * 1000);
  first.unref();
  timer = setInterval(() => scheduler.tick(), 60 * 1000);
  timer.unref();
  settingsEvents.on('change', onSettings);
  if (fresh.size) scheduler.poke(); // found by a scan before ffmpeg's abilities were known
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
/**
 * A library scan finished. [newEpisodes]: the ids of episodes it found in folders that had media before (new
 * episodes); a file replaced in place may be waiting too.
 */
export function pokeMarkers(newEpisodes = []) {
  if (getSetting('markerAnalysis')?.newEpisodes !== false) for (const id of newEpisodes) fresh.add(id);
  return scheduler.poke();
}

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
    // Finished (or stopped) for this window: not started again in it unless a scan finds changes or an admin asks.
    restingUntilNext: state === 'idle' && s.idle,
    why: s.waiting,
    manual: s.manual,
    current: s.current,
    counts: markerCounts(),
    lastRun: s.lastRun,
  };
}
