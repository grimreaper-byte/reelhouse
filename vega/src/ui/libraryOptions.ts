// A library's sort, filter and genre, as the Android app offers them (ui/library/LibraryViewModel.kt). Pure, tested.

import {LibraryQuery} from '../api/reelhouse';
import {Genre} from '../api/types';
import {Choice} from './components/ChoiceMenu';

/** The sorts the server offers, each with the direction it usually reads best in. */
export const SORTS = [
  {key: 'title', label: 'Title', descending: false},
  {key: 'added', label: 'Date added', descending: true},
  {key: 'year', label: 'Year', descending: true},
  {key: 'released', label: 'Release date', descending: true},
  {key: 'rating', label: 'Rating', descending: true},
  {key: 'duration', label: 'Duration', descending: false},
] as const;

export const FILTERS = [
  {key: null, label: 'All'},
  {key: 'unwatched', label: 'Unwatched'},
  {key: 'inprogress', label: 'In progress'},
  {key: 'watched', label: 'Watched'},
] as const;

export const DEFAULT_OPTIONS: LibraryQuery = {sort: 'title', descending: false, filter: null, genre: null};

const ORDER_KEY = '__order';
const ALL_GENRES = '__all';

export function sortLabel(o: LibraryQuery): string {
  return SORTS.find(s => s.key === o.sort)?.label ?? 'Title';
}

/** The sort menu: the sorts, then the direction to switch to. */
export function sortChoices(o: LibraryQuery): Choice[] {
  return [
    ...SORTS.map(s => ({key: s.key, label: s.label, checked: s.key === o.sort})),
    {key: ORDER_KEY, label: o.descending ? 'Descending' : 'Ascending', divider: true},
  ];
}

/** The options after picking from the sort menu: a sort starts in its usual direction. */
export function pickSort(o: LibraryQuery, key: string): LibraryQuery {
  if (key === ORDER_KEY) return {...o, descending: !o.descending};
  const s = SORTS.find(x => x.key === key);
  return s ? {...o, sort: s.key, descending: s.descending} : o;
}

export function genreChoices(genres: Genre[], selected: string | null | undefined): Choice[] {
  return [
    {key: ALL_GENRES, label: 'All genres', checked: !selected},
    ...genres.map(g => ({key: g.genre, label: g.genre, detail: g.n != null ? `(${g.n})` : undefined, checked: g.genre === selected})),
  ];
}

export function pickGenre(o: LibraryQuery, key: string): LibraryQuery {
  return {...o, genre: key === ALL_GENRES ? null : key};
}

/** What an empty list says: the library has nothing, or nothing matches the filter. */
export function emptyText(o: LibraryQuery): string {
  return !o.filter && !o.genre ? 'This library is empty.' : 'Nothing matches.';
}

/** How many columns of cards fit, at least minWidth wide with gap between, and each card's width. */
export function gridColumns(width: number, minWidth: number, gap: number): {columns: number; cardWidth: number} {
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
  return {columns, cardWidth: Math.floor((width - gap * (columns - 1)) / columns)};
}
