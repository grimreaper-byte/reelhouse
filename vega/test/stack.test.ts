import {
  back,
  fullScreen,
  goTo,
  initialStack,
  isDestination,
  push,
  Route,
  sameDestination,
  sameRoute,
  selectedIn,
  Stack,
} from '../src/nav/stack';

const names = (s: Stack) => s.map(e => e.route.name);
const movies: Route = {name: 'library', id: 1, title: 'Movies'};
const shows: Route = {name: 'library', id: 2, title: 'TV Shows'};
const film: Route = {name: 'item', id: 10};

describe('the screen stack', () => {
  it('starts at Home, and Back on Home leaves the app', () => {
    const s = initialStack();
    expect(names(s)).toEqual(['home']);
    expect(back(s)).toBeNull();
  });

  it('opens pages on top, and Back takes them away again', () => {
    const s = push(push(initialStack(), film), {name: 'person', person: 'Sam', fromItem: 10});
    expect(names(s)).toEqual(['home', 'item', 'person']);
    expect(names(back(s)!)).toEqual(['home', 'item']);
  });

  it("doesn't open the page on top a second time", () => {
    const s = push(initialStack(), film);
    expect(push(s, {name: 'item', id: 10})).toBe(s);
    expect(push(s, {name: 'item', id: 11})).toHaveLength(3);
  });

  it('puts a sidebar page straight over Home', () => {
    const s = push(push(initialStack(), film), {name: 'search'});
    const t = goTo(s, movies);
    expect(names(t)).toEqual(['home', 'library']);
    expect(t[0]).toBe(s[0]); // Home keeps its state.
    expect(names(goTo(t, {name: 'home'}))).toEqual(['home']);
    expect(names(goTo(t, {name: 'settings'}))).toEqual(['home', 'settings']);
  });

  it('keeps the library it was already showing, under a film opened from it', () => {
    const s = goTo(initialStack(), movies);
    const t = goTo(push(s, film), movies);
    expect(names(t)).toEqual(['home', 'library']);
    expect(t[1]).toBe(s[1]);
    expect(goTo(s, shows)[1]).not.toBe(s[1]);
  });

  it('knows which sidebar entry a page belongs to', () => {
    expect(selectedIn(initialStack())).toEqual({name: 'home'});
    expect(selectedIn(push(goTo(initialStack(), movies), film))).toEqual(movies);
    expect(selectedIn(push(initialStack(), film))).toEqual({name: 'home'});
  });

  it('compares routes', () => {
    expect(sameDestination(movies, {...movies, title: 'Films'})).toBe(true);
    expect(sameDestination(movies, shows)).toBe(false);
    expect(sameRoute({name: 'person', person: 'Sam'}, {name: 'person', person: 'Sam', fromItem: null})).toBe(true);
    expect(sameRoute({name: 'person', person: 'Sam', fromItem: 1}, {name: 'person', person: 'Sam', fromItem: 2})).toBe(
      false,
    );
    expect(isDestination(film)).toBe(false);
    expect(isDestination({name: 'settings'})).toBe(true);
  });

  it('has Live TV and Radio as sidebar pages, with the live player over everything', () => {
    const tv: Route = {name: 'guide', radio: false};
    const radio: Route = {name: 'guide', radio: true};
    const live: Route = {name: 'live', channel: 'one', radio: false};
    expect(sameDestination(tv, radio)).toBe(false);
    expect(sameDestination(tv, {name: 'guide', radio: false})).toBe(true);
    const s = push(goTo(initialStack(), tv), live);
    expect(names(s)).toEqual(['home', 'guide', 'live']);
    expect(selectedIn(s)).toEqual(tv);
    expect(names(goTo(s, radio))).toEqual(['home', 'guide']);
    expect(goTo(s, radio)[1]).not.toBe(s[1]);
    expect(push(s, {name: 'live', channel: 'one', radio: false})).toBe(s);
    expect(fullScreen(live)).toBe(true);
    expect(fullScreen({name: 'player', id: 1, startAt: 0})).toBe(true);
    expect(fullScreen(tv)).toBe(false);
  });
});
