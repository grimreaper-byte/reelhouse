// The live player, as the Android app's LivePlayerViewModel.kt: a channel from Tvheadend, converted by Reelhouse into
// a live HLS stream (server/transcode/live.js) and played by Vega's player in URL mode. No seeking, but pausing keeps
// up to five minutes and Live goes back to now; channel up and down change channel without leaving the player (the
// server stops the old stream once the new one has started, freeing its tuner). A heartbeat every 10 s keeps the
// stream going; leaving, or the app going into the background, stops it (and lets the player go, as Amazon asks);
// coming back starts it again. A radio station has no picture: the screen shows the station instead. Kept apart from
// React and from Vega's player, so it's tested in Jest with a stand-in.

import {errorText} from '../api/http';
import {Channel, LivePlayInfo, LiveState, MeResponse, NowNext, Programme, Quality} from '../api/types';
import {chooseQuality, DEFAULT_QUALITIES, offeredQualities, StallWatch} from '../player/logic';
import {MediaElement, MenuChoice} from '../player/PlayerController';
import {clampBoost, sameVolume, VOLUME_OFF, volumeRequest, VolumeSettings} from '../player/volume';
import {RemoteCommand, RemoteControls, RemoteVolume} from '../remote/remote';
import {
  AT_LIVE_MS,
  BehindClock,
  HEALTHY_MS,
  LIVE_REPORT_MS,
  nowRefreshDelayMs,
  PLAYLIST_POLL_MS,
  PLAYLIST_WAIT_MS,
  RESTARTS,
  StreamToStop,
  zapTarget,
} from './live';

export interface LiveApi {
  me(): Promise<MeResponse>;
  channels(): Promise<Channel[]>;
  qualities(): Promise<Quality[]>;
  playLive(
    channel: string,
    quality: string,
    previousSession: string | null,
    volume: VolumeSettings | null,
  ): Promise<LivePlayInfo>;
  livePlaylistReady(path: string): Promise<boolean>;
  liveProgress(playId: string, state: LiveState): Promise<void>;
  nowAndNext(channel: string): Promise<NowNext>;
  url(path: string): string | null;
}

export interface LiveDeps {
  api: LiveApi;
  prefs: {
    quality(atHome: boolean): Promise<string | null>;
    setQuality(atHome: boolean, id: string): Promise<void>;
    volume(): Promise<VolumeSettings>;
    setVolume(v: VolumeSettings): Promise<void>;
    level(): Promise<number>;
    setLevel(level: number): Promise<void>;
  };
  atHome(): boolean;
  /** Looks for a route again; true once there's one (waiting up to timeoutMs). */
  awaitRoute(timeoutMs: number): Promise<boolean>;
  createMedia(): Promise<MediaElement>;
  releaseMedia(media: MediaElement): Promise<void>;
  log?(line: string): void;
  /** The time (ms); Date.now. */
  clock?(): number;
}

export interface LivePlayerState {
  channel: Channel | null;
  radio: boolean;
  now: Programme | null;
  next: Programme | null;
  /** Starting the channel (until it plays). */
  loading: boolean;
  /** Waiting for more of the stream while playing. */
  buffering: boolean;
  playing: boolean;
  /** How far behind live (after pausing, or a hiccup). */
  behindMs: number;
  errorTitle: string | null;
  error: string | null;
  /** What it's converted at, and the qualities worth offering for this channel. */
  quality: string | null;
  qualities: Quality[];
  /** Volume normalisation and amplification, for everything on this device; offered when the server can do them. */
  volume: VolumeSettings;
  volumeOffered: boolean;
  /** The player's own volume (0–100), and muted by a phone. */
  level: number;
  muted: boolean;
  /** The channel isn't there any more: back to the guide. */
  missing: boolean;
}

export const TICK_MS = 250;
export const STALL_SPINNER_MS = 1500;
export const STALL_MS = 20_000;
export const ROUTE_WAIT_MS = 20_000;
/**
 * Channel up or down pressed again this soon after the last press: it waits this long, so that of a quick run of presses
 * only the first and the last are started (each start takes a tuner). A press on its own starts at once.
 */
