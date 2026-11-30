// When Reelhouse listens to episodes for Skip intro: in the window the admin sets (Settings → Intros & credits,
// e.g. 02:00 to 06:00, in the server's own time), or now when an admin asks, until there's nothing left; and, when
// the admin leaves "new episodes as soon as they're added" on, new episodes whenever a scan finds them (only those:
// the rest wait for the window). A run stops at the end of the window (ffmpeg is stopped mid-episode, which is done
// again next time) and waits while anyone is watching, something is converted or a library is scanned.
//
// createScheduler takes everything it depends on, so tests can drive it with their own clock (server/markers/index.js
// gives it the real ones).

/** Minutes after midnight of "HH:MM", or null. */
export function parseTime(text) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(text ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Whether [date] (local time) is in the window from–to: across midnight when from is later; all day when equal. */
export function inWindow(date, from, to) {
  const f = parseTime(from);
  const t = parseTime(to);
  if (f == null || t == null) return false;
  if (f === t) return true;
  const now = date.getHours() * 60 + date.getMinutes();
  return f < t ? now >= f && now < t : now >= f || now < t;
}

/** When the window next opens after [date] (a Date), or null for a window that's always open. */
export function nextWindowStart(date, from, to) {
  const f = parseTime(from);
  if (f == null || f === parseTime(to)) return null;
  const d = new Date(date);
  d.setHours(Math.floor(f / 60), f % 60, 0, 0);
  if (d <= date) d.setDate(d.getDate() + 1);
  return d;
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const sleep = (ms, signal) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => {
    clearTimeout(timer);
    resolve();
  }, { once: true });
});

/**
 * A scheduler. [config]() → { enabled, from, to, newEpisodes }; [available]() → whether fingerprints can be made;
 * [busy]() → why to wait (a sentence) or null; [prepare](signal), [next]({ signal, onCurrent, scope }) → false when
 * nothing's left in that scope ('all', or 'new': new episodes only), else 'done' | 'failed' | 'missing'; [finish]();
 * [hasNew]() → whether new episodes are waiting. [now]() → Date.
 */
export function createScheduler({
  config, available, busy, prepare, next, finish, hasNew = () => true, now = () => new Date(), waitMs = 30000, log = null,
}) {
  const state = { running: false, manual: false, idle: false, pendingNew: false, scope: null, waiting: null, current: null, lastRun: null };
  let controller = null;
  let stopAsked = false;
  let running = null;

  /** What may be listened to now: 'all' (the window, or Analyse now), 'new' (new episodes waiting), or null. */
  function scope() {
    if (!available()) return null;
    const cfg = config();
    if (state.manual || (!!cfg.enabled && inWindow(now(), cfg.from, cfg.to))) return 'all';
    return state.pendingNew ? 'new' : null;
  }

  async function run() {
    controller = new AbortController();
    const { signal } = controller;
    stopAsked = false;
    state.running = true;
    const summary = {
      startedAt: now().getTime(), manual: state.manual, newOnly: scope() === 'new', analysed: 0, failed: 0,
      missing: 0, ended: null, endedAt: null,
    };
    let ended = null;
    let doneScope = null;
    try {
      await prepare(signal);
      while (!signal.aborted) {
        const why = busy();
        if (why) {
          state.waiting = why;
          await sleep(waitMs, signal);
          continue;
        }
        state.waiting = null;
        const s = scope();
        if (!s) break;
        state.scope = s; // the window may open during a run for new episodes: then it goes on with the rest
        const result = await next({ signal, onCurrent: (c) => { state.current = c; }, scope: s });
        // The server's other work gets a turn between episodes, even when one is passed over at once (its file can't be
        // reached), which takes no time.
        await nextTurn();
        if (result === false) {
          ended = 'done';
          doneScope = s;
          break;
        }
        if (result === 'done') summary.analysed++;
        else if (result === 'failed') summary.failed++;
        else if (result === 'missing') summary.missing++;
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        ended = 'error';
        log?.error(`Listening for intros stopped: ${err?.message || err}`);
      }
    } finally {
      try {
        await finish();
      } catch (err) {
        log?.error(`Working out intros failed: ${err?.message || err}`);
      }
      summary.ended = ended || (stopAsked ? 'stopped' : 'window');
      summary.endedAt = now().getTime();
      state.lastRun = summary;
      state.running = false;
      state.waiting = null;
      state.current = null;
      state.scope = null;
      if (ended === 'done') {
        state.pendingNew = false;
        if (doneScope === 'all') {
          state.idle = true; // nothing left until a library changes (poke) or the next window
          state.manual = false;
        }
      }
      if (summary.analysed || summary.failed || summary.missing) {
        const notes = [
          summary.failed && `${summary.failed} couldn't be read`,
          summary.missing && "some files couldn't be reached (a drive or share offline?): they wait for the next run",
        ].filter(Boolean);
        log?.info(`Listened to ${summary.analysed} episode${summary.analysed === 1 ? '' : 's'} for intros and credits`
          + `${notes.length ? ` (${notes.join('; ')})` : ''}; ${summary.ended === 'done' ? 'all done for now' : `stopped (${summary.ended})`}`);
      }
      controller = null;
    }
  }

  /** Starts or stops a run as the window, the settings and the admin say; runs every minute. */
  function tick() {
    const s = scope();
    if (!s) {
      if (!state.manual) state.idle = false; // a new window starts afresh
      if (state.running) controller?.abort();
      return null;
    }
    if (state.running) return running;
    if (s === 'all' && state.idle && !state.manual && !state.pendingNew) return null;
    running = run();
    return running;
  }

  return {
    tick,
    /** Listen now, whatever the window, until nothing is left. */
    analyseNow() {
      state.manual = true;
      state.idle = false;
      return tick();
    },
    /** Stop now; the window starts it again next time. */
    stop() {
      state.manual = false;
      state.pendingNew = false;
      if (state.running) {
        stopAsked = true;
        state.idle = true; // not again in this window unless asked
        controller?.abort();
      }
      return running;
    },
    /**
     * A library scan finished: new episodes may be waiting. They're listened to now when the admin says so (and any are
     * there), else in the window.
     */
    poke() {
      state.idle = false;
      if (config().newEpisodes && available() && hasNew()) {
        state.pendingNew = true;
        return tick();
      }
      return null;
    },
    state,
    /** The run in progress (a promise), if any. */
    get running() {
      return state.running ? running : null;
    },
  };
}
