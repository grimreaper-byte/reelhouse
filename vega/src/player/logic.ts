// The player's decisions that don't need a player (android/.../ui/player/PlayerLogic.kt, web/js/chapters.js,
// web/js/markers.js, web/js/subtitle-choice.js). Pure functions, tested in Jest.

import {AudioTrack, Chapter, Marker, PlaybackInfo, Quality, SubtitleTrack} from '../api/types';
import {channelsLabel, languageName, twoLetterLanguage} from '../ui/format';

/** The quality to ask for: what was picked for this place, else the original at home and the server's default away. */
export function chooseQuality(atHome: boolean, picked: string | null, remoteDefault: string): string {
  return picked ?? (atHome ? 'original' : remoteDefault);
}

/** The qualities to offer: those the server lists for the file (the original and presets below it), else all. */
export function offeredQualities(all: Quality[], forFile: string[] | undefined): Quality[] {
  return forFile && forFile.length > 0 ? all.filter(q => forFile.includes(q.id)) : all;
}

/** Until the server's list (GET /api/qualities) arrives. */
export const DEFAULT_QUALITIES: Quality[] = [
  {id: 'original', label: 'Original'},
  {id: '8m-1080', label: '1080p · 8 Mbps'},
  {id: '4m-720', label: '720p · 4 Mbps'},
  {id: '2m-720', label: '720p · 2 Mbps'},
  {id: '1500k-480', label: '480p · 1.5 Mbps'},
];

// ---------- subtitles (as web/js/subtitle-choice.js) ----------

/** A language tag as the server's codes list it: lower case, no region ("en-US" → "en"). */
export function plainLanguage(code: string | null | undefined): string {
  return String(code ?? '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
}

/** Whether two tracks' languages are the same, whichever codes their files use ("en" next to the video, "eng" in it). */
export function sameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = plainLanguage(a);
  return !!pa && twoLetterLanguage(pa) === twoLetterLanguage(plainLanguage(b));
}

/** Whether a track's language is one of the server's codes for a language. */
export function inCodes(code: string | null | undefined, codes: string[] | undefined): boolean {
  return !!code && (codes ?? []).includes(plainLanguage(code));
}

const SDH = /\bsdh\b|hearing[ -]impaired|\bcc\b/i;

/** Subtitles for the deaf and hard of hearing (sound effects too): last among a language's tracks. */
export function isSdh(t: SubtitleTrack): boolean {
  return SDH.test(t.title ?? '');
}

/** The track in a language to turn on (the full one before SDH, never a forced one), or null. */
export function preferredSubtitle(tracks: SubtitleTrack[], codes: string[] | undefined): SubtitleTrack | null {
  const inLanguage = tracks.filter(t => t.kind === 'text' && !t.forced && inCodes(t.language, codes));
  return inLanguage.find(t => !isSdh(t)) ?? inLanguage[0] ?? null;
}

/** What a pick in the player carries on to the next episode: off, or a language (null: whatever track there is). */
export type SubtitleWish = {off: true} | {off: false; language: string | null};

export interface SubtitleDefaultsLike {
  mode?: string;
  codes?: string[];
}

const knownLanguage = (code: string | null | undefined) => !!plainLanguage(code) && plainLanguage(code) !== 'und';

/**
 * The subtitle track to start with, or null for none, as the web player, the Android app and the Kodi add-on choose:
 * what was picked before carries on; mode "off": none; "always", or "foreign" while the sound is in another
 * language: the preferred language's track; else (and "forced") the forced track for the sound's language, or the
 * forced one marked default. The server already dropped forced flags it doesn't believe.
 */
