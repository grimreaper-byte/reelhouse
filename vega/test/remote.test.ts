import {commandAction} from '../src/remote/dispatch';
import {
  liveStreamQuery,
  playingFromText,
  RemoteCommand,
  RemoteControls,
  remoteCommandFrom,
  RemoteReceiver,
  RemoteVolume,
  REPORT_AFTER_MS,
} from '../src/remote/remote';
import {entry, openPlayer, Route, Stack} from '../src/nav/stack';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('the stream query', () => {
  test('a target TV that phones list as a Fire TV; shared adds itself; off: nothing', () => {
    expect(liveStreamQuery(true, false)).toBe('?target=tv&form=firetv');
    expect(liveStreamQuery(true, true)).toBe('?target=tv&form=firetv&shared=1');
    expect(liveStreamQuery(false, true)).toBe('');
  });
});

describe('reading a command', () => {
  test("what the server sends, with what's missing as null", () => {
    expect(remoteCommandFrom({id: 'c1', type: 'play', itemId: 5, start: 30, from: "sam's Galaxy"})).toMatchObject({
      id: 'c1',
      type: 'play',
      itemId: 5,
      start: 30,
      from: "sam's Galaxy",
      channel: null,
      zap: false,
      track: null,
      muted: null,
    });
    expect(remoteCommandFrom({id: 'c2', type: 'play', channel: 'u1', radio: true, zap: true})).toMatchObject({
      channel: 'u1',
      radio: true,
      zap: true,
      itemId: null,
    });
    expect(remoteCommandFrom({id: 'c3', type: 'mute', muted: false})?.muted).toBe(false);
  });

  test('without an id or a type: none', () => {
    expect(remoteCommandFrom({type: 'pause'})).toBeNull();
    expect(remoteCommandFrom({id: 'x'})).toBeNull();
    expect(remoteCommandFrom(null)).toBeNull();
    expect(remoteCommandFrom('pause')).toBeNull();
  });

  test('"Playing from" the phone, when it says who it is', () => {
    expect(playingFromText("sam's Galaxy")).toBe("Playing from sam's Galaxy");
    expect(playingFromText(null)).toBeNull();
  });
});

describe('the volume', () => {
  test('set in percent, played at 0–1', () => {
    const v = new RemoteVolume();
    expect(v.percent()).toBe(100);
    v.setPercent(40);
    expect(v.value()).toBeCloseTo(0.4);
    expect(v.percent()).toBe(40);
    v.setPercent(250);
    expect(v.percent()).toBe(100);
  });

  test('muted keeps the level for unmuting', () => {
    const v = new RemoteVolume();
    v.setPercent(30);
    v.setMuted(true);
    expect(v.value()).toBe(0);
    expect(v.muted).toBe(true);
    expect(v.percent()).toBe(30); // the phone's slider stays where it was
    v.setMuted(false);
    expect(v.value()).toBeCloseTo(0.3);
  });

  test("set on the screen it doesn't go down to nothing, and a press of minus never makes it louder", () => {
    const v = new RemoteVolume();
    v.setHere(-10);
    expect(v.percent()).toBe(5);
    expect(v.muted).toBe(false);
    v.setPercent(3); // as low as this, only from the phone's slider
    v.setHere(-2);
    expect(v.percent()).toBe(3);
    v.setMuted(true);
    v.setHere(130);
    expect(v.muted).toBe(false);
    expect(v.percent()).toBe(100);
  });

  test('down to nothing is muted, and unmuting goes back to the level before', () => {
    const v = new RemoteVolume();
    v.setPercent(60);
    v.setPercent(0);
    expect(v.muted).toBe(true);
    v.setMuted(false);
    expect(v.percent()).toBe(60);
  });
});

const controls = (volume: number): RemoteControls => ({
  audio: [],
  audioId: null,
  subtitles: [],
  subtitleId: null,
  volume,
  muted: false,
  canPause: true,
  segment: null,
});

function receiver(target = true) {
  const api = {remoteStatus: jest.fn(async () => {}), remoteDone: jest.fn(async () => {})};
  let on = target;
  const r = new RemoteReceiver(api, () => on);
  return {r, api, setTarget: (v: boolean) => (on = v)};
}

