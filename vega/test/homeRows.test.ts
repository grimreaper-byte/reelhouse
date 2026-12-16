import {Hub, Item} from '../src/api/types';
import {cardAfter, cardKey, cardOpens, focusRows, rowKey} from '../src/ui/homeRows';

const film = (id: number): Item => ({id, type: 'movie', title: `F${id}`}) as Item;
const channel = (uuid: string): Item => ({id: 0, type: 'channel', title: uuid, channel: {uuid}}) as unknown as Item;

describe("Home's rows", () => {
  it('a card is keyed by its channel or its item', () => {
    expect(cardKey(film(26))).toBe('26');
    expect(cardKey(channel('abc'))).toBe('ch-abc');
  });

  it("one that isn't on the server (Coming soon) goes by its type and TMDB id, and opens its own kind of page", () => {
    const soon = (type: string): Item => ({type, tmdbId: 949, title: 'T'}) as Item;
    expect([cardKey(soon('movie')), cardKey(soon('show'))]).toEqual(['movie-949', 'show-949']);
    expect(cardOpens(soon('show'))).toEqual({name: 'film', tmdbId: 949, show: true});
    expect(cardOpens(soon('movie'))).toEqual({name: 'film', tmdbId: 949, show: false});
    expect(cardOpens(film(26))).toEqual({name: 'item', id: 26});
  });

  it("a row's key changes when its cards change place, come or go, and only then", () => {
    const hub = (items: Item[]): Hub => ({id: 'continue', title: 'Continue Watching', items});
    const before = rowKey(hub([film(20), film(30), film(26)]));
    expect(rowKey(hub([film(20), film(30), film(26)]))).toBe(before);
    // The film just played comes to the front: Vega's focus would lose its way in the old row.
    expect(rowKey(hub([film(26), film(20), film(30)]))).not.toBe(before);
    expect(rowKey(hub([film(20), film(30)]))).not.toBe(before);
    expect(rowKey(hub([channel('abc'), film(20), film(30), film(26)]))).not.toBe(before);
    expect(rowKey({id: 'continue', title: 'Continue Watching'})).toBe('continue:');
  });

  describe('where the focus goes when they change', () => {
    const rows = (r: Record<string, number[]>) => focusRows(Object.entries(r).map(([id, ids]) => ({id, title: id, items: ids.map(film)})));
    const home = rows({continue: [1, 2, 3], added: [2, 4], soon: [7, 8]});

    it('the same card, wherever it is in its row now', () => {
      expect(cardAfter(home, rows({continue: [3, 1, 2], added: [2, 4]}), 'continue/3')).toBe('continue/3');
    });
    it("its neighbour when it's gone: the next one, else the one before", () => {
      expect(cardAfter(home, rows({continue: [1, 3], added: [2, 4]}), 'continue/2')).toBe('continue/3');
      expect(cardAfter(home, rows({continue: [1, 2], added: [2, 4]}), 'continue/3')).toBe('continue/2');
      expect(cardAfter(home, rows({continue: [9], added: [2, 4]}), 'continue/3')).toBe('continue/9');
    });
    it('the first card of the next row when the row is gone, else of the row above', () => {
      expect(cardAfter(home, rows({added: [2, 4], soon: [7, 8]}), 'continue/3')).toBe('added/2');
      expect(cardAfter(home, rows({continue: [1, 2, 3], added: [2, 4]}), 'soon/8')).toBe('added/2');
      expect(cardAfter(home, rows({continue: [1, 2, 3]}), 'soon/8')).toBe('continue/1');
      expect(cardAfter(home, rows({other: [5]}), 'soon/8')).toBe('other/5');
    });
    it('nothing left, or not on a card at all', () => {
      expect(cardAfter(home, [], 'soon/8')).toBeNull();
      expect(cardAfter(home, rows({continue: [1]}), 'top/search')).toBeUndefined();
      expect(cardAfter([], home, null)).toBeUndefined();
    });
  });
});
