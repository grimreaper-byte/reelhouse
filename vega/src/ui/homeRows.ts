// Home's rows as the focus needs them. Vega's focus loses its way when the card that has it changes place in its row
// (Continue Watching after a film was played: that film comes to the front): Right goes nowhere in that row and Up
// can't get back into it. So a row whose cards changed is made anew (its React key is its cards, in order) and the
// focus put back on the card that had it (by its focus key, which stays the same).

import {Hub, Item} from '../api/types';

/** A card's key in its row: the channel's, or the item's. */
export function cardKey(item: Item): string {
  return item.channel ? `ch-${item.channel.uuid}` : String(item.id);
}

/** A row's React key: the row and its cards in order, so it's made anew when they change. */
export function rowKey(hub: Hub): string {
  return `${hub.id}:${(hub.items ?? []).map(cardKey).join(',')}`;
}