export function chooseSubtitle(
  tracks: SubtitleTrack[],
  audioLanguage: string | null | undefined,
  wish: SubtitleWish | null,
  defaults: SubtitleDefaultsLike | null | undefined,
): SubtitleTrack | null {
  const text = tracks.filter(t => t.kind === 'text' && t.url);
  if (wish?.off) return null;
  if (wish) {
    const same = text.filter(t => sameLanguage(t.language, wish.language));
    const pick = same.find(t => !t.forced) ?? same[0] ?? (wish.language ? null : text.find(t => !t.forced)) ?? null;
    if (pick) return pick;
  }
  const mode = defaults?.mode || 'forced';
  if (mode === 'off') return null;
  const codes = defaults?.codes ?? [];
  if (mode === 'always' || (mode === 'foreign' && knownLanguage(audioLanguage) && !inCodes(audioLanguage, codes))) {
    const pick = preferredSubtitle(text, codes);
    if (pick) return pick;
  }
  const forced = text.filter(t => t.forced);
  return forced.find(t => sameLanguage(t.language, audioLanguage)) ?? forced.find(t => t.isDefault) ?? null;
}

// ---------- chapters (web/js/chapters.js) ----------

/** Back within this many seconds of a chapter's start goes to the chapter before; later, to the start of its own. */
export const CHAPTER_RESTART_SECONDS = 3;
// A position this little before a chapter's start counts as in it: a seek lands a moment either side.
const CHAPTER_SLACK = 0.5;

/** The chapters worth buttons: in order, and at least two of them (else none). */
export function usableChapters(list: Chapter[] | null | undefined): Chapter[] {
  const chapters = (list ?? []).filter(c => Number.isFinite(c.start)).sort((a, b) => a.start - b.start);
  return chapters.length >= 2 ? chapters : [];
}

/** The chapter playing at a position (its index), or -1 before the first. */
export function chapterIndex(chapters: Chapter[], position: number): number {
  for (let i = chapters.length - 1; i >= 0; i--) if (chapters[i].start <= position + CHAPTER_SLACK) return i;
  return -1;
}

export interface ChapterTarget {
  index: number;
  start: number;
}

/** Where "next chapter" goes, or null in the last chapter. */
export function nextChapter(chapters: Chapter[], position: number): ChapterTarget | null {
  const index = chapters.findIndex(c => c.start > position + CHAPTER_SLACK);
  return index < 0 ? null : {index, start: chapters[index].start};
}

/** Where "previous chapter" goes: the start of the chapter playing, or of the one before it just after a start. */
export function previousChapter(chapters: Chapter[], position: number): ChapterTarget {
  const i = chapterIndex(chapters, position);
  if (i < 0) return {index: 0, start: 0};
  const index = i > 0 && position - chapters[i].start < CHAPTER_RESTART_SECONDS ? i - 1 : i;
  return {index, start: chapters[index].start};
}

// Titles that only repeat the number or the time ("Chapter 03", "Chapitre 3", "12", "00:05:12.000") say nothing new.
const PLAIN_CHAPTER_TITLE = /^(?:\p{L}+\.?\s*)?\d+$|^\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?$/u;

/** A chapter's own title, or null when it has none worth showing. */
export function chapterTitle(c: Chapter): string | null {
  const t = c.title?.trim();
  return t && !PLAIN_CHAPTER_TITLE.test(t) ? t : null;
}

/** "Chapter 3 of 12 · The Heist" (the title only when it says something). */
export function chapterLabel(chapters: Chapter[], index: number): string {
  const title = chapterTitle(chapters[index]);
  return `Chapter ${index + 1} of ${chapters.length}${title ? ` · ${title}` : ''}`;
}

// ---------- Skip intro and Up next at the end credits (web/js/markers.js) ----------

/** An intro or end credits worth a button, in seconds of the film. */
export interface Segment {
  type: string;
  start: number;
  end: number;
}

const SEGMENT_MIN_SECONDS = 10;

/** The markers worth a button: an intro or credits of 10 s or more, inside the file, in order. */
export function usableMarkers(list: Marker[] | null | undefined, duration: number | null | undefined): Segment[] {
  const d = duration != null && duration > 0 ? duration : Infinity;
  return (list ?? [])
    .filter(m => (m.type === 'intro' || m.type === 'credits') && Number.isFinite(m.start) && Number.isFinite(m.end))
    .map(m => ({type: m.type, start: Math.max(0, m.start), end: Math.min(m.end, d)}))
    .filter(m => m.end - m.start >= SEGMENT_MIN_SECONDS && m.start < d)
    .sort((a, b) => a.start - b.start);
}

