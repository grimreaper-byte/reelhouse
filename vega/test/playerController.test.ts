import {ApiError} from '../src/api/http';
import {Item, ItemDetails, MeResponse, PlaybackInfo, PlaybackRequest, ProgressAnswer, SubtitleTrack} from '../src/api/types';
import {DEFAULT_QUALITIES} from '../src/player/logic';
import {ItemChoices} from '../src/store/playerPrefs';
import {
  DELAY_SETTLE_MS,
  MediaElement,
  METADATA_WAIT_MS,
  PlayerController,
  PlayerDeps,
  REPORT_EVERY_MS,
  REST_AFTER_MS,
  STALL_MS,
  DIRECT_START_MS,
  STREAM_LEAD_S,
} from '../src/player/PlayerController';

/** Vega's VideoPlayer as far as the controller uses it; the test moves its time and sends its events. */
class FakeMedia implements MediaElement {
  src = '';
  currentTime = 0;
  duration = NaN;
  paused = true;
  ended = false;
  error: {code: number; message?: string} | null = null;
  volume = 1;
  frames = 1;
  surface: string | null = null;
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
  getVideoPlaybackQuality() {
    return {totalVideoFrames: this.frames};
  }
  setSurfaceHandle(h: string) {
    this.surface = h;
  }
  clearSurfaceHandle() {
    this.surface = null;
  }
  /** It loaded and started playing. */
  started() {
    this.emit('loadedmetadata');
    this.paused = false;
    this.emit('playing');
  }
}

const episode = (id: number, n: number): Item => ({
  id,
  type: 'episode',
  title: `Episode ${n}`,
  seasonNumber: 1,
  episodeNumber: n,
  duration: 1400,
});
const E1 = episode(10, 1);
const E2 = episode(11, 2);

const EN: SubtitleTrack = {id: 's3', language: 'eng', kind: 'text', url: '/api/subtitles/10/s3.vtt?token=t'};
const FR: SubtitleTrack = {id: 's4', language: 'fre', kind: 'text', url: '/api/subtitles/10/s4.vtt?token=t'};
const PGS: SubtitleTrack = {id: 's5', language: 'eng', kind: 'image', streamIndex: 5};

const VTT = `WEBVTT

00:00:05.000 --> 00:00:07.000
Hello there
`;

function answer(id: number, req: PlaybackRequest, extra: Partial<PlaybackInfo> = {}): PlaybackInfo {
  const converted =
    req.forceTranscode ||
    req.audioIndex === 2 ||
    req.burnSubtitle != null ||
    !!req.audioOffsetMs ||
    !!req.volume ||
    req.quality !== 'original';
  return {
    playId: `p${id}`,
    mode: converted ? 'hls' : 'direct',
    url: converted ? `/api/hls/sess${id}/index.m3u8` : `/api/stream/${id}?token=t`,
    sessionId: converted ? `sess${id}` : null,
    reasons: converted ? ['asked'] : [],
    quality: req.quality,
    qualities: ['original', '4m-720'],
    duration: 1400,
    audioIndex: req.audioIndex ?? 1,
    burnSubtitle: req.burnSubtitle ?? null,
    audioTracks: [
      {index: 1, language: 'eng', codec: 'aac', channels: 2},
      {index: 2, language: 'fre', codec: 'ac3', channels: 6},
    ] as PlaybackInfo['audioTracks'],
    subtitleTracks: [EN, FR, PGS],
    video: {codec: 'h264', width: 1920, height: 1080},
    chapters: [
      {start: 0, end: 300, title: 'Opening'},
      {start: 300, end: 900, title: 'Middle'},
      {start: 900, end: 1400, title: 'End'},
    ],
    markers: [
      {type: 'intro', start: 60, end: 120},
      {type: 'credits', start: 1300, end: 1400},
    ],
    timelineStart: 0,
    next: id === E1.id ? E2 : null,
    prev: id === E2.id ? E1 : null,
    audioOffsetMs: req.audioOffsetMs ?? 0,
    subtitleOffsetMs: req.subtitleOffsetMs ?? 0,
    offsetLimits: {audioMs: 10_000, subtitleMs: 600_000},
    volumeLimits: {boostDb: 30},
    ...extra,
  };
}

interface Setup {
  /** The file's container (item details); none said unless given. */
  container?: string;
  defaults?: MeResponse['defaults'];
  answer?: (id: number, req: PlaybackRequest) => PlaybackInfo;
  canDecodePicture?: (codec: string | null | undefined, w: number | null | undefined) => boolean;
  startAt?: number;
  /** Capabilities beside (or instead of) the usual ones. */
  caps?: Partial<PlaybackRequest['caps']>;
  /** What was chosen for a film before, by its id. */
  choices?: Record<number, ItemChoices>;
  /** The player's own volume kept from before. */
  level?: number;
}

function setup(o: Setup = {}) {
  const medias: FakeMedia[] = [];
  const saved = new Map<string, string>();
  const choices: Record<number, ItemChoices> = {...o.choices};
  const remaining = {on: false};
  const volume = {kept: {boostDb: 0, normalise: false}};
  const level = {kept: o.level ?? 100};
  const api = {
    me: jest.fn(async () => ({user: {id: 1, username: 'viewer'}, defaults: o.defaults ?? {}} as unknown as MeResponse)),
    item: jest.fn(
      async (id: number): Promise<ItemDetails> => ({
        item: {...(id === E2.id ? E2 : E1), ...(o.container ? {media: {container: o.container}} : {})},
        show: {id: 1, type: 'show', title: 'A Show'},
      }),
    ),
    playback: jest.fn(async (id: number, req: PlaybackRequest) => (o.answer ?? answer)(id, req)),
    progress: jest.fn(async (): Promise<ProgressAnswer | void> => {}),
    endSession: jest.fn(async () => {}),
    qualities: jest.fn(async () => DEFAULT_QUALITIES),
    text: jest.fn(async () => VTT),
    url: (p: string) => `http://reelhouse.test:8599${p}`,
  };
  const deps: PlayerDeps = {
    api,
    caps: async () => ({
      containers: ['mp4', 'mkv', 'webm', 'ts'],
      video: ['h264'],
      audio: ['aac'],
      audioTracks: false,
      mse: false,
      nativeHls: true,
      ...o.caps,
    }),
    canDecodePicture: async (codec, w) => (o.canDecodePicture ? o.canDecodePicture(codec, w) : true),
    prefs: {
      quality: async atHome => saved.get(String(atHome)) ?? null,
      setQuality: async (atHome, id) => {
        saved.set(String(atHome), id);
      },
      timeRemaining: async () => remaining.on,
      setTimeRemaining: async on => {
        remaining.on = on;
      },
      volume: async () => volume.kept,
      setVolume: async v => {
        volume.kept = v;
      },
      level: async () => level.kept,
      setLevel: async v => {
        level.kept = v;
      },
      itemChoices: async id => choices[id] ?? {},
      setItemChoices: async (id, c) => {
        choices[id] = c;
      },
    },
    atHome: () => true,
    awaitRoute: async () => true,
    createMedia: async () => {
      const m = new FakeMedia();
      medias.push(m);
      return m;
    },
    releaseMedia: jest.fn(async () => {}),
  };
  const c = new PlayerController(deps, E1.id, o.startAt ?? 0);
  const media = () => medias[medias.length - 1];
  const states = () => api.progress.mock.calls.map(call => (call as unknown[])[3]);
  const lastRequest = () => api.playback.mock.calls[api.playback.mock.calls.length - 1][1] as PlaybackRequest;
  return {c, api, deps, medias, media, states, lastRequest, choices, remaining, volume, level};
}

