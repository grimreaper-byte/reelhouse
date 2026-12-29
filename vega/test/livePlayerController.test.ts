import {ApiError} from '../src/api/http';
import {Channel, LivePlayInfo, MeResponse} from '../src/api/types';
import {LIVE_REPORT_MS, PLAYLIST_WAIT_MS, RESTARTS} from '../src/livetv/live';
import {LiveDeps, LivePlayerController, NO_START, STALL_MS, TUNER_FREE_MS, VOLUME_SETTLE_MS, ZAP_SETTLE_MS} from '../src/livetv/LivePlayerController';
import {DEFAULT_QUALITIES} from '../src/player/logic';
import {MediaElement} from '../src/player/PlayerController';

/** Vega's VideoPlayer as far as the controller uses it; the test moves its time and sends its events. */
class FakeMedia implements MediaElement {
  src = '';
  currentTime = 0;
  duration = Infinity;
  paused = true;
  ended = false;
  error: {code: number; message?: string} | null = null;
  volume = 1;
  private listeners = new Map<string, Set<() => void>>();

  play = jest.fn(() => {
    this.paused = false;
  });
  pause = jest.fn(() => {
    if (this.paused) return;
    this.paused = true;
    this.emit('pause');
  });
  addEventListener(type: string, l: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(l);
  }
  removeEventListener(type: string, l: () => void) {
    this.listeners.get(type)?.delete(l);
  }
  emit(type: string) {
    this.listeners.get(type)?.forEach(l => l());
  }
  playing() {
    this.paused = false;
    this.emit('playing');
  }
}

const ONE: Channel = {uuid: 'one', name: 'Test One', number: 1};
const TWO: Channel = {uuid: 'two', name: 'Test Two HD', number: 2};
const THREE: Channel = {uuid: 'three', name: 'Test Three', number: 3};
const RADIO: Channel = {uuid: 'r1', name: 'Test Radio One', number: 701, radio: true};

interface Setup {
  channel?: string;
  /** Polls of the playlist before it's there. */
  notReady?: number;
  remoteQuality?: string;
  atHome?: boolean;
  /** The player's own volume kept from before. */
  level?: number;
}

function setup(o: Setup = {}) {
  const medias: FakeMedia[] = [];
  let clock = 1_000_000;
  let started = 0;
  let notReady = o.notReady ?? 0;
  const api = {
    me: jest.fn(async () => ({user: {id: 1}, defaults: {remoteQuality: o.remoteQuality ?? '4m-720'}} as unknown as MeResponse)),
    channels: jest.fn(async () => [ONE, TWO, RADIO, THREE]),
    qualities: jest.fn(async () => DEFAULT_QUALITIES),
    playLive: jest.fn(async (uuid: string, quality: string, previous: string | null, volume: unknown): Promise<LivePlayInfo> => {
      started++;
      void previous;
      void volume;
      const ch = [ONE, TWO, THREE, RADIO].find(c => c.uuid === uuid)!;
      return {
        playId: `play${started}`,
        url: `/api/live/play${started}/index.m3u8`,
        radio: !!ch.radio,
        channel: ch,
        quality,
        qualities: ['original', '4m-720'],
        now: {id: 1, channel: uuid, start: clock / 1000 - 600, stop: clock / 1000 + 1200, title: `On ${ch.name}`},
        next: null,
        volumeLimits: {boostDb: 30},
      };
    }),
    livePlaylistReady: jest.fn(async () => {
      if (notReady > 0) {
        notReady--;
        return false;
      }
      return true;
    }),
    liveProgress: jest.fn(async () => {}),
    nowAndNext: jest.fn(async () => ({now: null, next: null})),
    url: (p: string) => `http://reelhouse.test:8599${p}`,
  };
  const saved = new Map<string, string>();
  const volume = {kept: {boostDb: 0, normalise: false}};
  const level = {kept: o.level ?? 100};
  const deps: LiveDeps = {
    api,
    prefs: {
      quality: async atHome => saved.get(String(atHome)) ?? null,
      setQuality: async (atHome, id) => {
        saved.set(String(atHome), id);
      },
      volume: async () => volume.kept,
      setVolume: async v => {
        volume.kept = v;
      },
      level: async () => level.kept,
      setLevel: async v => {
        level.kept = v;
      },
    },
    atHome: () => o.atHome ?? true,
    awaitRoute: async () => true,
    createMedia: async () => {
      const m = new FakeMedia();
      medias.push(m);
      return m;
    },
    releaseMedia: jest.fn(async () => {}),
    clock: () => clock,
  };
  const c = new LivePlayerController(deps, o.channel ?? ONE.uuid, false);
  const media = () => medias[medias.length - 1];
  const reports = () => api.liveProgress.mock.calls.map(call => (call as unknown[]).join(' '));
  const starts = () => api.playLive.mock.calls.map(call => (call as unknown[]).slice(0, 3).join(' '));
  return {
    c,
    api,
    deps,
    medias,
    media,
    reports,
    starts,
    tick: (ms: number) => (clock += ms),
    saved,
    volume,
    level,
  };
}

