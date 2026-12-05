// Settings → Intros & credits: what players do at an episode's intro and end credits (the server sends it as
// defaults.markers), when Reelhouse listens to episodes to find them, and how far it has got.
import { h, formatTime } from '../../dom.js';
import { api } from '../../api.js';
import { toastError } from '../../components.js';
import { panel, selectField, checkField, textField, saveButton, actionButton, loadSettings } from './form.js';

const INTRO = {
  button: 'Show a Skip intro button while it plays',
  auto: 'Skip it by itself',
  off: 'Nothing: the intro plays',
};
const CREDITS = {
  upnext: 'Show Up next with a countdown',
  off: 'Nothing: Up next shows when the episode ends',
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function statusLine(s) {
  if (!s.available) return 'This server’s ffmpeg can’t make sound fingerprints (it was built without chromaprint), so intros and credits come only from files whose chapters name them.';
  if (s.state === 'running') {
    return `Listening${s.scope === 'new' ? ' to new episodes' : ''} now: ${s.current?.label || 'starting'}${s.manual ? ' (asked for)' : ''}.`;
  }
  if (s.state === 'waiting') return `Waiting: ${s.why.toLowerCase()}. It carries on when that’s finished.`;
  if (s.state === 'off' && !s.counts.toDo) return 'Switched off.';
  if (s.state === 'off') return 'Switched off: new episodes aren’t listened to until it’s on, or until you press Analyse now.';
  if (!s.counts.toDo && s.counts.recompute) {
    return `Every episode has been listened to. Reelhouse now finds them better: ${plural(s.counts.recompute, 'show')} `
      + 'will be worked out again in the time set, from what was heard (no listening again), or press Analyse now.';
  }
  if (!s.counts.toDo) return 'Every episode has been listened to.';
  if (s.inWindow && s.restingUntilNext) {
    return s.lastRun?.ended === 'stopped'
      ? 'Stopped for now: it carries on next time, or when you press Analyse now.'
      : 'Done for now: the episodes left couldn’t be reached or read this time, and are tried again next time.';
  }
  if (s.inWindow) return 'Starting within a minute.';
  const next = s.nextWindow ? new Date(s.nextWindow) : null;
  return next ? `Next time: ${next.toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.` : 'Starting within a minute.';
}

function lastRunLine(r) {
  if (!r?.endedAt) return null;
  const how = { done: 'finished', window: 'stopped at the end of the time set', stopped: 'stopped', error: 'stopped by an error' }[r.ended] || r.ended;
  const took = formatTime((r.endedAt - r.startedAt) / 1000);
  const notes = `${r.failed ? `, ${r.failed} couldn’t be read` : ''}${r.missing ? ', some files couldn’t be reached (a drive or share offline?)' : ''}`;
  return `Last time${r.newOnly ? ' (new episodes)' : ''}: ${plural(r.analysed, 'episode')} listened to${notes} in ${took}, ${how}.`;
}

export async function markersTab(ctx) {
  const [{ settings: s, options }, first] = await Promise.all([
    loadSettings(ctx.signal),
    api.get('/api/admin/markers', { signal: ctx.signal }),
  ]);
  const intro = selectField('At an episode’s intro', (options.introModes || Object.keys(INTRO))
    .map((id) => ({ id, label: INTRO[id] || id })), s.introMode || 'button', {
    hint: 'In the web app, the Android app and Kodi; on a TV, OK presses the button while it shows. S presses it in the web player.',
  });
  const credits = selectField('When the end credits start', (options.creditsModes || Object.keys(CREDITS))
    .map((id) => ({ id, label: CREDITS[id] || id })), s.creditsMode || 'upnext', {
    hint: 'Up next plays the next episode when its 10 second countdown ends; "Watch credits" lets them play. After a show’s last '
      + 'episode there’s a Skip credits button instead. Watching up to the end credits counts as having watched the episode.',
  });

  const m = s.markerAnalysis || { enabled: true, from: '02:00', to: '06:00', newEpisodes: true };
  const enabled = checkField('Listen to episodes in the time below', m.enabled, {
    hint: 'The first time, every episode in your libraries; after that, whatever is still to do.',
  });
  const newEpisodes = checkField('Also listen to new episodes as soon as they’re added', m.newEpisodes !== false, {
    hint: 'A few seconds each, as soon as a scan finds them (or finds a file replaced), so they have Skip intro straight '
      + 'away. Only new episodes in folders your libraries already had: a new library, or a folder (a drive) newly added '
      + 'to one, waits for the time below or Analyse now, like the rest.',
  });
  const from = textField('From', m.from, { type: 'time' });
  const to = textField('To', m.to, { type: 'time' });

  const counts = h('div.marker-counts');
  const state = h('p.desc');
  const last = h('p.hint');
  // Always there: greyed out, with why, when there's nothing it can do.
  const runBtn = h('button.btn.btn-primary', {
    onClick: async () => {
      runBtn.disabled = true;
      try {
        show(await api.post('/api/admin/markers/run'));
        soon();
      } catch (err) {
        toastError(err);
        runBtn.disabled = false;
      }
    },
  }, 'Analyse now');
  const runWhy = h('span.hint', { style: { alignSelf: 'center' } });
  const stopBtn = actionButton('Stop', async () => {
    show(await api.post('/api/admin/markers/stop'));
    soon();
  });
  const clock = h('span');

  function show(st) {
    const c = st.counts;
    counts.replaceChildren(...[
      h('div', h('strong', String(c.analysed)), ` of ${plural(c.episodes, 'episode')} listened to`),
      h('div', h('strong', String(c.toDo)), ' still to do'),
      c.failed && h('div', h('strong', String(c.failed)), ' couldn’t be read'),
      h('div', h('strong', String(c.intros)), ` ${c.intros === 1 ? 'intro' : 'intros'} and `, h('strong', String(c.credits)), ' end credits found'),
    ].filter(Boolean));
    state.textContent = statusLine(st);
    last.textContent = lastRunLine(st.lastRun) || '';
    const busy = st.state === 'running' || st.state === 'waiting';
    const why = !st.available ? 'This ffmpeg can’t listen' : busy ? 'Listening now'
      : !c.toDo && !c.recompute ? 'Nothing to do: every episode has been listened to' : '';
    runBtn.disabled = !!why;
    runBtn.title = why;
    runWhy.textContent = why && !busy ? why : '';
    stopBtn.hidden = !(st.state === 'running' || st.state === 'waiting');
    clock.textContent = `${st.clock}${st.timeZone ? ` (${st.timeZone})` : ''}`;
    return st;
  }

  // Every 2 s while it listens, else every 15 s. A failed look (the server restarting) is tried again after 5 s, and
  // said once, not at every try (audit of 30 November: one failure stopped the page following it until reloaded).
  let timer = null;
  // Each look, or a look brought forward, takes the next number: a look that comes back after a newer one was
  // planned leaves the timing to that one (audit of 5 December: Analyse now during a look left two rounds of looks).
  let round = 0;
  // After Analyse now or Stop: the next look in a moment, not at the usual 15 s.
  const soon = () => {
    round++;
    clearTimeout(timer);
    timer = setTimeout(poll, 2000);
  };
  let failing = false;
  async function poll() {
    if (ctx.signal.aborted) return;
    const mine = ++round;
    let wait;
    try {
      const answer = await api.get('/api/admin/markers', { signal: ctx.signal });
      if (mine !== round) return; // a newer look is planned already: its answer, and its timing, count
      const st = show(answer);
      failing = false;
      wait = st.state === 'running' || st.state === 'waiting' ? 2000 : 15000;
    } catch (err) {
      if (ctx.signal.aborted || mine !== round) return;
      if (!failing) toastError(err);
      failing = true;
      wait = 5000;
    }
    timer = setTimeout(poll, wait);
  }
  ctx.onCleanup(() => clearTimeout(timer));
  show(first);
  timer = setTimeout(poll, first.state === 'running' || first.state === 'waiting' ? 2000 : 15000);

  return h('div',
    h('h2', 'Intros & credits'),
    h('p.lead', 'Skip intro and Up next at the end credits, for episodes. Reelhouse finds an intro or end credits by '
      + 'listening for the music a show’s episodes share, and from files whose chapters name them (as many anime have).'),
    panel('In the players', null, intro.el, credits.el,
      h('div.panel-actions', saveButton('Save', () => ({ introMode: intro.value, creditsMode: credits.value })))),
    panel('Finding them', 'Each episode is listened to once: its first quarter and its last few minutes, a few seconds '
      + 'of work each, one at a time. It waits while anyone is watching, something is converted or a library is scanned, '
      + 'and stops at the end of the time set, carrying on next time.',
    enabled.el,
    h('div.field-row', from.el, to.el),
    h('div.hint', 'In the server’s own time, now ', clock, '. A “from” later than “to” runs overnight; the same time twice, all day. '
      + 'In Docker, set TZ to your time zone (e.g. Europe/London), or the server runs on UTC.'),
    h('div.field-gap', newEpisodes.el),
    h('div.panel-actions', saveButton('Save', () => ({ markerAnalysis: { enabled: enabled.value, from: from.value, to: to.value, newEpisodes: newEpisodes.value } }), {
      after: async () => show(await api.get('/api/admin/markers')),
    }))),
    panel('Progress', null, state, counts, last, h('div.panel-actions', runBtn, stopBtn, runWhy)),
  );
}