const flush = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};
const advance = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};

/** Plays on to a time, ticking as it goes (a far one: a moment from where it is first, as a real clock runs on). */
async function playTo(m: FakeMedia, t: number) {
  if (Math.abs(t - m.currentTime) > 1) {
    m.currentTime += 0.25;
    await advance(250);
  }
  m.currentTime = t;
  await advance(250);
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('starting', () => {
  test('asks how to play, plays the file as it is from the resume point, and reports', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.lastRequest()).toMatchObject({
      quality: 'original',
      forceTranscode: false,
      audioIndex: null,
      burnSubtitle: null,
    });
    expect(m.src).toBe('http://reelhouse.test:8599/api/stream/10?token=t');
    expect(m.play).not.toHaveBeenCalled(); // not before it's at the resume point
    expect(t.c.getState().loading).toBe(true);
    m.started();
    expect(m.currentTime).toBe(600);
    expect(t.c.getState()).toMatchObject({
      loading: false,
      playing: true,
      showTitle: 'A Show',
      qualityLabel: 'Original',
    });
    expect(t.c.getState().item?.id).toBe(10);

    await playTo(m, 610);
    await advance(REPORT_EVERY_MS - 500);
    expect(t.api.progress).toHaveBeenLastCalledWith(10, 610, 1400, 'playing', expect.objectContaining({playId: 'p10'}));
    m.pause();
    expect(t.states().slice(-1)).toEqual(['paused']);
    await advance(REPORT_EVERY_MS);
    expect(t.states().filter(s => s === 'playing').length).toBe(1); // not while paused
    await t.c.close();
    expect(t.states().slice(-1)).toEqual(['stopped']);
    expect(t.deps.releaseMedia).toHaveBeenCalledWith(m);
  });

  test('a file whose length never comes plays anyway, and seeks once it does', async () => {
    const t = setup({startAt: 300});
    await t.c.start();
    await flush();
    const m = t.media();
    await advance(METADATA_WAIT_MS - 100);
    expect(m.play).not.toHaveBeenCalled();
    await advance(200);
    expect(m.play).toHaveBeenCalledTimes(1);
    m.emit('loadedmetadata');
    expect(m.currentTime).toBe(300);
    expect(m.play).toHaveBeenCalledTimes(1);
  });

  test('from the start: plays at once', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    expect(t.media().play).toHaveBeenCalled();
  });

  test('a converted stream: its time shifted by timelineStart, and its session ended on leaving', async () => {
    const t = setup({
      startAt: 100,
      answer: (id, req) => answer(id, {...req, forceTranscode: true}, {timelineStart: 2.5}),
    });
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    expect(m.currentTime).toBeCloseTo(97.5 + STREAM_LEAD_S);
    await t.c.close();
    expect(t.api.progress).toHaveBeenLastCalledWith(10, 100, 1400, 'stopped', expect.anything());
    expect(t.api.endSession).toHaveBeenCalledWith('sess10');
  });

  test('a picture too big for this TV is converted from the start', async () => {
    const t = setup({
      answer: (id, req) =>
        answer(id, req, req.forceTranscode ? {} : {video: {codec: 'hevc', width: 3840, height: 2160}}),
      canDecodePicture: (_codec, w) => (w ?? 0) < 3000,
    });
    await t.c.start();
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
    expect(t.media().src).toContain('/api/hls/sess10/');
  });

  test("the item can't be fetched: an error to try again from", async () => {
    const t = setup();
    t.api.item.mockRejectedValueOnce(new Error('Not found'));
    await t.c.start();
    await flush();
    expect(t.c.getState()).toMatchObject({loading: false, error: 'Not found'});
    t.c.retry();
    await flush();
    expect(t.c.getState().error).toBeNull();
    expect(t.media().src).toContain('/api/stream/10');
  });
});

