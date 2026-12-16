import {LiveEvent, LiveUpdates, MAX_STREAM_CHARS, OpenStream, RETRY_MS, SILENCE_MS} from '../src/events/liveUpdates';
import {parseServerEvent, SseParser} from '../src/events/serverEvents';

describe('reading the stream', () => {
  test('events as the server writes them, the keepalive skipped', () => {
    const p = new SseParser();
    const text =
      'retry: 5000\nevent: hello\ndata: {"version":3}\n\n: ping\n\n' +
      'event: remote\ndata: {"id":"c1","type":"pause"}\n\n';
    expect(p.feed(text)).toEqual([
      {type: 'hello', data: '{"version":3}'},
      {type: 'remote', data: '{"id":"c1","type":"pause"}'},
    ]);
  });

  test('cut anywhere by the network: kept until the rest comes', () => {
    const p = new SseParser();
    const text = 'event: livetv\r\ndata: {"on":true}\r\n\r\nevent: remote-hello\ndata: {}\n\n';
    const got = [];
    for (const ch of text) got.push(...p.feed(ch));
    expect(got).toEqual([
      {type: 'livetv', data: '{"on":true}'},
      {type: 'remote-hello', data: '{}'},
    ]);
  });

  test('data over several lines is joined; no event line: a message', () => {
    const p = new SseParser();
    expect(p.feed('data: a\ndata: b\n\n')).toEqual([{type: 'message', data: 'a\nb'}]);
  });

  test('a new stream starts clean', () => {
    const p = new SseParser();
    p.feed('event: remote\ndata: {"id":');
    p.reset();
    expect(p.feed('event: hello\ndata: {}\n\n')).toEqual([{type: 'hello', data: '{}'}]);
  });

  test("the events the app uses; the rest, and what can't be read, are let go", () => {
    expect(parseServerEvent({type: 'hello', data: '{}'})).toEqual({kind: 'hello'});
    expect(parseServerEvent({type: 'livetv', data: '{}'})).toEqual({kind: 'livetv'});
    expect(parseServerEvent({type: 'remote-hello', data: '{}'})).toEqual({kind: 'remote-hello'});
    expect(parseServerEvent({type: 'remote', data: '{"id":"c1","type":"seek","position":60}'})).toMatchObject({
      kind: 'remote',
      command: {id: 'c1', type: 'seek', position: 60},
    });
    expect(parseServerEvent({type: 'remote', data: '{"id":'})).toBeNull();
    expect(parseServerEvent({type: 'remote', data: '{"type":"seek"}'})).toBeNull();
    expect(parseServerEvent({type: 'requests', data: '{"enabled":true,"count":2}'})).toEqual({kind: 'requests'});
    expect(parseServerEvent({type: 'library', data: '{"libraryId":1,"added":2}'})).toEqual({kind: 'library', all: false});
    // A library deleted, another order, Coming soon switched on or off: Home may look different altogether.
    expect(parseServerEvent({type: 'library', data: '{"libraryId":null,"order":true}'})).toEqual({kind: 'library', all: true});
    expect(parseServerEvent({type: 'library', data: '{"libraryId":1,"deleted":true}'})).toEqual({kind: 'library', all: true});
    expect(parseServerEvent({type: 'state', data: '{}'})).toBeNull();
  });
});

interface Open {
  url: string;
  headers: Record<string, string>;
  chunk(text: string): void;
  end(status: number | null): void;
  closed: boolean;
}

