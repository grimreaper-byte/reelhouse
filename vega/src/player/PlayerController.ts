// Playing a film or episode, as android/.../ui/player/PlayerViewModel.kt does it, on Vega's W3C media player in URL
// mode: the server decides how (the file as it is, or its HLS conversion) from this TV's caps; the position goes to
// the server every 10 s and at each change; the sound track is switched by the server (Vega lists no tracks in URL
// mode); the app draws the subtitles from the server's WebVTT; Skip intro and Up next follow the server's markers; a
// file the TV can't play after all (an error, or no picture in 3 s) is converted instead. Kept apart from React and
// from Vega's player (MediaElement), so it's tested in Jest with a stand-in.

import {errorText} from '../api/http';
import {
  Caps,
  Defaults,
  Item,
  ItemDetails,
  MeResponse,
  PlaybackInfo,
  PlaybackRequest,
  PlayState,
  Quality,
  SubtitleTrack,
} from '../api/types';
import {
  audioLabel,
  chapterLabel,
  chooseQuality,
  chooseSubtitle,
  DEFAULT_MARKER_MODES,
  DEFAULT_QUALITIES,
  errorAtTheEnd,
  MarkerModes,
  nextChapter,
  offeredQualities,
  PictureWatch,
  previousChapter,
  recoveryFor,
  StallWatch,
  Segment,
  segmentAt,
  SubtitleWish,
  subtitleLabel,
  undismiss,
  usableChapters,
  usableMarkers,
} from './logic';
import {Cue, cuesAt, parseVtt} from './vtt';

/** The part of Vega's VideoPlayer the controller uses (an HTMLMediaElement). */
export interface MediaElement {
  src: string;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly error: {code: number; message?: string} | null;
  /** The picture's size once the player knows it (Vega: from its "resize" event). */
  readonly videoWidth?: number;
  play(): void;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  getVideoPlaybackQuality?(): {totalVideoFrames: number};
  setSurfaceHandle?(handle: string): void;
  clearSurfaceHandle?(handle: string): void;
}

export interface PlayerApi {
  me(): Promise<MeResponse>;
  item(id: number): Promise<ItemDetails>;
  playback(id: number, request: PlaybackRequest): Promise<PlaybackInfo>;
  progress(
    itemId: number,
    position: number,
    duration: number | null,
    state: PlayState,
    info: PlaybackInfo,
  ): Promise<void>;
  endSession(sessionId: string): Promise<void>;
  qualities(): Promise<Quality[]>;
  text(path: string): Promise<string>;
  url(path: string): string | null;
}

export interface PlayerDeps {
  api: PlayerApi;
  caps(): Promise<Caps>;
  /** Whether the TV decodes a picture of this codec and size (a 4K file on an HD stick: no). */
  canDecodePicture(
    codec: string | null | undefined,
    width: number | null | undefined,
    height: number | null | undefined,
  ): Promise<boolean>;
  prefs: {quality(atHome: boolean): Promise<string | null>; setQuality(atHome: boolean, id: string): Promise<void>};
  atHome(): boolean;
  /** Looks for a route again; true once there's one (waiting up to timeoutMs). */
  awaitRoute(timeoutMs: number): Promise<boolean>;
  /** A new, initialised player; and letting it go (Amazon: the player is released when the app is in the background). */
  createMedia(): Promise<MediaElement>;
  releaseMedia(media: MediaElement): Promise<void>;
  log?(line: string): void;
}

/** A line in one of the player's menus. */
export interface MenuChoice {
  key: string;
  label: string;
  checked?: boolean;
  detail?: string;
  pick: () => void;
}

export interface PlayerState {
  item: Item | null;
  showTitle: string | null;
  info: PlaybackInfo | null;
  loading: boolean;
  /** Waiting for more of the film while playing. */
  buffering: boolean;
  playing: boolean;
  /** Seconds of the film, to the second (the seek bar). */
  position: number;
  duration: number | null;
  status: string | null;
  error: string | null;
  /** The subtitles showing (a text track drawn by the app); burned-in ones are in the picture. */
  subtitle: SubtitleTrack | null;
  cues: Cue[];
  upNext: Item | null;
  countdown: number;
  /** Up next came at the end credits: "Watch credits" puts it away, and it counts only while playing. */
  upNextFromCredits: boolean;
  /** The intro or end credits playing now that a button shows for. */
  segment: Segment | null;
  /** A few words at the top for a moment (a chapter's name, "Skipped intro"). */
  note: string | null;
  qualityLabel: string | null;
  /** Done: the player leaves (the end with nothing next, Up next cancelled, Skip credits on the last episode). */
  finished: boolean;
}

