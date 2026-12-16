import {ReelhouseApi} from '../src/api/reelhouse';
import {FilmRequest, FilmResult, Item} from '../src/api/types';
import {comingLine, defaultSubtitle, metaLine} from '../src/ui/format';
import {cardKeys, focusAfter, gridLines, opens, requestButton, requestedDay, resultState, typeAndYear} from '../src/ui/requestsModel';
import {fakeFetch} from './fakeFetch';

const BASE = 'http://reelhouse.test:8599';
const request = (id: number, extra: Partial<FilmRequest> = {}): FilmRequest => ({
  id,
  type: 'movie',
  tmdbId: 900 + id,
  title: `R${id}`,
  requestedAt: new Date(2026, 9, 28, 12).getTime(),
  user: {id: 2, username: 'sam'},
  ...extra,
});
const found = (tmdbId: number, extra: Partial<FilmResult> = {}): FilmResult => ({type: 'movie', tmdbId, title: `F${tmdbId}`, ...extra});

describe('the API', () => {
  test('films and shows by their TMDB ids, asking, and the search for both', async () => {
    const f = fakeFetch({
      [`GET ${BASE}/api/films/949`]: {body: {film: {type: 'movie', title: 'Heat'}}},
      [`GET ${BASE}/api/shows/949`]: {body: {film: {type: 'show', title: 'Heated'}}},
      [`GET ${BASE}/api/shows/949/related`]: {body: {similar: []}},
      [`GET ${BASE}/api/requests/search?shows=1&q=heat%20%26%20dust`]: {body: {results: [found(949)]}},
      [`POST ${BASE}/api/requests`]: {status: 201, body: {request: request(6)}},
      [`DELETE ${BASE}/api/requests/6`]: {body: {ok: true}},
      [`DELETE ${BASE}/api/requests`]: {body: {removed: 2}},
      [`GET ${BASE}/api/hubs/home?channels=1&soon=1`]: {body: {hubs: []}},
      [`GET ${BASE}/api/people?name=Al%20P&tmdb=1158`]: {body: {name: 'Al P'}},
      [`GET ${BASE}/api/people?name=Al%20P&item=7`]: {body: {name: 'Al P'}},
    });
    const api = new ReelhouseApi({fetch: f.fetch, base: () => BASE, token: () => 'tok'});
    expect((await api.film(949, false)).film.title).toBe('Heat');
    expect((await api.film(949, true)).film.title).toBe('Heated');
    await api.filmRelated(949, true);
    expect((await api.searchTitles('heat & dust'))[0].tmdbId).toBe(949);
    const before = f.calls.length;
    expect((await api.addRequest(949, true)).id).toBe(6);
    await api.addRequest(949, false);
    expect(f.calls.slice(before).map(c => c.body)).toEqual([
      {tmdbId: 949, type: 'show'},
      {tmdbId: 949, type: 'movie'},
    ]);
    await api.removeRequest(6);
    await api.removeAllRequests();
    await api.home();
    await api.person('Al P', null, 1158);
    await api.person('Al P', 7);
  });
});

describe("the page of a film that isn't on the server", () => {
  const on = {enabled: true, limit: null};

  test('one button: Request, take your own back, or (an admin) anyone’s, asked first', () => {
    expect(requestButton(null, on)).toEqual({kind: 'ask', label: 'Request', full: null});
    expect(requestButton({id: 4, username: 'me', mine: true, canRemove: true}, on)).toMatchObject({
      kind: 'remove',
      label: 'Remove request',
      confirm: false,
      note: 'You asked for it',
    });
    expect(requestButton({id: 4, username: 'sam', canRemove: true}, on)).toMatchObject({
      kind: 'remove',
      confirm: true,
      note: 'Asked for by sam',
    });
  });

  test("someone else's: the button stays, saying who (the focus needs somewhere to be)", () => {
    expect(requestButton({id: 4, username: 'sam'}, on)).toEqual({
      kind: 'asked',
      label: 'Asked for by sam',
      why: 'Only sam or an admin can remove this request.',
    });
  });

  test('at the limit it says why; with Requests off there is none', () => {
    const b = requestButton(null, {enabled: true, limit: {max: 1, open: 1}});
    expect(b).toMatchObject({kind: 'ask'});
    expect(b?.kind === 'ask' && b.full).toMatch(/^You can have 1 request waiting at a time; you have 1\. /);
    expect(requestButton(null, {enabled: true, limit: {max: 3, open: 2}})).toMatchObject({full: null});
    expect(requestButton(null, {enabled: false})).toBeNull();
    expect(requestButton(null, undefined)).toBeNull();
  });

  test('the day it comes in place of the year, for shows too', () => {
    const film = {type: 'movie', title: 'F', year: 2026, duration: 7200, comingOn: '2026-12-25'} as Item;
    expect(metaLine({item: film})).toBe('Coming 25 Dec 2026 · 2 h 0 min');
    expect(metaLine({item: {...film, type: 'show', duration: null}})).toBe('Coming 25 Dec 2026');
    expect(metaLine({item: {...film, comingOn: null}})).toBe('2026 · 2 h 0 min');
  });

  test("Coming soon's cards say what they are and when", () => {
    const show = {tmdbId: 5, type: 'show', title: 'S', year: 2026, airDate: '2026-12-25'} as Item;
    expect(comingLine(show)).toBe('TV show · 25 Dec');
    expect(defaultSubtitle(show)).toBe('TV show · 25 Dec');
    expect(defaultSubtitle({...show, type: 'movie', airDate: null} as Item)).toBe('Movie');
    expect(defaultSubtitle({...show, id: 7, type: 'movie'} as Item)).toBe('2026');
  });
});