describe('trouble', () => {
  test('a stream that stops without a word: a spinner, then a reconnect, then the error', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    await playTo(t.media(), 30);
    await advance(2000); // no progress
    expect(t.c.getState().buffering).toBe(true);
    await advance(STALL_MS);
    expect(t.c.getState().status).toBe('Reconnecting…');
    await advance(2000 + 2000 + 1000);
    expect(t.api.playback).toHaveBeenCalledTimes(2); // asked again from where it was
    t.media().started();
    await playTo(t.media(), 31);
    expect(t.c.getState()).toMatchObject({buffering: false, status: null, error: null});
  });

  test("a file the TV can't decode is converted; three more failures and it gives up", async () => {
    const t = setup({startAt: 50});
    await t.c.start();
    await flush();
    let m = t.media();
    m.started();
    await playTo(m, 70);
    m.error = {code: 3};
    m.emit('error');
    expect(t.c.getState().status).toMatch(/converting/);
    await flush();
    expect(t.lastRequest().forceTranscode).toBe(true);
    expect(m.src).toContain('/api/hls/');
    m.emit('loadedmetadata');
    expect(m.currentTime).toBeCloseTo(70 + STREAM_LEAD_S);
    for (let i = 0; i < 3; i++) {
      m.error = {code: 3};
      m.emit('error');
      await flush();
    }
    expect(t.api.playback).toHaveBeenCalledTimes(4);
    m = t.media();
    m.error = {code: 3};
    m.emit('error');
    expect(t.c.getState().error).toMatch(/can't be played/);
  });

  test('an error in the last seconds is the end', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 1392;
    m.error = {code: 3};
    m.emit('error');
    expect(t.states()).toContain('ended');
    expect(t.c.getState().upNext?.id).toBe(11);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test('sound but no picture for 3 s of playing: converted', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.frames = 0;
    m.started();
    for (let s = 0; s <= 2.5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    for (let s = 2.75; s <= 3.5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
  });

  // The Fire TV Stick 4K Select with a TV that takes only plain sound, sent Dolby sound as it is: no error, no start.
  test('a file played as it is that never starts: converted after 15 s', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    for (let ms = 0; ms < 14_750; ms += 250) await advance(250);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    await advance(500);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
    // The converted stream gets no such deadline.
    for (let ms = 0; ms < 30_000; ms += 250) await advance(250);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
  });

  test('a slow start that gets there is left alone', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    for (let ms = 0; ms < 12_000; ms += 250) await advance(250);
    const m = t.media();
    m.started();
    for (let s = 0; s <= 10; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test("the decoder's size counts as a picture, though the frame count stays 0 (MP4 on Vega)", async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.frames = 0;
    m.started();
    m.emit('resize');
    for (let s = 0; s <= 6; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test('a picture showing: no conversion', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    for (let s = 0; s <= 5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  // The stick, 15 December 2026: a jump back from 94 s to 10 s in a stream that took 5 s to come. Vega said `seeked`
  // at once and its clock went back to 94 s meanwhile, so 94 s was shown and saved.
  test("a jump that waits for the stream: the place is the one asked for, whatever Vega's clock says meanwhile", async () => {
    const t = setup({answer: (id, req) => answer(id, {...req, forceTranscode: true})});
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 94.5);
    t.c.seekTo(10);
    expect(t.api.progress).toHaveBeenLastCalledWith(10, 10, 1400, 'playing', expect.anything());
    await advance(250); // the clock still says 10…
    m.currentTime = 94.5; // …then where it was
    m.emit('seeked');
    await advance(REPORT_EVERY_MS);
    expect(t.c.getState().position).toBe(10);
    expect(t.api.progress).toHaveBeenLastCalledWith(10, 10, 1400, 'playing', expect.anything());
    t.c.seekBy(10); // counts from the place asked for too
    expect(m.currentTime).toBeCloseTo(20 + STREAM_LEAD_S);
    m.currentTime = 94.5;
    await advance(250);
    for (let s = 20.7; s < 31; s += 0.25) await playTo(m, s); // it came: the clock is right again
    expect(t.c.getState().position).toBe(30);
  });

  // Vega can't jump around in some files played as they are (seen with an MKV with bytes after its end): it says
  // nothing the app hears and plays on from where it was, so a resume started from the beginning.
  test("a resume point the file can't be jumped to: converted from there, not played from the beginning", async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    m.emit('loadedmetadata');
    expect(m.currentTime).toBe(600);
    m.currentTime = 0; // it never got there
    m.emit('playing');
    for (let s = 0; s <= 2.5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    for (let s = 2.75; s <= 3.5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
    expect(m.src).toContain('/api/hls/sess10/');
    m.emit('loadedmetadata');
    expect(m.currentTime).toBeCloseTo(600 + STREAM_LEAD_S);
  });

  test("winding on in a file that can't be jumped around in: converted from where it was asked to go", async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 100);
    t.c.seekBy(10);
    expect(m.currentTime).toBe(110);
    for (let s = 100; s <= 103.5; s += 0.25) await playTo(m, s); // still where it was
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
    m.emit('loadedmetadata');
    expect(m.currentTime).toBeCloseTo(110 + STREAM_LEAD_S);
  });

  test('"seeked", but it plays on from where it was: converted all the same', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    m.emit('loadedmetadata');
    m.currentTime = 0;
    m.emit('seeked');
    m.emit('playing');
    for (let s = 0; s <= 3.5; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(true);
  });

  test('jumps that get there: no conversion, "seeked" or not', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    for (let s = 600; s <= 605; s += 0.25) await playTo(m, s); // no "seeked", but the time is there
    t.c.seekBy(30);
    expect(m.currentTime).toBe(635);
    m.emit('seeked');
    for (let s = 635; s <= 640; s += 0.25) await playTo(m, s);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test('paused after a jump: not converted while paused', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    m.emit('loadedmetadata');
    m.currentTime = 0;
    m.emit('playing');
    t.c.togglePlay();
    await advance(10_000);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });
});

// Vega's player can't jump in any MKV it plays as it is (the stick, 15 December 2026).
describe('MKVs: as they are from the beginning, a stream from anywhere else', () => {
  /** As the server: an MKV is direct if the caps take MKV, else a stream with the picture copied. */
  const server = (id: number, req: PlaybackRequest) =>
    req.forceTranscode || req.caps.containers.includes('mkv')
      ? answer(id, req)
      : answer(id, {...req, forceTranscode: true}, {reasons: ['mkv container'], videoCopy: true});
  const mkv = (o: Setup = {}) => setup({container: 'mkv', answer: server, ...o});

  test('from a point: a stream at once, not forced', async () => {
    const t = mkv({startAt: 600});
    await t.c.start();
    await flush();
    const m = t.media();
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.lastRequest().caps.containers).toEqual(['mp4', 'ts']);
    expect(t.lastRequest().forceTranscode).toBe(false);
    expect(m.src).toContain('/api/hls/');
    m.started();
    expect(m.currentTime).toBeCloseTo(600 + STREAM_LEAD_S);
  });

  test('from the beginning: as it is; winding on starts it again there as a stream, then jumps within it', async () => {
    const t = mkv();
    await t.c.start();
    await flush();
    const m = t.media();
    expect(t.lastRequest().caps.containers).toContain('mkv');
    expect(m.src).toContain('/api/stream/');
    m.started();
    await playTo(m, 100);
    t.c.seekBy(30);
    expect(m.currentTime).toBe(100); // the file itself isn't asked to jump
    expect(t.c.getState()).toMatchObject({loading: true, position: 130});
    t.c.seekBy(30); // again before it's there: from the new point, not from where the file was
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().forceTranscode).toBe(false);
    expect(m.src).toContain('/api/hls/');
    m.started();
    expect(m.currentTime).toBeCloseTo(160 + STREAM_LEAD_S);
    t.c.seekBy(30);
    expect(m.currentTime).toBeCloseTo(190 + STREAM_LEAD_S);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
  });

  test('wound on while it starts from the beginning: from there once it can', async () => {
    const t = mkv();
    await t.c.start();
    await flush();
    const m = t.media();
    t.c.remoteCommand({id: 'x', type: 'seek', position: 300} as never);
    m.emit('loadedmetadata');
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(m.src).toContain('/api/hls/');
    m.started();
    expect(m.currentTime).toBeCloseTo(300 + STREAM_LEAD_S);
  });

  test('wound on while paused: stays paused, and Play carries on from there', async () => {
    const t = mkv();
    await t.c.start();
    await flush();
    t.media().started();
    await playTo(t.media(), 100);
    t.c.togglePlay();
    t.c.seekBy(30);
    await flush();
    expect(t.c.getState()).toMatchObject({playing: false, loading: false, resting: true, position: 130});
    expect(t.states().slice(-1)).toEqual(['paused']);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    t.c.togglePlay();
    await flush();
    t.media().started();
    expect(t.media().src).toContain('/api/hls/');
    expect(t.media().currentTime).toBeCloseTo(130 + STREAM_LEAD_S);
    expect(t.c.getState()).toMatchObject({playing: true, resting: false});
  });

  test('MP4s jump themselves', async () => {
    const t = setup({container: 'mp4', startAt: 600});
    await t.c.start();
    await flush();
    t.media().started();
    expect(t.media().currentTime).toBe(600);
    await playTo(t.media(), 602);
    t.c.seekBy(30);
    expect(t.media().currentTime).toBe(632);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test("copied sound that doesn't play: only the sound is converted, and for this film alone", async () => {
    const t = mkv({
      startAt: 600,
      answer: (id, req) => ({...server(id, req), audioCopy: (req.caps.copyAudio ?? []).includes('ac3')}),
      caps: {copyAudio: ['aac', 'ac3']},
    });
    await t.c.start();
    await flush();
    expect(t.lastRequest().caps.copyAudio).toEqual(['aac', 'ac3']);
    t.media().started();
    t.media().error = {code: 3};
    t.media().emit('error');
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().caps.copyAudio).toEqual([]);
    expect(t.lastRequest().forceTranscode).toBe(false); // the picture is still copied
    expect(t.c.getState().error).toBeNull();
    // The next episode is asked for with its sound copied again.
    await t.c.playNext();
    await flush();
    expect(t.lastRequest().caps.copyAudio).toEqual(['aac', 'ac3']);
  });

  test('sound the server could not copy after all: said as soon as it tells, without starting again', async () => {
    const t = mkv({
      startAt: 600,
      answer: (id, req) => ({...server(id, req), audioCopy: true}),
      caps: {copyAudio: ['ac3']},
    });
    t.api.progress.mockImplementation(async () => ({audioCopy: false}));
    await t.c.start();
    await flush();
    expect(t.c.getState().info?.audioCopy).toBe(true);
    t.media().started();
    await playTo(t.media(), 612);
    t.c.togglePlay(); // paused: reported at once
    await flush();
    expect(t.c.getState().info?.audioCopy).toBe(false);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test('copied sound that holds the player up for good, without a word: converted too', async () => {
    const t = mkv({
      startAt: 600,
      answer: (id, req) => ({...server(id, req), audioCopy: (req.caps.copyAudio ?? []).includes('ac3')}),
      caps: {copyAudio: ['ac3']},
    });
    await t.c.start();
    await flush();
    await advance(DIRECT_START_MS - 1000);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    await advance(2000);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().caps.copyAudio).toEqual([]);
    expect(t.lastRequest().forceTranscode).toBe(false);
    t.media().started();
    expect(t.media().currentTime).toBeCloseTo(600 + STREAM_LEAD_S);
  });

  test('a copied picture that never shows, or is too big for this TV: converted', async () => {
    const t = mkv({startAt: 600});
    await t.c.start();
    await flush();
    t.media().frames = 0;
    t.media().started();
    for (let s = 600; s <= 604; s += 0.25) await playTo(t.media(), s);
    expect(t.lastRequest().forceTranscode).toBe(true);

    const big = mkv({startAt: 600, canDecodePicture: () => false});
    await big.c.start();
    await flush();
    expect(big.api.playback).toHaveBeenCalledTimes(2);
    expect(big.lastRequest().forceTranscode).toBe(true);
  });
});

describe('Up next', () => {
  test('at the end: a 10 s countdown, then the next episode from its start', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 1400;
    m.ended = true;
    m.paused = true;
    m.emit('ended');
    expect(t.states()).toEqual(['ended']);
    expect(t.c.getState()).toMatchObject({countdown: 10, upNextFromCredits: false});
    await advance(1000);
    expect(t.c.getState().countdown).toBe(9);
    await advance(9000);
    expect(t.api.item).toHaveBeenLastCalledWith(11);
    expect(t.api.playback).toHaveBeenLastCalledWith(11, expect.anything());
    expect(t.c.getState().upNext).toBeNull();
    expect(t.states()).toEqual(['ended']); // no "stopped" for the episode that ended
  });

  test('Cancel at the very end leaves; the last episode leaves at its end', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    t.media().emit('ended');
    t.c.cancelUpNext();
    expect(t.c.getState()).toMatchObject({upNext: null, finished: true});

    const last = setup({answer: (id, req) => answer(id, req, {next: null})});
    await last.c.start();
    await flush();
    last.media().started();
    last.media().emit('ended');
    expect(last.c.getState().finished).toBe(true);
  });

  test('at the end credits: counts only while playing; Watch credits puts it away for good', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 1310);
    expect(t.c.getState()).toMatchObject({upNextFromCredits: true, countdown: 10});
    expect(t.c.getState().segment?.type).toBe('credits');
    m.pause();
    await advance(3000);
    expect(t.c.getState().countdown).toBe(10);
    m.play();
    await advance(1000);
    expect(t.c.getState().countdown).toBeLessThan(10);
    t.c.watchCredits();
    await playTo(m, 1320);
    expect(t.c.getState()).toMatchObject({upNext: null, segment: null});
    m.ended = true;
    m.emit('ended');
    expect(t.c.getState().upNext?.id).toBe(11); // the end itself still offers the next one
  });

  test('from the credits, going back before them puts it away', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 1310);
    expect(t.c.getState().upNext).not.toBeNull();
    await playTo(m, 1395); // past the button's end: still showing
    expect(t.c.getState().upNext).not.toBeNull();
    await playTo(m, 1000);
    expect(t.c.getState()).toMatchObject({upNext: null, segment: null});
  });
});