function setup() {
  const opened: Open[] = [];
  const openStream: OpenStream = (url, headers, on) => {
    const o: Open = {url, headers, chunk: on.chunk, end: on.end, closed: false};
    opened.push(o);
    return {close: () => (o.closed = true)};
  };
  const listeners = new Set<(s: unknown) => void>();
  const connection = {
    current: {phase: 'connected', route: {baseUrl: 'http://192.168.0.3:8599'} as {baseUrl: string} | null},
    subscribe(l: (s: unknown) => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  let token: string | null = 'tok';
  let query = '?target=tv&form=firetv';
  const live = new LiveUpdates({
    openStream,
    connection,
    headers: () => (token ? {Authorization: `Bearer ${token}`} : null),
    query: () => query,
  });
  const events: LiveEvent[] = [];
  live.subscribe(e => events.push(e));
  return {
    live,
    opened,
    events,
    open: () => opened.filter(o => !o.closed),
    setConnection(phase: string, baseUrl: string | null = 'http://192.168.0.3:8599') {
      connection.current = {phase, route: baseUrl ? {baseUrl} : null};
      listeners.forEach(l => l(connection.current));
    },
    setToken: (t: string | null) => (token = t),
    setQuery: (q: string) => (query = q),
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('keeping the stream open', () => {
  test('opened while connected, signed in, with the query and the headers', () => {
    const t = setup();
    t.live.start();
    expect(t.opened).toHaveLength(1);
    expect(t.opened[0].url).toBe('http://192.168.0.3:8599/api/events?target=tv&form=firetv');
    expect(t.opened[0].headers).toEqual({Authorization: 'Bearer tok', Accept: 'text/event-stream'});
  });

  test('not while offline; on the new route when it comes back', () => {
    const t = setup();
    t.setConnection('offline', null);
    t.live.start();
    expect(t.opened).toHaveLength(0);
    t.setConnection('connected', 'https://films.example.com');
    expect(t.open().map(o => o.url)).toEqual(['https://films.example.com/api/events?target=tv&form=firetv']);
    t.setConnection('connecting', null);
    expect(t.open()).toHaveLength(0);
  });

  test('closed in the background, opened again in front', () => {
    const t = setup();
    t.live.start();
    t.live.setActive(false);
    expect(t.open()).toHaveLength(0);
    t.live.setActive(true);
    expect(t.open()).toHaveLength(1);
    expect(t.opened).toHaveLength(2);
  });

  test("the phone remote's switches changed: opened again with the new query", () => {
    const t = setup();
    t.live.start();
    t.setQuery('');
    t.live.refresh();
    expect(t.open().map(o => o.url)).toEqual(['http://192.168.0.3:8599/api/events']);
    t.live.refresh(); // nothing changed: left open
    expect(t.opened).toHaveLength(2);
  });

  test('ended by the server or the network: opened again 5 s later', () => {
    const t = setup();
    t.live.start();
    t.opened[0].end(502);
    expect(t.open()).toHaveLength(0);
    jest.advanceTimersByTime(RETRY_MS - 1);
    expect(t.opened).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(t.open()).toHaveLength(1);
    expect(t.opened).toHaveLength(2);
  });

  test('a minute and more of silence (not even the keepalive): opened again at once', () => {
    const t = setup();
    t.live.start();
    jest.advanceTimersByTime(SILENCE_MS - 1000);
    t.opened[0].chunk(': ping\n\n'); // the keepalive holds it
    jest.advanceTimersByTime(SILENCE_MS - 1000);
    expect(t.opened).toHaveLength(1);
    jest.advanceTimersByTime(1000);
    expect(t.opened[0].closed).toBe(true);
    jest.advanceTimersByTime(1); // the reopen comes next (a 0 ms timer runs after 1 ms)
    expect(t.open()).toHaveLength(1);
  });

  test('a long-lived stream is opened afresh, so its text cannot grow for ever', () => {
    const t = setup();
    t.live.start();
    t.opened[0].chunk(': ' + 'x'.repeat(MAX_STREAM_CHARS) + '\n\n');
    jest.advanceTimersByTime(1); // the reopen comes next (a 0 ms timer runs after 1 ms)
    expect(t.opened[0].closed).toBe(true);
    expect(t.open()).toHaveLength(1);
  });

  test('stopped (signed out): closed, and nothing late gets through', () => {
    const t = setup();
    t.live.start();
    const first = t.opened[0];
    t.live.stop();
    expect(first.closed).toBe(true);
    first.chunk('event: livetv\ndata: {}\n\n');
    first.end(200);
    jest.advanceTimersByTime(RETRY_MS);
    expect(t.events).toEqual([]);
    expect(t.opened).toHaveLength(1);
  });

  test('signed out: no stream', () => {
    const t = setup();
    t.setToken(null);
    t.live.start();
    expect(t.opened).toHaveLength(0);
  });
});

describe('its events', () => {
  test('passed on; the first hello is not, later ones say events may have been missed', () => {
    const t = setup();
    t.live.start();
    t.opened[0].chunk('event: hello\ndata: {}\n\nevent: remote-hello\ndata: {}\n\n');
    t.opened[0].chunk('event: remote\ndata: {"id":"c1","type":"pause","from":"Phone"}\n\n');
    expect(t.events).toEqual([
      {kind: 'remote-hello'},
      expect.objectContaining({kind: 'remote', command: expect.objectContaining({id: 'c1', type: 'pause'})}),
    ]);
    t.live.setActive(false);
    t.live.setActive(true);
    t.opened[1].chunk('event: hello\ndata: {}\n\n');
    expect(t.events[2]).toEqual({kind: 'resync'});
  });

  test('an old stream closed meanwhile is not heard', () => {
    const t = setup();
    t.live.start();
    const old = t.opened[0];
    t.setQuery('');
    t.live.refresh();
    old.chunk('event: livetv\ndata: {}\n\n');
    expect(t.events).toEqual([]);
  });
});
