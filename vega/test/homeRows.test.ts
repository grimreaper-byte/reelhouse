import {Hub, Item} from '../src/api/types';
import {cardKey, rowKey} from '../src/ui/homeRows';

const film = (id: number): Item => ({id, type: 'movie', title: `F${id}`}) as Item;
const channel = (uuid: string): Item => ({id: 0, type: 'channel', title: uuid, channel: {uuid}}) as unknown as Item;

describe("Home's rows", () => {
  it('a card is keyed by its channel or its item', () => {
    expect(cardKey(film(26))).toBe('26');
    expect(cardKey(channel('abc'))).toBe('ch-abc');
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
});