describe('Skip intro', () => {
  test('a button during the intro; Skip goes past it; Back puts it away', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 65);
    expect(t.c.getState().segment).toMatchObject({type: 'intro', end: 120});
    expect(t.c.skipSegment()).toBe(true);
    expect(m.currentTime).toBe(120);
    expect(t.c.getState().segment).toBeNull();

    await playTo(m, 50); // back before it: the button again
    await playTo(m, 61);
    expect(t.c.getState().segment?.type).toBe('intro');
    t.c.dismissSegment();
    await playTo(m, 62);
    expect(t.c.getState().segment).toBeNull();
  });

  test('skipped by itself when Settings say so, with a note', async () => {
    const t = setup({defaults: {markers: {intro: 'auto', credits: 'off'}}});
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 61);
    expect(m.currentTime).toBe(120);
    expect(t.c.getState().note).toBe('Skipped intro');
    await advance(2000);
    expect(t.c.getState().note).toBeNull();
    await playTo(m, 1310);
    expect(t.c.getState().upNext).toBeNull(); // credits off
  });

  test('Skip credits on the last episode ends it', async () => {
    const t = setup({answer: (id, req) => answer(id, req, {next: null})});
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 1310);
    expect(t.c.getState().segment?.type).toBe('credits');
    t.c.skipSegment();
    expect(t.states()).toContain('ended');
    expect(t.c.getState().finished).toBe(true);
  });
});