describe('the Requests screen', () => {
  test('what a card says and opens', () => {
    expect(typeAndYear({type: 'show', year: 2022})).toBe('TV show · 2022');
    expect(typeAndYear({year: 1995})).toBe('1995');
    expect(typeAndYear({type: 'show', year: null})).toBe('TV show');
    expect(requestedDay(request(1))).toBe('28 Oct 2026');
    expect(resultState(found(1))).toBeNull();
    expect(resultState(found(1, {onServer: 7, request: {id: 1, username: 'sam'}}))).toBe('On the server');
    expect(resultState(found(1, {request: {id: 1, username: 'me', mine: true}}))).toBe('You asked for it');
    expect(opens({key: 'a', kind: 'result', title: found(949, {onServer: 7})})).toEqual({name: 'item', id: 7});
    expect(opens({key: 'a', kind: 'result', title: found(949, {type: 'show'})})).toEqual({name: 'film', tmdbId: 949, show: true});
    expect(opens({key: 'a', kind: 'request', title: request(1, {type: undefined})})).toEqual({name: 'film', tmdbId: 901, show: false});
  });

  test('what the search found, then every request, in lines of the grid', () => {
    const results = [found(1), found(1, {type: 'show'}), found(2)];
    const lines = gridLines({kind: 'done', query: 'dune', results}, [request(5), request(4)], true, 2);
    expect(lines.map(l => (l.kind === 'cards' ? cardKeys([l]).join() : l.kind === 'busy' ? '…' : l.text))).toEqual([
      'Results for “dune”',
      'found/movie-1,found/show-1', // TMDB numbers them separately
      'found/movie-2',
      'Requested (2)',
      'asked/5,asked/4',
    ]);
    // Only the first line of cards brings the list back to its top.
    expect(lines.filter(l => l.kind === 'cards' && l.first)).toHaveLength(1);
    expect(new Set(lines.map(l => l.key)).size).toBe(lines.length);
  });

  test('nothing found, nothing asked for, looking, no answer', () => {
    const texts = (l: ReturnType<typeof gridLines>) => l.map(x => ('text' in x ? x.text : x.kind));
    expect(texts(gridLines({kind: 'done', query: 'x', results: []}, [], true, 5))).toEqual([
      'Results for “x”',
      expect.stringMatching(/^TMDB has nothing by that name/),
      'Requested',
      'Nothing requested yet. Search for a movie or TV show above to ask for it.',
    ]);
    expect(texts(gridLines({kind: 'idle'}, [], false, 5))).toEqual(['Requested', 'Nothing requested yet.']);
    expect(texts(gridLines({kind: 'searching'}, [request(1)], true, 5))).toEqual(['busy', 'Requested (1)', 'cards']);
    expect(texts(gridLines({kind: 'failed', message: 'TMDB didn’t answer'}, [], true, 5))[0]).toBe('TMDB didn’t answer');
  });

  test("a line is made anew when its cards change, and the focus goes to the card that's next", () => {
    const keysOf = (ids: number[]) => gridLines({kind: 'idle'}, ids.map(i => request(i)), true, 2);
    const before = keysOf([3, 2, 1]);
    const after = keysOf([3, 1]);
    expect(after[1].key).not.toBe(before[1].key);
    const [was, now] = [cardKeys(before), cardKeys(after)];
    expect(focusAfter(was, now, 'asked/2')).toBe('asked/1');
    expect(focusAfter(was, now, 'asked/3')).toBe('asked/3'); // still there
    expect(focusAfter(was, cardKeys(keysOf([3, 2])), 'asked/1')).toBe('asked/2'); // the last one: the one before
    expect(focusAfter(was, [], 'asked/1')).toBeNull(); // none left: the box
    expect(focusAfter(was, now, 'search-box')).toBeUndefined(); // it wasn't on a card: it stays
    expect(focusAfter(was, now, null)).toBeUndefined();
  });
});