/** What players do at an intro (button | auto | off) and the credits (upnext | off), as the server says. */
export interface MarkerModes {
  intro: string;
  credits: string;
}

export const DEFAULT_MARKER_MODES: MarkerModes = {intro: 'button', credits: 'upnext'};

/**
 * The marker to show a button for at a position (seconds of the film), or null: from half a second before it starts
 * until a second before it ends, unless its kind is off or the viewer dismissed it.
 */
export function segmentAt(
  markers: Segment[],
  position: number,
  modes: MarkerModes,
  dismissed: Set<string>,
): Segment | null {
  return (
    markers.find(m => {
      const mode = m.type === 'intro' ? modes.intro : modes.credits;
      return mode !== 'off' && !dismissed.has(m.type) && position >= m.start - 0.5 && position < m.end - 1;
    }) ?? null
  );
}

/** Going back to before a dismissed marker (more than 2 s before its start) brings its button back. */
export function undismiss(markers: Segment[], position: number, dismissed: Set<string>): void {
  for (const m of markers) if (dismissed.has(m.type) && position < m.start - 2) dismissed.delete(m.type);
}

/** The button's words: Skip intro, or at the credits Play next episode (Up next showing) or Skip credits. */
export function segmentLabel(type: string, hasNext: boolean): string {
  if (type === 'intro') return 'Skip intro';
  return hasNext ? 'Play next episode' : 'Skip credits';
}

// ---------- the seek bar's bands (as the web player's: renderMarkers, and its seek bar's tooltip) ----------

/** A stretch of the seek bar, as shares of its length (0 at the start, 1 at the end). */
export interface BarSpan {
  from: number;
  to: number;
}

/** The intro and end credits ([usableMarkers]) as stretches of the seek bar: none without a duration. */
export function markerSpans(markers: Segment[], duration: number | null | undefined): BarSpan[] {
  if (duration == null || !Number.isFinite(duration) || duration <= 0) return [];
  const share = (t: number) => Math.min(1, Math.max(0, t / duration));
  return markers.map(m => ({from: share(m.start), to: share(m.end)})).filter(s => s.to > s.from);
}

/** "Intro" or "Credits" while the position is in one of them (said beside the time), else null. */
export function markerNameAt(markers: Segment[], position: number): string | null {
  const m = markers.find(x => position >= x.start && position < x.end);
  return m ? (m.type === 'intro' ? 'Intro' : 'Credits') : null;
}

/**
 * What's said beside the time: "Intro" or "Credits" while in one, else the name of the chapter playing when it has one
 * of its own, as the web player's seek bar says.
 */
export function placeNameAt(markers: Segment[], chapters: Chapter[], position: number): string | null {
  const c = chapters[chapterIndex(chapters, position)];
  return markerNameAt(markers, position) ?? (c ? chapterTitle(c) : null);
}

// ---------- delays (the web player's sync offsets: positive = later, negative = earlier) ----------

/** The steps the buttons move the sound and the subtitles by (ms): subtitles made for another copy can be far out. */
export const SOUND_STEPS = [-50, -10, 10, 50];
export const SUBTITLE_STEPS = [-1000, -50, 50, 1000];

/** "−50", "+1 s" */
export function stepLabel(step: number): string {
  const n = Math.abs(step);
  return `${step > 0 ? '+' : '−'}${n % 1000 === 0 ? `${n / 1000} s` : n}`;
}

/** "0 ms", "+350 ms", "−1.5 s" (seconds from a second up). */
export function delayLabel(ms: number): string {
  if (ms === 0) return '0 ms';
  const n = Math.abs(ms);
  return `${ms > 0 ? '+' : '−'}${n < 1000 ? `${n} ms` : `${Math.floor(n / 10) / 100} s`}`;
}