describe('subtitles', () => {
  test('as Settings say, drawn from the WebVTT; Off carries on to the next episode', async () => {
    const t = setup({defaults: {subtitles: {mode: 'always', codes: ['en', 'eng']}}});
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    expect(t.c.getState().subtitle?.id).toBe('s3');
    expect(t.api.text).toHaveBeenCalledWith(EN.url);
    await playTo(m, 5.5);
    expect(t.c.getState().cues.map(c => c.lines[0][0].text)).toEqual(['Hello there']);
    await playTo(m, 7.5);
    expect(t.c.getState().cues).toEqual([]);

    const choices = t.c.subtitleChoices();
    expect(choices.map(c => [c.key, c.checked ?? false])).toEqual([
      ['off', false],
      ['s3', true],
      ['s4', false],
      ['s5', false],
    ]);
    expect(choices.find(c => c.key === 's5')?.detail).toBe('burned in');
    choices.find(c => c.key === 'off')!.pick();
    expect(t.c.getState()).toMatchObject({subtitle: null, cues: []});
    t.c.playNext();
    await flush();
    expect(t.c.getState().item?.id).toBe(11);
    expect(t.c.getState().subtitle).toBeNull();
  });

  test('a picture track is burned in by the server; a text one after it drops that', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    t.c
      .subtitleChoices()
      .find(c => c.key === 's5')!
      .pick();
    await flush();
    expect(t.lastRequest().burnSubtitle).toBe(5);
    expect(t.c.subtitleChoices().find(c => c.key === 's5')?.checked).toBe(true);
    t.c
      .subtitleChoices()
      .find(c => c.key === 's4')!
      .pick();
    await flush();
    expect(t.lastRequest().burnSubtitle).toBeNull();
    expect(t.c.getState().subtitle?.id).toBe('s4');
  });

  test("subtitles that won't load: a note, and none drawn", async () => {
    const t = setup({defaults: {subtitles: {mode: 'always', codes: ['en', 'eng']}}});
    t.api.text.mockRejectedValueOnce(new Error('404'));
    await t.c.start();
    await flush();
    expect(t.c.getState().note).toMatch(/subtitles/);
    await playTo(t.media(), 6);
    expect(t.c.getState().cues).toEqual([]);
  });
});

describe('delays, and what was chosen for a film', () => {
  const playing = async (o: Setup = {}) => {
    const t = setup(o);
    await t.c.start();
    await flush();
    t.media().started();
    return t;
  };

  test('a sound delay: the film starts again here once the pressing stops, and both are kept', async () => {
    const t = await playing();
    await playTo(t.media(), 200);
    t.c.setSoundDelay(50);
    await advance(DELAY_SETTLE_MS - 100);
    t.c.setSoundDelay(100);
    expect(t.c.getState().soundDelayMs).toBe(100);
    await advance(DELAY_SETTLE_MS - 100);
    expect(t.api.playback).toHaveBeenCalledTimes(1); // still pressing
    await advance(200);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest()).toMatchObject({audioIndex: 1, audioOffsetMs: 100, subtitleOffsetMs: 0});
    expect(t.choices[10]).toEqual({audio: 1, audioDelay: {1: 100}});
    t.media().started();
    expect(t.media().currentTime).toBeCloseTo(200 + STREAM_LEAD_S);
    expect(t.c.getState().soundDelayMs).toBe(100);
  });

  test('the volume settings: kept for this device, and the server asked once the pressing stops', async () => {
    const t = await playing();
    expect(t.lastRequest().volume).toBeNull();
    expect(t.c.volumeOffered()).toBe(true);
    await playTo(t.media(), 200);
    t.c.setVolume({boostDb: 5, normalise: false});
    await advance(DELAY_SETTLE_MS - 100);
    t.c.setVolume({boostDb: 99, normalise: true});
    expect(t.c.getState().volume).toEqual({boostDb: 30, normalise: true});
    expect(t.volume.kept).toEqual({boostDb: 30, normalise: true});
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    await advance(DELAY_SETTLE_MS + 100);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest().volume).toEqual({boostDb: 30, normalise: true});
    t.media().started();
    expect(t.media().currentTime).toBeCloseTo(200 + STREAM_LEAD_S);
    // Off again: the film as it is.
    t.c.setVolume({boostDb: 0, normalise: false});
    await advance(DELAY_SETTLE_MS + 100);
    expect(t.lastRequest().volume).toBeNull();
  });

  test('the volume kept from before goes with the first start; a server that can\'t isn\'t offered it', async () => {
    const t = setup();
    t.volume.kept = {boostDb: 10, normalise: false};
    t.api.playback.mockImplementationOnce(async (...args) => {
      const info = await t.api.playback.getMockImplementation()!(...args);
      return {...info, volumeLimits: undefined};
    });
    await t.c.start();
    await flush();
    expect(t.lastRequest().volume).toEqual({boostDb: 10, normalise: false});
    expect(t.c.volumeOffered()).toBe(false);
  });

  test('put back before it settles: nothing starts again; and it stops at the limit', async () => {
    const t = await playing();
    t.c.setSoundDelay(50);
    t.c.setSoundDelay(0);
    await advance(DELAY_SETTLE_MS * 2);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.choices[10]).toEqual({audio: 1, audioDelay: {}});
    t.c.setSoundDelay(-999_999);
    expect(t.c.getState().soundDelayMs).toBe(-10_000);
  });

  test('a subtitle delay moves the lines at once, with no conversion, and goes back with another track', async () => {
    const t = await playing({defaults: {subtitles: {mode: 'always', codes: ['en', 'eng']}}});
    await playTo(t.media(), 5.5);
    expect(t.c.getState().cues).toHaveLength(1);
    t.c.setSubtitleDelay(1000); // 6 s to 8 s now
    await advance(250);
    expect(t.c.getState().cues).toHaveLength(0);
    await playTo(t.media(), 7.5);
    expect(t.c.getState().cues).toHaveLength(1);
    t.c.setSubtitleDelay(-1000); // 4 s to 6 s
    await playTo(t.media(), 4.5);
    expect(t.c.getState().cues).toHaveLength(1);
    await advance(DELAY_SETTLE_MS * 2);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.choices[10]).toEqual({subDelay: {s3: -1000}});

    t.c.subtitleChoices().find(c => c.key === 's4')!.pick();
    expect(t.c.getState().subtitleDelayMs).toBe(0);
    t.c.subtitleChoices().find(c => c.key === 's3')!.pick();
    expect(t.c.getState().subtitleDelayMs).toBe(-1000);
    t.c.subtitleChoices()[0].pick();
    expect(t.c.getState().subtitleDelayMs).toBeNull();
    t.c.setSubtitleDelay(500); // none on
    expect(t.choices[10]).toEqual({subDelay: {s3: -1000}});
  });

  test('burned-in subtitles are moved by the server', async () => {
    const t = await playing({choices: {10: {subDelay: {s5: 2000}}}});
    t.c.subtitleChoices().find(c => c.key === 's5')!.pick();
    await flush();
    expect(t.lastRequest()).toMatchObject({burnSubtitle: 5, subtitleOffsetMs: 2000});
    expect(t.c.getState().subtitleDelayMs).toBe(2000);
    t.media().started();
    t.c.setSubtitleDelay(2050);
    await advance(DELAY_SETTLE_MS);
    expect(t.lastRequest()).toMatchObject({burnSubtitle: 5, subtitleOffsetMs: 2050});
    expect(t.api.playback).toHaveBeenCalledTimes(3);
  });

  test('the sound track picked and its delay are there the next time; each track has its own', async () => {
    const t = await playing({choices: {10: {audio: 2, audioDelay: {1: 30, 2: -80}}}});
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.lastRequest()).toMatchObject({audioIndex: 2, audioOffsetMs: -80});
    expect(t.c.getState().soundDelayMs).toBe(-80);
    t.c.audioChoices()[0].pick();
    await flush();
    expect(t.lastRequest()).toMatchObject({audioIndex: 1, audioOffsetMs: 30});
    expect(t.choices[10].audio).toBe(1);
  });

  test("a remembered track that has left the file: the server's choice, without the other's delay", async () => {
    const t = setup({
      choices: {10: {audio: 7, audioDelay: {7: 500}}},
      answer: (id, req) => answer(id, {...req, audioIndex: req.audioIndex === 7 ? 1 : req.audioIndex}),
    });
    await t.c.start();
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.lastRequest()).toMatchObject({audioIndex: 1, audioOffsetMs: 0});
    expect(t.c.getState()).toMatchObject({soundDelayMs: 0, info: {mode: 'direct'}});
  });

  test('gone to the background before it settled: the new player has it', async () => {
    const t = await playing();
    await playTo(t.media(), 40);
    t.c.setSoundDelay(50);
    await t.c.background();
    await advance(DELAY_SETTLE_MS * 2);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    await t.c.foreground();
    await flush();
    expect(t.lastRequest().audioOffsetMs).toBe(50);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
  });

  test('the time remaining is kept, for the next episode too', async () => {
    const t = await playing();
    t.c.setTimeRemaining(true);
    expect(t.remaining.on).toBe(true);
    t.c.playNext();
    await flush();
    expect(t.c.getState()).toMatchObject({timeRemaining: true, item: {id: 11}});
  });
});