describe('the receiver', () => {
  test('commands go to whoever listens', () => {
    const {r} = receiver();
    const got: RemoteCommand[] = [];
    const off = r.subscribe(c => got.push(c));
    r.received({id: 'a', type: 'pause'});
    off();
    r.received({id: 'b', type: 'pause'});
    expect(got.map(c => c.id)).toEqual(['a']);
  });

  test('answers: done, or what went wrong', async () => {
    const {r, api} = receiver();
    r.done({id: 'a', type: 'pause'});
    r.done({id: 'b', type: 'seek'}, 'Nothing is playing yet');
    await flush();
    expect(api.remoteDone.mock.calls).toEqual([
      ['a', null],
      ['b', 'Nothing is playing yet'],
    ]);
  });

  test('what it offers is told once for a burst of changes, and not again when the same', async () => {
    const {r, api} = receiver();
    r.offer(controls(10));
    r.offer(controls(20));
    jest.advanceTimersByTime(REPORT_AFTER_MS - 1);
    expect(api.remoteStatus).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await flush();
    expect(api.remoteStatus.mock.calls).toEqual([[controls(20)]]);
    r.offer(controls(20));
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    expect(api.remoteStatus).toHaveBeenCalledTimes(1);
    r.offer(null); // the player closed
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    expect(api.remoteStatus.mock.calls[1]).toEqual([null]);
  });

  test('not a target: nothing is told', async () => {
    const {r, api} = receiver(false);
    r.offer(controls(10));
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    expect(api.remoteStatus).not.toHaveBeenCalled();
  });

  test('a new stream (remote-hello): told again, the same as before', async () => {
    const {r, api} = receiver();
    r.offer(controls(10));
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    r.hello();
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    expect(api.remoteStatus.mock.calls).toEqual([[controls(10)], [controls(10)]]);
  });

  test('a report that failed is tried again with the next change', async () => {
    const {r, api} = receiver();
    api.remoteStatus.mockRejectedValueOnce(new Error('offline'));
    r.offer(controls(10));
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    r.offer(controls(10));
    jest.advanceTimersByTime(REPORT_AFTER_MS);
    await flush();
    expect(api.remoteStatus).toHaveBeenCalledTimes(2);
  });
});

const HOME: Route = {name: 'home'};
const FILM: Route = {name: 'player', id: 7, startAt: 0};
const LIVE: Route = {name: 'live', channel: 'one', radio: false};

describe("what a phone's command does", () => {
  const act = (c: Partial<RemoteCommand>, top: Route, hasPlayer = false) =>
    commandAction({id: 'c', type: 'pause', ...c} as RemoteCommand, top, hasPlayer, 'Living Room TV');

  test('play a film or episode: the player, from where the phone says, with who started it', () => {
    expect(act({type: 'play', itemId: 5, start: 90, from: "sam's Galaxy"}, HOME)).toEqual({
      kind: 'open',
      route: {name: 'player', id: 5, startAt: 90},
      toast: "Playing from sam's Galaxy",
    });
    expect(act({type: 'play', itemId: 5, start: -3}, FILM, true)).toMatchObject({route: {startAt: 0}});
  });

  test('play a channel: the channel player; channel up/down goes to the one open, quietly', () => {
    expect(act({type: 'play', channel: 'two', radio: true, from: 'Phone'}, FILM, true)).toEqual({
      kind: 'open',
      route: {name: 'live', channel: 'two', radio: true},
      toast: 'Playing from Phone',
    });
    expect(act({type: 'play', channel: 'two', zap: true}, LIVE, true)).toEqual({kind: 'player'});
    // A zap with no channel player open (it went meanwhile): opened, without the toast.
    expect(act({type: 'play', channel: 'two', zap: true, from: 'Phone'}, HOME)).toMatchObject({kind: 'open', toast: null});
  });

  test('Stop leaves the player', () => {
    expect(act({type: 'stop'}, FILM, true)).toEqual({kind: 'close'});
    expect(act({type: 'stop'}, LIVE, false)).toEqual({kind: 'close'});
  });

  test('the rest go to the player on screen, or nothing is playing', () => {
    expect(act({type: 'pause'}, FILM, true)).toEqual({kind: 'player'});
    expect(act({type: 'volume', level: 20}, LIVE, true)).toEqual({kind: 'player'});
    expect(act({type: 'pause'}, HOME)).toEqual({kind: 'refuse', problem: 'Nothing is playing on Living Room TV'});
    expect(act({type: 'stop'}, HOME)).toEqual({kind: 'refuse', problem: 'Nothing is playing on Living Room TV'});
    // The player screen is there but hasn't taken commands yet.
    expect(act({type: 'pause'}, FILM, false).kind).toBe('refuse');
  });
});

describe('opening a player from the phone', () => {
  test('in place of the player on top; over the pages otherwise', () => {
    const pages: Stack = [entry(HOME), entry({name: 'item', id: 3})];
    const one = openPlayer(pages, FILM);
    expect(one.map(e => e.route.name)).toEqual(['home', 'item', 'player']);
    const two = openPlayer(one, LIVE);
    expect(two.map(e => e.route.name)).toEqual(['home', 'item', 'live']);
    expect(two[1]).toBe(pages[1]); // the page under keeps its state
  });

  test('the same film again starts afresh (a new entry)', () => {
    const s = openPlayer([entry(HOME)], FILM);
    const again = openPlayer(s, {...FILM, startAt: 300});
    expect(again).toHaveLength(2);
    expect(again[1].key).not.toBe(s[1].key);
    expect(again[1].route).toEqual({...FILM, startAt: 300});
  });
});
