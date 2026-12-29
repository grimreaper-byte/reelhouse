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
  ProgressAnswer,
  Quality,
  SubtitleTrack,
} from '../api/types';
import {ItemChoices, withDelay} from '../store/playerPrefs';
import {
  audioLabel,
  chapterLabel,
  chooseQuality,
  chooseSubtitle,
  DEFAULT_MARKER_MODES,
  DEFAULT_QUALITIES,
  errorAtTheEnd,
  JumpWatch,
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
import {clampBoost, sameVolume, VOLUME_OFF, volumeRequest, VolumeSettings} from './volume';
import {RemoteCommand, RemoteControls, RemoteVolume} from '../remote/remote';

/** The part of Vega's VideoPlayer the controller uses (an HTMLMediaElement). */
export interface MediaElement {
  src: string;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly error: {code: number; message?: string} | null;
  /** 0–1 (the phone remote's volume). */
  volume?: number;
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
  ): Promise<ProgressAnswer | null | void>;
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
  prefs: {
    quality(atHome: boolean): Promise<string | null>;
    setQuality(atHome: boolean, id: string): Promise<void>;
    timeRemaining(): Promise<boolean>;
    setTimeRemaining(on: boolean): Promise<void>;
    volume(): Promise<VolumeSettings>;
    setVolume(v: VolumeSettings): Promise<void>;
    level(): Promise<number>;
    setLevel(level: number): Promise<void>;
    itemChoices(id: number): Promise<ItemChoices>;
    setItemChoices(id: number, choices: ItemChoices): Promise<void>;
  };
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
  /** What it does, under the label. */
  note?: string;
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
  /** How much later this film's sound comes (ms, negative: earlier), for the sound track playing. */
  soundDelayMs: number;
  /** The same for its subtitles, or null while there are none on. */
  subtitleDelayMs: number | null;
  /** The time counts down what's left. */
  timeRemaining: boolean;
  /** Volume normalisation and amplification, for everything on this device. */
  volume: VolumeSettings;
  /** The player's own volume (0–100), and muted by a phone. */
  level: number;
  muted: boolean;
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
  /**
   * Paused long enough that the player was let go (REST_AFTER_MS), or the app came back from the background paused:
   * no picture, the film's art instead; Play makes a player again and carries on from the same second.
   */
  resting: boolean;
}

export const REPORT_EVERY_MS = 10_000;
export const TICK_MS = 250;
/**
 * A file played as it is that hasn't started by then is converted. Vega's player can hang at the start with no error
 * at all: on the Fire TV Stick 4K Select (13 December 2026) Dolby sound goes out as it is (passthrough), and with a TV
 * that takes only plain sound the player's parts don't join up, so it waits for ever.
 */
export const DIRECT_START_MS = 15_000;
/**
 * Paused this long with no key pressed, the player is let go. Vega counts an app with a player, paused or not, as
 * watching, and keeps the screensaver away (the Fire TV Stick 4K Select, 13 December 2026: paused 7 minutes, the
 * stick's "still watching" list held Reelhouse, and the screensaver came the moment the player went). Amazon's test
 * pauses a film, waits for the screensaver, and expects Back to find it still paused.
 */
export const REST_AFTER_MS = 60_000;
export const UP_NEXT_SECONDS = 10;
export const MAX_RETRIES = 3;
export const RECONNECT_WAITS_MS = [2_000, 4_000, 8_000, 12_000];
export const ROUTE_WAIT_MS = 20_000;
export const NOTE_MS = 2_000;
/** The server converts again this long after the last press of a delay's buttons, as for the web player. */
export const DELAY_SETTLE_MS = 900;
/** How far the delays go until the server says. */
const SOUND_LIMIT_MS = 10_000;
const SUBTITLE_LIMIT_MS = 600_000;
const DEFAULTS_WAIT_MS = 5_000;
/** How long a start from a point waits for the file's length before playing anyway. */
/** No progress this long while playing: a spinner; this long: a reconnect. */
export const STALL_SPINNER_MS = 1500;
export const STALL_MS = 20000;
export const METADATA_WAIT_MS = 4_000;
/** A jump in a file played as it is that hasn't got this near after this many ticks of playing: it never will. */
const SEEK_CHECK_TICKS = 12; // 3 s
const SEEK_SLACK_S = 5;
/**
 * Files Vega's player can't jump around in when it plays them as they are: every jump fails (`Seek failed. Internal
 * error 0`, code 50004) and the app hears nothing of it. All five MKVs tried on the Fire TV Stick 4K Select on
 * 15 December 2026 did this, mkvmerge's and ffmpeg's, with the index first or last; MP4 and MPEG-TS files jump
 * fine, and so do the server's streams. (WebM is the same kind of file, read by the same part of the player.)
 */