export const REPORT_EVERY_MS = 10_000;
export const TICK_MS = 250;
export const UP_NEXT_SECONDS = 10;
export const MAX_RETRIES = 3;
export const RECONNECT_WAITS_MS = [2_000, 4_000, 8_000, 12_000];
export const ROUTE_WAIT_MS = 20_000;
export const NOTE_MS = 2_000;
const DEFAULTS_WAIT_MS = 5_000;
/** How long a start from a point waits for the file's length before playing anyway. */
/** No progress this long while playing: a spinner; this long: a reconnect. */
export const STALL_SPINNER_MS = 1500;
export const STALL_MS = 20000;
export const METADATA_WAIT_MS = 4_000;

const ERROR_WORDS: Record<number, string> = {
  1: 'it was stopped',
  2: 'a network error',
  3: "it couldn't be decoded",
  4: "its format isn't supported",
};

const INITIAL: PlayerState = {
  item: null,
  showTitle: null,
  info: null,
  loading: true,
  buffering: false,
  playing: false,
  position: 0,
  duration: null,
  status: null,
  error: null,
  subtitle: null,
  cues: [],
  upNext: null,
  countdown: 0,
  upNextFromCredits: false,
  segment: null,
  note: null,
  qualityLabel: null,
  finished: false,
};

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export class PlayerController {
  private state: PlayerState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private media: MediaElement | null = null;
  private surface: string | null = null;
  private itemId: number;
  private info: PlaybackInfo | null = null;
  private audioIndex: number | null = null;
  private burnSubtitle: number | null = null;
  private forced = false;
  private retries = 0;
  private endedReported = false;
  private remoteDefault = 'original';
  private qualities: Quality[] = DEFAULT_QUALITIES;
  private defaults: Defaults | null = null;
  private defaultsLoaded: Promise<void> | null = null;
  private markers: Segment[] = [];
  private readonly dismissed = new Set<string>();
  private subtitleWish: SubtitleWish | null = null;
  private allCues: Cue[] = [];
  private subtitleGeneration = 0;
  private generation = 0;
  /** Where to go once the new source's length is known (seconds of the film). */
  private pendingSeek: number | null = null;
  /** Waiting for the length to seek before playing (a start from a point). */
  private playOnMetadata = false;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private pictureExpected = false;
  private pictureShown = false;
  private watch = new PictureWatch(3);
  private readonly stall = new StallWatch(STALL_SPINNER_MS / TICK_MS, STALL_MS / TICK_MS);
  /** In the reconnect loop: the stall watch waits for it. */
  private recovering = false;
  private closed = false;
  private suspendedAt: number | null = null;
  /** Where the item being opened starts (seconds). */
  private openedAt = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private reportTimer: ReturnType<typeof setInterval> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly handlers: [string, () => void][];

  constructor(private readonly deps: PlayerDeps, itemId: number, private readonly startAt: number) {
    this.itemId = itemId;
    this.handlers = [
      ['loadedmetadata', () => this.onMetadata()],
      ['playing', () => this.onPlaying()],
      ['pause', () => this.onPause()],
      // The video decoder telling the picture's size: a picture is coming. Vega's frame count stays 0 for some files
      // that show fine (MP4 in URL mode on the emulator), so this counts as much as frames.
      ['resize', () => (this.pictureShown = true)],
      ['waiting', () => this.set({buffering: true})],
      ['seeked', () => this.set({buffering: false})],
      ['canplay', () => this.set({buffering: false})],
      ['ended', () => this.onEnded()],
      ['error', () => this.onError()],
    ];
  }

  // ---------- for React (useSyncExternalStore) ----------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): PlayerState => this.state;

  private set(patch: Partial<PlayerState>): void {
    if (this.closed) return;
    let changed = false;
    for (const k of Object.keys(patch) as (keyof PlayerState)[]) {
      if (this.state[k] !== patch[k]) changed = true;
    }
    if (!changed) return;
    this.state = {...this.state, ...patch};
    this.listeners.forEach(l => l());
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }

  // ---------- starting and stopping ----------

  /** Makes the player and starts the item; once, when the screen opens. */
  async start(): Promise<void> {
    this.defaultsLoaded = this.deps.api
      .me()
      .then(me => {
        this.defaults = me.defaults ?? null;
        this.remoteDefault = me.defaults?.remoteQuality ?? 'original';
      })
      .catch(() => {});
    this.deps.api
      .qualities()
      .then(q => {
        if (q.length > 0) this.qualities = q;
      })
      .catch(() => {});
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.reportTimer = setInterval(() => {
      if (this.media && this.info && !this.media.paused && !this.state.loading) this.report('playing');
    }, REPORT_EVERY_MS);
    if (!(await this.makeMedia())) return;
    await this.open(this.itemId, this.startAt);
  }

  private async makeMedia(): Promise<boolean> {
    try {
      const media = await this.deps.createMedia();
      if (this.closed) {
        await this.deps.releaseMedia(media);
        return false;
      }
      for (const [type, h] of this.handlers) media.addEventListener(type, h);
      if (this.surface) media.setSurfaceHandle?.(this.surface);
      this.media = media;
      return true;
    } catch (e) {
      this.set({loading: false, error: `The player couldn't start: ${errorText(e)}`});
      return false;
    }
  }

  private async dropMedia(): Promise<void> {
    const media = this.media;
    if (!media) return;
    this.media = null;
    for (const [type, h] of this.handlers) media.removeEventListener(type, h);
    try {
      media.pause();
    } catch {
      // already stopped
    }
    if (this.surface) media.clearSurfaceHandle?.(this.surface);
    await this.deps.releaseMedia(media).catch(() => {});
  }

  /** The surface the picture is drawn on (KeplerVideoSurfaceView), when it's made and when it goes. */
  setSurface(handle: string | null): void {
    if (handle) {
      this.surface = handle;
      this.media?.setSurfaceHandle?.(handle);
    } else if (this.surface) {
      this.media?.clearSurfaceHandle?.(this.surface);
      this.surface = null;
    }
  }

  /** Leaving the player: the stop is reported, the conversion ended and the player let go. */
  async close(): Promise<void> {
    if (this.closed) return;
    if (this.info && !this.endedReported) this.report('stopped');
    const sid = this.info?.sessionId;
    if (sid) this.deps.api.endSession(sid).catch(() => {});
    this.stopTimers();
    this.closed = true;
    await this.dropMedia();
  }

  private stopTimers(): void {
    for (const t of [this.tickTimer, this.reportTimer, this.countdownTimer]) if (t) clearInterval(t);
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.clearStartTimer();
    this.tickTimer = this.reportTimer = this.countdownTimer = this.noteTimer = null;
  }

  /** The app went into the background: paused there, and the player released, as Amazon asks. */
  async background(): Promise<void> {
    if (this.closed || this.suspendedAt != null || !this.media) return;
    // Where it was; still starting, where it was going to start.
    this.suspendedAt = this.pendingSeek ?? (this.info ? this.filmPosition() : this.openedAt);
    const started = this.info != null && !this.state.loading;
    this.generation++; // a start in progress is dropped
    if (started && !this.endedReported) this.report('paused');
    await this.dropMedia();
    this.set({playing: false, buffering: false});
  }

  /** Back in the foreground: a new player, carrying on from where it was. */
  async foreground(): Promise<void> {
    const at = this.suspendedAt;
    if (this.closed || at == null) return;
    this.suspendedAt = null;
    if (!(await this.makeMedia())) return;
    if (this.state.upNext != null || this.state.finished) return;
    if (this.state.item) await this.play(at);
    else await this.open(this.itemId, at);
  }

  /** Opens an item (the first, or the next or previous episode) from a position (seconds). */
  async open(id: number, at: number): Promise<void> {
    // On to another item before this one finished: it stopped here, and its conversion can end now.
    if (this.info && !this.endedReported) this.report('stopped');
    const sid = this.info?.sessionId;
    if (sid && id !== this.itemId) this.deps.api.endSession(sid).catch(() => {});
    const sameItem = id === this.itemId && this.info != null;
    this.itemId = id;
    this.openedAt = at;
    this.info = null;
    this.audioIndex = null;
    this.burnSubtitle = null;
    this.forced = false;
    this.retries = 0;
    this.endedReported = false;
    this.markers = [];
    this.dismissed.clear();
    this.allCues = [];
    this.stopCountdown();
    const gen = ++this.generation;
    this.set({...INITIAL, item: sameItem ? this.state.item : null, showTitle: sameItem ? this.state.showTitle : null});
    let details: ItemDetails;
    try {
      details = await this.deps.api.item(id);
    } catch (e) {
      if (gen === this.generation) this.set({loading: false, error: errorText(e)});
      return;
    }
    if (gen !== this.generation) return;
    this.set({item: details.item, showTitle: details.show?.title ?? null, duration: details.item.duration ?? null});
    await this.play(at);
  }

  /**
   * Asks the server how to play the item from a position (again, after a change) and starts it. False if that failed;
   * the error is shown unless [quiet] (the caller tries again).
   */
  private async play(at: number, quiet = false): Promise<boolean> {
    const media = this.media;
    if (!media) return false;
    const gen = ++this.generation;
    this.set({loading: true, error: null});
    const fail = (text: string) => {
      if (!quiet && gen === this.generation) this.set({loading: false, status: null, error: text});
      return false;
    };
    if (!this.deps.api.url('/') && !(await this.deps.awaitRoute(ROUTE_WAIT_MS)))
      return fail("Reelhouse can't be reached");
    await Promise.race([this.defaultsLoaded, sleep(DEFAULTS_WAIT_MS)]);
    let res: PlaybackInfo;
    try {
      const caps = await this.deps.caps();
      const atHome = this.deps.atHome();
      const quality = chooseQuality(atHome, await this.deps.prefs.quality(atHome), this.remoteDefault);
      const ask = (force: boolean, previous: string | null | undefined) =>
        this.deps.api.playback(this.itemId, {
          caps,
          quality,
          audioIndex: this.audioIndex,
          burnSubtitle: this.burnSubtitle,
          forceTranscode: force,
          previousSession: previous ?? null,
        });
      res = await ask(this.forced, this.info?.sessionId);
      if (gen !== this.generation) return false;
      if (
        res.mode !== 'hls' &&
        !this.forced &&
        res.video &&
        !(await this.deps.canDecodePicture(res.video.codec, res.video.width, res.video.height))
      ) {
        // The codec is fine but the picture is too big for this TV (e.g. 4K): converted instead.
        this.log(`picture ${res.video.width}x${res.video.height} too big here: converting`);
        this.forced = true;
        res = await ask(true, res.sessionId);
      }
    } catch (e) {
      return fail(errorText(e));
    }
    if (gen !== this.generation || this.media !== media) return false;
    const url = this.deps.api.url(res.url);
    if (!url) return fail("Reelhouse can't be reached");
    const sameItem = this.info != null;
    this.info = res;
    this.markers = usableMarkers(res.markers, res.duration);
    this.log(
      `playing item ${this.itemId} ${res.mode} at ${res.quality}${
        res.reasons?.length ? ` (${res.reasons.join(', ')})` : ''
      } from ${Math.round(at)} s`,
    );
    this.pendingSeek = at > 0 ? at : null;
    this.pictureExpected = res.mode !== 'hls' && res.video != null;
    this.pictureShown = false;
    this.watch = new PictureWatch(3);
    try {
      media.pause();
    } catch {
      // nothing playing yet
    }
    // From a point: seeked there once the file's length is known, then played, so its first moment isn't heard (and
    // isn't taken for playing). Should the length never come, it plays anyway after a while.
    this.playOnMetadata = this.pendingSeek != null;
    media.src = url;
    if (this.playOnMetadata) this.armStartTimer(media);
    else media.play();
    this.set({
      info: res,
      status: null,
      error: null,
      finished: false,
      duration: res.duration ?? this.state.duration,
      position: Math.floor(at),
      qualityLabel: this.qualities.find(q => q.id === res.quality)?.label ?? null,
    });
    this.pickSubtitles(res, sameItem);
    return true;
  }

  /** The same item again from where it is (another quality, sound track or burned-in subtitles). */
  private restart(at: number = this.filmPosition()): void {
    this.play(at).catch(() => {});
  }

  retry(): void {
    this.retries = 0;
    if (this.info) this.restart();
    else this.open(this.itemId, this.startAt).catch(() => {});
  }

  // ---------- the player's events ----------

  private onMetadata(): void {
    const at = this.pendingSeek;
    this.pendingSeek = null;
    if (at != null) this.seekFilm(at);
    if (this.playOnMetadata) {
      this.playOnMetadata = false;
      this.clearStartTimer();
      this.media?.play();
    }
  }

  private armStartTimer(media: MediaElement): void {
    this.clearStartTimer();
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      if (this.media !== media || !this.playOnMetadata) return;
      this.log(`no metadata in ${METADATA_WAIT_MS / 1000} s: playing`);
      this.playOnMetadata = false;
      media.play();
    }, METADATA_WAIT_MS);
  }

  private clearStartTimer(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
  }

  private onPlaying(): void {
    this.retries = 0;
    this.set({loading: false, buffering: false, playing: true, status: null});
  }

  private onPause(): void {
    this.set({playing: false, buffering: false});
    if (this.info && !this.endedReported && !this.media?.ended && !this.state.loading) this.report('paused');
  }

  private onError(): void {
    const media = this.media;
    if (!media || !this.info) return;
    const code = media.error?.code ?? 0;
    const at = this.filmPosition();
    if (errorAtTheEnd(code, at, this.duration())) {
      this.log(`playback error ${code} at ${Math.round(at)} s: taken as the end`);
      this.set({loading: false, error: null, status: null});
      this.onEnded();
      return;
    }
    const recovery = recoveryFor(code, this.info.mode === 'hls', this.forced);
    this.log(`playback error ${code} ${media.error?.message ?? ''} -> ${recovery}`);
    if (recovery === 'fail' || this.retries >= MAX_RETRIES) {
      this.set({loading: false, status: null, error: `This can't be played: ${ERROR_WORDS[code] ?? `error ${code}`}.`});
      return;
    }
    this.retries++;
    switch (recovery) {
      case 'convert':
        this.convertInstead(at, false);
        break;
      case 'reconnect':
        this.reconnect(at).catch(() => {});
        break;
      case 'restart':
        this.restart(at);
        break;
    }
  }

  /** A new route, or Reelhouse coming back (after a restart): tried for a while before giving up. */
  private async reconnect(at: number): Promise<void> {
    this.set({status: 'Reconnecting…'});
    this.recovering = true;
    try {
      for (let n = 0; n < RECONNECT_WAITS_MS.length; n++) {
        await this.deps.awaitRoute(RECONNECT_WAITS_MS[n]);
        await sleep(RECONNECT_WAITS_MS[n]);
        if (this.closed) return;
        if (await this.play(at, n < RECONNECT_WAITS_MS.length - 1)) return;
      }
    } finally {
      this.recovering = false;
    }
  }

  /** No progress for a while and no word from the player: taken as a lost connection. */
  private onStalled(): void {
    const at = this.filmPosition();
    this.log(`no progress for ${STALL_MS / 1000} s at ${Math.round(at)} s -> reconnect`);
    if (this.retries >= MAX_RETRIES) {
      this.set({
        loading: false,
        buffering: false,
        status: null,
        error: "This can't be played: Reelhouse stopped sending it.",
      });
      return;
    }
    this.retries++;
    this.reconnect(at).catch(() => {});
  }

  /** The TV can't play the file as it is ([noPicture]: sound but no picture): the server converts it instead. */
  private convertInstead(at: number, noPicture: boolean): void {
    this.forced = true;
    this.pictureExpected = false;
    this.set({
      status: `This TV can't ${noPicture ? "show this file's picture" : 'play the file as it is'}; converting…`,
    });
    this.restart(at);
  }

  // ---------- every quarter second ----------

  private tick(): void {
    const media = this.media;
    if (!media || !this.info || this.closed) return;
    const t = this.filmPosition();
    const cues = cuesAt(this.allCues, t);
    const same = cues.length === this.state.cues.length && cues.every((c, i) => c === this.state.cues[i]);
    this.set({position: Math.floor(t), playing: !media.paused, ...(same ? {} : {cues})});
    const shouldPlay =
      !media.paused && !media.ended && !this.state.loading && this.state.error == null && !this.recovering;
    const stall = this.stall.look(shouldPlay, media.currentTime);
    if (stall === 'waiting' && !this.state.buffering) this.set({buffering: true});
    else if (stall === 'moving' && this.state.buffering) this.set({buffering: false});
    else if (stall === 'stalled') this.onStalled();
    this.watchPicture(media);
    this.checkSegment(t);
  }

  /** A file played as it is: its first seconds watched for frames, and converted if none come. */
  private watchPicture(media: MediaElement): void {
    if (!this.pictureExpected || this.pictureShown) return;
    let frames: number;
    try {
      const q = media.getVideoPlaybackQuality?.();
      if (!q) {
        this.pictureShown = true; // nothing to tell by
        return;
      }
      frames = q.totalVideoFrames;
    } catch {
      this.pictureShown = true;
      return;
    }
    if (frames > 0) {
      this.pictureShown = true;
      return;
    }
    if (this.watch.noPicture(!media.paused && !this.state.loading, media.currentTime)) {
      this.log(
        `no picture after 3 s of playing item ${this.itemId} as it is (frames ${frames}, width ${
          media.videoWidth ?? '?'
        }, at ${media.currentTime.toFixed(1)} s) -> convert`,
      );
      this.convertInstead(this.filmPosition(), true);
    }
  }

  // ---------- where it is ----------

  /** Seconds to add to the player's time for the film's (a converted stream with a copied picture). */
  private timeShift(): number {
    return this.info?.mode === 'hls' ? this.info.timelineStart ?? 0 : 0;
  }

  private filmPosition(): number {
    const t = this.media?.currentTime ?? 0;
    return Math.max(0, (Number.isFinite(t) ? t : 0) + this.timeShift());
  }

  private seekFilm(t: number): void {
    if (this.media) this.media.currentTime = Math.max(0, t - this.timeShift());
  }

  private duration(): number | null {
    const d = this.info?.duration ?? this.media?.duration;
    return d != null && Number.isFinite(d) && d > 0 ? d : null;
  }

  // ---------- controls ----------

  togglePlay(): void {
    const m = this.media;
    if (!m || !this.info) return;
    if (m.paused) m.play();
    else m.pause();
  }

  /** Paused if it's playing (the TV's screen unplugged). */
  pause(): void {
    if (this.media && !this.media.paused) this.media.pause();
  }

  /** Winds on or back (seconds), staying inside the film. */
  seekBy(seconds: number): void {
    if (!this.media || !this.info) return;
    const d = this.duration();
    const to = Math.max(0, this.filmPosition() + seconds);
    this.seekTo(d != null ? Math.min(to, d - 1) : to);
  }

  /** To a point of the film (seconds). */
  seekTo(t: number): void {
    this.seekFilm(t);
    this.set({position: Math.floor(t)});
    if (this.info) this.report(this.media?.paused ? 'paused' : 'playing');
  }

  get chapters() {
    return usableChapters(this.info?.chapters);
  }

  /** To the next chapter, or back to the start of this one (the one before, just after a start). */
  skipChapter(forward: boolean): void {
    const list = this.chapters;
    if (list.length === 0) return;
    const at = this.filmPosition();
    const target = forward ? nextChapter(list, at) : previousChapter(list, at);
    if (target) this.seekTo(target.start);
    this.note(target ? chapterLabel(list, target.index) : 'This is the last chapter');
  }

  private note(text: string): void {
    this.set({note: text});
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.set({note: null}), NOTE_MS);
  }

  // ---------- the end, and what's next ----------

  private onEnded(): void {
    if (!this.endedReported) {
      this.endedReported = true;
      this.report('ended');
    }
    const next = this.info?.next;
    if (!next) {
      this.set({finished: true, playing: false});
      return;
    }
    // Up next from the end credits carries on counting, now as at any end (its other button now leaves).
    if (this.countdownTimer) this.set({upNextFromCredits: false});
    else this.startUpNext(next, false);
  }

  /** The next episode with a countdown; from the end credits it counts only while playing. */
  private startUpNext(next: Item, fromCredits: boolean): void {
    if (this.countdownTimer) return;
    let left = UP_NEXT_SECONDS;
    this.set({upNext: next, countdown: left, upNextFromCredits: fromCredits});
    this.countdownTimer = setInterval(() => {
      const m = this.media;
      if (this.state.upNextFromCredits && m && m.paused && !m.ended) return;
      left--;
      if (left <= 0) this.playNext();
      else this.set({countdown: left});
    }, 1000);
  }

  private stopCountdown(): void {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = null;
  }

  private stopUpNext(): void {
    this.stopCountdown();
    this.set({upNext: null, upNextFromCredits: false});
  }

  playNext(): void {
    const next = this.state.upNext ?? this.info?.next;
    if (!next) return;
    this.stopUpNext();
    // Episodes that follow on start from the beginning.
    this.open(next.id, 0).catch(() => {});
  }

  /** Up next at the very end put away: the player leaves. */
  cancelUpNext(): void {
    this.stopCountdown();
    this.set({upNext: null, finished: true});
  }

  /** Up next from the credits put away: the credits play, and the episode ends as usual. */
  watchCredits(): void {
    this.dismissed.add('credits');
    this.stopUpNext();
    this.showSegment(null);
  }

  // ---------- Skip intro, and Up next at the end credits ----------

  private markerModes(): MarkerModes {
    return {
      intro: this.defaults?.markers?.intro ?? DEFAULT_MARKER_MODES.intro,
      credits: this.defaults?.markers?.credits ?? DEFAULT_MARKER_MODES.credits,
    };
  }

  private checkSegment(t: number): void {
    if (this.markers.length === 0 || this.state.loading) {
      if (this.markers.length === 0 && this.state.segment) this.showSegment(null);
      return;
    }
    undismiss(this.markers, t, this.dismissed);
    const modes = this.markerModes();
    const seg = segmentAt(this.markers, t, modes, this.dismissed);
    if (seg?.type === 'intro' && modes.intro === 'auto') {
      this.dismissed.add('intro'); // skipped once; going back before it brings it back
      this.seekFilm(seg.end);
      this.note('Skipped intro');
      this.showSegment(null);
      return;
    }
    // Up next from the credits stays to the end of the file, unless the viewer goes back before the credits.
    const current = this.state.segment;
    if (!seg && this.state.upNextFromCredits && current?.type === 'credits' && t >= current.start - 0.5) return;
    this.showSegment(seg);
  }

  private showSegment(seg: Segment | null): void {
    const current = this.state.segment;
    if (seg === current || (seg && current && seg.type === current.type && seg.start === current.start)) return;
    if (this.state.upNextFromCredits && seg?.type !== 'credits') this.stopUpNext();
    this.set({segment: seg});
    const next = this.info?.next;
    if (seg?.type === 'credits' && next) this.startUpNext(next, true);
  }

  /** The Skip button (OK while it shows): past the intro; at the credits, the next episode or the end. */
  skipSegment(): boolean {
    const seg = this.state.segment;
    if (!seg) return false;
    if (seg.type === 'intro') {
      this.seekFilm(seg.end);
      this.showSegment(null);
      this.report(this.media?.paused ? 'paused' : 'playing');
    } else if (this.info?.next) {
      this.playNext();
    } else {
      this.media?.pause();
      if (!this.endedReported) {
        this.endedReported = true;
        this.report('ended');
      }
      this.set({segment: null, finished: true});
    }
    return true;
  }

  /** Back while the Skip button shows: put away for this intro or these credits. */
  dismissSegment(): void {
    const seg = this.state.segment;
    if (!seg) return;
    if (seg.type === 'credits' && this.state.upNextFromCredits) {
      this.watchCredits();
      return;
    }
    this.dismissed.add(seg.type);
    this.showSegment(null);
  }

  // ---------- subtitles ----------

  /**
   * The subtitles to show for a new answer: the same track again for the same item (another quality or sound track),
   * else as picked before (carried on to the next episode) or as Settings → Languages says.
   */
  private pickSubtitles(info: PlaybackInfo, sameItem: boolean): void {
    if (info.burnSubtitle != null) {
      this.showSubtitle(null);
      return;
    }
    const tracks = info.subtitleTracks ?? [];
    const current = this.state.subtitle;
    const kept = sameItem && current ? tracks.find(t => t.id === current.id && t.url) : undefined;
    const audio = (info.audioTracks ?? []).find(a => a.index === info.audioIndex)?.language;
    this.showSubtitle(kept ?? chooseSubtitle(tracks, audio, this.subtitleWish, this.defaults?.subtitles));
  }

  private showSubtitle(track: SubtitleTrack | null): void {
    const gen = ++this.subtitleGeneration;
    this.allCues = [];
    this.set({subtitle: track, cues: []});
    if (!track?.url) return;
    this.deps.api
      .text(track.url)
      .then(text => {
        if (gen !== this.subtitleGeneration) return;
        this.allCues = parseVtt(text);
        this.log(`subtitles ${track.id}: ${this.allCues.length} cues`);
      })
      .catch(e => {
        if (gen !== this.subtitleGeneration) return;
        this.log(`subtitles ${track.id} failed: ${errorText(e)}`);
        this.note("The subtitles couldn't be loaded");
      });
  }

  // ---------- menus ----------

  subtitleChoices(): MenuChoice[] {
    const info = this.info;
    if (!info) return [];
    const burned = info.burnSubtitle ?? null;
    const showing = this.state.subtitle;
    const tracks = info.subtitleTracks ?? [];
    const list: MenuChoice[] = [
      {
        key: 'off',
        label: 'Off',
        checked: burned == null && !showing,
        pick: () => {
          this.subtitleWish = {off: true};
          if (burned != null) {
            this.burnSubtitle = null;
            this.restart();
          } else {
            this.showSubtitle(null);
          }
        },
      },
    ];
    for (const t of tracks) {
      if (t.kind === 'text' && t.url) {
        list.push({
          key: t.id,
          label: subtitleLabel(t),
          checked: burned == null && showing?.id === t.id,
          pick: () => {
            this.subtitleWish = {off: false, language: t.language ?? null};
            if (burned != null) {
              this.burnSubtitle = null;
              this.set({subtitle: t});
              this.restart();
            } else {
              this.showSubtitle(t);
            }
          },
        });
      } else if (t.kind === 'image' && t.streamIndex != null) {
        // Picture subtitles (e.g. PGS) can only be drawn into a converted picture.
        const index = t.streamIndex;
        list.push({
          key: t.id,
          label: subtitleLabel(t),
          detail: 'burned in',
          checked: burned === index,
          pick: () => {
            if (burned === index) return;
            this.subtitleWish = {off: false, language: t.language ?? null};
            this.burnSubtitle = index;
            this.restart();
          },
        });
      }
    }
    return list;
  }

  audioChoices(): MenuChoice[] {
    const info = this.info;
    if (!info) return [];
    return (info.audioTracks ?? []).map(a => ({
      key: String(a.index),
      label: audioLabel(a),
      checked: a.index === info.audioIndex,
      pick: () => {
        if (a.index === info.audioIndex) return;
        this.audioIndex = a.index;
        this.restart();
      },
    }));
  }

  qualityChoices(): MenuChoice[] {
    const current = this.info?.quality;
    return offeredQualities(this.qualities, this.info?.qualities).map(q => ({
      key: q.id,
      label: q.label,
      checked: q.id === current,
      pick: () => {
        if (q.id === current) return;
        this.deps.prefs.setQuality(this.deps.atHome(), q.id).catch(() => {});
        this.restart();
      },
    }));
  }

  // ---------- reporting ----------

  private report(state: PlayState): void {
    const info = this.info;
    if (!info) return;
    this.deps.api.progress(this.itemId, this.filmPosition(), this.duration(), state, info).catch(() => {});
  }
}
