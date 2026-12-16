// How the app words things, as the Android app does (ui/common/Common.kt, ui/components/Cards.kt, ui/item and
// ui/person): durations, positions, "watched by" lines, a film's file details. Pure functions, tested in Jest.

import {Item, ItemDetails, MediaInfo, PersonInfo, SearchResults, User, Version} from '../api/types';

/** "1 h 52 min", "45 min"; never "0 min" for something that isn't over. */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || seconds <= 0) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** "12:34", "1:02:03". */
export function formatPosition(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/**
 * The player's clock, as the Android app's (Media3's): minutes always two figures ("00:09", "12:30"), hours when there
 * are any ("1:02:03").
 */
export function playerTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const two = (n: number) => String(n).padStart(2, '0');
  const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

/** "just now", "12 min ago", "3 hr ago", "yesterday", "5 days ago" (as the web app says it). */
export function timeAgo(ms: number, now: number = Date.now()): string {
  const s = Math.floor((now - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 2 * 86400) return 'yesterday';
  return `${Math.floor(s / 86400)} days ago`;
}

/** "4.2 GB", "350 MB". */
export function formatSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** "8.4 Mbps". */
export function formatBitrate(bps: number): string {
  return `${(bps / 1e6).toFixed(1)} Mbps`;
}

/**
 * Where to start: the resume point, unless it's within the last 30 s. A watched item that's being watched again has
 * one too (the server keeps the watched mark and saves positions from 30 s on).
 */
export function resumePoint(item: Item): number {
  const pos = item.state?.position ?? 0;
  const duration = item.duration;
  if (duration == null) return Math.max(0, pos);
  return pos > 0 && pos < duration - 30 ? pos : 0;
}

/** 0..1 of the way through, for a progress bar; 0 when unstarted or finished. */
export function progressOf(item: Item): number {
  const d = item.duration;
  if (!d || d <= 0 || item.state?.watched) return 0;
  return Math.min(1, Math.max(0, (item.state?.position ?? 0) / d));
}

/** Watched for a movie or episode; everything watched for a show or season. */
export function isWatched(item: Item): boolean {
  if (item.type === 'show' || item.type === 'season') {
    const leaves = item.leafCount ?? 0;
    return leaves > 0 && (item.viewedLeafCount ?? 0) >= leaves;
  }
  return !!item.state?.watched;
}

/** How many of a show's or season's episodes are unwatched (its badge). */
export function unwatchedCount(item: Item): number {
  if (item.type !== 'show' && item.type !== 'season') return 0;
  return Math.max(0, (item.leafCount ?? 0) - (item.viewedLeafCount ?? 0));
}

/** "S2 · E5" (or "S2 · E5–6") for episodes. */
export function episodeLabel(item: Item): string | null {
  if (item.type !== 'episode' || item.seasonNumber == null || item.episodeNumber == null) return null;
  return `S${item.seasonNumber} · E${item.episodeNumber}${item.episodeEnd != null ? `–${item.episodeEnd}` : ''}`;
}

/** A poster's title: a season's or an episode's show when known (Home's rows: the show is what's recognised). */
export function posterTitle(item: Item): string {
  if ((item.type === 'season' || item.type === 'episode') && item.show?.title) return item.show.title;
  return item.title;
}

/** The line under a card's title. */
export function defaultSubtitle(item: Item, now: number = Date.now()): string {
  if (item.watchedBy && item.watchedBy.length > 0) return watchedByLine(item, now);
  if (item.newCount != null) return `${item.newCount} new`;
  // With the show's name as the title (home rows) the season's name goes below; on a show's page, its size.
  if (item.type === 'season' && item.show) return item.title;
  if (item.type === 'season') return item.leafCount != null ? plural(item.leafCount, 'episode') : '';
  // With the show's name as the title (Continue Watching), which episode goes below.
  if (item.type === 'episode' && item.show) return [episodeLabel(item), item.title].filter(Boolean).join(' · ');
  if (item.type === 'episode') return episodeLabel(item) ?? item.title;
  if (item.type === 'show' && item.childCount != null) return plural(item.childCount, 'season');
  if (item.tmdbId != null && !item.id) return comingLine(item);
  return item.year != null ? String(item.year) : '';
}

/** Under a title in Home's Coming soon: what it is and the day it's out, "TV show · 25 Dec". */
export function comingLine(item: Item): string {
  const day = /^\d{4}-/.test(item.airDate ?? '') ? formatDay(item.airDate!).replace(/ \d{4}$/, '') : null;
  return [item.type === 'show' ? 'TV show' : 'Movie', day].filter(Boolean).join(' · ');
}

/** A wide card's two lines: the show (or the title), then which episode. */
export function landscapeLines(item: Item): [string, string] {
  const title = item.show?.title ?? item.title;
  if (item.type !== 'episode') return [title, defaultSubtitle(item)];
  if (item.show) return [title, [episodeLabel(item), item.title].filter(Boolean).join(' · ')];
  return [title, episodeLabel(item) ?? ''];
}

/** "sam", "sam and jo", "sam and 2 others". */
export function watchedByNames(names: string[]): string {
  return names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(' and ');
}

/** "sam · 2 days ago" in one line. */
export function watchedByLine(item: Item, now: number = Date.now()): string {
  return [watchedByNames(item.watchedBy ?? []) || null, item.watchedAt != null ? timeAgo(item.watchedAt, now) : null]
    .filter(Boolean)
    .join(' · ');
}

/** Who watched a "Watched by Others" card, with their pictures; older servers send the names alone. */
export function watchedByPeople(item: Item): User[] {
  if (item.watchedByUsers && item.watchedByUsers.length > 0) return item.watchedByUsers;
  return (item.watchedBy ?? []).map((username, i) => ({id: -1 - i, username}));
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "1 title", "42 titles". */
export function countLabel(n: number): string {
  return plural(n, 'title');
}

/** "JD" for John Doe. */
export function initials(name: string): string {
  return name
    .split(' ')
    .filter(w => w.length > 0)
    .slice(0, 2)
    .map(w => w.charAt(0).toUpperCase())
    .join('');
}

// ---------- item pages ----------

/** The line under an item page's title: year, size, duration, rating. */
export function metaLine(d: ItemDetails): string {
  const i = d.item;
  const parts: string[] = [];
  if (i.type === 'episode') {
    const label = episodeLabel(i);
    if (label) parts.push(label);
    if (i.airDate) parts.push(i.airDate);
  } else if (i.type === 'season') {
    if (i.leafCount != null) parts.push(plural(i.leafCount, 'episode'));
  } else if (i.comingOn) {
    parts.push(`Coming ${formatDay(i.comingOn)}`);
  } else if (i.type === 'show') {
    if (i.year != null) parts.push(String(i.year));
    if (i.childCount != null) parts.push(plural(i.childCount, 'season'));
  } else if (i.year != null) {
    parts.push(String(i.year));
  }
  if (i.type === 'movie' || i.type === 'episode') {
    const dur = formatDuration(i.duration);
    if (dur) parts.push(dur);
  }
  if (i.contentRating) parts.push(i.contentRating);
  if (i.rating != null && i.rating > 0) parts.push(`★ ${i.rating.toFixed(1)}`);
  return parts.join(' · ');
}

/** The page's title in its top line: a season's or an episode's show. */
export function pageTitle(d: ItemDetails): string {
  return d.item.type === 'season' || d.item.type === 'episode' ? d.show?.title ?? d.item.title : d.item.title;
}

/** The picture quality badges: one per copy of a film with more than one, best first. */
export function qualityLabels(item: Item): string[] {
  if (item.versions && item.versions.length > 0) return [...new Set(item.versions.map(v => v.label))];
  return item.videoResolution ? [item.videoResolution] : [];
}

/** "52 min left" for something started. */
export function remaining(item: Item): string | null {
  const d = item.duration;
  if (d == null || progressOf(item) <= 0) return null;
  const left = formatDuration(d - (item.state?.position ?? 0));
  return left ? `${left} left` : null;
}

/** The artwork behind an item's page: an episode's own picture, a season's show's, else the item's backdrop. */
export function backdropOf(d: ItemDetails): string | null {
  const i = d.item;
  if (i.type === 'episode') return i.images?.thumb ?? i.images?.backdrop ?? null;
  if (i.type === 'season') return d.show?.images?.backdrop ?? i.images?.backdrop ?? null;
  return i.images?.backdrop ?? null;
}

/** A copy's picture, sound, file type, size and bitrate on one line. */
export function versionDetails(v: Version): string {
  return [
    v.width != null && v.height != null ? `${v.width}×${v.height}` : null,
    v.videoCodec?.toUpperCase(),
    v.audioCodec?.toUpperCase(),
    v.container?.toUpperCase(),
    v.fileSize != null ? formatSize(v.fileSize) : null,
    v.bitrate != null ? formatBitrate(v.bitrate) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A file's details as label → value lines (Video, Audio, Subtitles, Container). */
export function fileDetails(media: MediaInfo): [string, string][] {
  const lines: [string, string][] = [];
  const v = media.video;
  if (v) {
    const video = [
      v.codec?.toUpperCase(),
      v.width != null && v.height != null ? `${v.width}×${v.height}` : null,
      v.bitDepth != null && v.bitDepth > 8 ? `${v.bitDepth}-bit` : null,
      v.hdr?.toUpperCase(),
    ]
      .filter(Boolean)
      .join(' · ');
    if (video) lines.push(['Video', video]);
  }
  const audio = media.audio ?? [];
  if (audio.length > 0) {
    lines.push([
      'Audio',
      audio
        .map(a =>
          [languageName(a.language), a.codec?.toUpperCase(), channelsLabel(a.channels), a.title].filter(Boolean).join(' · '),
        )
        .join('\n'),
    ]);
  }
  const subs = [...(media.subtitles ?? []), ...(media.external ?? [])];
  if (subs.length > 0) {
    lines.push([
      'Subtitles',
      subs.map(s => trackName(languageName(s.language), s.title)).join(', '),
    ]);
  }
  const container = [
    media.container?.toUpperCase(),
    media.fileSize != null ? formatSize(media.fileSize) : null,
    media.bitrate != null ? formatBitrate(media.bitrate) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  if (container) lines.push(['Container', container]);
  return lines;
}

/** A subtitle track's name: its language and title, or the title alone when it already says the language. */
export function trackName(language: string | null, title: string | null | undefined): string {
  const t = title?.trim();
  if (!language) return t || 'Unknown';
  if (!t) return language;
  return t.toLowerCase().startsWith(language.toLowerCase()) ? t : `${language} ${t}`;
}

export function channelsLabel(n: number | null | undefined): string | null {
  switch (n) {
    case null:
    case undefined:
    case 0:
      return null;
    case 1:
      return 'Mono';
    case 2:
      return 'Stereo';
    case 6:
      return '5.1';
    case 8:
      return '7.1';
    default:
      return `${n} ch`;
  }
}

// The languages files usually have, by their two-letter codes (Vega's JavaScript has no list of its own).
const LANGUAGES: Record<string, string> = {
  ar: 'Arabic', bg: 'Bulgarian', bn: 'Bengali', ca: 'Catalan', cs: 'Czech', cy: 'Welsh', da: 'Danish', de: 'German',
  el: 'Greek', en: 'English', es: 'Spanish', et: 'Estonian', eu: 'Basque', fa: 'Persian', fi: 'Finnish',
  fil: 'Filipino', fr: 'French', ga: 'Irish', gl: 'Galician', he: 'Hebrew', hi: 'Hindi', hr: 'Croatian',
  hu: 'Hungarian', hy: 'Armenian', id: 'Indonesian', is: 'Icelandic', it: 'Italian', ja: 'Japanese', ka: 'Georgian',
  kn: 'Kannada', ko: 'Korean', lt: 'Lithuanian', lv: 'Latvian', mk: 'Macedonian', ml: 'Malayalam', mr: 'Marathi',
  ms: 'Malay', my: 'Burmese', nb: 'Norwegian Bokmål', nl: 'Dutch', nn: 'Norwegian Nynorsk', no: 'Norwegian',
  pa: 'Punjabi', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sk: 'Slovak', sl: 'Slovenian',
  sq: 'Albanian', sr: 'Serbian', sv: 'Swedish', sw: 'Swahili', ta: 'Tamil', te: 'Telugu', th: 'Thai', tl: 'Tagalog',
  tr: 'Turkish', uk: 'Ukrainian', ur: 'Urdu', vi: 'Vietnamese', zh: 'Chinese', bo: 'Tibetan', eo: 'Esperanto',
  la: 'Latin', zu: 'Zulu', af: 'Afrikaans', am: 'Amharic', az: 'Azerbaijani', be: 'Belarusian', bs: 'Bosnian',
  gu: 'Gujarati', kk: 'Kazakh', km: 'Khmer', lo: 'Lao', mn: 'Mongolian', ne: 'Nepali', si: 'Sinhala', so: 'Somali',
  uz: 'Uzbek', yi: 'Yiddish',
};

// Three-letter codes (ISO 639-2, both the bibliographic and the terminology forms) for the same languages.
const THREE_LETTER: Record<string, string> = {
  ara: 'ar', bul: 'bg', ben: 'bn', cat: 'ca', cze: 'cs', ces: 'cs', wel: 'cy', cym: 'cy', dan: 'da', ger: 'de',
  deu: 'de', gre: 'el', ell: 'el', eng: 'en', spa: 'es', est: 'et', baq: 'eu', eus: 'eu', per: 'fa', fas: 'fa',
  fin: 'fi', fil: 'fil', fre: 'fr', fra: 'fr', gle: 'ga', glg: 'gl', heb: 'he', hin: 'hi', hrv: 'hr', scr: 'hr',
  hun: 'hu', arm: 'hy', hye: 'hy', ind: 'id', ice: 'is', isl: 'is', ita: 'it', jpn: 'ja', geo: 'ka', kat: 'ka',
  kan: 'kn', kor: 'ko', lit: 'lt', lav: 'lv', mac: 'mk', mkd: 'mk', mal: 'ml', mar: 'mr', may: 'ms', msa: 'ms',
  bur: 'my', mya: 'my', nob: 'nb', dut: 'nl', nld: 'nl', nno: 'nn', nor: 'no', pan: 'pa', pol: 'pl', por: 'pt',
  rum: 'ro', ron: 'ro', rus: 'ru', slo: 'sk', slk: 'sk', slv: 'sl', alb: 'sq', sqi: 'sq', srp: 'sr', scc: 'sr',
  swe: 'sv', swa: 'sw', tam: 'ta', tel: 'te', tha: 'th', tgl: 'tl', tur: 'tr', ukr: 'uk', urd: 'ur', vie: 'vi',
  chi: 'zh', zho: 'zh', tib: 'bo', bod: 'bo', epo: 'eo', lat: 'la', zul: 'zu', afr: 'af', amh: 'am', aze: 'az',
  bel: 'be', bos: 'bs', guj: 'gu', kaz: 'kk', khm: 'km', lao: 'lo', mon: 'mn', nep: 'ne', sin: 'si', som: 'so',
  uzb: 'uz', yid: 'yi',
};

/** The two-letter code for a language's code ("eng", "ger" or "deu" → "en", "de"); other codes as they are. */
export function twoLetterLanguage(code: string): string {
  const base = code.trim().toLowerCase().split('-')[0];
  return base.length === 3 ? THREE_LETTER[base] ?? base : base;
}

/** "English" for en, eng or en-GB; the code itself (upper case) when unknown; null for none or "und". */
export function languageName(code: string | null | undefined): string | null {
  const c = code?.trim().toLowerCase();
  if (!c || c === 'und') return null;
  return LANGUAGES[twoLetterLanguage(c)] ?? c.toUpperCase();
}

// ---------- search ----------

export function nothingFound(r: SearchResults): boolean {
  return !r.movies?.length && !r.shows?.length && !r.episodes?.length && !r.people?.length;
}

// ---------- person pages ----------

/** "2 movies on this server", "1 movie and 1 show on this server", "No movies on this server". */
export function hereLine(items: Item[]): string {
  const movies = items.filter(i => i.type === 'movie').length;
  const shows = items.length - movies;
  const parts = [movies > 0 ? plural(movies, 'movie') : null, shows > 0 ? plural(shows, 'show') : null].filter(Boolean);
  return parts.length === 0 ? 'No movies on this server' : `${parts.join(' and ')} on this server`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "30 May 1971" for 1971-05-30 (the date as it is: no time zone moves it a day). */
export function formatDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return iso;
  return `${Number(m[3])} ${MONTHS[month - 1]} ${m[1]}`;
}

/** "28 Oct 2026" for a moment in epoch milliseconds, on this TV's clock. */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Born 30 May 1971 (age 55)", "in Queens, New York, USA", "Died …": whatever TMDB knows. */
export function factLines(info: PersonInfo): string[] {
  const lines: string[] = [];
  const age = info.age;
  if (info.birthday) {
    lines.push(`Born ${formatDay(info.birthday)}${age != null && !info.deathday ? ` (age ${age})` : ''}`);
  }
  if (info.birthplace) lines.push(info.birthday ? `in ${info.birthplace}` : `Born in ${info.birthplace}`);
  if (info.deathday) lines.push(`Died ${formatDay(info.deathday)}${age != null ? ` (aged ${age})` : ''}`);
  return lines;
}

/** "1999 · as Neo", "2003 · Director". */
export function partLine(year?: number | null, role?: string | null, directed = false): string {
  return [year != null ? String(year) : null, role ? `as ${role}` : directed ? 'Director' : null]
    .filter(Boolean)
    .join(' · ');
}

/** What a person's page says about their movies that aren't on the server, when it doesn't list them. */
export function otherMoviesNote(name: string, status: string | undefined, count: number): string | null {
  switch (status) {
    case 'ok':
      return count === 0 ? `Every movie TMDB lists for ${name} is on this server.` : null;
    case 'failed':
      return 'Their other movies couldn’t be loaded from TMDB just now.';
    case 'unknown':
      return `TMDB has no movies listed for ${name}.`;
    default:
      return 'Their other movies are listed once the server has a TMDB API key (Settings → Metadata).';
  }
}

// ---------- pictures and icons ----------

const WIDTHS = [160, 240, 320, 480, 640, 960, 1280, 1920];

/** Adds Reelhouse's resize parameter; widths are rounded up to a few sizes so cached copies get reused. */
export function sizedImagePath(path: string, widthPx: number): string {
  const w = WIDTHS.find(x => x >= widthPx) ?? WIDTHS[WIDTHS.length - 1];
  return `${path}${path.includes('?') ? '&' : '?'}w=${w}`;
}

/** The icons a library can have: the server's names (server/libraries.js LIBRARY_ICONS, the web's icon names). */
export const LIBRARY_ICONS = [
  'film',
  'tv',
  'tvRecord',
  'tvOld',
  'tvFlat',
  'tvPlay',
  'clapperboard',
  'movieCamera',
  'trophy',
  'heart',
] as const;

export type LibraryIconName = (typeof LIBRARY_ICONS)[number];

/** The icon a library shows: its own, or its type's (a server from before icons, or a name this app doesn't know). */
export function libraryIconName(type: string, icon?: string | null): LibraryIconName {
  if (icon && (LIBRARY_ICONS as readonly string[]).includes(icon)) return icon as LibraryIconName;
  return type === 'show' ? 'tv' : 'film';
}

/** "7", or "7.1" for a sub-channel; null without a number. */
export function channelNumber(n: number | null | undefined): string | null {
  return n == null ? null : String(n);
}