describe('the episodes beside this one', () => {
  test('on to the next and back to the one before, each from its beginning', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    t.media().started();
    t.c.playPrevious(); // the first: nothing before it
    expect(t.c.getState().item?.id).toBe(10);
    t.c.playNext();
    await flush();
    expect(t.states().slice(-1)).toEqual(['stopped']);
    expect(t.c.getState().item?.id).toBe(11);
    t.media().started();
    await playTo(t.media(), 100);
    t.c.playPrevious();
    await flush();
    expect(t.c.getState()).toMatchObject({item: {id: 10}, position: 0});
  });
});

describe('menus', () => {
  test('another sound track is asked of the server, from where it is', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 333;
    const audio = t.c.audioChoices();
    expect(audio.map(a => [a.key, a.checked])).toEqual([
      ['1', true],
      ['2', false],
    ]);
    audio[1].pick();
    await flush();
    expect(t.lastRequest().audioIndex).toBe(2);
    m.emit('loadedmetadata');
    expect(m.currentTime).toBeCloseTo(333 + STREAM_LEAD_S);
  });

  test('a quality is kept for the place and asked for', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    const q = t.c.qualityChoices();
    expect(q.map(x => x.key)).toEqual(['original', '4m-720']);
    q[1].pick();
    await flush();
    expect(await t.deps.prefs.quality(true)).toBe('4m-720');
    expect(t.lastRequest().quality).toBe('4m-720');
    expect(t.c.getState().qualityLabel).toBe('720p · 4 Mbps');
  });

  test('chapters: on to the next with its name, back to the start of this one', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 400;
    t.c.skipChapter(true);
    expect(m.currentTime).toBe(900);
    expect(t.c.getState().note).toBe('Chapter 3 of 3 · End');
    await playTo(m, 950);
    t.c.skipChapter(false);
    expect(m.currentTime).toBe(900);
    t.c.skipChapter(true);
    expect(t.c.getState().note).toBe('This is the last chapter');
  });

  test('winding stays inside the film', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 5;
    t.c.seekBy(-10);
    expect(m.currentTime).toBe(0);
    await playTo(m, 1395);
    t.c.seekBy(10);
    expect(m.currentTime).toBe(1399);
  });
});

// The Fire TV Stick 4K Select, 13 December: paused 7 minutes and no screensaver. Vega counts an app with a player as
// watching, paused or not; the screensaver came the moment the player went.
describe('resting, so the screensaver can come', () => {
  async function pausedAt(t: ReturnType<typeof setup>, at: number) {
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, at);
    t.c.togglePlay();
    await flush();
    return m;
  }

  test('paused a minute with nothing pressed: the player is let go, and Play carries on from the same second', async () => {
    const t = setup();
    const first = await pausedAt(t, 79);
    await advance(REST_AFTER_MS - 1000);
    expect(t.deps.releaseMedia).not.toHaveBeenCalled();
    await advance(1000);
    expect(t.deps.releaseMedia).toHaveBeenCalledWith(first);
    expect(t.c.getState()).toMatchObject({resting: true, playing: false, loading: false, position: 79});
    // Nothing more is reported while it rests, and it isn't "playing".
    const reports = t.states().length;
    await advance(REPORT_EVERY_MS * 3);
    expect(t.states().length).toBe(reports);
    expect(t.states().pop()).toBe('paused');
    t.c.togglePlay();
    await flush();
    const second = t.media();
    expect(second).not.toBe(first);
    expect(t.api.playback).toHaveBeenCalledTimes(2);
    expect(t.c.getState().resting).toBe(false);
    second.emit('loadedmetadata');
    expect(second.currentTime).toBe(79);
    expect(second.play).toHaveBeenCalled();
  });

  test('keys pressed while paused (the menus, the seek bar) keep the player', async () => {
    const t = setup();
    await pausedAt(t, 40);
    await advance(50_000);
    t.c.activity();
    await advance(50_000);
    expect(t.deps.releaseMedia).not.toHaveBeenCalled();
    await advance(10_000);
    expect(t.c.getState().resting).toBe(true);
  });

  test('playing, or Up next counting, never rests', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 30);
    await advance(REST_AFTER_MS * 2);
    expect(t.deps.releaseMedia).not.toHaveBeenCalled();
    m.currentTime = 1400;
    m.ended = true;
    m.paused = true;
    m.emit('ended');
    await advance(REST_AFTER_MS * 2);
    expect(t.c.getState().resting).toBe(false);
  });

  test("resting, the place moves without a player; the phone's resume carries on from there", async () => {
    const t = setup();
    await pausedAt(t, 100);
    await advance(REST_AFTER_MS);
    t.c.seekBy(30);
    expect(t.c.getState().position).toBe(130);
    expect(t.states().pop()).toBe('paused');
    expect(t.medias.length).toBe(1); // no player for that
    expect(t.c.remoteCommand({id: 'c1', type: 'resume'} as never)).toBeNull();
    await flush();
    expect(t.medias.length).toBe(2);
    t.media().emit('loadedmetadata');
    expect(t.media().currentTime).toBe(130);
  });

  test('resting, the subtitle on screen is the one of the place wound to', async () => {
    const t = setup({defaults: {subtitles: {mode: 'always', codes: ['en', 'eng']}}});
    await t.c.start();
    await flush();
    t.media().started();
    await playTo(t.media(), 6);
    expect(t.c.getState().cues).toHaveLength(1);
    t.c.togglePlay();
    await advance(REST_AFTER_MS);
    expect(t.c.getState()).toMatchObject({resting: true, position: 6});
    expect(t.c.getState().cues).toHaveLength(1);
    t.c.seekBy(30);
    expect(t.c.getState().cues).toEqual([]);
    t.c.seekTo(5);
    expect(t.c.getState().cues).toHaveLength(1);
  });

  test('paused when the screensaver (or Home) took it to the background: back still paused, no player until Play', async () => {
    const t = setup();
    const first = await pausedAt(t, 79);
    await t.c.background();
    expect(t.deps.releaseMedia).toHaveBeenCalledWith(first);
    await t.c.foreground();
    await flush();
    expect(t.medias.length).toBe(1);
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    expect(t.c.getState()).toMatchObject({resting: true, playing: false, position: 79});
    t.c.togglePlay();
    await flush();
    t.media().emit('loadedmetadata');
    expect(t.media().currentTime).toBe(79);
  });

  test('rested, then the background and back: still resting where it was', async () => {
    const t = setup();
    await pausedAt(t, 60);
    await advance(REST_AFTER_MS);
    await t.c.background();
    await t.c.foreground();
    await flush();
    expect(t.medias.length).toBe(1);
    expect(t.c.getState()).toMatchObject({resting: true, position: 60});
  });

  test('the next episode from the phone while resting gets a player of its own', async () => {
    const t = setup();
    await pausedAt(t, 60);
    await advance(REST_AFTER_MS);
    expect(t.c.remoteCommand({id: 'c2', type: 'next', itemId: E2.id} as never)).toBeNull();
    await flush();
    expect(t.medias.length).toBe(2);
    expect(t.api.playback).toHaveBeenLastCalledWith(E2.id, expect.anything());
    expect(t.c.getState().resting).toBe(false);
  });
});

