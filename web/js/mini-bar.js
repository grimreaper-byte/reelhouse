// The bar at the bottom of the page that a player shrinks into (player-dock.js), for the film player and the channel
// player alike. On its left sits the player's own video, made small (app.css), or for a radio station a picture
// ([picture]). Then what's playing (a link to its page) with a second line, the player's [buttons] in the middle, its
// [tools], and ▲ (full screen again) and ✕ (stop) at the right. With [seek], a thin line along the top shows how far in
// it is, and a click on it goes there.
import { h, icon } from './dom.js';

export function miniBar({ buttons = [], tools = [], picture = null, seek = null, onExpand, onClose }) {
  const title = h('a.mini-title');
  const line = h('div.mini-line');
  const fill = h('div.mini-fill');
  const progress = seek
    ? h('div.mini-progress', {
      role: 'slider',
      'aria-label': 'Seek',
      onPointerdown: (e) => {
        const r = progress.getBoundingClientRect();
        if (r.width) seek(Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1));
      },
    }, fill)
    : null;
  const el = h('div.mini-bar', { role: 'region', 'aria-label': 'Now playing' },
    progress,
    picture && h('button.mini-thumb', { 'aria-label': 'Full screen', title: 'Full screen', onClick: onExpand }, picture),
    h('div.mini-info', title, line),
    h('div.mini-buttons', buttons),
    h('div.mini-tools',
      tools,
      h('button.pbtn', { 'aria-label': 'Full screen', title: 'Full screen', onClick: onExpand }, icon('chevronUp', 22)),
      h('button.pbtn', { 'aria-label': 'Stop', title: 'Stop', onClick: onClose }, icon('x', 20)),
    ),
  );
  return {
    el,
    /** What's playing: [text] (a link to [href] when there is one) and the [sub] line under it. */
    set({ text = '', href = null, sub = '' }) {
      title.textContent = text;
      title.title = text;
      if (href) title.setAttribute('href', href);
      else title.removeAttribute('href');
      line.textContent = sub;
      line.title = sub;
    },
    /** How far in, 0 to 1. */
    progress(ratio) {
      if (progress) fill.style.width = `${Math.min(100, Math.max(0, ratio * 100))}%`;
    },
  };
}
