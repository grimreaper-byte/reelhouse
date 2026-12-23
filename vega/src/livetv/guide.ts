// The guide's rules, as the Android app's (ui/livetv/GuideLogic.kt) and the web app's (web/js/views/livetv.js). Times
// are epoch seconds; days are the TV's own (local) days. Pure functions, tested in Jest.

import {Channel, Dvr, Programme} from '../api/types';

export const HALF_HOUR = 1800;
export const CHUNK = 6 * 3600; // hours loaded at a time
export const MAX_SPAN = 24 * 3600; // from a day's start
export const MAX_WINDOW = 24 * 3600; // the most the server answers at once (server/routes/livetv.js)
export const DAYS = 7; // the day chips: today and the six after

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Where today's guide starts: the half hour before the current one, so what's on now shows whole. */
export function todayStart(now: number): number {
  return Math.floor((now - HALF_HOUR) / HALF_HOUR) * HALF_HOUR;
}

/**
 * Today's guide left open: its start moves on with the time (todayStart), so the programmes move left and the now line
 * stays near the left instead of drifting right; at least CHUNK loaded from it. Null while it hasn't moved.
 */
export function followNow(from: number, to: number, now: number): [number, number] | null {
  const start = todayStart(now);
  return start <= from ? null : [start, Math.max(to, start + CHUNK)];
}