describe('the background', () => {
  test('back from another app, playing on: said at once, so a phone does not go on showing it paused', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    await playTo(t.media(), 100);
    await t.c.background();
    expect(t.states().pop()).toBe('paused');
    await t.c.foreground();
    await flush();
    t.media().started();
    expect(t.states().pop()).toBe('playing');
    const said = t.states().length;
    t.media().emit('playing'); // only once
    expect(t.states().length).toBe(said);
  });

  test('let go in the background, carried on from there in front', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const first = t.media();
    first.started();
    first.currentTime = 500;
    await t.c.background();
    expect(t.states().slice(-1)).toEqual(['paused']);
    expect(t.deps.releaseMedia).toHaveBeenCalledWith(first);
    expect(t.c.getState().playing).toBe(false);
    await t.c.foreground();
    await flush();
    const second = t.media();
    expect(second).not.toBe(first);
    expect(second.src).toContain('/api/stream/10');
    second.emit('loadedmetadata');
    expect(second.currentTime).toBe(500);
  });

  test('sent to the background while still starting: starts again where it was going to', async () => {
    const t = setup({startAt: 250});
    await t.c.start();
    await t.c.background();
    await flush();
    await t.c.foreground();
    await flush();
    t.media().emit('loadedmetadata');
    expect(t.media().currentTime).toBe(250);
  });

  // The Fire TV Stick 4K Select, 13 December: Home 0.05 s after Resume, while the player was still being made. The
  // start carried on in the background and Vega ended the app (ReclaimMediaResource, onBackground:media-playback).
  test('Home while the player is still being made: nothing starts in the background, and it starts once back', async () => {
    const t = setup({startAt: 302});
    const real = t.deps.createMedia;
    let finish!: () => void;
    let late: MediaElement | null = null;
    t.deps.createMedia = jest.fn(
      () =>
        new Promise<MediaElement>(resolve => {
          finish = async () => resolve((late = await real()));
        }),
    );
    const starting = t.c.start();
    await flush();
    await t.c.background();
    t.deps.createMedia = real;
    finish();
    await starting;
    await flush();
    expect(t.api.playback).not.toHaveBeenCalled();
    expect(t.deps.releaseMedia).toHaveBeenCalledWith(late);
    await t.c.foreground();
    await flush();
    expect(t.api.playback).toHaveBeenCalledTimes(1);
    const m = t.media();
    expect(m).not.toBe(late);
    m.emit('loadedmetadata');
    expect(m.currentTime).toBe(302);
  });

  test('Up next at the end waits in the background; back in front the next episode starts from its beginning', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    m.currentTime = 1400;
    m.ended = true;
    m.paused = true;
    m.emit('ended');
    await advance(3000);
    await t.c.background();
    await advance(20_000);
    expect(t.api.item).not.toHaveBeenCalledWith(11); // nothing starts while the app is away
    await t.c.foreground();
    await flush();
    expect(t.c.getState()).toMatchObject({upNext: E2, countdown: 7});
    await advance(7000);
    expect(t.api.playback).toHaveBeenLastCalledWith(11, expect.anything());
    t.media().emit('loadedmetadata');
    expect(t.media().currentTime).toBe(0);
    expect(t.c.getState().position).toBe(0);
  });

  test('Up next at the credits, then the background: back in front the credits play on, and it counts again', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const m = t.media();
    m.started();
    await playTo(m, 1310);
    expect(t.c.getState().upNextFromCredits).toBe(true);
    await t.c.background();
    await advance(20_000);
    expect(t.api.item).not.toHaveBeenCalledWith(11);
    await t.c.foreground();
    await flush();
    const again = t.media();
    expect(again).not.toBe(m);
    expect(again.src).toContain('/api/stream/10');
    again.emit('loadedmetadata');
    expect(again.currentTime).toBe(1310);
    again.paused = false;
    again.emit('playing');
    await advance(1000);
    expect(t.c.getState().upNext?.id).toBe(11);
    expect(t.c.getState().countdown).toBeLessThan(10);
  });

  test('leaving while it starts again after the background: the stop is reported where it was, not at 0', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const first = t.media();
    first.started();
    first.currentTime = 500;
    await t.c.background();
    // This time the server takes its time to answer.
    t.api.playback.mockImplementationOnce(() => new Promise<PlaybackInfo>(() => {}));
    t.c.foreground().catch(() => {});
    await flush();
    await t.c.close();
    const last = t.api.progress.mock.calls[t.api.progress.mock.calls.length - 1] as unknown[];
    expect(last[3]).toBe('stopped');
    expect(last[1]).toBe(500);
  });

  test('a failed start after the background: Try again carries on from where it was, not the beginning', async () => {
    const t = setup();
    await t.c.start();
    await flush();
    const first = t.media();
    first.started();
    first.currentTime = 500;
    await t.c.background();
    t.api.playback.mockRejectedValueOnce(new ApiError(503, 'Reelhouse is busy'));
    await t.c.foreground();
    await flush();
    expect(t.c.getState().error).toBe('Reelhouse is busy');
    t.c.retry();
    await flush();
    t.media().emit('loadedmetadata');
    expect(t.media().currentTime).toBe(500);
  });

  test('the surface handle goes to each new player', async () => {
    const t = setup();
    t.c.setSurface('surface-1');
    await t.c.start();
    await flush();
    expect(t.media().surface).toBe('surface-1');
    await t.c.background();
    await t.c.foreground();
    await flush();
    expect(t.media().surface).toBe('surface-1');
  });
});

