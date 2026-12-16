// Home's rows as the focus needs them. Vega's focus loses its way when the card that has it changes place in its row
// (Continue Watching after a film was played: that film comes to the front): Right goes nowhere in that row and Up
// can't get back into it. So a row whose cards changed is made anew (its React key is its cards, in order) and the
// focus put back on the card that had it (by its focus key, which stays the same).

import {Hub, Item} from '../api/types';
import {Route} from '../nav/stack';

/** A card's key in its row: the channel's, the item's, or (not on the server: Coming soon) its type and TMDB id. */
export function cardKey(item: Item): string {
  if (item.channel) return `ch-${item.channel.uuid}`;
  return !item.id && item.tmdbId != null ? `${item.type}-${item.tmdbId}` : String(item.id);
}

/** What a card that isn't a channel opens: its page, or the page of one that isn't on the server. */
export function cardOpens(item: Item): Route {
  if (!item.id && item.tmdbId != null) return {name: 'film', tmdbId: item.tmdbId, show: item.type === 'show'};
  return {name: 'item', id: item.id};
}

/** A row's React key: the row and its cards in order, so it's made anew when they change. */
export function rowKey(hub: Hub): string {
  return `${hub.id}:${(hub.items ?? []).map(cardKey).join(',')}`;
}

/** A card's focus key on Home: its row and the card (a film can be in several rows). */
export function cardFocusKey(hub: Hub, item: Item): string {
  return `${hub.id}/${cardKey(item)}`;
}

/** A row as the focus sees it: its cards' focus keys, in order. */
export interface FocusRow {
  id: string;
  keys: string[];
}

export function focusRows(hubs: Hub[]): FocusRow[] {
  return hubs.map(h => ({id: h.id, keys: (h.items ?? []).map(i => cardFocusKey(h, i))}));
}

/**
 * Where the focus goes when Home's rows change from [before] to [now] and [last] had it: the same card while it's
 * still there, else the one that came after it in its row, else the one before it. When the whole row went (Coming
 * soon turned off, the last film of Continue Watching finished), the first card of the next row, else of the row
 * above. null: there are no cards left. undefined: the focus wasn't on a card (the top bar), so it stays.
 */
export function cardAfter(before: FocusRow[], now: FocusRow[], last: string | null): string | null | undefined {
  const at = last === null ? -1 : before.findIndex(r => r.keys.includes(last));
  if (last === null || at < 0) return undefined;
  const row = now.find(r => r.id === before[at].id);
  if (row) {
    const was = before[at].keys;
    const n = was.indexOf(last);
    const card = [...was.slice(n), ...was.slice(0, n).reverse()].find(k => row.keys.includes(k));
    return card ?? row.keys[0];
  }
  const near = [...before.slice(at + 1), ...before.slice(0, at).reverse()].find(b => now.some(r => r.id === b.id));
  return (near ? now.find(r => r.id === near.id) : now[0])?.keys[0] ?? null;
}