const NO_JUMPS = ['mkv', 'webm'];
/**
 * Vega counts a stream's time from the clock in its MPEG-TS segments, which ffmpeg starts 0.7 s before the picture and
 * sound (its "mux delay"): uncorrected, subtitles came 0.7 s early and the saved place was as much too far on. Measured
 * on the Fire TV Stick 4K Select, 15 December 2026, copied and converted alike; files played as they are agree.
 */
export const STREAM_LEAD_S = 0.7;
/** A start this near the beginning is no jump. */
const JUMP_FROM_S = 1;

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
  soundDelayMs: 0,
  subtitleDelayMs: null,
  timeRemaining: false,
  volume: VOLUME_OFF,
  level: 100,
  muted: false,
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
  resting: false,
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
  /** Sound copied into a stream didn't play here: it's asked for converted, the picture still copied. */
  private soundConverted = false;
  private retries = 0;
  private endedReported = false;
  private remoteDefault = 'original';
  private qualities: Quality[] = DEFAULT_QUALITIES;
  private defaults: Defaults | null = null;
  private defaultsLoaded: Promise<void> | null = null;
  /** What was chosen for this film before, or is now: its sound track and the delays. */
  private choices: ItemChoices = {};
  /** The delays the server was asked for with what's playing: the sound's, and burned-in subtitles'. */
  private madeSoundMs = 0;
  private madeBurnedMs = 0;
  private madeVolume = VOLUME_OFF;
  private volumeLoaded: Promise<void> | null = null;
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private markers: Segment[] = [];
  private readonly dismissed = new Set<string>();
  private subtitleWish: SubtitleWish | null = null;
  private allCues: Cue[] = [];
  private subtitleGeneration = 0;
  private generation = 0;
  /** Where to go once the new source's length is known (seconds of the film). */
  private pendingSeek: number | null = null;
  /**
   * A jump in a file played as it is, until it's seen to have got there. Vega can't jump around in some files (seen
   * with an MKV with bytes after its end): it says nothing that the app hears and plays on from where it was.
   */
  private seekCheck: {target: number; ticks: number} | null = null;
  /** Playing again after the background, not said yet (onPlaying). */
  private cameBack = false;
  private readonly jump = new JumpWatch(SEEK_CHECK_TICKS);
  /** Waiting for the length to seek before playing (a start from a point). */
  private playOnMetadata = false;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private pictureExpected = false;
  private pictureShown = false;
  private watch = new PictureWatch(3);
  /** Quarter seconds a file played as it is has spent starting; null once it plays (or when converted). */
  private startTicks: number | null = null;
  private readonly stall = new StallWatch(STALL_SPINNER_MS / TICK_MS, STALL_MS / TICK_MS);
  /** In the reconnect loop: the stall watch waits for it. */
  private recovering = false;
  private closed = false;
  private suspendedAt: number | null = null;
  /** Paused when the app went to the background (or resting): back paused, not playing. */
  private pausedAway = false;
  /** Where the film is while it rests with no player (REST_AFTER_MS); null when it has one. */
  private restingAt: number | null = null;
  /** Quarter seconds paused with no key pressed. */
  private idleTicks = 0;
  /**
   * Where the film is while no player has it (the background, and starting again after it, until the new source is
   * set): the new player's own time is 0 until then, and a stop or Try again in that moment must not take that.
   */
  private heldAt: number | null = null;
  /** Where the item being opened starts (seconds). */
  private openedAt = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private reportTimer: ReturnType<typeof setInterval> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly handlers: [string, () => void][];
  /** The volume as the phone remote or ⚙ sets it, given to each new player and remembered for the next film. */
  private readonly volume = new RemoteVolume();

  constructor(private readonly deps: PlayerDeps, itemId: number, private readonly startAt: number) {
    this.itemId = itemId;
    this.openedAt = startAt; // where it starts, should the app go to the background before it opens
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
    this.deps.prefs.timeRemaining().then(
      timeRemaining => this.set({timeRemaining}),
      () => {},
    );
    this.volumeLoaded = Promise.all([this.deps.prefs.volume(), this.deps.prefs.level()]).then(
      ([volume, level]) => {
        this.volume.setPercent(level);
        this.applyVolume();
        this.set({volume, level});
      },
      () => {},
    );
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    this.reportTimer = setInterval(() => {
      if (this.media && this.info && !this.media.paused && !this.state.loading) this.report('playing');
    }, REPORT_EVERY_MS);
    if (!(await this.makeMedia())) return;
    await this.open(this.itemId, this.startAt);
  }

  private async makeMedia(): Promise<boolean> {
    const gen = this.generation;
    try {
      const media = await this.deps.createMedia();
      // Closed, or the app went to the background while it was made: let go (foreground() makes another). Vega ends
      // an app that plays in the background (seen on a real stick, Home pressed as a film started, 13 December).
      if (this.closed || this.suspendedAt != null || gen !== this.generation) {
        await this.deps.releaseMedia(media);
        return false;
      }
      for (const [type, h] of this.handlers) media.addEventListener(type, h);
      if (this.surface) media.setSurfaceHandle?.(this.surface);
      this.media = media;
      this.applyVolume();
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
    this.clearDelayTimer();
    this.tickTimer = this.reportTimer = this.countdownTimer = this.noteTimer = null;
  }

  /**
   * The app went into the background: paused there, and the player released, as Amazon asks. Also while the player is
   * still being made (Home just after Play): the start in progress is dropped, and it starts once the app is back.
   */
  async background(): Promise<void> {
    if (this.closed || this.suspendedAt != null) return;
    const started = this.info != null && !this.state.loading;
    // Paused (or resting) as it went, say for the screensaver: it comes back paused, as Amazon's test expects.
    this.pausedAway =
      this.restingAt != null || (started && this.media != null && this.media.paused && !this.media.ended);
    // Where it was; still starting, where it was going to start.
    this.suspendedAt = this.restingAt ?? this.pendingSeek ?? (this.info ? this.filmPosition() : this.openedAt);
    this.heldAt = this.suspendedAt;
    this.restingAt = null;
    this.generation++; // a start in progress is dropped
    this.clearDelayTimer(); // the film starts again as it's back, with what was set
    if (started && !this.endedReported) this.report('paused');
    await this.dropMedia();
    this.set({playing: false, buffering: false});
  }

  /**
   * Back in the foreground: a new player, carrying on from where it was. Up next at the very end stays as it was (its
   * countdown waited while the app was away); Up next at the credits plays the credits on, counting again.
   */
  async foreground(): Promise<void> {
    const at = this.suspendedAt;
    if (this.closed || at == null) return;
    this.suspendedAt = null;
    this.cameBack = !this.pausedAway;
    if (this.pausedAway) {
      // Paused when it went: still paused, and no player until Play (it would keep the screensaver away again).
      this.pausedAway = false;
      this.rest(at);
      return;
    }
    if (!(await this.makeMedia())) return;
    if (this.state.finished || (this.state.upNext != null && !this.state.upNextFromCredits)) return;
    if (this.state.item) await this.play(at);
    else await this.open(this.itemId, at);
  }

  /**
   * Paused with no player: let go of the one there is (REST_AFTER_MS), so the TV can show its screensaver. The film
   * stays where it was; Play (togglePlay, a phone's resume) makes a player again and carries on from there.
   */
  private rest(at: number): void {
    this.restingAt = at;
    this.heldAt = at;
    this.idleTicks = 0;
    this.generation++; // nothing in progress carries on
    this.dropMedia().catch(() => {});
    this.set({playing: false, buffering: false, loading: false, resting: true, position: Math.floor(at), cues: this.cuesNow(at)});
  }

  /** A player again after resting; false if it couldn't be made (the error shows). */
  private async wake(): Promise<boolean> {
    if (this.restingAt == null) return this.media != null;
    this.restingAt = null;
    this.idleTicks = 0;
    this.set({resting: false});
    return this.makeMedia();
  }

  /** A key was pressed on the player's screen: someone is there, so a paused player isn't let go yet. */
  activity(): void {
    this.idleTicks = 0;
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
    this.pausedAway = false;
    // Opened while the app is away: it starts from here once it's back.
    if (this.suspendedAt != null) this.suspendedAt = at;
    this.heldAt = this.suspendedAt != null ? at : null;
    this.info = null;
    this.audioIndex = null;
    this.burnSubtitle = null;
    this.choices = {};
    this.clearDelayTimer();
    this.forced = false;
    this.soundConverted = false;
    this.retries = 0;
    this.endedReported = false;
    this.markers = [];
    this.dismissed.clear();
    this.allCues = [];
    this.stopCountdown();
    const gen = ++this.generation;
    this.set({
      ...INITIAL,
      timeRemaining: this.state.timeRemaining,
      volume: this.state.volume,
      level: this.state.level,
      muted: this.state.muted,
      item: sameItem ? this.state.item : null,
      showTitle: sameItem ? this.state.showTitle : null,
    });
    const kept = this.deps.prefs.itemChoices(id).catch((): ItemChoices => ({}));
    let details: ItemDetails;
    let choices: ItemChoices;
    try {
      details = await this.deps.api.item(id);
      choices = await kept;
    } catch (e) {
      if (gen === this.generation) this.set({loading: false, error: errorText(e)});
      return;
    }
    if (gen !== this.generation) return;
    // The sound track picked for this film the last time, before Settings → Languages, as on the web.
    this.choices = choices;
    this.audioIndex = choices.audio ?? null;
    this.set({
      item: details.item,
      showTitle: details.show?.title ?? null,
      duration: details.item.duration ?? null,
      soundDelayMs: this.keptSoundDelay(),
    });
    await this.play(at);
  }

  /**
   * Asks the server how to play the item from a position (again, after a change) and starts it. False if that failed;
   * the error is shown unless [quiet] (the caller tries again).
   */
  private async play(at: number, quiet = false): Promise<boolean> {
    // Resting (no player): one is made first (Play, another episode, a different sound track).
    if (this.restingAt != null && !(await this.wake())) return false;
    const media = this.media;
    if (!media) return false;
    const gen = ++this.generation;
    this.clearDelayTimer();
    this.set({loading: true, error: null});
    const fail = (text: string) => {
      if (!quiet && gen === this.generation) this.set({loading: false, status: null, error: text});
      return false;
    };
    if (!this.deps.api.url('/') && !(await this.deps.awaitRoute(ROUTE_WAIT_MS)))
      return fail("Reelhouse can't be reached");
    await Promise.race([this.defaultsLoaded, sleep(DEFAULTS_WAIT_MS)]);
    await this.volumeLoaded;
    let res: PlaybackInfo;
    try {
      const able = await this.deps.caps();
      const all = this.soundConverted ? {...able, copyAudio: []} : able;
      // From a point: a file that can't be jumped around in comes as a stream, its picture copied if it can be. From
      // the beginning it's still played as it is, until the first jump (seekFilm).
      const caps =
        (this.heldAt ?? at) >= JUMP_FROM_S
          ? {...all, containers: all.containers.filter(c => !NO_JUMPS.includes(c))}
          : all;
      const atHome = this.deps.atHome();
      const quality = chooseQuality(atHome, await this.deps.prefs.quality(atHome), this.remoteDefault);
      const ask = (force: boolean, previous: string | null | undefined) => {
        this.madeSoundMs = this.state.soundDelayMs;
        this.madeBurnedMs = this.burnedDelay();
        this.madeVolume = this.state.volume;
        return this.deps.api.playback(this.itemId, {
          caps,
          quality,
          audioIndex: this.audioIndex,
          burnSubtitle: this.burnSubtitle,
          audioOffsetMs: this.madeSoundMs,
          subtitleOffsetMs: this.madeBurnedMs,
          volume: volumeRequest(this.madeVolume),
          forceTranscode: force,
          previousSession: previous ?? null,
        });
      };
      res = await ask(this.forced, this.info?.sessionId);
      if (gen !== this.generation) return false;
      if (this.audioIndex != null && res.audioIndex != null && res.audioIndex !== this.audioIndex) {
        // The sound track remembered isn't in the file any more: the server chose, so its own delay counts.
        this.audioIndex = res.audioIndex;
        this.set({soundDelayMs: this.keptSoundDelay()});
        if (this.state.soundDelayMs !== this.madeSoundMs) {
          res = await ask(this.forced, res.sessionId);
          if (gen !== this.generation) return false;
        }
      }
      if (
        (res.mode !== 'hls' || res.videoCopy) &&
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
    // Moved meanwhile (the phone remote, while it started again after the background): from there instead.
    const from = this.heldAt ?? at;
    this.heldAt = null;
    this.log(
      `playing item ${this.itemId} ${res.mode} at ${res.quality}${
        res.reasons?.length ? ` (${res.reasons.join(', ')})` : ''
      } from ${Math.round(from)} s`,
    );
    this.pendingSeek = from > 0 ? from : null;
    this.seekCheck = null;
    this.jump.clear();
    // A picture copied into a stream is the file's own, as when the file is played as it is.
    this.pictureExpected = (res.mode !== 'hls' || !!res.videoCopy) && res.video != null;
    this.pictureShown = false;
    this.watch = new PictureWatch(3);
    // A stream may take its time (a conversion), but not one that's all copied.
    this.startTicks = res.mode !== 'hls' || res.audioCopy ? 0 : null;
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
      position: Math.floor(from),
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
    if (at != null && !this.canJump()) {
      // Moved while it was starting from the beginning: started again from there, as a stream.
      this.playOnMetadata = false;
      this.clearStartTimer();
      this.streamFrom(at);
      return;
    }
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
    // It was reported paused as the app went away: a phone would show that until the next report.
    if (this.cameBack) this.report('playing');
    this.cameBack = false;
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
    if (recovery === 'restart' && this.info.audioCopy) {
      // Perhaps only its sound: converted from here on, before anything else is.
      this.log('the sound copied into the stream -> convert the sound');
      this.soundConverted = true;
    }
    switch (recovery) {
      case 'convert':
        this.convertInstead(at, 'play');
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

  /**
   * The TV can't play the file as it is (or show its picture, or jump around in it): the server converts it instead,
   * from [at].
   */
  private convertInstead(at: number, why: 'play' | 'picture' | 'seek'): void {
    this.forced = true;
    this.pictureExpected = false;
    this.startTicks = null;
    this.seekCheck = null;
    const cant = {
      play: 'play the file as it is',
      picture: "show this file's picture",
      seek: 'jump around in this file as it is',
    }[why];
    this.set({status: `This TV can't ${cant}; converting…`});
    this.restart(at);
  }

  // ---------- every quarter second ----------

  /** The subtitles for a point of the film (seconds), the delay counted. */
  private cuesNow(t: number): Cue[] {
    return cuesAt(this.allCues, t - (this.state.subtitleDelayMs ?? 0) / 1000);
  }

  private tick(): void {
    const media = this.media;
    if (!media || !this.info || this.closed) return;
    if (this.watchStart()) return;
    if (this.restWhenIdle(media)) return;
    this.jump.look(media.currentTime);
    const t = this.filmPosition();
    const cues = this.cuesNow(t);
    const same = cues.length === this.state.cues.length && cues.every((c, i) => c === this.state.cues[i]);
    this.set({position: Math.floor(t), playing: !media.paused, ...(same ? {} : {cues})});
    const shouldPlay =
      !media.paused && !media.ended && !this.state.loading && this.state.error == null && !this.recovering;
    const stall = this.stall.look(shouldPlay, media.currentTime);
    if (stall === 'waiting' && !this.state.buffering) this.set({buffering: true});
    else if (stall === 'moving' && this.state.buffering) this.set({buffering: false});
    else if (stall === 'stalled') this.onStalled();
    this.watchPicture(media);
    this.checkSeek(media);
    this.checkSegment(t);
  }

  /** Paused with nothing pressed for [REST_AFTER_MS]: the player is let go (true when it was). */
  private restWhenIdle(media: MediaElement): boolean {
    const still =
      media.paused &&
      !media.ended &&
      !this.state.loading &&
      this.state.error == null &&
      !this.recovering &&
      this.state.upNext == null && // its countdown counts on the player
      !this.state.finished;
    if (!still) {
      this.idleTicks = 0;
      return false;
    }
    if (++this.idleTicks * TICK_MS < REST_AFTER_MS) return false;
    const at = this.filmPosition();
    this.log(`paused ${REST_AFTER_MS / 1000} s with nothing pressed: player let go at ${Math.round(at)} s (the screensaver can come)`);
    this.rest(at);
    return true;
  }

  /**
   * A file played as it is that hasn't started in [DIRECT_START_MS]: converted (true when it was). A stream with the sound
   * copied: that's converted. (Dolby a TV doesn't take after all holds the player up for good, without a word.)
   */
  private watchStart(): boolean {
    if (this.startTicks == null) return false;
    if (!this.state.loading) {
      this.startTicks = null;
      return false;
    }
    if (this.recovering || this.state.error != null) return false;
    if (++this.startTicks * TICK_MS < DIRECT_START_MS) return false;
    this.startTicks = null;
    if (this.info?.audioCopy) {
      this.log(`the stream with its sound copied hasn't started after ${DIRECT_START_MS / 1000} s -> convert the sound`);
      this.soundConverted = true;
      this.restart(this.filmPosition());
      return true;
    }
    this.log(`item ${this.itemId} played as it is hasn't started after ${DIRECT_START_MS / 1000} s -> convert`);
    this.convertInstead(this.filmPosition(), 'play');
    return true;
  }

  /** A jump that hasn't got there after 3 s of playing, the player's time still far from it: converted from there. */
  private checkSeek(media: MediaElement): void {
    const c = this.seekCheck;
    if (!c || media.paused || media.ended || this.state.loading || this.state.buffering || this.recovering) return;
    if (++c.ticks < SEEK_CHECK_TICKS) return;
    this.seekCheck = null;
    if (Math.abs(media.currentTime - c.target) <= SEEK_SLACK_S) return;
    this.log(
      `a jump to ${Math.round(c.target)} s in item ${this.itemId} didn't get there (at ${media.currentTime.toFixed(
        1,
      )} s) -> convert`,
    );
    this.convertInstead(c.target, 'seek');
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
      this.convertInstead(this.filmPosition(), 'picture');
    }
  }

  // ---------- where it is ----------

  /** Seconds to add to the player's time for the film's: a stream's first picture, less its clock's head start. */
  private timeShift(): number {
    return this.info?.mode === 'hls' ? (this.info.timelineStart ?? 0) - STREAM_LEAD_S : 0;
  }

  /** Where the film is; while it's starting from a point, that point (the player's own time is 0 until it gets there). */
  private filmPosition(): number {
    if (this.heldAt != null) return this.heldAt;
    if (this.pendingSeek != null && this.state.loading) return this.pendingSeek;
    const t = this.media?.currentTime ?? 0;
    return Math.max(0, this.jump.position(Number.isFinite(t) ? t : 0) + this.timeShift());
  }

  private seekFilm(t: number): void {
    // No player has the film yet, or it's still starting from a point: it starts from this one instead.
    if (this.heldAt != null) {
      this.heldAt = Math.max(0, t);
      return;
    }
    if (this.pendingSeek != null && this.state.loading) {
      this.pendingSeek = Math.max(0, t);
      return;
    }
    if (!this.media) return;
    if (!this.canJump()) {
      // Paused: the place moves and the player is let go, so Play carries on from there (it isn't started by itself).
      if (this.media.paused && !this.state.loading) this.rest(Math.max(0, t));
      else this.streamFrom(t);
      return;
    }
    const to = Math.max(0, t - this.timeShift());
    this.media.currentTime = to;
    this.jump.jump(to);
    // A file played as it is: watched until it gets there.
    this.seekCheck = this.info != null && this.info.mode !== 'hls' ? {target: to, ticks: 0} : null;
  }

  /** Whether the player can jump around in what it's playing (NO_JUMPS; unknown counts as yes, and checkSeek watches). */
  private canJump(): boolean {
    if (this.info == null || this.info.mode === 'hls') return true;
    return !NO_JUMPS.includes(this.state.item?.media?.container ?? '');
  }

  /** The same file from another point, asked for again (play() asks for a stream). More jumps meanwhile move the point. */
  private streamFrom(t: number): void {
    this.heldAt = Math.max(0, t);
    this.restart(this.heldAt);
  }

  private duration(): number | null {
    const d = this.info?.duration ?? this.media?.duration;
    return d != null && Number.isFinite(d) && d > 0 ? d : null;
  }

  // ---------- controls ----------

  togglePlay(): void {
    this.idleTicks = 0;
    if (this.restingAt != null && this.info) {
      this.play(this.restingAt).catch(() => {});
      return;
    }
    const m = this.media;
    if (!m || !this.info) return;
    if (m.paused) m.play();
    else m.pause();
  }

  /** Paused, or resting with no player. */
  private isPaused(): boolean {
    return this.restingAt != null || (this.media?.paused ?? false);
  }

  /** Paused if it's playing (the TV's screen unplugged). */
  pause(): void {
    if (this.media && !this.media.paused) this.media.pause();
  }

  /** Winds on or back (seconds), staying inside the film. */
  seekBy(seconds: number): void {
    if ((!this.media && this.restingAt == null) || !this.info) return;
    const d = this.duration();
    const to = Math.max(0, this.filmPosition() + seconds);
    this.seekTo(d != null ? Math.min(to, d - 1) : to);
  }

  /** To a point of the film (seconds). */
  seekTo(t: number): void {
    if (this.restingAt != null) {
      // Resting: only the place moves; Play carries on from there.
      this.restingAt = this.heldAt = t;
      this.set({cues: this.cuesNow(t)});
    } else {
      this.seekFilm(t);
    }
    this.set({position: Math.floor(t)});
    if (this.info) this.report(this.isPaused() ? 'paused' : 'playing');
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
      // It waits while the app is away (no player then: the next episode would start unseen).
      if (this.suspendedAt != null) return;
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

  /** ⏮: the episode before, from its beginning. */
  playPrevious(): void {
    const prev = this.info?.prev;
    if (!prev) return;
    this.stopUpNext();
    this.open(prev.id, 0).catch(() => {});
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
      this.set({subtitleDelayMs: this.burnedDelay()});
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
    this.set({subtitle: track, cues: [], subtitleDelayMs: track ? this.choices.subDelay?.[track.id] ?? 0 : null});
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

  // ---------- delays ----------

  private keptSoundDelay(): number {
    return this.audioIndex == null ? 0 : this.choices.audioDelay?.[this.audioIndex] ?? 0;
  }

  /** The delay of the subtitles the server draws into the picture. */
  private burnedDelay(): number {
    return this.burnSubtitle == null ? 0 : this.choices.subDelay?.[`s${this.burnSubtitle}`] ?? 0;
  }

  private remember(patch: ItemChoices): void {
    this.choices = {...this.choices, ...patch};
    this.deps.prefs.setItemChoices(this.itemId, this.choices).catch(() => {});
  }

  /** This film's sound later (or, negative, earlier), for the sound track playing: both are kept, as on the web. */
  setSoundDelay(ms: number): void {
    const info = this.info;
    if (!info) return;
    const limit = info.offsetLimits?.audioMs ?? SOUND_LIMIT_MS;
    const v = Math.max(-limit, Math.min(limit, ms));
    if (v === this.state.soundDelayMs) return;
    const index = info.audioIndex;
    if (index != null) {
      this.audioIndex = index;
      this.remember({audio: index, audioDelay: withDelay(this.choices.audioDelay, String(index), v)});
    }
    this.set({soundDelayMs: v});
    this.settleDelays();
  }

  /** The subtitles showing later (or, negative, earlier): at once, or by the server when they're burned in. */
  setSubtitleDelay(ms: number): void {
    const info = this.info;
    const track = this.burnSubtitle != null ? `s${this.burnSubtitle}` : this.state.subtitle?.id;
    if (!info || !track) return;
    const limit = info.offsetLimits?.subtitleMs ?? SUBTITLE_LIMIT_MS;
    const v = Math.max(-limit, Math.min(limit, ms));
    this.remember({subDelay: withDelay(this.choices.subDelay, track, v)});
    this.set({subtitleDelayMs: v});
    this.settleDelays();
  }

  /** This server can change the volume (older ones can't: the settings aren't offered). */
  volumeOffered(): boolean {
    return this.info?.volumeLimits != null;
  }

  /** Volume normalisation and amplification: kept for everything on this device, and heard once the film starts again. */
  setVolume(v: VolumeSettings): void {
    const volume = {boostDb: clampBoost(v.boostDb, this.info?.volumeLimits?.boostDb), normalise: v.normalise};
    if (sameVolume(volume, this.state.volume)) return;
    this.deps.prefs.setVolume(volume).catch(() => {});
    this.set({volume});
    this.settleDelays();
  }

  /** The player's own volume, from ⚙: heard at once. */
  setLevel(percent: number): void {
    this.volume.setHere(percent);
    this.levelChanged();
  }

  /** Heard, shown, and remembered for what's played next; a mute isn't remembered, only the level under it. */
  private levelChanged(): void {
    this.applyVolume();
    const level = this.volume.percent();
    if (level !== this.state.level) this.deps.prefs.setLevel(level).catch(() => {});
    this.set({level, muted: this.volume.muted});
  }

  /** Something the server does to the film has changed: it starts again here once the pressing has stopped. */
  private settleDelays(): void {
    this.clearDelayTimer();
    if (
      this.state.soundDelayMs === this.madeSoundMs &&
      this.burnedDelay() === this.madeBurnedMs &&
      sameVolume(this.state.volume, this.madeVolume)
    ) {
      return;
    }
    this.delayTimer = setTimeout(() => {
      this.delayTimer = null;
      this.restart();
    }, DELAY_SETTLE_MS);
  }

  private clearDelayTimer(): void {
    if (this.delayTimer) clearTimeout(this.delayTimer);
    this.delayTimer = null;
  }

  setTimeRemaining(on: boolean): void {
    this.set({timeRemaining: on});
    this.deps.prefs.setTimeRemaining(on).catch(() => {});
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
        this.remember({audio: a.index});
        this.set({soundDelayMs: this.keptSoundDelay()});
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

  // ---------- the phone remote ----------

  /**
   * Does a phone's command: null when done, else what went wrong (shown on the phone). Reports at once, so the phone
   * shows the change rather than waiting for the next report.
   */
  remoteCommand(c: RemoteCommand): string | null {
    if (!this.info && c.type !== 'next' && c.type !== 'previous') return 'Nothing is playing yet';
    const m = this.media;
    let now: PlayState | null = null; // what it's doing now, when the command decides it
    switch (c.type) {
      case 'pause':
        m?.pause();
        now = 'paused';
        break;
      case 'resume':
        if (this.restingAt != null) this.togglePlay();
        else m?.play();
        now = 'playing';
        break;
      case 'seek':
        if (c.position == null) return 'No position';
        this.seekTo(Math.max(0, c.position));
        return null; // reported there
      case 'skip':
        if (c.seconds == null) return 'No skip';
        this.seekBy(c.seconds);
        this.reportForPhone(null);
        return null;
      case 'next':
      case 'previous': {
        if (c.itemId == null) return 'No episode to go to';
        this.stopUpNext();
        this.open(c.itemId, 0).catch(() => {});
        return null;
      }
      // The phone picks from what this player offered (remoteControls): a place in the lists the menus show.
      case 'audio': {
        const id = /^a(\d+)$/.exec(c.track ?? '');
        const choice = id ? this.audioChoices()[Number(id[1])] : undefined;
        if (!choice) return "That sound track isn't here any more";
        choice.pick();
        break;
      }
      case 'subtitle': {
        const subs = this.subtitleChoices();
        const k = c.track == null ? 0 : Number(c.track.replace(/^s/, ''));
        if (!Number.isInteger(k) || (c.track != null && k < 1)) return 'No such subtitles';
        const choice = subs[k];
        if (!choice) return "Those subtitles aren't here any more";
        choice.pick();
        break;
      }
      case 'volume':
        if (c.level == null) return 'No volume';
        this.volume.setPercent(c.level);
        this.levelChanged();
        break;
      case 'mute':
        this.volume.setMuted(c.muted === true);
        this.levelChanged();
        break;
      // The Skip button here (Skip intro; at the credits, the next episode or the end of this one).
      case 'skip-segment': {
        const seg = this.state.segment;
        if (!seg) return "There's nothing to skip right now";
        if (c.segment != null && c.segment !== seg.type) return 'That has already ended';
        this.skipSegment();
        return null;
      }
      default:
        return "This TV doesn't know that one yet";
    }
    this.reportForPhone(now);
    return null;
  }

  /** Reported at once after a phone's command, unless it's still starting (its position isn't known yet). */
  private reportForPhone(now: PlayState | null): void {
    if (!this.info || this.state.loading) return;
    this.report(now ?? (this.isPaused() ? 'paused' : 'playing'));
  }

  /**
   * What the phone may change while this plays: the sound and subtitle choices the menus show (ids: their places,
   * "a0"…, and "s1"… after Off), the volume, and the Skip button showing. Null before it has started.
   */
  remoteControls(): RemoteControls | null {
    if (!this.info) return null;
    const audio = this.audioChoices();
    const subs = this.subtitleChoices();
    const audioAt = audio.findIndex(a => a.checked);
    const subAt = subs.findIndex(x => x.checked);
    const seg = this.state.segment;
    return {
      audio: audio.map((a, k) => ({id: `a${k}`, label: a.label})),
      audioId: audioAt >= 0 ? `a${audioAt}` : null,
      subtitles: subs.slice(1).map((x, k) => ({id: `s${k + 1}`, label: x.detail ? `${x.label} (${x.detail})` : x.label})),
      subtitleId: subAt > 0 ? `s${subAt}` : null,
      volume: this.volume.percent(),
      muted: this.volume.muted,
      canPause: true,
      segment: seg ? {type: seg.type, next: seg.type === 'credits' && !!this.info.next} : null,
    };
  }

  private applyVolume(): void {
    const m = this.media;
    if (!m) return;
    try {
      m.volume = this.volume.value();
    } catch {
      // a player without a volume: the phone's slider does nothing
    }
  }

  // ---------- reporting ----------

  private report(state: PlayState): void {
    const info = this.info;
    if (!info) return;
    this.deps.api
      .progress(this.itemId, this.filmPosition(), this.duration(), state, info)
      .then(answer => {
        if (this.info !== info || !info.audioCopy || !answer || answer.audioCopy !== false) return;
        // It couldn't be copied into the stream after all, so it's stereo.
        this.info = {...info, audioCopy: false};
        this.set({info: this.info});
      })
      .catch(() => {});
  }
}
