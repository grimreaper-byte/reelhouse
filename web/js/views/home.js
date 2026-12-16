import { h, timeAgo } from '../dom.js';
import { api } from '../api.js';
import { hubRow, emptyState } from '../components.js';
import { isAdmin } from '../state.js';
import { liveRefresh } from '../live.js';
import { avatarContent } from '../avatar.js';

export async function homeView(ctx) {
  liveRefresh('all');
  const { hubs, libraries } = await api.get('/api/hubs/home?channels=1&soon=1', { signal: ctx.signal });
  const page = h('div.page');
  if (!libraries.length) {
    page.append(emptyState(
      'No libraries yet',
      isAdmin()
        ? 'Add a folder with your movies or TV shows and Reelhouse will organize it for you.'
        : 'Ask the server owner to add a library or give you access to one.',
      isAdmin() && h('a.btn.btn-primary', { href: '/settings/libraries?welcome=1' }, 'Add a library'),
    ));
    return page;
  }
  if (!hubs.length) {
    const scan = await api.get('/api/scan/status', { signal: ctx.signal }).catch(() => null);
    page.append(emptyState(
      scan?.running ? 'Scanning your media…' : 'Nothing here yet',
      scan?.running
        ? `Reading ${scan.libraryName}${scan.total ? ` (${scan.done} of ${scan.total})` : ''}. This page will fill up as files are found.`
        : 'Your libraries are empty. Check that the folders contain video files.',
    ));
    if (scan?.running) {
      const t = setTimeout(() => {
        if (!ctx.signal.aborted && location.pathname === '/') import('../router.js').then((r) => r.render());
      }, 4000);
      ctx.onCleanup(() => clearTimeout(t));
    }
    return page;
  }
  for (const hub of hubs) {
    page.append(hubRow({
      title: hub.title,
      href: hub.libraryId ? `/library/${hub.libraryId}?sort=added&order=desc` : null,
      items: hub.items,
      style: hub.style,
      byline: hub.id === 'others' ? watchedByFaces : undefined,
      subtitle: hub.id === 'others' ? (item) => (item.watchedAt ? timeAgo(item.watchedAt) : '') : undefined,
    }));
  }
  return page;
}

const MAX_FACES = 3;

/**
 * Who watched a "Watched by Others" card, as Requests shows who asked: their pictures (overlapping when there are
 * several), then "sam", "sam and jo" or "sam and 2 others"; every name when pointed at. The time goes on the line under.
 */
export function watchedByFaces(item) {
  // A server before 0.29.0 sends the names alone: their first letters then.
  const people = item.watchedByUsers || (item.watchedBy || []).map((username) => ({ username }));
  if (!people.length) return null;
  const names = people.map((p) => p.username);
  const who = names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(' and ');
  return h('div.request-by', { title: names.join(', ') },
    h('span.faces', people.slice(0, MAX_FACES).map((p) => h('span.avatar.avatar-xs', avatarContent(p)))),
    h('span', who));
}