describe('the phone remote', () => {
  const cmd = (type: string, extra: object = {}) => ({id: 'c', type, ...extra});

  async function playing() {
    const t = setup();
    await t.c.start();
    await flush();
    t.media().started();
    await playTo(t.media(), 30);
    return t;
  }

  test('before it has started: nothing to control yet, and nothing offered', () => {
    const t = setup();
    expect(t.c.remoteCommand(cmd('pause'))).toBe('Nothing is playing yet');
    expect(t.c.remoteControls()).toBeNull();
  });

  test("offers the menus' sound tracks and subtitles, the volume and the Skip button", async () => {
    const t = await playing();
    expect(t.c.remoteControls()).toEqual({
      audio: [
        {id: 'a0', label: expect.any(String)},
        {id: 'a1', label: expect.any(String)},
      ],
      audioId: 'a0',
      subtitles: [
        {id: 's1', label: expect.any(String)},
        {id: 's2', label: expect.any(String)},
        {id: 's3', label: expect.stringContaining('(burned in)')},
      ],
      subtitleId: null,
      volume: 100,
      muted: false,
      canPause: true,
      segment: null,
    });
    await playTo(t.media(), 65);
    expect(t.c.remoteControls()?.segment).toEqual({type: 'intro', next: false});
    await playTo(t.media(), 1310);
    expect(t.c.remoteControls()?.segment).toEqual({type: 'credits', next: true});
  });

  test('pause and resume, reported at once', async () => {
    const t = await playing();
    expect(t.c.remoteCommand(cmd('pause'))).toBeNull();
    expect(t.media().paused).toBe(true);
    expect(t.states().pop()).toBe('paused');
    expect(t.c.remoteCommand(cmd('resume'))).toBeNull();
    expect(t.media().paused).toBe(false);
    expect(t.states().pop()).toBe('playing');
  });

  test('to a point, and on or back', async () => {
    const t = await playing();
    t.c.remoteCommand(cmd('seek', {position: 600}));
    expect(t.media().currentTime).toBe(600);
    t.c.remoteCommand(cmd('skip', {seconds: -30}));
    expect(t.media().currentTime).toBe(570);
    expect(t.c.remoteCommand(cmd('seek'))).toBe('No position');
  });

  test('the sound track and subtitles by what was offered; Off is no track', async () => {
    const t = await playing();
    t.c.remoteCommand(cmd('subtitle', {track: 's1'}));
    await flush();
    expect(t.c.getState().subtitle?.id).toBe('s3');
    expect(t.c.remoteControls()?.subtitleId).toBe('s1');
    t.c.remoteCommand(cmd('subtitle', {track: null}));
    expect(t.c.getState().subtitle).toBeNull();
    expect(t.c.remoteCommand(cmd('subtitle', {track: 's9'}))).toBe("Those subtitles aren't here any more");
    t.c.remoteCommand(cmd('audio', {track: 'a1'}));
    await flush();
    expect(t.lastRequest().audioIndex).toBe(2);
    expect(t.c.remoteCommand(cmd('audio', {track: 'a7'}))).toBe("That sound track isn't here any more");
  });

  test('the volume, kept for the next player (after the background, the next episode)', async () => {
    const t = await playing();
    t.c.remoteCommand(cmd('volume', {level: 40}));
    expect(t.media().volume).toBeCloseTo(0.4);
    t.c.remoteCommand(cmd('mute', {muted: true}));
    expect(t.media().volume).toBe(0);
    expect(t.c.remoteControls()).toMatchObject({volume: 40, muted: true});
    t.c.remoteCommand(cmd('mute', {muted: false}));
    t.c.remoteCommand(cmd('next', {itemId: E2.id}));
    await flush();
    expect(t.api.playback.mock.calls.pop()?.[0]).toBe(E2.id);
    expect(t.media().volume).toBeCloseTo(0.4);
  });

  test('the volume is remembered for the next film, and a mute is not', async () => {
    const t = await playing();
    t.c.remoteCommand(cmd('volume', {level: 50}));
    expect(t.level.kept).toBe(50);
    expect(t.c.getState()).toMatchObject({level: 50, muted: false});
    t.c.remoteCommand(cmd('mute', {muted: true}));
    expect(t.c.getState()).toMatchObject({level: 50, muted: true});
    t.c.remoteCommand(cmd('volume', {level: 0}));
    expect(t.level.kept).toBe(50);
    // Another film, later: the volume from before, from its first sound.
    const next = setup({level: t.level.kept});
    await next.c.start();
    await flush();
    expect(next.media().volume).toBeCloseTo(0.5);
    expect(next.c.getState()).toMatchObject({level: 50, muted: false});
    expect(next.c.remoteControls()).toMatchObject({volume: 50, muted: false});
  });

  test("the TV's own Volume: from 5 to 100, remembered, heard at once without starting again; it unmutes", async () => {
    const t = await playing();
    const asked = t.api.playback.mock.calls.length;
    t.c.setLevel(90);
    expect(t.media().volume).toBeCloseTo(0.9);
    t.c.setLevel(-20);
    expect(t.media().volume).toBeCloseTo(0.05);
    expect(t.level.kept).toBe(5);
    t.c.remoteCommand(cmd('mute', {muted: true}));
    t.c.setLevel(130);
    expect(t.media().volume).toBe(1);
    expect(t.level.kept).toBe(100);
    expect(t.c.remoteControls()).toMatchObject({volume: 100, muted: false});
    await flush();
    expect(t.api.playback.mock.calls.length).toBe(asked);
  });

  test("Skip, only while the phone's button is the one showing", async () => {
    const t = await playing();
    expect(t.c.remoteCommand(cmd('skip-segment', {segment: 'intro'}))).toBe("There's nothing to skip right now");
    await playTo(t.media(), 65);
    expect(t.c.remoteCommand(cmd('skip-segment', {segment: 'credits'}))).toBe('That has already ended');
    expect(t.c.remoteCommand(cmd('skip-segment', {segment: 'intro'}))).toBeNull();
    expect(t.media().currentTime).toBe(120);
  });

  test('while it starts from a point: no report at 0, a seek moves the start, a new sound track keeps the point', async () => {
    const t = setup({startAt: 600});
    await t.c.start();
    await flush();
    expect(t.c.getState().loading).toBe(true);
    const reports = t.api.progress.mock.calls.length;
    t.c.remoteCommand(cmd('subtitle', {track: 's1'}));
    expect(t.api.progress.mock.calls.length).toBe(reports);
    t.c.remoteCommand(cmd('seek', {position: 900}));
    t.media().started();
    expect(t.media().currentTime).toBe(900);

    const u = setup({startAt: 600});
    await u.c.start();
    await flush();
    u.c.remoteCommand(cmd('audio', {track: 'a1'}));
    await flush();
    u.media().started();
    expect(u.media().currentTime).toBeCloseTo(600 + STREAM_LEAD_S); // started again from the point, not from 0
  });

  test('a sound track needs its id: none is not the first one', async () => {
    const t = await playing();
    expect(t.c.remoteCommand(cmd('audio', {track: null}))).toBe("That sound track isn't here any more");
    expect(t.c.remoteCommand(cmd('audio', {track: 'a'}))).toBe("That sound track isn't here any more");
    expect(t.api.playback).toHaveBeenCalledTimes(1);
  });

  test("one it doesn't know", async () => {
    const t = await playing();
    expect(t.c.remoteCommand(cmd('rewind-time'))).toBe("This TV doesn't know that one yet");
  });
});
