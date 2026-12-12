// The server's WebVTT subtitles, read for the app to draw itself over the picture: Vega's own caption view draws a
// track only if it's added before the video starts, can't turn one off again and sizes it for the whole screen (the
// spike of 10-11 December), so the player shows the cues in a Text of its own, as the web player does.

/** A stretch of a cue's line in one style. */
export interface Span {
  text: string;
  italic?: boolean;
  bold?: boolean;
}

export interface Cue {
  /** Seconds of the film. */
  start: number;
  end: number;
  /** Its lines, each in spans. */
  lines: Span[][];
  /** Placed at the top of the picture (WebVTT "line:0" and the like, e.g. signs over a speaker's subtitle). */
  top: boolean;
}

/** "01:02:03.456" or "02:03.456" (a comma also taken) in seconds; NaN when it isn't a time. */
export function parseTime(s: string): number {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!m) return NaN;
  const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
}

const ENTITIES: Record<string, string> = {amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '‎', rlm: '‏'};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // A number past Unicode's (a damaged file) is left as it is: fromCodePoint would throw, losing the whole file.
      return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** One line of cue text in styled spans: <i> and <b> kept, other tags (<c>, <v>, <u>, <font>, timestamps) dropped. */
export function parseLine(line: string): Span[] {
  const spans: Span[] = [];
  let italic = 0;
  let bold = 0;
  for (const part of line.split(/(<[^>]*>)/)) {
    if (!part) continue;
    const tag = /^<(\/?)([a-z]+)?[^>]*>$/i.exec(part);
    if (tag) {
      const closing = tag[1] === '/';
      const name = (tag[2] ?? '').toLowerCase();
      if (name === 'i') italic = Math.max(0, italic + (closing ? -1 : 1));
      if (name === 'b') bold = Math.max(0, bold + (closing ? -1 : 1));
      continue;
    }
    const text = decodeEntities(part);
    const last = spans[spans.length - 1];
    if (last && !!last.italic === italic > 0 && !!last.bold === bold > 0) last.text += text;
    else spans.push({text, ...(italic > 0 ? {italic: true} : {}), ...(bold > 0 ? {bold: true} : {})});
  }
  return spans;
}

/** Whether a cue's settings put it at the top ("line:0", "line:10%", a low line number). */
function placedAtTop(settings: string): boolean {
  const m = /(?:^|\s)line:(-?\d+(?:\.\d+)?)(%?)/.exec(settings);
  if (!m) return false;
  const n = Number(m[1]);
  return m[2] === '%' ? n < 40 : n >= 0 && n < 4;
}

/** The cues of a WebVTT file, in order of their start; blocks that aren't cues (NOTE, STYLE, REGION) left out. */
export function parseVtt(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text.replace(/^﻿/, '').split(/\r?\n\r?\n+/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) continue;
    const [from, rest = ''] = lines[at].split('-->');
    const [to, ...settings] = rest.trim().split(/\s+/);
    const start = parseTime(from);
    const end = parseTime(to ?? '');
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const body = lines
      .slice(at + 1)
      .map(parseLine)
      .filter(spans => spans.some(s => s.text.trim().length > 0));
    if (body.length === 0) continue;
    cues.push({start, end, lines: body, top: placedAtTop(settings.join(' '))});
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** The cues showing at a time (seconds of the film): usually one, sometimes one at the top and one below. */
export function cuesAt(cues: Cue[], t: number): Cue[] {
  // The last cue starting at or before t, found by halving; overlapping cues lie just before it.
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  const out: Cue[] = [];
  for (let i = lo - 1; i >= 0 && i >= lo - 20; i--) if (t < cues[i].end) out.unshift(cues[i]);
  return out;
}