/** "+350 ms · sound later" (what: sound or subtitles). */
export function delayText(ms: number, what: string): string {
  return ms === 0 ? '0 ms' : `${delayLabel(ms)} · ${what} ${ms > 0 ? 'later' : 'earlier'}`;
}

// ---------- trouble ----------

/** What to do about a playback error. */
export type Recovery = 'convert' | 'reconnect' | 'restart' | 'fail';

// The player's MediaError codes (the HTML ones).
export const MEDIA_ERR_ABORTED = 1;
export const MEDIA_ERR_NETWORK = 2;
export const MEDIA_ERR_DECODE = 3;
export const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

/**
 * A file the TV can't decode or read after all is converted (once); a dropped connection finds a route and carries
 * on; a conversion the server lost (an expired session) is asked for again.
 */
export function recoveryFor(code: number | null | undefined, converted: boolean, forced: boolean): Recovery {
  switch (code) {
    case MEDIA_ERR_DECODE:
    case MEDIA_ERR_SRC_NOT_SUPPORTED:
      if (!converted && !forced) return 'convert';
      return converted ? 'restart' : 'fail';
    case MEDIA_ERR_NETWORK:
      return 'reconnect';
    default:
      return 'fail';
  }
}

/** How close to the end an error reading the file counts as its end ([errorAtTheEnd]), in seconds. */
export const END_SLACK_S = 15;

/**
 * Whether a playback error is really the end of the file: some files carry a few bytes after their last frame, or
 * stop part-way through a block, and players fail there. Within the last 15 s it's taken as the end (marked watched,
 * the next episode follows), as the Android app does.
 */
export function errorAtTheEnd(
  code: number | null | undefined,
  positionS: number,
  durationS: number | null | undefined,
): boolean {
  if (durationS == null || durationS <= 0) return false;
  return code !== MEDIA_ERR_ABORTED && positionS >= durationS - END_SLACK_S;
}

/**
 * Whether a file played as it is has gone on long enough without a picture to give up on it (the web player's and
 * the Android app's check): a player may play a file whose picture it can't decode as sound alone. Only time spent
 * playing counts, and seeking back starts again.
 */
export class PictureWatch {
  private fromS = -1;
  private lastS = -1;
  constructor(private readonly waitS = 3) {}

  /**
   * Fed every half second or more often until the first frame is shown; true once [waitS] of the file has played
   * without one. A jump either way (a seek, or the start from a resume point) starts the wait again.
   */
  noPicture(playing: boolean, positionS: number): boolean {
    if (!playing) {
      this.fromS = -1;
      return false;
    }
    const jumped = positionS < this.lastS || positionS - this.lastS > PICTURE_JUMP_S;
    this.lastS = positionS;
    if (this.fromS < 0 || jumped) {
      this.fromS = positionS;
      return false;
    }
    return positionS - this.fromS >= this.waitS;
  }
}

/** More than this between two looks at the position is a jump, not playing (looks come every half second or less). */
const PICTURE_JUMP_S = 2;

// ---------- words ----------

/** "AC3" for ac3 and the like (the server's codec names). */
export function codecName(codec: string | null | undefined): string | null {
  switch (codec) {
    case null:
    case undefined:
    case '':
      return null;
    case 'eac3':
      return 'E-AC3';
    case 'truehd':
      return 'TrueHD';
    case 'opus':
      return 'Opus';
    case 'vorbis':
      return 'Vorbis';
    case 'subrip':
      return 'SRT';
    case 'hdmv_pgs_subtitle':
      return 'PGS';
    case 'dvd_subtitle':
      return 'VobSub';
    case 'webvtt':
      return null;
    default:
      return codec.startsWith('pcm_') ? 'PCM' : codec.toUpperCase();
  }
}

const distinct = (parts: (string | null | undefined | false)[]) =>
  parts.filter((p, i, all): p is string => !!p && all.indexOf(p) === i);

/** A track's language and title: the title alone when it already names the language ("English (SDH)"). */
function trackNameParts(language: string | null | undefined, title: string | null | undefined): string[] {
  const lang = languageName(language) ?? 'Unknown language';
  const t = title?.trim();
  if (!t) return [lang];
  return t.toLowerCase().startsWith(lang.toLowerCase()) ? [t] : [lang, t];
}

