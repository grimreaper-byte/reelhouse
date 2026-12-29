// The phone remote, the TV's side (the Android app's data/remote/Remote.kt, RemoteReceiver): the person's phone plays
// things on this TV and controls what plays, through Reelhouse (server/remote.js). Commands come down the live update
// stream (events/liveUpdates.ts); a play opens the player (ui/Root.tsx, dispatch.ts), the rest go to the player on
// screen, which answers each (done) and tells Reelhouse what the phone may change (offer).

/** A command from a phone, as this TV receives it (the stream's `remote` event). */
export interface RemoteCommand {
  id: string;
  type: string;
  itemId?: number | null;
  start?: number | null;
  position?: number | null;
  seconds?: number | null;
  /** The phone's name ("sam's Galaxy" from someone else's phone). */
  from?: string | null;
  /** A channel to play, radio or not; zap: channel up/down in the channel player open. */
  channel?: string | null;
  radio?: boolean;
  name?: string | null;
  zap?: boolean;
  /** An audio or subtitle track to show (as this TV named it in its controls; null subtitles: off). */
  track?: string | null;
  /** The volume (0–100), or muted. */
  level?: number | null;
  muted?: boolean | null;
  /** skip-segment: the button the phone pressed (intro | credits), which must still be showing. */
  segment?: string | null;
}

/** An audio or subtitle track the TV offers the phone (the id is the TV's own). */
export interface RemoteTrack {
  id: string;
  label: string;
}

/** The TV's Skip button: intro | credits; next: at the credits, Up next is showing. */
export interface RemoteSegment {
  type: string;
  next: boolean;
}

/** What the phone may change on this TV now (server/remote.js cleanControls). */
export interface RemoteControls {
  audio: RemoteTrack[];
  audioId: string | null;
  subtitles: RemoteTrack[];
  subtitleId: string | null;
  /** 0–100. */
  volume: number | null;
  muted: boolean;
  canPause: boolean;
  segment: RemoteSegment | null;
}

/** A player's answer to a command: null when it's done, else what went wrong (shown on the phone). */
export type RemoteHandler = (command: RemoteCommand) => string | null;

/**
 * The live stream's query, which says what this TV is to the phone remote: a target a phone may control (a TV, which
 * the phone shows as a Fire TV), shared with anyone at home when `shared` is on too. Nothing when phones may not.
 */
export function liveStreamQuery(target: boolean, shared: boolean): string {
  if (!target) return '';
  return `?target=tv&form=firetv${shared ? '&shared=1' : ''}`;
}

/** The command as it came (the stream's JSON), or null for one without an id or type. */
export function remoteCommandFrom(data: unknown): RemoteCommand | null {
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.type !== 'string') return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    id: o.id,
    type: o.type,
    itemId: num(o.itemId),
    start: num(o.start),
    position: num(o.position),
    seconds: num(o.seconds),
    from: str(o.from),
    channel: str(o.channel),
    radio: o.radio === true,
    name: str(o.name),
    zap: o.zap === true,
    track: str(o.track),
    level: num(o.level),
    muted: typeof o.muted === 'boolean' ? o.muted : null,
    segment: str(o.segment),
  };
}

/** As low as the volume goes from the player's own screen. */
const MIN_LEVEL = 5;

/**
 * A player's volume as the phone or the player's own ⚙ sets it: 0–100, or muted (the level kept for when it's unmuted).
 * Kept here rather than read from the player, as a new player is made after the background and for each channel: `value`
 * is what to give each one (0–1). Playing something else starts from the level the last one had (store/playerPrefs.ts).
 */
export class RemoteVolume {
  private level = 1;
  private kept = 1;
  muted = false;

  /** 0–100 (what it goes back to while muted). */
  percent(): number {
    return Math.round((this.muted ? this.kept : this.level) * 100);
  }

  /** What the player plays at (0–1). */
  value(): number {
    return this.muted ? 0 : this.level;
  }

  setPercent(percent: number): void {
    const v = Math.min(100, Math.max(0, percent)) / 100;
    this.muted = v === 0;
    this.level = v;
    if (v > 0) this.kept = v;
  }

  /** From the player's own screen: never down to nothing, as silence there couldn't be told from a fault. */
  setHere(percent: number): void {
    this.setPercent(Math.max(Math.min(MIN_LEVEL, this.percent()), percent));
  }

  setMuted(on: boolean): void {
    if (on === this.muted) return;
    if (on) {
      if (this.level > 0) this.kept = this.level;
    } else {
      this.level = this.kept > 0 ? this.kept : 1;
    }
    this.muted = on;
  }
}

export interface ReceiverApi {
  remoteStatus(controls: RemoteControls | null): Promise<void>;
  remoteDone(commandId: string, problem: string | null): Promise<void>;
}

export interface ReceiverTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const REAL_TIMERS: ReceiverTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** How long after a change what's offered is told (one report for a burst of changes). */
export const REPORT_AFTER_MS = 300;

const NOTHING_SENT = '\u0000nothing';

/**
 * The TV's side: commands from a phone arrive here (received), for Root to act on (subscribe); the player on screen
 * sets `player` while it's open, and offers what the phone may change.
 */
export class RemoteReceiver {
  player: RemoteHandler | null = null;
  private readonly listeners = new Set<(c: RemoteCommand) => void>();
  private offered: RemoteControls | null = null;
  private sent: string = NOTHING_SENT;
  private timer: unknown = null;

  constructor(
    private readonly api: ReceiverApi,
    /** Whether phones may control this TV now (Settings): only then is what it offers told. */
    private readonly isTarget: () => boolean,
    private readonly timers: ReceiverTimers = REAL_TIMERS,
  ) {}

  subscribe(listener: (c: RemoteCommand) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  received(command: RemoteCommand): void {
    for (const l of [...this.listeners]) l(command);
  }

  /** Answers a command (null problem: done), for the phone that sent it. */
  done(command: RemoteCommand, problem: string | null = null): void {
    this.api.remoteDone(command.id, problem).catch(() => {});
  }

  /**
   * What the player on screen offers the phone now (null: nothing plays): told to Reelhouse a moment later, once for a
   * burst of changes, and only when it differs from what was told last.
   */
  offer(controls: RemoteControls | null): void {
    this.offered = controls;
    if (this.timer != null) this.timers.clearTimeout(this.timer);
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      const now = this.offered;
      const key = JSON.stringify(now);
      if (!this.isTarget() || key === this.sent) return;
      this.api.remoteStatus(now).then(
        () => {
          this.sent = key;
        },
        () => {},
      );
    }, REPORT_AFTER_MS);
  }

  /** A new stream (remote-hello): Reelhouse hears again what's offered. */
  hello(): void {
    this.sent = NOTHING_SENT;
    this.offer(this.offered);
  }
}

/** "Playing from sam's Galaxy", shown on the TV when a phone starts something. */
export function playingFromText(from: string | null | undefined): string | null {
  return from ? `Playing from ${from}` : null;
}
