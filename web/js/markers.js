// Skip intro and Up next at the end credits, in the web player: which button shows when. An episode's markers come
// with its playback ({ type: 'intro' | 'credits', start, end } in seconds of the film); what to do at each is the
// server's (Settings → Intros & credits, sent as defaults.markers). The Android app and Kodi follow the same rules
// (PlayerLogic.kt, kodi resources/lib/skip.py); test/markers-player.test.js checks them.

export const DEFAULT_MODES = { intro: 'button', credits: 'upnext' };
const MIN_LENGTH = 10;

/** The markers worth a button: an intro or credits of 10 s or more, inside the file, in order. */
export function usableMarkers(list, duration) {
  const d = Number(duration) > 0 ? Number(duration) : Infinity;
  return (Array.isArray(list) ? list : [])
    .filter((m) => m && (m.type === 'intro' || m.type === 'credits') && Number.isFinite(m.start) && Number.isFinite(m.end))
    .map((m) => ({ type: m.type, start: Math.max(0, m.start), end: Math.min(m.end, d) }))
    .filter((m) => m.end - m.start >= MIN_LENGTH && m.start < d)
    .sort((a, b) => a.start - b.start);
}

/** What players are to do: the server's choices, with the defaults for anything it doesn't say. */
export const markerModes = (defaults) => ({ ...DEFAULT_MODES, ...(defaults || {}) });

/**
 * The marker to show a button for at [t] (seconds of the film), or null: from half a second before it starts until
 * a second before it ends, unless its kind is off ([modes]) or the viewer dismissed it ([dismissed]: a Set of types).
 */
export function segmentAt(markers, t, modes = DEFAULT_MODES, dismissed = new Set()) {
  for (const m of markers || []) {
    if ((modes?.[m.type] ?? DEFAULT_MODES[m.type]) === 'off' || dismissed.has(m.type)) continue;
    if (t >= m.start - 0.5 && t < m.end - 1) return m;
  }
  return null;
}

/** Going back to before a dismissed marker (more than 2 s before its start) brings its button back. */
export function undismiss(markers, t, dismissed) {
  for (const m of markers || []) if (dismissed.has(m.type) && t < m.start - 2) dismissed.delete(m.type);
}

/** The button's words: Skip intro, or at the credits Play next episode (Up next showing) or Skip credits. */
export const segmentLabel = (type, hasNext) => (type === 'intro' ? 'Skip intro' : hasNext ? 'Play next episode' : 'Skip credits');
