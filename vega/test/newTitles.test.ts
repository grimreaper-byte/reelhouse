import {EXAMPLE, MOST_WAITING, NewTitle, NewTitles, newTitlesFrom, SHOW_MS} from '../src/events/newTitles';
import {parseServerEvent} from '../src/events/serverEvents';

const note = (title: string): NewTitle => ({heading: 'New film', title, text: '2019', image: `/api/images/1/poster?v=${title}`});

function storage(start: Record<string, string> = {}) {
  const m = new Map(Object.entries(start));
  return {
    m,
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      m.set(k, v);
    },
    removeItem: async (k: string) => {
      m.delete(k);
    },
  };
}

async function notes(stored?: string) {
  jest.useFakeTimers();
  const s = storage(stored ? {'reelhouse.newTitles': stored} : {});
  const n = new NewTitles(s);
  await n.load();
  return {n, s, now: () => n.showing.get()?.title ?? null};
}

afterEach(() => jest.useRealTimers());

test("the event's notes, as Reelhouse words them", () => {
  const data = JSON.stringify({libraryId: 1, notes: [note('Spring'), {heading: 'Also new', title: '3 more films', text: '', image: null}]});
  expect(parseServerEvent({type: 'added', data})).toEqual({
    kind: 'added',
    titles: [note('Spring'), {heading: 'Also new', title: '3 more films', text: '', image: null}],
  });
  expect(parseServerEvent({type: 'added', data: '{"libraryId":1}'})).toBeNull();
  expect(newTitlesFrom('not json')).toBeNull();
});

test('off until switched on: nothing shows', async () => {
  const {n, now} = await notes();
  expect(n.on.get()).toBe(false);
  n.added([note('A')]);
  expect(now()).toBeNull();
});

test('switching it on shows an example, and is kept; off takes it away', async () => {
  const {n, s, now} = await notes();
  await n.set(true);
  expect(now()).toBe(EXAMPLE.title);
  expect(s.m.get('reelhouse.newTitles')).toBe('on');
  await n.set(false);
  expect(now()).toBeNull();
  expect(s.m.get('reelhouse.newTitles')).toBe('off');
});

test('one at a time', async () => {
  const {n, now} = await notes('on');
  n.added([note('A'), note('B')]);
  expect(now()).toBe('A');
  jest.advanceTimersByTime(SHOW_MS);
  expect(now()).toBe('B');
  jest.advanceTimersByTime(SHOW_MS - 1);
  expect(now()).toBe('B');
  jest.advanceTimersByTime(1);
  expect(now()).toBeNull();
  n.added([note('C')]);
  expect(now()).toBe('C');
});

test('the same words twice are two notes', async () => {
  const {n} = await notes('on');
  let changes = 0;
  n.showing.subscribe(() => changes++);
  const same = note('A');
  n.added([same, same]);
  jest.advanceTimersByTime(SHOW_MS);
  expect(changes).toBe(2);
});

test('too many: the latest, after the one on screen', async () => {
  const {n, now} = await notes('on');
  n.added([note('Now')]);
  n.added(Array.from({length: MOST_WAITING + 3}, (_, i) => note(String(i))));
  expect(now()).toBe('Now');
  jest.advanceTimersByTime(SHOW_MS);
  expect(now()).toBe('3');
});

test('signing out takes what was waiting too', async () => {
  const {n, now} = await notes('on');
  n.added([note('A'), note('B')]);
  n.clear();
  jest.advanceTimersByTime(SHOW_MS * 3);
  expect(now()).toBeNull();
});
