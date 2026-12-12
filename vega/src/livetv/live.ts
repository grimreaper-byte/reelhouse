// The live player's rules, as the Android app's (ui/livetv/LiveLogic.kt) and the web app's
// (web/js/views/live-player.js). Pure, tested in Jest.

import {Channel} from '../api/types';

export const LIVE_REPORT_MS = 10_000; // the heartbeat that keeps the stream going on the server
export const RESTARTS = 3; // a broken stream is started again this many times before giving up
export const AT_LIVE_MS = 10_000; // nearer the live edge than this counts as watching live
export const PLAYLIST_WAIT_MS = 30_000; // a channel's first seconds can take a while (tuning, the first segment)
export const PLAYLIST_POLL_MS = 500;
export const HEALTHY_MS = 15_000; // playing this long: a later break gets its few restarts again

/** The next or previous channel of the same kind (TV channels skip radio stations, and the other way round), round the end. */
export function zapTarget(channels: Channel[], current: string, radio: boolean, step: number): Channel | null {
  const list = channels.filter(c => !!c.radio === radio || c.uuid === current);
  const i = list.findIndex(c => c.uuid === current);
  if (i < 0 || list.length < 2) return null;
  return list[(((i + step) % list.length) + list.length) % list.length];
}

/** "3 min behind", "<1 min behind"; null when at live. */
export function behindText(behindMs: number): string | null {
  if (behindMs <= AT_LIVE_MS) return null;
  const mins = Math.round(behindMs / 60_000);
  return `${mins === 0 ? '<1' : mins} min behind`;
}

/** When to ask again what's on: just after the current programme ends, else in five minutes (at most half an hour). */
export function nowRefreshDelayMs(stop: number | null | undefined, nowMs: number): number {
  const wait = stop != null ? Math.max(5_000, stop * 1000 - nowMs + 2_000) : 5 * 60_000;
  return Math.min(wait, 30 * 60_000);
}

/**
 * The stream the server still has to stop when the player starts another (a channel change frees its tuner first).
 * It's kept until the server has taken a start that names it: a start cut short by another quick change, or by
 * leaving, mustn't lose it, or it would hold a tuner until it went quiet.
 */
export class StreamToStop {
  private id: string | null = null;

  /** A start is about to be asked for, leaving [playing] (if any): the stream it should stop. */
  starting(playing: string | null): string | null {
    if (playing != null) this.id = playing;
    return this.id;
  }

  /** The server took the start (and stopped the stream it named). */
  started(): void {
    this.id = null;
  }

  /** Leaving: the stream to say stopped too, if a start that would have stopped it never got there. */
  take(): string | null {
    const id = this.id;
    this.id = null;
    return id;
  }
}

/**
 * How far behind live it plays. Vega's player tells no live edge, so it's counted: from the moment it started playing
 * at live, the time gone by on the clock less the time the stream moved on. Paused, or waiting for the stream, it
 * falls behind; playing on, it stays as far behind.
 */
export class BehindClock {
  private wall0: number | null = null;
  private media0 = 0;

  /** Playing at live from here (a new stream, or back to live). */
  atLive(wallMs: number, mediaSeconds: number): void {
    this.wall0 = wallMs;
    this.media0 = mediaSeconds;
  }

  /** Not started yet (a stream on its way). */
  reset(): void {
    this.wall0 = null;
  }

  get started(): boolean {
    return this.wall0 != null;
  }

  behindMs(wallMs: number, mediaSeconds: number): number {
    if (this.wall0 == null) return 0;
    return Math.max(0, Math.round(wallMs - this.wall0 - (mediaSeconds - this.media0) * 1000));
  }
}
