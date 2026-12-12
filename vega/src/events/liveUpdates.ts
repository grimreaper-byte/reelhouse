// Keeps Reelhouse's live update stream (GET /api/events) open while the app is on screen and connected, on whatever
// route is current, and passes its events on (the Android app's data/events/LiveUpdates.kt). The query says what
// this TV is to the phone remote (remote.ts liveStreamQuery); a change opens it again.

import {joinUrl} from '../connection/addresses';
import {parseServerEvent, ServerEvent, SseParser} from './serverEvents';

/** An open stream; `close` stops it without calling `end`. */
export interface StreamHandle {
  close(): void;
}

/** Opens a streamed GET: text as it arrives, then the end (the HTTP status, or null when it never answered). */
export type OpenStream = (
  url: string,
  headers: Record<string, string>,
  on: {chunk(text: string): void; end(status: number | null): void},
) => StreamHandle;

export interface LiveTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface LiveDeps {
  openStream: OpenStream;
  connection: {
    readonly current: {phase: string; route: {baseUrl: string} | null};
    subscribe(listener: (s: unknown) => void): () => void;
  };
  /** The request's headers (signed in), or null when signed out. */
  headers(): Record<string, string> | null;
  /** What the stream is opened with (liveStreamQuery). */
  query(): string;
  timers?: LiveTimers;
  log?(line: string): void;
}

/** What the app hears: the stream's events, and `resync` after a gap (events may have been missed). */
export type LiveEvent = ServerEvent | {kind: 'resync'};

/** The server pings every 25 s: a minute and more of nothing means the connection is dead. */
export const SILENCE_MS = 70_000;
/** After a drop, the stream is opened again this much later. */
export const RETRY_MS = 5_000;
/** The streamed text is kept by the request as it grows: opened afresh after this much, so it can't grow for ever. */
export const MAX_STREAM_CHARS = 1_000_000;

const REAL_TIMERS: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class LiveUpdates {
  private readonly listeners = new Set<(e: LiveEvent) => void>();
  private readonly timers: LiveTimers;
  private readonly parser = new SseParser();
  private active = true;
  private handle: StreamHandle | null = null;
  /** The stream the callbacks belong to (a closed one's late callbacks are ignored). */
  private current: object | null = null;
  /** The URL the open (or retrying) stream is for. */
  private openFor: string | null = null;
  private retryTimer: unknown = null;
  private silenceTimer: unknown = null;
  private received = 0;
  private helloBefore = false;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly deps: LiveDeps) {
    this.timers = deps.timers ?? REAL_TIMERS;
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.deps.connection.subscribe(() => this.update());
    this.update();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.close();
  }

  /** The app on screen (true) or in the background (false): the stream is only open on screen. */
  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    this.update();
  }

  /** What the stream says about this TV changed (the phone remote switches): opened again. */
  refresh(): void {
    this.update();
  }

  subscribe(listener: (e: LiveEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The URL the stream should be open on now, or null for none. */
  private wanted(): string | null {
    const c = this.deps.connection.current;
    if (!this.active || c.phase !== 'connected' || !c.route || !this.deps.headers()) return null;
    return joinUrl(c.route.baseUrl, `/api/events${this.deps.query()}`);
  }

  private update(): void {
    const want = this.wanted();
    if (want === this.openFor) return;
    this.close();
    if (want) this.open(want);
  }

  private open(url: string): void {
    const headers = this.deps.headers();
    if (!headers) return;
    this.openFor = url;
    this.parser.reset();
    this.received = 0;
    this.armSilence();
    const me = {};
    this.current = me;
    const handle = this.deps.openStream(url, {...headers, Accept: 'text/event-stream'}, {
      chunk: text => {
        if (this.current !== me) return;
        this.armSilence();
        this.received += text.length;
        for (const raw of this.parser.feed(text)) {
          const e = parseServerEvent(raw);
          if (e) this.emit(e);
          if (this.current !== me) return; // a listener closed it
        }
        if (this.received > MAX_STREAM_CHARS) this.reopen(0);
      },
      end: status => {
        if (this.current !== me) return;
        this.log(`live updates ended (${status ?? 'no answer'})`);
        this.reopen(RETRY_MS);
      },
    });
    if (this.current === me) this.handle = handle;
  }

  /** Opened again on the same URL after `ms` (unless something else changes first). */
  private reopen(ms: number): void {
    const url = this.openFor;
    this.close();
    this.openFor = url; // until the retry, update() sees nothing to do
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null;
      this.openFor = null;
      this.update();
    }, ms);
  }

  private armSilence(): void {
    if (this.silenceTimer != null) this.timers.clearTimeout(this.silenceTimer);
    this.silenceTimer = this.timers.setTimeout(() => {
      this.silenceTimer = null;
      if (!this.current) return;
      this.log('live updates silent: opening again');
      this.reopen(0);
    }, SILENCE_MS);
  }

  private close(): void {
    if (this.retryTimer != null) this.timers.clearTimeout(this.retryTimer);
    if (this.silenceTimer != null) this.timers.clearTimeout(this.silenceTimer);
    this.retryTimer = null;
    this.silenceTimer = null;
    const h = this.handle;
    this.handle = null;
    this.current = null;
    this.openFor = null;
    h?.close();
  }

  private emit(e: ServerEvent): void {
    if (e.kind === 'hello') {
      // Events may have been missed while it was closed (a drop, the background, a new route): screens look again.
      const again = this.helloBefore;
      this.helloBefore = true;
      if (!again) return;
      for (const l of [...this.listeners]) l({kind: 'resync'});
      return;
    }
    for (const l of [...this.listeners]) l(e);
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }
}