const flush = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

/** Moves both clocks on (the player's time with them when it plays). */
async function advance(t: ReturnType<typeof setup>, ms: number, play = true) {
  for (let left = ms; left > 0; left -= 250) {
    const step = Math.min(250, left);
    t.tick(step);
    const m = t.media();
    if (play && m && !m.paused && m.src) m.currentTime += step / 1000;
    jest.advanceTimersByTime(step);
    await flush();
  }
}

async function started(o: Setup = {}) {
  const t = setup(o);
  await t.c.start();
  await flush();
  t.media().playing();
  return t;
}

describe('starting a channel', () => {
  test('starts the stream at the quality for here, waits for its playlist, plays and keeps it going', async () => {
    const t = setup({notReady: 2, atHome: false});
    void t.c.start(); // it waits for the playlist
    await flush();
    expect(t.starts()).toEqual(['one 4m-720 ']); // away: the server's remote quality
    expect(t.media().src).toBe('');
    expect(t.c.getState()).toMatchObject({loading: true, channel: {uuid: 'one'}, quality: '4m-720'});
    expect(t.c.getState().now?.title).toBe('On Test One');
    await advance(t, 1000, false);
    expect(t.media().src).toBe('http://reelhouse.test:8599/api/live/play1/index.m3u8');
    expect(t.media().play).toHaveBeenCalled();
    t.media().playing();
    expect(t.c.getState()).toMatchObject({loading: false, playing: true, behindMs: 0});
    expect(t.c.getState().qualities.map(q => q.id)).toEqual(['original', '4m-720']);
    await advance(t, LIVE_REPORT_MS);
    expect(t.reports()).toEqual(['play1 playing']);
  });

  test("a playlist that never comes: Tvheadend's tuners are said", async () => {
    const t = setup({notReady: 1000});
    void t.c.start();
    await advance(t, PLAYLIST_WAIT_MS + 1000, false);
    expect(t.c.getState()).toMatchObject({loading: false, errorTitle: "Can't play this channel", error: NO_START});
  });

  test("the server's refusal is said", async () => {
    const t = setup();
    t.api.playLive.mockRejectedValueOnce(new ApiError(429, 'Your account is already watching on 2 devices'));
    await t.c.start();
    await flush();
    expect(t.c.getState().error).toBe('Your account is already watching on 2 devices');
    t.c.retry();
    await flush();
    expect(t.c.getState().error).toBeNull();
    expect(t.starts().length).toBe(2);
  });

  test('a channel that has gone: back to the guide', async () => {
    const t = setup({channel: 'gone'});
    await t.c.start();
    await flush();
    expect(t.c.getState().missing).toBe(true);
    expect(t.api.playLive).not.toHaveBeenCalled();
  });

  test('a station found to be radio as it starts is shown as one', async () => {
    const t = setup({channel: 'r1'});
    await t.c.start();
    await flush();
    expect(t.c.getState().radio).toBe(true);
  });
});

