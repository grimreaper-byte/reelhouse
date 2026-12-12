// Live TV's guide, or Radio's: the hours on screen (a day's, from `from`), more as the grid is scrolled on, read again
// every minute while it's shown and after recording something. The Android app's GuideViewModel.kt, kept apart from
// React so it's tested in Jest.

import {errorText} from '../api/http';
import {Channel, GuideResponse, Programme} from '../api/types';
import {
  canLoadMore,
  CHUNK,
  dayFrom,
  dayNow,
  followNow,
  MAX_WINDOW,
  mergeEvents,
  RecordAction,
  recordedText,
  SeriesAction,
  showName,
} from './guide';

export interface GuideApi {
  guide(from: number, to: number): Promise<GuideResponse>;
  record(eventId: number): Promise<unknown>;
  recordSeries(eventId: number): Promise<{already?: boolean}>;
  cancelSeries(uuid: string): Promise<void>;
  changeRecording(dvrUuid: string, action: 'cancel' | 'record' | 'stop'): Promise<void>;
}

export interface GuideState {
  loaded: boolean;
  /** Nothing to show, and why. */
  error: string | null;
  /** 0 = today (from just before now), 1 = tomorrow… */
  day: number;
  from: number;
  to: number;
  now: number;
  channels: Channel[];
  events: Programme[];
  canRecord: boolean;
  canRecordSeries: boolean;
  /** A day's guide was just loaded: the grid goes back to its start. */
  generation: number;
  /** Something to say briefly ("“News” will be recorded"), or a failure. */
  message: string | null;
}

const INITIAL: GuideState = {
  loaded: false,
  error: null,
  day: 0,
  from: 0,
  to: 0,
  now: 0,
  channels: [],
  events: [],
  canRecord: false,
  canRecordSeries: false,
  generation: 0,
  message: null,
};

export class GuideModel {
  private state: GuideState;
  private readonly listeners = new Set<() => void>();
  private loadGen = 0;
  private loading = false;
  private moreGen = 0;
  private loadingMore = false;

  constructor(
    private readonly api: GuideApi,
    /** Radio stations, or TV channels. */
    readonly radio: boolean,
    private readonly clock: () => number = () => Math.floor(Date.now() / 1000),
  ) {
    this.state = {...INITIAL, now: clock()};
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): GuideState => this.state;

  private set(patch: Partial<GuideState>): void {
    this.state = {...this.state, ...patch};
    this.listeners.forEach(l => l());
  }

  /** TV channels, or radio stations. */
  private keep(g: GuideResponse): GuideResponse {
    return {...g, channels: g.channels.filter(c => !!c.radio === this.radio)};
  }

  pickDay(day: number): void {
    const now = this.clock();
    const from = dayFrom(day, now);
    this.load(day, from, from + CHUNK, true);
  }

  /**
   * The same hours again (every minute, after recording, when the connection changes). Today's guide moves on with
   * the time (followNow); past midnight, the day picked keeps its date (dayNow).
   */
  reload(): void {
    const u = this.state;
    if (!u.loaded) return this.pickDay(0);
    const now = this.clock();
    const day = dayNow(u.day, u.now, now);
    const moved = day === 0 ? followNow(u.from, u.to, now) : null;
    this.load(day, moved?.[0] ?? u.from, moved?.[1] ?? u.to, false);
  }

  private async load(day: number, from: number, to: number, fresh: boolean): Promise<void> {
    const gen = ++this.loadGen;
    this.moreGen++; // a later window on its way is for the hours before
    this.loadingMore = false;
    this.loading = true;
    try {
      const g = this.keep(await this.window(from, to));
      if (gen !== this.loadGen) return;
      this.set({
        loaded: true,
        error: null,
        day,
        from: g.from,
        to: Math.max(g.to, to),
        now: g.now,
        channels: g.channels,
        events: g.events,
        canRecord: !!g.canRecord,
        canRecordSeries: !!g.canRecordSeries,
        generation: fresh ? this.state.generation + 1 : this.state.generation,
      });
    } catch (e) {
      if (gen !== this.loadGen) return;
      const text = errorText(e);
      // A guide on screen stays (the next minute tries again; another day says it couldn't); with nothing yet, say why.
      if (!this.state.loaded) this.set({error: text});
      else if (fresh) this.set({message: text});
    } finally {
      if (gen === this.loadGen) this.loading = false;
    }
  }

  /**
   * The guide for [from, to), asked a day at a time: the server answers a day at most, and the hours on screen can
   * reach a day and six hours once scrolled on (the minute's reload would lose the last ones).
   */
  private async window(from: number, to: number): Promise<GuideResponse> {
    const first = await this.api.guide(from, Math.min(to, from + MAX_WINDOW));
    let g = first;
    for (let f = from + MAX_WINDOW; f < to; f += MAX_WINDOW) {
      const more = await this.api.guide(f, Math.min(to, f + MAX_WINDOW));
      g = {...g, to: more.to, events: mergeEvents(g.events, more.events)};
    }
    return g;
  }

  /** The next hours, once the grid is scrolled near its end (up to a day and an hour from the day's start). */
  async loadMore(): Promise<void> {
    const u = this.state;
    const dayStart = dayFrom(u.day, u.now);
    if (!u.loaded || this.loadingMore || this.loading || !canLoadMore(u.to, dayStart)) return;
    const gen = ++this.moreGen;
    this.loadingMore = true;
    try {
      const more = this.keep(await this.api.guide(u.to, u.to + CHUNK));
      if (gen !== this.moreGen || this.state.to !== u.to) return;
      this.set({to: u.to + CHUNK, events: mergeEvents(this.state.events, more.events)});
    } catch {
      // The grid just ends there for now; scrolling again tries again.
    } finally {
      if (gen === this.moreGen) this.loadingMore = false;
    }
  }

  async record(p: Programme, action: RecordAction): Promise<void> {
    try {
      const dvr = p.dvr;
      if (action === 'record') await this.api.record(p.id);
      else if (!dvr) return;
      else if (action === 'cancel' || action === 'skip') await this.api.changeRecording(dvr.uuid, 'cancel');
      else if (action === 'restore') await this.api.changeRecording(dvr.uuid, 'record');
      else await this.api.changeRecording(dvr.uuid, 'stop');
      this.say(recordedText(action, p.title));
      this.reload();
    } catch (e) {
      this.say(errorText(e));
    }
  }

  /** Record series, or (once asked) Cancel series recording, for a programme. */
  async series(p: Programme, action: SeriesAction, channelName: string | null): Promise<void> {
    try {
      if (action === 'recordSeries') {
        const on = channelName ?? 'this channel';
        const show = showName(p.title);
        const r = await this.api.recordSeries(p.id);
        this.say(
          r.already
            ? `You already have a series recording of “${show}” on ${on}`
            : `Every episode of “${show}” on ${on} will be recorded`,
        );
      } else {
        const series = p.dvr?.series;
        if (!series) return;
        await this.api.cancelSeries(series);
        this.say('Series recording cancelled');
      }
      this.reload();
    } catch (e) {
      this.say(errorText(e));
    }
  }

  private say(text: string): void {
    this.set({message: text});
  }

  messageShown(): void {
    if (this.state.message != null) this.set({message: null});
  }
}
