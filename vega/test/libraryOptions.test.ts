import {libraryQuery} from '../src/api/reelhouse';
import {
  DEFAULT_OPTIONS,
  emptyText,
  genreChoices,
  gridColumns,
  pickGenre,
  pickSort,
  sortChoices,
  sortLabel,
} from '../src/ui/libraryOptions';

describe("a library's options", () => {
  it('starts by title, A to Z, everything', () => {
    expect(libraryQuery(DEFAULT_OPTIONS)).toBe('sort=title&order=asc');
    expect(sortLabel(DEFAULT_OPTIONS)).toBe('Title');
  });

  it('starts each sort in its usual direction, and the last choice turns it round', () => {
    const byYear = pickSort(DEFAULT_OPTIONS, 'year');
    expect(byYear).toMatchObject({sort: 'year', descending: true});
    const choices = sortChoices(byYear);
    expect(choices.find(c => c.checked)?.key).toBe('year');
    const last = choices[choices.length - 1];
    expect(last).toMatchObject({label: 'Descending', divider: true});
    expect(pickSort(byYear, last.key)).toMatchObject({sort: 'year', descending: false});
    expect(pickSort(byYear, 'nonsense')).toBe(byYear);
  });

  it('offers the genres with their counts, and all of them', () => {
    const genres = [{genre: 'Comedy', n: 4}, {genre: 'Drama'}];
    const choices = genreChoices(genres, null);
    expect(choices.map(c => [c.label, c.detail, c.checked])).toEqual([
      ['All genres', undefined, true],
      ['Comedy', '(4)', false],
      ['Drama', undefined, false],
    ]);
    const comedy = pickGenre(DEFAULT_OPTIONS, 'Comedy');
    expect(genreChoices(genres, comedy.genre).find(c => c.checked)?.label).toBe('Comedy');
    expect(pickGenre(comedy, choices[0].key).genre).toBeNull();
  });

  it('asks the server for the filter and genre too', () => {
    const o = {...pickGenre(DEFAULT_OPTIONS, 'Science Fiction'), filter: 'unwatched'};
    expect(libraryQuery(o)).toBe('sort=title&order=asc&filter=unwatched&genre=Science%20Fiction');
  });

  it("says why there's nothing", () => {
    expect(emptyText(DEFAULT_OPTIONS)).toBe('This library is empty.');
    expect(emptyText({...DEFAULT_OPTIONS, filter: 'watched'})).toBe('Nothing matches.');
  });

  it('fits as many columns as there is room for', () => {
    // The emulator: 960 dp wide, less the sidebar's rail and the edges.
    expect(gridColumns(960 - 56 - 32, 104, 12)).toEqual({columns: 7, cardWidth: 114});
    expect(gridColumns(50, 104, 12)).toEqual({columns: 1, cardWidth: 50});
  });
});