export const ZAP_SETTLE_MS = 600;
/** The channel starts again this long after the last press of the volume settings' buttons, as a film does. */
export const VOLUME_SETTLE_MS = 900;
/** Tvheadend lets a tuner go this soon after its stream stops (the server's own wait is the same). */
export const TUNER_FREE_MS = 1000;
export const NO_START = "The channel didn't start in time: Tvheadend may have no free tuner, or no signal on it.";

const INITIAL: LivePlayerState = {
  channel: null,
  radio: false,
  now: null,
  next: null,
  loading: true,
  buffering: false,
  playing: false,
  behindMs: 0,
  errorTitle: null,
  error: null,
  quality: null,
  qualities: [],
  volume: VOLUME_OFF,
  volumeOffered: false,
  level: 100,
  muted: false,
  missing: false,
};

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export class LivePlayerController {
  private state: LivePlayerState;
  private readonly listeners = new Set<() => void>();
  private media: MediaElement | null = null;
  /** The volume as the phone remote or ⚙ sets it, given to each new player and remembered for the next channel. */
  private readonly volume = new RemoteVolume();
  private surface: string | null = null;
  private channelUuid: string;
  private channels: Channel[] = [];
  private allQualities: Quality[] = DEFAULT_QUALITIES;
  private remoteDefault = 'original';
  private info: LivePlayInfo | null = null;
  /** The stream's address on the player (set once its playlist is ready). */
  private streamUrl: string | null = null;
  private readonly toStop = new StreamToStop();
  private readonly behind = new BehindClock();
  private stall = new StallWatch(STALL_SPINNER_MS / TICK_MS, STALL_MS / TICK_MS);
  private restarts = 0;
  private generation = 0;
  private playingSince: number | null = null;
  /** When channel up or down was last pressed. */
  private zappedAt = -Infinity;
  /** The start the server is at now: done once it has answered and, if overtaken by another, been let go. */
  private starting: Promise<void> | null = null;
  /** Paused by the person (the heartbeat says paused). */
  private userPaused = false;
  /** In the background: the stream was stopped (freeing the tuner), to start again on coming back. */
  private stopped = false;
  private closed = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private reportTimer: ReturnType<typeof setInterval> | null = null;
  private nowTimer: ReturnType<typeof setTimeout> | null = null;
  private volumeTimer: ReturnType<typeof setTimeout> | null = null;
  /** What the stream playing was asked for with. */
  private madeVolume = VOLUME_OFF;
  private readonly handlers: [string, () => void][];

  constructor(private readonly deps: LiveDeps, channelUuid: string, radio: boolean) {
    this.channelUuid = channelUuid;
    this.state = {...INITIAL, radio};
    this.handlers = [
      ['playing', () => this.onPlaying()],
      ['pause', () => this.onPause()],
      ['waiting', () => this.set({buffering: true})],
      ['canplay', () => this.set({buffering: false})],
      ['ended', () => this.onBroken('the stream ended')],
      ['error', () => this.onBroken(`error ${this.media?.error?.code ?? '?'} ${this.media?.error?.message ?? ''}`)],
    ];
  }

  // ---------- for React (useSyncExternalStore) ----------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): LivePlayerState => this.state;

  private set(patch: Partial<LivePlayerState>): void {
    if (this.closed) return;
    let changed = false;
    for (const k of Object.keys(patch) as (keyof LivePlayerState)[]) {
      if (this.state[k] !== patch[k]) changed = true;
    }
    if (!changed) return;
    this.state = {...this.state, ...patch};
    this.listeners.forEach(l => l());
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }

  private clock(): number {
    return this.deps.clock ? this.deps.clock() : Date.now();
  }

  // ---------- starting and stopping ----------

  /** Makes the player and starts the channel; once, when the screen opens. */
  async start(): Promise<void> {
    this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    // The heartbeat that keeps the stream going on the server and the activity list current.
    this.reportTimer = setInterval(() => this.report(this.userPaused ? 'paused' : 'playing'), LIVE_REPORT_MS);
    const {prefs} = this.deps;
    const [volume, level] = await Promise.all([prefs.volume().catch(() => VOLUME_OFF), prefs.level().catch(() => 100)]);
    this.volume.setPercent(level);
    this.set({volume, level});
    if (!(await this.makeMedia())) return;
    await this.begin();
  }

  private async makeMedia(): Promise<boolean> {
    try {
      const media = await this.deps.createMedia();
      if (this.closed || this.stopped) {
        await this.deps.releaseMedia(media);
        return false;
      }
      for (const [type, h] of this.handlers) media.addEventListener(type, h);
      if (this.surface) media.setSurfaceHandle?.(this.surface);
      this.media = media;
      this.applyVolume();
      return true;
    } catch (e) {
      this.fail("Can't play this channel", `The player couldn't start: ${errorText(e)}`);
      return false;
    }
  }

  private async dropMedia(): Promise<void> {
    const media = this.media;
    if (!media) return;
    this.media = null;
    this.streamUrl = null;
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

  /** The channel list (for the channel's name and logo, and changing channel), then the channel. */
  private async begin(): Promise<void> {
    const gen = ++this.generation;
    this.set({loading: true, error: null, errorTitle: null});
    try {
      const [channels, qualities, me] = await Promise.all([
        this.deps.api.channels(),
        this.deps.api.qualities().catch(() => [] as Quality[]),
        this.deps.api.me().catch(() => null),
      ]);
      if (gen !== this.generation) return;
      this.channels = channels;
      if (qualities.length > 0) this.allQualities = qualities;
      this.remoteDefault = me?.defaults?.remoteQuality ?? 'original';
    } catch (e) {
      if (gen === this.generation) this.fail("Can't play this channel", errorText(e));
      return;
    }
    const channel = this.channels.find(c => c.uuid === this.channelUuid);
    if (!channel) {
      this.set({missing: true, loading: false});
      return;
    }
    this.set({channel, radio: !!channel.radio});
    await this.startStream(0);
  }

  /**
   * Asks the server for a channel. One pressed past still holds a tuner until it has started and been let go: if this
   * one can't start meanwhile (that may have been the last free tuner), it's asked for once more after that.
   */
  private async askFor(uuid: string, quality: string, previous: string | null, gen: number): Promise<LivePlayInfo> {
    const overtaken = this.starting;
    try {
      return await this.ask(uuid, quality, previous, gen);
    } catch (e) {
      if (!overtaken || gen !== this.generation) throw e;
      await overtaken;
      await sleep(TUNER_FREE_MS);
      if (gen !== this.generation) throw e;
      return this.ask(uuid, quality, previous, gen);
    }
  }

  private ask(uuid: string, quality: string, previous: string | null, gen: number): Promise<LivePlayInfo> {
    this.clearVolumeTimer();
    this.madeVolume = this.state.volume;
    const asked = this.deps.api.playLive(uuid, quality, previous, volumeRequest(this.madeVolume));
    const done: Promise<void> = asked
      .then(async started => {
        // Another channel, or leaving, while this one started: it's let go at once rather than holding a tuner.
        if (gen !== this.generation) await this.deps.api.liveProgress(started.playId, 'stopped');
      })
      .catch(() => {})
      .then(() => {
        if (this.starting === done) this.starting = null;
      });
    this.starting = done;
    return asked;
  }

  /** Starts the channel (again): a fresh stream on the server, the one before stopped by it first. */
  private async startStream(settleMs: number): Promise<void> {
    if (this.closed || this.stopped) return;
    if (this.channels.length === 0) return this.begin();
    const media = this.media;
    if (!media) return;
    const gen = ++this.generation;
    const previous = this.toStop.starting(this.info?.playId ?? null);
    this.info = null;
    this.streamUrl = null;
    this.behind.reset();
    this.playingSince = null;
    this.userPaused = false;
    this.resetStall();
    try {
      media.pause();
    } catch {
      // nothing playing yet
    }
    this.set({loading: true, buffering: false, playing: false, error: null, errorTitle: null, behindMs: 0});
    if (settleMs > 0) {
      await sleep(settleMs);
      if (gen !== this.generation) return;
    }
    const uuid = this.channelUuid;
    let started: LivePlayInfo;
    try {
      if (!this.deps.api.url('/') && !(await this.deps.awaitRoute(ROUTE_WAIT_MS))) {
        throw new Error("Reelhouse can't be reached");
      }
      const atHome = this.deps.atHome();
      const picked = await this.deps.prefs.quality(atHome);
      const quality = chooseQuality(atHome, picked, this.remoteDefault);
      this.log(`quality ${quality} (${atHome ? 'at home' : 'away'}, picked ${picked ?? 'none'})`);
      if (gen !== this.generation) return;
      started = await this.askFor(uuid, quality, previous, gen);
    } catch (e) {
      if (gen === this.generation) this.fail("Can't play this channel", errorText(e));
      return;
    }
    if (gen !== this.generation) return; // let go (see ask)
    this.toStop.started();
    this.info = started;
    this.log(`playing channel ${started.channel?.name ?? uuid} at ${started.quality ?? '?'} (${started.playId.slice(0, 8)})`);
    const channel = this.state.channel;
    this.set({
      // Found to be radio as it started (Tvheadend hadn't said): shown as a station.
      radio: !!started.radio,
      channel: started.channel
        ? channel
          ? {...channel, radio: !!started.channel.radio}
          : started.channel
        : channel,
      now: started.now ?? null,
      next: started.next ?? null,
      quality: started.quality ?? null,
      qualities: offeredQualities(this.allQualities, started.qualities),
      volumeOffered: started.volumeLimits != null,
    });
    this.scheduleNowRefresh();
    // The playlist answers "Not ready" until the first seconds are there.
    try {
      const until = this.clock() + PLAYLIST_WAIT_MS;
      while (!(await this.deps.api.livePlaylistReady(started.url))) {
        if (gen !== this.generation) return;
        if (this.clock() >= until) throw new Error(NO_START);
        await sleep(PLAYLIST_POLL_MS);
        if (gen !== this.generation) return;
      }
    } catch (e) {
      if (gen === this.generation) this.fail("Can't play this channel", errorText(e));
      return;
    }
    if (gen !== this.generation || this.media !== media) return;
    const url = this.deps.api.url(started.url);
    if (!url) {
      this.fail("Can't play this channel", "Reelhouse can't be reached");
      return;
    }
    this.streamUrl = url;
    this.resetStall();
    media.src = url;
    media.play();
  }

  private fail(title: string, text: string): void {
    this.set({loading: false, buffering: false, errorTitle: title, error: text});
  }

  /** Try again (the error box). */
  retry(): void {
    this.restarts = 0;
    if (this.channels.length === 0) this.begin().catch(() => {});
    else this.startStream(0).catch(() => {});
  }

  /** Leaving the player: the stream is stopped (freeing the tuner) and the player let go. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.report('stopped');
    this.stopEarlier();
    this.generation++;
    this.stopTimers();
    this.closed = true;
    await this.dropMedia();
  }

  private stopTimers(): void {
    for (const t of [this.tickTimer, this.reportTimer]) if (t) clearInterval(t);
    if (this.nowTimer) clearTimeout(this.nowTimer);
    this.clearVolumeTimer();
    this.tickTimer = this.reportTimer = this.nowTimer = null;
  }

  /** The app went into the background: the stream stops now (freeing the tuner) and the player is let go. */
  async background(): Promise<void> {
    if (this.closed || this.stopped) return;
    this.stopped = true;
    this.generation++; // a start in progress is dropped (and let go when it comes)
    this.report('stopped');
    this.stopEarlier();
    this.info = null;
    await this.dropMedia();
    this.set({playing: false, buffering: false});
  }

  /** Back in the foreground: a new player, and the channel again. */
  async foreground(): Promise<void> {
    if (this.closed || !this.stopped) return;
    this.stopped = false;
    this.restarts = 0;
    if (!(await this.makeMedia())) return;
    await this.startStream(0);
  }

  // ---------- the player's events ----------

  private onPlaying(): void {
    const media = this.media;
    if (!media || !this.streamUrl) return;
    if (!this.behind.started) this.behind.atLive(this.clock(), media.currentTime);
    if (this.playingSince == null) this.playingSince = this.clock();
    this.set({loading: false, buffering: false, playing: true});
  }

  private onPause(): void {
    this.playingSince = null;
    this.set({playing: false, buffering: false});
    if (this.info && this.userPaused) this.report('paused');
  }

  /** The stream broke (the server ended it, the connection dropped): the channel starts again, a few times. */
  private onBroken(why: string): void {
    if (!this.info || !this.streamUrl || this.closed || this.stopped) return;
    this.log(`live stream broke (${why}); restarts so far ${this.restarts}`);
    if (this.restarts < RESTARTS) {
      this.restarts++;
      this.startStream(0).catch(() => {});
    } else {
      this.fail(this.state.radio ? 'Radio stopped' : 'Live TV stopped', 'The stream failed repeatedly.');
    }
  }

  // ---------- every quarter second ----------

  private resetStall(): void {
    this.stall = new StallWatch(STALL_SPINNER_MS / TICK_MS, STALL_MS / TICK_MS);
  }

  private tick(): void {
    const media = this.media;
    if (!media || this.closed || !this.streamUrl) return;
    const now = this.clock();
    const shouldPlay = !media.paused && this.state.error == null;
    const look = this.stall.look(shouldPlay, media.currentTime);
    if (look === 'moving') {
      // Playing, whatever the player said (or didn't).
      if (this.state.loading || !this.state.playing) this.onPlaying();
      else if (this.state.buffering) this.set({buffering: false});
    } else if (look === 'waiting' && !this.state.loading && !this.state.buffering) {
      this.set({buffering: true});
    } else if (look === 'stalled') {
      this.onBroken(`no progress for ${STALL_MS / 1000} s`);
      return;
    }
    if (this.playingSince != null && now - this.playingSince >= HEALTHY_MS) this.restarts = 0;
    const behindMs = this.behind.behindMs(now, media.currentTime);
    if (Math.floor(behindMs / 1000) !== Math.floor(this.state.behindMs / 1000)) this.set({behindMs});
  }

  // ---------- what's on ----------

  /** What's on now and next, again once the current programme ends. */
  private scheduleNowRefresh(): void {
    if (this.nowTimer) clearTimeout(this.nowTimer);
    const uuid = this.channelUuid;
    this.nowTimer = setTimeout(() => {
      this.nowTimer = null;
      this.deps.api
        .nowAndNext(uuid)
        .then(nn => {
          if (uuid === this.channelUuid) this.set({now: nn.now ?? null, next: nn.next ?? null});
        })
        .catch(() => {})
        .finally(() => {
          if (uuid === this.channelUuid && !this.closed) this.scheduleNowRefresh();
        });
    }, nowRefreshDelayMs(this.state.now?.stop, this.clock()));
  }

  // ---------- the controls ----------

  /** The next (1) or previous (-1) channel of the same kind. */
  zap(step: number): void {
    const target = zapTarget(this.channels, this.channelUuid, this.state.radio, step);
    if (!target) return;
    const now = this.clock();
    const quick = now - this.zappedAt < ZAP_SETTLE_MS;
    this.zappedAt = now;
    this.goTo(target, quick ? ZAP_SETTLE_MS : 0);
  }

  private goTo(target: Channel, settleMs: number): void {
    this.channelUuid = target.uuid;
    this.restarts = 0;
    if (this.nowTimer) clearTimeout(this.nowTimer);
    this.nowTimer = null;
    this.set({channel: target, radio: !!target.radio, now: null, next: null});
    this.startStream(settleMs).catch(() => {});
  }

  togglePlay(): void {
    const media = this.media;
    if (!media || !this.streamUrl || this.state.error) return;
    if (media.paused) {
      this.userPaused = false;
      media.play();
      this.report('playing');
    } else {
      this.userPaused = true;
      media.pause();
    }
  }

  /** Paused from outside (the TV's HDMI unplugged). */
  pause(): void {
    const media = this.media;
    if (!media || media.paused) return;
    this.userPaused = true;
    media.pause();
  }

  /** Back to now, after pausing: the stream from its live edge again (the same stream on the server). */
  goLive(): void {
    const media = this.media;
    const url = this.streamUrl;
    if (!media || !url || this.state.error) return;
    if (this.state.behindMs <= AT_LIVE_MS) {
      if (media.paused) this.togglePlay();
      return;
    }
    this.log(`back to live from ${Math.round(this.state.behindMs / 1000)} s behind`);
    this.behind.reset();
    this.playingSince = null;
    this.userPaused = false;
    this.resetStall();
    this.set({behindMs: 0, buffering: true});
    media.src = url;
    media.play();
    this.report('playing');
  }

  /** A quality picked in the player is kept for the next channel and for films too (at home or away, as now). */
  async setQuality(id: string): Promise<void> {
    await this.deps.prefs.setQuality(this.deps.atHome(), id).catch(() => {});
    this.restarts = 0;
    await this.startStream(0);
  }

  qualityChoices(): MenuChoice[] {
    return this.state.qualities.map(q => ({
      key: q.id,
      label: q.label,
      checked: q.id === this.state.quality,
      pick: () => {
        if (q.id !== this.state.quality) this.setQuality(q.id).catch(() => {});
      },
    }));
  }

  /** Kept for everything on this device, and heard once the channel starts again (after the pressing has stopped). */
  setVolume(v: VolumeSettings): void {
    const volume = {boostDb: clampBoost(v.boostDb, this.info?.volumeLimits?.boostDb), normalise: v.normalise};
    if (sameVolume(volume, this.state.volume)) return;
    this.deps.prefs.setVolume(volume).catch(() => {});
    this.set({volume});
    this.clearVolumeTimer();
    if (sameVolume(volume, this.madeVolume)) return;
    this.volumeTimer = setTimeout(() => {
      this.volumeTimer = null;
      this.restarts = 0;
      this.startStream(0).catch(() => {});
    }, VOLUME_SETTLE_MS);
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

  private clearVolumeTimer(): void {
    if (this.volumeTimer) clearTimeout(this.volumeTimer);
    this.volumeTimer = null;
  }

  // ---------- the phone remote ----------

  /** A phone's command: null when done, else what went wrong (shown on the phone). */
  remoteCommand(c: RemoteCommand): string | null {
    let now: LiveState | null = null; // what it's doing now, when the command decides it
    switch (c.type) {
      case 'pause':
        if (this.media && !this.media.paused) this.togglePlay();
        now = 'paused';
        break;
      case 'resume':
        if (this.media?.paused) this.togglePlay();
        now = 'playing';
        break;
      case 'play': {
        // Channel up/down from the phone (zap): another channel in this player.
        if (!c.channel) return 'Films play in the film player';
        const target = this.channels.find(ch => ch.uuid === c.channel);
        if (!target) return "That channel isn't here";
        if (target.uuid !== this.channelUuid) this.goTo(target, 0);
        return null;
      }
      case 'seek':
      case 'skip':
        return "A channel can't be wound on or back from the phone";
      case 'volume':
        if (c.level == null) return 'No volume';
        this.volume.setPercent(c.level);
        this.levelChanged();
        break;
      case 'mute':
        this.volume.setMuted(c.muted === true);
        this.levelChanged();
        break;
      default:
        return "This TV doesn't know that one yet";
    }
    if (this.info) this.report(now ?? (this.media?.paused ? 'paused' : 'playing'));
    return null;
  }

  /** What the phone may change while a channel plays: the volume, and pausing (a few minutes are kept). */
  remoteControls(): RemoteControls | null {
    if (!this.info) return null;
    return {
      audio: [],
      audioId: null,
      subtitles: [],
      subtitleId: null,
      volume: this.volume.percent(),
      muted: this.volume.muted,
      canPause: true,
      segment: null,
    };
  }

  private applyVolume(): void {
    const m = this.media;
    if (!m) return;
    try {
      m.volume = this.volume.value();
    } catch {
      // a player without a volume
    }
  }

  // ---------- the server ----------

  private report(state: LiveState): void {
    const id = this.info?.playId;
    if (!id) return;
    this.deps.api.liveProgress(id, state).catch(() => {});
  }

  /** A stream a channel change was to stop, when that start never reached the server. */
  private stopEarlier(): void {
    const id = this.toStop.take();
    if (id) this.deps.api.liveProgress(id, 'stopped').catch(() => {});
  }
}
