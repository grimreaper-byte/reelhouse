// A film or show that isn't on the server, opened from a person's page or Home's Coming soon (server/films.js): what TMDB
// knows of it, laid out as a film's page is (views/item.js), with Request where Play would be. Once it's on the server,
// its own page opens.
import { h, icon, formatDate, formatDuration, setChildren } from '../dom.js';
import { api } from '../api.js';
import { confirmDialog, toast, toastError } from '../components.js';
import { liveRefresh } from '../live.js';
import { personUrl } from './person.js';
import {
  itemView, withRelated, backdrop, posterBlock, metaLine, ratingEl, overviewEl, castSection, credits,
} from './item.js';

export const filmView = (ctx) => titleView(ctx, 'films');
export const showView = (ctx) => titleView(ctx, 'shows');

async function titleView(ctx, kind) {
  const url = `/api/${kind}/${encodeURIComponent(ctx.params.tmdbId)}`;
  const data = await api.get(url, { signal: ctx.signal });
  if (data.itemId) {
    // It's here (it has arrived since, say): the page with Play.
    history.replaceState(history.state, '', `/item/${data.itemId}`);
    ctx.params = { id: String(data.itemId) };
    return itemView(ctx);
  }
  const { film } = data;
  liveRefresh('all');
  document.title = `${film.title} · Reelhouse`;
  ctx.onCleanup(() => {
    document.title = 'Reelhouse';
  });
  const page = h('div.detail',
    backdrop(film.images.backdrop),
    h('div.detail-body',
      h('div.detail-top',
        posterBlock(film.images.poster, { title: film.title }),
        h('div.detail-info',
          h('h1', film.title),
          metaLine([
            film.comingOn ? h('span.film-coming', `Coming ${formatDate(film.comingOn)}`) : film.year && h('span', String(film.year)),
            film.contentRating && h('span.pill', film.contentRating),
            film.duration && h('span', formatDuration(film.duration)),
            ratingEl(film.rating),
          ]),
          film.genres.length ? h('div.genres', film.genres.join(' · ')) : null,
          requestBlock(ctx, url, data),
          film.tagline && h('div.tagline', film.tagline),
          overviewEl(film.overview),
          credits(film),
          h('div.media-chips', h('span.chip', 'Not on this server')),
        ),
      ),
      castSection(film.cast, (c) => personUrl(c.name, null, c.tmdbId)),
    ),
  );
  return withRelated(page, `${url}/related`, film.type, ctx);
}

/** Asking for it, or who did; it follows other people's requests while the page is open. */
function requestBlock(ctx, url, data) {
  const { film } = data;
  const host = h('div');

  async function reload() {
    try {
      const d = await api.get(url, { signal: ctx.signal });
      data = { ...data, request: d.request, requests: d.requests };
      show();
    } catch (err) {
      if (err.name !== 'AbortError') console.warn('The request couldn’t be checked:', err.message);
    }
  }

  async function ask(button) {
    button.disabled = true;
    try {
      await api.post('/api/requests', { tmdbId: film.tmdbId, type: film.type });
      toast(`Requested “${film.title}”`);
    } catch (err) {
      toastError(err); // someone was quicker, or the limit is reached: the page then says which
    }
    await reload();
    button.disabled = false;
  }

  async function remove() {
    const { id, mine, username } = data.request;
    if (!mine && !(await confirmDialog({
      title: 'Remove this request?', message: `${username} asked for “${film.title}”.`, confirmLabel: 'Remove', danger: true,
    }))) return;
    try {
      await api.del(`/api/requests/${id}`);
      toast(`Removed the request for “${film.title}”`);
    } catch (err) {
      toastError(err);
    }
    await reload();
  }

  function show() {
    const { request, requests: { enabled, limit } } = data;
    if (!enabled) return setChildren(host);
    if (request) {
      return setChildren(host, h('div.detail-actions',
        h('span.film-asked', icon('check', 20), request.mine ? 'You asked for it' : `Asked for by ${request.username}`),
        request.canRemove && h('button.btn.btn-lg', { onClick: () => void remove() }, 'Remove request')));
    }
    const full = !!limit && limit.open >= limit.max;
    return setChildren(host,
      h('div.detail-actions', h('button.btn.btn-primary.btn-lg', { disabled: full, onClick: (e) => void ask(e.currentTarget) }, icon('plus', 20), 'Request')),
      full && h('p.hint.film-limit', `You can have ${limit.max} request${limit.max === 1 ? '' : 's'} waiting at a time; you have ${limit.open}. `
        + 'To ask for another, remove one of yours, or wait for one of them to arrive.'));
  }

  const onChange = () => void reload();
  window.addEventListener('reelhouse:requests', onChange);
  ctx.onCleanup(() => window.removeEventListener('reelhouse:requests', onChange));
  show();
  return host;
}