describe('changing channel', () => {
  test("up: the next channel of the same kind, the old stream named so the server stops it", async () => {
    const t = await started();
    t.c.zap(1);
    expect(t.c.getState()).toMatchObject({channel: {uuid: 'two'}, loading: true, now: null});
    await flush(); // one press starts at once
    expect(t.starts()).toEqual(['one original ', 'two original play1']);
    t.media().playing();
    // Down from Test One skips the radio station: round to Test Three.
    await advance(t, ZAP_SETTLE_MS);
    t.c.zap(-1);
    await flush();
    expect(t.starts()[2]).toBe('one original play2');
  });

  test('pressed quickly: the first starts at once, then only the last, and the first is let go', async () => {
    const t = await started();
    let answer: (i: LivePlayInfo) => void = () => {};
    t.api.playLive.mockImplementationOnce(() => new Promise(r => (answer = r))); // the first is slow to tune
    t.c.zap(1);
    await advance(t, 200);
    t.c.zap(1);
    await advance(t, 200);
    t.c.zap(1);
    await advance(t, ZAP_SETTLE_MS - 1);
    expect(t.starts()).toEqual(['one original ', 'two original play1']);
    await advance(t, 1);
    // Round to the channel it was on; the stream playing is still the one to stop, as the first start never answered.
    expect(t.starts()[2]).toBe('one original play1');
    expect(t.starts().length).toBe(3);
    answer({playId: 'late', url: '/api/live/late/index.m3u8'});
    await flush();
    expect(t.reports()).toContain('late stopped');
    expect(t.c.getState().channel?.uuid).toBe('one');
  });

  test('pressed quickly with one free tuner: the last waits for the first to be let go, then starts', async () => {
    const t = await started();
    let answer: (i: LivePlayInfo) => void = () => {};
    t.api.playLive.mockImplementationOnce(() => new Promise(r => (answer = r)));
    t.c.zap(1);
    await advance(t, 200);
    t.api.playLive.mockRejectedValueOnce(new ApiError(503, 'No free tuner'));
    t.c.zap(1);
    await advance(t, ZAP_SETTLE_MS);
    expect(t.c.getState()).toMatchObject({channel: {uuid: 'three'}, loading: true, error: null});
    expect(t.starts()).toEqual(['one original ', 'two original play1', 'three original play1']);
    answer({playId: 'late', url: '/api/live/late/index.m3u8'});
    await flush();
    expect(t.reports()).toContain('late stopped');
    await advance(t, TUNER_FREE_MS);
    expect(t.starts().slice(3)).toEqual(['three original play1']);
    expect(t.c.getState()).toMatchObject({channel: {uuid: 'three'}, error: null});
  });

  test("a channel that can't start, with nothing else starting: said at once", async () => {
    const t = await started();
    t.api.playLive.mockRejectedValueOnce(new ApiError(503, 'No free tuner'));
    t.c.zap(1);
    await flush();
    expect(t.c.getState().error).toBe('No free tuner');
    expect(t.starts().length).toBe(2);
  });

  test('leaving while a change is on its way: the stream it was to stop is stopped', async () => {
    const t = await started();
    t.c.zap(1);
    await t.c.close();
    expect(t.reports()).toContain('play1 stopped');
    expect(t.deps.releaseMedia).toHaveBeenCalled();
  });

  test('a start that comes back after leaving is let go at once', async () => {
    const t = await started();
    let answer: (i: LivePlayInfo) => void = () => {};
    t.api.playLive.mockImplementationOnce(() => new Promise(r => (answer = r)));
    t.c.zap(1);
    await advance(t, ZAP_SETTLE_MS);
    await t.c.close();
    answer({playId: 'late', url: '/api/live/late/index.m3u8'});
    await flush();
    expect(t.reports()).toContain('late stopped');
  });
});

