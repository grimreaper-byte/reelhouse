import { h, icon, formatTime, formatBytes, clear, episodeLabel, copiedLabel } from '../../dom.js';
import { api } from '../../api.js';
import { panel } from './form.js';

/** One thing being watched: its cover, what it is, who's watching and how, and how far in it is (left out: unknown). */
function card(s, cover, { title, about, how, progress }) {
  return h('div.list-row.activity-card',
    cover,
    h('div.grow',
      h('div.title', title),
      about && h('div.sub.about', { title: about }, about),
      h('div.sub', [s.username, s.client, s.ip].filter(Boolean).join(' · ')),
      h('div.sub', `${s.state === 'paused' ? 'Paused' : 'Playing'} · ${how}`),
      progress && [
        h('div.bar', h('div', { style: { width: `${progress.duration && progress.position ? Math.min(100, (progress.position / progress.duration) * 100) : 0}%` } })),
        h('div.sub', progress.position == null ? 'Starting…' : `${formatTime(progress.position)} / ${formatTime(progress.duration)}`),
      ],
    ));
}

/** An episode or a programme: "S1 · E3 — its title", as the player has them. */
const episodeLine = (s, title) => [episodeLabel(s), title].filter(Boolean).join(' — ');

const filmCard = (s) => card(s,
  // The film's cover; an episode's is its season's, else its show's (the server's poster chain).
  h('img.poster', { src: `/api/images/${s.itemId}/poster?w=160`, alt: '', loading: 'lazy' }), {
    title: s.grandparentTitle || s.title,
    about: s.grandparentTitle && episodeLine(s, s.title),
    how: s.mode === 'direct' ? 'Direct play' : s.mode === 'download' ? 'Downloaded copy' : s.videoCopy ? copiedLabel(s) : `Converting${s.reasons?.length ? ` (${s.reasons.join(', ')})` : ''}`,
    progress: s,
  });

/** A channel's logo, in the space of a cover. */
const channelLogo = (s) => h('div.poster.logo', h('img', {
  src: `/api/livetv/channels/${s.channelUuid}/icon`, alt: '', loading: 'lazy',
  onError: (e) => e.target.replaceWith(icon(s.radio ? 'radio' : 'tv', 28)),
}));

/** A channel, as a film: what's on it now, its cover (else the channel's logo) and how far in it is, as the guide says. */
const channelCard = (s) => card(s,
  s.onNow?.poster
    ? h('img.poster', { src: `${s.onNow.poster}?w=160`, alt: '', loading: 'lazy', onError: (e) => e.target.replaceWith(channelLogo(s)) })
    : channelLogo(s), {
    title: s.onNow?.title || s.title,
    about: s.onNow && [s.title, episodeLine(s.onNow, s.onNow.subtitle)].filter(Boolean).join(' · '),
    how: s.radio ? 'Live radio' : `Live TV${s.qualityLabel ? ` (${s.qualityLabel})` : ''}`,
    progress: s.onNow,
  });

export async function activityTab(ctx) {
  const now = h('div');
  const logs = h('div.log-view');
  const info = h('div');

  async function refresh() {
    try {
      const [a, status, l] = await Promise.all([
        api.get('/api/activity'),
        api.get('/api/admin/status'),
        api.get('/api/admin/logs?limit=400'),
      ]);
      if (ctx.signal.aborted) return;
      clear(now).append(a.sessions.length
        ? h('div.list', a.sessions.map((s) => (s.mode === 'live' ? channelCard(s) : filmCard(s))))
        : h('p.hint', { style: { margin: 0 } }, 'Nobody is watching right now.'));

      const atBottom = logs.scrollTop + logs.clientHeight >= logs.scrollHeight - 20;
      clear(logs).append(...l.logs.map((e) => h(`div${e.level === 'warn' ? '.warn' : e.level === 'error' ? '.error' : ''}`,
        `${new Date(e.t).toLocaleTimeString()} [${e.scope}] ${e.msg}`)));
      if (atBottom) logs.scrollTop = logs.scrollHeight;

      const up = status.uptime;
      clear(info).append(h('dl.kv',
        h('dt', 'Version'), h('dd', status.commit ? `${status.version} (build ${status.commit})` : status.version),
        h('dt', 'System'), h('dd', status.platform),
        h('dt', 'Node.js'), h('dd', status.node),
        h('dt', 'CPU cores'), h('dd', String(status.cpus)),
        h('dt', 'Memory'), h('dd', `${formatBytes(status.memory.total - status.memory.free)} used of ${formatBytes(status.memory.total)}`),
        h('dt', 'Uptime'), h('dd', up > 86400 ? `${Math.floor(up / 86400)} days` : formatTime(up)),
        h('dt', 'Active conversions'), h('dd', String(status.transcodes.filter((t) => t.running).length)),
      ));
    } catch {
      // keep the last good view
    }
  }
  await refresh();
  const timer = setInterval(refresh, 5000);
  ctx.onCleanup(() => clearInterval(timer));
  setTimeout(() => {
    logs.scrollTop = logs.scrollHeight;
  }, 0);

  return h('div',
    h('h2', 'Activity & logs'),
    h('p.lead', 'What’s playing now, and what the server has been up to.'),
    panel('Now playing', null, now),
    panel('Server', null, info),
    panel('Log', 'The most recent server messages. Useful when something isn’t working.', logs,
      h('div.panel-actions', h('button.btn', { onClick: refresh }, icon('refresh', 16), 'Refresh'))),
  );
}