/** "English · Commentary · AC3 · 5.1" */
export function audioLabel(a: AudioTrack): string {
  return distinct([...trackNameParts(a.language, a.title), codecName(a.codec), channelsLabel(a.channels)]).join(' · ');
}

/** "English (SDH) · Forced · File", "Czech · Čeština" */
export function subtitleLabel(s: SubtitleTrack): string {
  return distinct([...trackNameParts(s.language, s.title), s.forced && 'Forced', s.external && 'File']).join(' · ');
}

/**
 * One line for the top bar: how the item is being played, and why it's converted. In a stream with the file's own picture
 * only the sound can be different: that's said, with its reason (the file around them is nobody's concern).
 */
export function playbackSummary(info: PlaybackInfo, qualityLabel: string | null): string {
  const q = qualityLabel ? ` · ${qualityLabel}` : '';
  if (info.mode !== 'hls') return `Direct play${q}`;
  const reasons = info.reasons ?? [];
  if (info.videoCopy) {
    if (info.audioIndex === null) return 'Original picture';
    if (info.audioCopy) return 'Original picture and sound';
    const why = reasons.filter(r => !r.endsWith(' container') && !r.startsWith('MKV '));
    return `Original picture, stereo sound${why.length > 0 ? ` (${why.join(', ')})` : ''}`;
  }
  return `Converting${q}${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}`;
}

/**
 * Where the film is after a jump, until the player's clock can be believed again. Vega says a jump is done (`seeked`)
 * at once, and while it then waits for the stream its clock goes back to where it was before: 94 s for five seconds
 * after a jump from 94 s to 10 s (the Fire TV Stick 4K Select, 15 December 2026), which was then saved as the place.
 * So the place is the one asked for until the clock runs on near it, or has run on somewhere else for a while (the
 * player settled there after all).
 */
export class JumpWatch {
  private target: number | null = null;
  private last = 0;
  private elsewhere = 0;
  constructor(private readonly giveUpLooks: number) {}

  jump(to: number): void {
    this.target = to;
    this.last = to;
    this.elsewhere = 0;
  }

  clear(): void {
    this.target = null;
  }

  /** The player's clock, looked at every quarter second. */
  look(positionS: number): void {
    if (this.target == null) return;
    const step = positionS - this.last;
    this.last = positionS;
    if (step <= 0 || step >= JUMP_STEP_S) return; // waiting, or the clock itself jumped
    if (Math.abs(positionS - this.target) <= JUMP_NEAR_S || ++this.elsewhere >= this.giveUpLooks) this.target = null;
  }

  /** Where the film is, given what the clock says. */
  position(clockS: number): number {
    return this.target ?? clockS;
  }
}

/** The clock running on between two looks moves less than this. */
const JUMP_STEP_S = 1;
/** This near the place asked for is there (a jump may land on the picture's nearest keyframe). */
const JUMP_NEAR_S = 5;

/**
 * No progress while it should be playing. Vega's player sends no "waiting" when the network goes, nor an error (its
 * HLS reader retries quietly for ever), so after a moment a spinner shows, and after a while it's taken as a lost
 * connection. One look per tick: idle (not meant to play), moving, waiting, or stalled (once, then counted afresh).
 */
export class StallWatch {
  private last = -1;
  private still = 0;
  constructor(private readonly spinnerLooks: number, private readonly giveUpLooks: number) {}
  look(shouldPlay: boolean, position: number): 'idle' | 'moving' | 'waiting' | 'stalled' {
    if (!shouldPlay || Math.abs(position - this.last) > 0.01) {
      this.last = position;
      this.still = 0;
      return shouldPlay ? 'moving' : 'idle';
    }
    this.still++;
    if (this.still >= this.giveUpLooks) {
      this.still = 0;
      return 'stalled';
    }
    return this.still >= this.spinnerLooks ? 'waiting' : 'moving';
  }
}