describe('pausing and live', () => {
  test('paused: the heartbeat says so, and it falls behind live; Live goes back to now', async () => {
    const t = await started();
    await advance(t, 5000);
    t.c.togglePlay();
    expect(t.reports()).toEqual(['play1 paused']);
    await advance(t, 60_000, false);
    expect(t.reports().filter(r => r === 'play1 paused').length).toBe(7); // and every 10 s
    expect(t.c.getState().behindMs).toBeGreaterThanOrEqual(59_000);
    t.c.togglePlay();
    await advance(t, 10_000);
    expect(Math.round(t.c.getState().behindMs / 1000)).toBe(60); // still as far behind
    const m = t.media();
    const loads = m.play.mock.calls.length;
    t.c.goLive();
    expect(m.src).toBe('http://reelhouse.test:8599/api/live/play1/index.m3u8');
    expect(m.play.mock.calls.length).toBe(loads + 1);
    m.currentTime = 0;
    m.playing();
    await advance(t, 1000);
    expect(t.c.getState().behindMs).toBeLessThan(1000);
    expect(t.starts().length).toBe(1); // the same stream
  });

  test('HDMI unplugged: paused', async () => {
    const t = await started();
    t.c.pause();
    expect(t.media().paused).toBe(true);
    expect(t.c.getState().playing).toBe(false);
  });
});

describe('when it breaks', () => {
  test('an error starts the channel again, a few times, then says so', async () => {
    const t = await started();
    for (let i = 0; i < RESTARTS; i++) {
      t.media().emit('error');
      await flush();
      t.media().playing();
    }
    expect(t.starts().length).toBe(RESTARTS + 1);
    expect(t.starts()[1]).toBe('one original play1');
    t.media().emit('error');
    await flush();
    expect(t.c.getState()).toMatchObject({errorTitle: 'Live TV stopped', error: 'The stream failed repeatedly.'});
  });

  test('playing a while gives a later break its restarts again', async () => {
    const t = await started();
    for (let i = 0; i < RESTARTS; i++) {
      t.media().emit('error');
      await flush();
      t.media().playing();
    }
    await advance(t, 16_000);
    t.media().emit('error');
    await flush();
    expect(t.c.getState().error).toBeNull();
  });

  test('a stream that stops without a word: a spinner, then the channel again', async () => {
    const t = await started();
    await advance(t, 2000, false);
    expect(t.c.getState().buffering).toBe(true);
    await advance(t, STALL_MS, false);
    expect(t.starts().length).toBe(2);
  });

  test("playing without saying so counts as playing", async () => {
    const t = setup();
    await t.c.start();
    await flush();
    expect(t.c.getState().loading).toBe(true);
    await advance(t, 1000);
    expect(t.c.getState()).toMatchObject({loading: false, playing: true});
  });
});

describe('the app in the background', () => {
  test('the stream stops and the player goes; back, the channel again', async () => {
    const t = await started();
    await t.c.background();
    expect(t.reports()).toEqual(['play1 stopped']);
    expect(t.deps.releaseMedia).toHaveBeenCalledTimes(1);
    await advance(t, LIVE_REPORT_MS, false);
    expect(t.reports()).toEqual(['play1 stopped']); // no heartbeat for it now
    await t.c.foreground();
    await flush();
    expect(t.medias.length).toBe(2);
    expect(t.starts()).toEqual(['one original ', 'one original ']); // the old one is stopped already
    expect(t.media().src).toBe('http://reelhouse.test:8599/api/live/play2/index.m3u8');
  });
});

test('a quality picked is kept and the channel starts again at it', async () => {
  const t = await started();
  const choices = t.c.qualityChoices();
  expect(choices.map(q => [q.key, !!q.checked])).toEqual([
    ['original', true],
    ['4m-720', false],
  ]);
  choices[1].pick();
  await flush();
  expect(t.saved.get('true')).toBe('4m-720');
  expect(t.starts()[1]).toBe('one 4m-720 play1');
});