/** Local midnight of the day [offset] days from [t]'s (epoch seconds). */
export function startOfDay(offset: number, t: number): number {
  const d = new Date(t * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime() / 1000;
}

/** Whole local days from [a]'s date to [b]'s (a day of 23 or 25 hours still counts as one). */
export function daysBetween(a: number, b: number): number {
  return Math.round((startOfDay(0, b) - startOfDay(0, a)) / 86400);
}

/**
 * The day picked ([day] days from [then]'s date), counted from [now]'s date instead: past midnight, tomorrow's guide is
 * today's (never before today).
 */
export function dayNow(day: number, then: number, now: number): number {
  return Math.max(0, day - daysBetween(then, now));
}

/** Where a day's guide starts: today's just before now, another day's at its midnight. */
export function dayFrom(day: number, now: number): number {
  return day === 0 ? todayStart(now) : startOfDay(day, now);
}

/** Whether more hours may be loaded after [to] for the day picked ([dayStart]): up to a day and an hour on. */
export function canLoadMore(to: number, dayStart: number): boolean {
  return to - dayStart < MAX_SPAN + 2 * HALF_HOUR;
}

/** "20:05": the TV's clock, in 24 hours. */
export function clock(t: number): string {
  const d = new Date(t * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "20:00–21:30" */
export function timeSpan(p: {start: number; stop: number}): string {
  return `${clock(p.start)}–${clock(p.stop)}`;
}

/** "Today", "Tomorrow", "Yesterday", else e.g. "Wednesday 29 Oct". */
export function dayLabel(t: number, now: number): string {
  switch (daysBetween(now, t)) {
    case 0:
      return 'Today';
    case 1:
      return 'Tomorrow';
    case -1:
      return 'Yesterday';
    default: {
      const d = new Date(t * 1000);
      return `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    }
  }
}

/** A day chip's name: "Today", "Tomorrow", then the weekday. */
export function dayChip(offset: number, now: number): string {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  return DAY_NAMES[new Date(startOfDay(offset, now) * 1000).getDay()];
}

export function airing(p: Programme, now: number): boolean {
  return p.start <= now && p.stop > now;
}

export function past(p: Programme, now: number): boolean {
  return p.stop <= now;
}

/** How far through it is, 0..1. */
export function progress(p: Programme, now: number): number {
  return Math.min(1, Math.max(0, (now - p.start) / Math.max(1, p.stop - p.start)));
}

/** Whole minutes left while it's on (at least 1). */
export function minutesLeft(p: Programme, now: number): number {
  return Math.max(1, Math.round((p.stop - now) / 60));
}

export function minutes(p: Programme): number {
  return Math.round((p.stop - p.start) / 60);
}

/** While it's on, how much is left of it; otherwise how long it is. */
export function lengthText(p: Programme, now: number): string {
  return airing(p, now) ? `${minutesLeft(p, now)} min left` : `${minutes(p)} min`;
}

/**
 * Its genre group, coloured in the guide as Kodi does: the first hex digit of its ETSI EN 300 468 content type
 * (1 film / drama, 2 news, 3 show / game show, 4 sport, 5 children's, 6 music, 7 arts, 8 social / political,
 * 9 education / science, 10 leisure / hobbies, 11 special characteristics), or null.
 */
export function genreGroup(p: Programme): number | null {
  for (const g of p.genre ?? []) {
    const group = g >> 4;
    if (group >= 1 && group <= 11) return group;
  }
  return null;
}

/** The guide's genre colours (the web app's, from Kodi's Estuary), for genre groups 1–11. */
const GENRE_COLOURS = [
  '#DB7817',
  '#649A64',
  '#DBD917',
  '#ED0E28',
  '#17DBC2',
  '#41EA4D',
  '#0043EC',
  '#C6C8CB',
  '#9E209E',
  '#9393CF',
  '#1DA1B1',
];

export function genreColour(group: number | null): string | null {
  return group == null ? null : GENRE_COLOURS[group - 1] ?? null;
}

/** [a] with [t] of [b] mixed in (#RRGGBB colours), as Compose's lerp. */
export function mix(a: string, b: string, t: number): string {
  const ch = (c: string, i: number) => parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16);
  const out = [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t));
  return `#${out.map(v => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** "S2 · E5" as Reelhouse writes episodes elsewhere, else the guide's own label ("Series 3, Ep 2"). */
export function episodeText(p: Programme): string | null {
  if (p.season != null && p.episode != null) return `S${p.season} · E${p.episode}`;
  if (p.episodeLabel) return p.episodeLabel;
  if (p.episode != null) return `Episode ${p.episode}`;
  return null;
}

export function recordingLabel(dvr: Dvr): string {
  switch (dvr.state ?? 'scheduled') {
    case 'recording':
      return 'Recording now';
    case 'scheduled':
      return dvr.series ? 'Series recording' : 'Will be recorded';
    case 'skipped':
      return 'Skipped';
    case 'failed':
      return 'Recording failed';
    default:
      return 'Recorded';
  }
}

/** Whether the guide marks it as recording: not an episode of a series recording that's been skipped, or one that failed. */
export function markedRecording(p: Programme): boolean {
  const state = p.dvr?.state ?? 'scheduled';
  return p.dvr != null && state !== 'skipped' && state !== 'failed';
}

/**
 * What can be done with a recording from the guide (for accounts allowed to record). Skip: an episode of a series
 * recording (cancelled, Tvheadend would schedule it again). Restore: one that was skipped, wanted after all.
 */
export type RecordAction = 'record' | 'cancel' | 'stop' | 'skip' | 'restore';

export const RECORD_ACTION_LABELS: Record<RecordAction, string> = {
  record: 'Record',
  cancel: 'Cancel recording',
  stop: 'Stop recording',
  skip: 'Skip this episode',
  restore: 'Record',
};

/**
 * Record, Cancel, Skip or Stop for a programme that isn't over; null when there's nothing to do (it's recorded, or
 * someone else set its recording: only they or an admin can change it).
 */
export function recordAction(p: Programme, now: number, canRecord: boolean): RecordAction | null {
  if (!canRecord || past(p, now)) return null;
  const dvr = p.dvr;
  if (!dvr) return 'record';
  if (dvr.canChange === false) return null;
  switch (dvr.state ?? 'scheduled') {
    case 'recording':
      return 'stop';
    case 'scheduled':
      return dvr.series ? 'skip' : 'cancel';
    case 'skipped':
      return 'restore';
    default:
      return null;
  }
}

/** What can be done from the guide about a show's series recording. */
export type SeriesAction = 'recordSeries' | 'cancelSeries';

export const SERIES_ACTION_LABELS: Record<SeriesAction, string> = {
  recordSeries: 'Record series',
  cancelSeries: 'Cancel series recording',
};

/**
 * Cancel for a programme a series recording made (its person's or an admin's to change), Record series for the rest
 * if the account may set them; null when it's over, or someone else's recording holds it.
 */
export function seriesAction(p: Programme, now: number, canRecordSeries: boolean): SeriesAction | null {
  if (past(p, now) || p.dvr?.canChange === false) return null;
  if (p.dvr?.series) return 'cancelSeries';
  return canRecordSeries ? 'recordSeries' : null;
}

/** A show's own name, as Reelhouse keeps it: without the "New: " UK guides put on new episodes. */
export function showName(title: string): string {
  return title.replace(/^\s*new\s*:\s*/i, '');
}

/** What cancelling a series recording asks. */
export function cancelSeriesText(title: string): string {
  return `New episodes of “${title}” won’t be recorded any more, and what it has scheduled is cancelled. What’s recording now or already recorded stays.`;
}

/** What the guide says once a recording was changed. */
export function recordedText(action: RecordAction, title: string): string {
  switch (action) {
    case 'record':
    case 'restore':
      return `“${title}” will be recorded`;
    case 'cancel':
      return 'Recording cancelled';
    case 'skip':
      return 'Episode skipped';
    case 'stop':
      return 'Recording stopped';
  }
}

/** "7 · BBC One", or the name alone without a number. */
export function channelTitle(c: Channel): string {
  return c.number != null ? `${c.number} · ${c.name}` : c.name;
}

/** One channel's row: its programmes in time order. */
export interface GuideRow {
  channel: Channel;
  programmes: Programme[];
}

/** The channels in their order, each with its programmes. */
export function guideRows(channels: Channel[], events: Programme[]): GuideRow[] {
  const by = new Map<string, Programme[]>();
  for (const e of events) {
    const list = by.get(e.channel);
    if (list) list.push(e);
    else by.set(e.channel, [e]);
  }
  return channels.map(channel => ({
    channel,
    programmes: [...(by.get(channel.uuid) ?? [])].sort((a, b) => a.start - b.start),
  }));
}

/** What's on now on the first channel with anything (else its next programme): where the focus starts. */
export function firstHighlight(rows: GuideRow[], now: number, from: number): Programme | null {
  for (const row of rows) {
    const pick =
      row.programmes.find(p => airing(p, now)) ??
      row.programmes.find(p => p.stop > Math.max(now, from)) ??
      row.programmes[0];
    if (pick) return pick;
  }
  return null;
}

/** What has the focus in the grid: a programme, or a channel (by its uuid): its name, or its row without programmes. */
export type Highlight = number | string | null;

/**
 * What's described under the grid: the programme with the focus; for a channel's name, what's on now there (OK plays it;
 * on another day, the first there), or the channel itself without guide information ([silent]).
 */
export function described(
  on: Highlight,
  rows: GuideRow[],
  now: number,
  from: number,
): {programme: Programme | null; silent: Channel | null} {
  if (typeof on === 'string') {
    const row = rows.find(r => r.channel.uuid === on);
    if (row && row.programmes.length === 0) return {programme: null, silent: row.channel};
    if (row) return {programme: firstHighlight([row], now, from), silent: null};
  } else if (on != null) {
    for (const row of rows) {
      const p = row.programmes.find(e => e.id === on && e.stop > from);
      if (p) return {programme: p, silent: null};
    }
  }
  return {programme: firstHighlight(rows, now, from), silent: null};
}

/** New programmes from a later window added to [events] (the same programme isn't listed twice). */
export function mergeEvents(events: Programme[], more: Programme[]): Programme[] {
  const seen = new Set(events.map(e => e.id));
  return [...events, ...more.filter(e => !seen.has(e.id))];
}

/** A programme's place on the grid's time axis, in minutes from [from] (clipped to [from, to]). */
export interface Span {
  startMin: number;
  endMin: number;
}

export function span(p: Programme, from: number, to: number): Span {
  return {
    startMin: (Math.max(p.start, from) - from) / 60,
    endMin: (Math.max(Math.min(p.stop, to), from) - from) / 60,
  };
}

/** The half hours along the top of the grid. */
export function halfHours(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = from; t < to; t += HALF_HOUR) out.push(t);
  return out;
}

/**
 * The time Up and Down keep to in the grid, so that the highlight goes straight up and down instead of drifting to
 * whatever is nearest: what's on now, or a time.
 */
export interface KeptTime {
  now: boolean;
  time: number;
}

/** The time to keep to from a programme, with the hours on screen starting at [visibleFrom]. */
export function keptTime(p: Programme, now: number, visibleFrom: number): KeptTime {
  return airing(p, now) && now >= visibleFrom ? {now: true, time: now} : {now: false, time: Math.max(p.start, visibleFrom)};
}

/** The programme on at [time], or the nearest one to it. */
export function programmeAt(programmes: Programme[], time: number): Programme | null {
  let best: Programme | null = null;
  let gap = Infinity;
  for (const p of programmes) {
    const d = p.start > time ? p.start - time : p.stop <= time ? time - p.stop + 1 : 0;
    if (d < gap) [best, gap] = [p, d];
  }
  return best;
}

/** The programmes between [a] and [b], and the one on either side of them (there for Left and Right to go to). */
export function near(programmes: Programme[], a: number, b: number): Programme[] {
  const first = programmes.findIndex(p => p.stop > a);
  let last = programmes.length - 1;
  while (last >= 0 && programmes[last].start >= b) last--;
  if (first < 0) return programmes.slice(-1);
  if (last < 0) return programmes.slice(0, 1);
  return programmes.slice(Math.max(0, Math.min(first, last) - 1), Math.max(first, last) + 2);
}

/**
 * The grid's scroll (px along the hours) that brings a programme into sight: its start at the left if it's off to the
 * left or longer than the view; just its end in sight if it's off to the right. Going up and down the hours on screen
 * stay as they are, as long as [room] of it shows.
 */
export function scrollToShow(
  scroll: number,
  startPx: number,
  endPx: number,
  viewport: number,
  maxScroll: number,
  upDown = false,
  room = 0,
): number {
  const shows = Math.min(endPx, scroll + viewport) - Math.max(startPx, scroll);
  if (upDown && shows >= Math.min(endPx - startPx, room)) return scroll;
  if (startPx < scroll) return Math.max(0, startPx);
  if (endPx > scroll + viewport) return Math.min(Math.max(0, Math.min(startPx, endPx - viewport)), maxScroll);
  return scroll;
}
