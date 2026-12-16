// What the Requests screen and the page of a film that isn't on the server show and do, apart from drawing it: the
// wording (as the web and Android apps have it), what a card opens, the grid's lines, and where the focus goes when
// the card that had it is gone.

import {FilmRequest, FilmResult, RequestedBy, RequestLimit} from '../api/types';
import {Route} from '../nav/stack';
import {formatDate} from './format';

/** Who asked for it. */
export function askedFor(r: {username: string; mine?: boolean}): string {
  return r.mine ? 'You asked for it' : `Asked for by ${r.username}`;
}

/** Why someone can't ask for another: they have as many requests waiting as they may. Null when they can. */
export function limitReached(limit: RequestLimit | null | undefined): string | null {
  if (!limit || limit.open < limit.max) return null;
  return (
    `You can have ${limit.max} request${limit.max === 1 ? '' : 's'} waiting at a time; you have ${limit.open}. ` +
    'To ask for another, remove one of yours, or wait for one of them to arrive.'
  );
}

/** "1995", "TV show · 2022". */
export function typeAndYear(t: {type?: string; year?: number | null}): string {
  return [t.type === 'show' ? 'TV show' : null, t.year != null ? String(t.year) : null].filter(Boolean).join(' · ');
}

/** What a found film says about itself: that it's here, or who asked for it. */
export function resultState(r: FilmResult): string | null {
  if (r.onServer != null) return 'On the server';
  return r.request ? askedFor(r.request) : null;
}

/** The day a film was asked for: "28 Oct 2026". */
export function requestedDay(r: FilmRequest): string {
  return formatDate(r.requestedAt);
}

/** What the one button on the page of a film that isn't on the server is now. */
export type RequestButton =
  /** full: the limit is reached, so pressing it only says why. */
  | {kind: 'ask'; label: string; full: string | null}
  | {kind: 'remove'; label: string; request: RequestedBy; confirm: boolean; note: string}
  /** Someone else's, which only they or an admin can take back: the button says whose, and pressing it only says why. */
  | {kind: 'asked'; label: string; why: string};

/** Null: Requests is off here, so there's no button. */
export function requestButton(
  request: RequestedBy | null | undefined,
  requests: {enabled?: boolean; limit?: RequestLimit | null} | undefined,
): RequestButton | null {
  if (!requests?.enabled) return null;
  if (!request) return {kind: 'ask', label: 'Request', full: limitReached(requests.limit)};
  if (!request.canRemove) {
    return {kind: 'asked', label: askedFor(request), why: `Only ${request.username} or an admin can remove this request.`};
  }
  return {kind: 'remove', label: 'Remove request', request, confirm: !request.mine, note: askedFor(request)};
}

// ---------- the grid ----------

export type GridCard =
  | {key: string; kind: 'result'; title: FilmResult}
  | {key: string; kind: 'request'; title: FilmRequest};

export type Line =
  | {kind: 'heading'; key: string; text: string}
  | {kind: 'note'; key: string; text: string}
  | {kind: 'busy'; key: string}
  /** first: the grid's first cards (the list scrolls right up for them, so their heading shows). */
  | {kind: 'cards'; key: string; cards: GridCard[]; first: boolean};

export type Search =
  | {kind: 'idle'}
  | {kind: 'searching'}
  | {kind: 'done'; query: string; results: FilmResult[]}
  | {kind: 'failed'; message: string};

/** What a card opens: the film's own page when it's on the server, else the page where it can be asked for. */
export function opens(card: GridCard): Route {
  const t = card.title;
  if (card.kind === 'result' && card.title.onServer != null) return {name: 'item', id: card.title.onServer};
  return {name: 'film', tmdbId: t.tmdbId, show: t.type === 'show'};
}

/** The screen's lines under the search box: what the search found, then every request. */
export function gridLines(
  search: Search,
  requests: readonly FilmRequest[],
  available: boolean,
  columns: number,
): Line[] {
  const lines: Line[] = [];
  let first = true;
  const cards = (section: string, all: GridCard[]) => {
    for (let i = 0; i < all.length; i += columns) {
      const row = all.slice(i, i + columns);
      // Made anew when its cards change: Vega's focus loses its way when a card changes place (homeRows.ts).
      lines.push({kind: 'cards', key: `${section}:${row.map(c => c.key).join(',')}`, cards: row, first});
      first = false;
    }
  };
  if (search.kind === 'searching') lines.push({kind: 'busy', key: 'busy'});
  if (search.kind === 'failed') lines.push({kind: 'note', key: 'failed', text: search.message});
  if (search.kind === 'done') {
    lines.push({kind: 'heading', key: 'results', text: `Results for “${search.query}”`});
    if (search.results.length === 0) {
      const text = 'TMDB has nothing by that name. Try another spelling, or add the year (e.g. “Heat 1995”).';
      lines.push({kind: 'note', key: 'nothing', text});
    }
    cards(
      'found',
      search.results.map(title => ({key: `found/${title.type ?? 'movie'}-${title.tmdbId}`, kind: 'result', title})),
    );
  }
  const heading = requests.length > 0 ? `Requested (${requests.length})` : 'Requested';
  lines.push({kind: 'heading', key: 'requested', text: heading});
  if (requests.length === 0) {
    const hint = available ? ' Search for a movie or TV show above to ask for it.' : '';
    lines.push({kind: 'note', key: 'empty', text: `Nothing requested yet.${hint}`});
  }
  cards(
    'asked',
    requests.map(title => ({key: `asked/${title.id}`, kind: 'request', title})),
  );
  return lines;
}

/** The cards' focus keys, in order. */
export function cardKeys(lines: readonly Line[]): string[] {
  return lines.flatMap(l => (l.kind === 'cards' ? l.cards.map(c => c.key) : []));
}

/**
 * Where the focus goes after the cards changed from before to now, when last had it: the same card if it's still there
 * (its line may be a new view), else the one that came after it, else the one before it, else null (none left).
 * undefined: it wasn't on a card, so it stays where it is.
 */
export function focusAfter(
  before: readonly string[],
  now: readonly string[],
  last: string | null,
): string | null | undefined {
  const at = last === null ? -1 : before.indexOf(last);
  if (at < 0) return undefined;
  const left = new Set(now);
  return [...before.slice(at), ...before.slice(0, at).reverse()].find(k => left.has(k)) ?? null;
}