test('the volume settings: kept, and the channel starts again with them once the pressing stops', async () => {
  const t = await started();
  const asked = () => t.api.playLive.mock.calls.map(call => (call as unknown[])[3]);
  expect(asked()).toEqual([null]);
  expect(t.c.getState().volumeOffered).toBe(true);
  t.c.setVolume({boostDb: 5, normalise: false});
  await advance(t, 500);
  t.c.setVolume({boostDb: 10, normalise: false});
  await advance(t, 500);
  expect(t.starts()).toHaveLength(1); // still pressing
  await advance(t, 500);
  expect(t.starts()[1]).toBe('one original play1');
  expect(asked()[1]).toEqual({boostDb: 10, normalise: false});
  expect(t.volume.kept).toEqual({boostDb: 10, normalise: false});
  // Another channel keeps it; a change left by changing channel goes with that start.
  t.c.setVolume({boostDb: 10, normalise: true});
  t.c.zap(1);
  await advance(t, 2000);
  expect(t.starts()).toHaveLength(3);
  expect(asked()[2]).toEqual({boostDb: 10, normalise: true});
});

test('leaving stops the stream and lets the player go', async () => {
  const t = await started();
  await t.c.close();
  expect(t.reports()).toEqual(['play1 stopped']);
  expect(t.deps.releaseMedia).toHaveBeenCalledWith(t.medias[0]);
});

describe('the phone remote', () => {
  const cmd = (type: string, extra: object = {}) => ({id: 'c', type, ...extra});

  test('offers the volume and pausing; nothing before it has started', async () => {
    const t = setup();
    expect(t.c.remoteControls()).toBeNull();
    await t.c.start();
    await flush();
    t.media().playing();
    expect(t.c.remoteControls()).toEqual({
      audio: [],
      audioId: null,
      subtitles: [],
      subtitleId: null,
      volume: 100,
      muted: false,
      canPause: true,
      segment: null,
    });
  });

  test('pause and resume, reported at once', async () => {
    const t = await started();
    expect(t.c.remoteCommand(cmd('pause'))).toBeNull();
    expect(t.media().paused).toBe(true);
    expect(t.reports().pop()).toBe('play1 paused');
    expect(t.c.remoteCommand(cmd('resume'))).toBeNull();
    expect(t.media().paused).toBe(false);
    expect(t.reports().pop()).toBe('play1 playing');
  });

  test('channel up/down from the phone: that channel, at once', async () => {
    const t = await started();
    expect(t.c.remoteCommand(cmd('play', {channel: 'three', zap: true}))).toBeNull();
    expect(t.c.getState().channel?.uuid).toBe('three');
    await flush();
    expect(t.starts()[1]).toBe('three original play1');
    expect(t.c.remoteCommand(cmd('play', {channel: 'gone', zap: true}))).toBe("That channel isn't here");
    expect(t.c.remoteCommand(cmd('play', {itemId: 5}))).toBe('Films play in the film player');
  });

  test("can't be wound on or back; the volume is kept for the next channel", async () => {
    const t = await started();
    expect(t.c.remoteCommand(cmd('seek', {position: 30}))).toBe("A channel can't be wound on or back from the phone");
    t.c.remoteCommand(cmd('volume', {level: 25}));
    expect(t.media().volume).toBeCloseTo(0.25);
    t.c.zap(1);
    await advance(t, ZAP_SETTLE_MS);
    expect(t.medias.length).toBeGreaterThan(0);
    expect(t.media().volume).toBeCloseTo(0.25);
  });

  test('the volume is remembered after stopping, for the next channel picked; a mute is not', async () => {
    const t = await started();
    t.c.remoteCommand(cmd('volume', {level: 50}));
    t.c.remoteCommand(cmd('mute', {muted: true}));
    expect(t.level.kept).toBe(50);
    const next = setup({level: t.level.kept, channel: TWO.uuid});
    await next.c.start();
    await flush();
    expect(next.media().volume).toBeCloseTo(0.5);
    expect(next.c.getState()).toMatchObject({level: 50, muted: false});
    expect(next.c.remoteControls()).toMatchObject({volume: 50, muted: false});
  });

  test("the TV's own Volume: remembered, heard at once, without starting the channel again", async () => {
    const t = await started();
    t.c.setLevel(45);
    expect(t.media().volume).toBeCloseTo(0.45);
    expect(t.level.kept).toBe(45);
    t.c.setLevel(0);
    expect(t.c.remoteControls()).toMatchObject({volume: 5, muted: false});
    await advance(t, VOLUME_SETTLE_MS * 2);
    expect(t.starts()).toHaveLength(1);
  });
});
