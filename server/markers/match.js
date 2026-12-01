// Finding an episode's intro and end credits by comparing its sound with other episodes of the show (Skip intro, Up
// next at the credits). Pure: given the audio fingerprints (ffmpeg's chromaprint muxer, raw: one 32-bit item every
// ITEM_SECONDS, each describing about 2.7 s of sound), it finds the stretches two episodes share, then for each
// episode the stretch most of its partners share with it.
//
// Two items "match" when at most MAX_BIT_DIFF of their 32 bits differ. A shared stretch is found at a time shift: the
// shifts come from items with exactly the same value in both (an inverted index), and at each shift matching items are
// gathered into dense cores (CORE_ITEMS long, CORE_SHARE of them matching), which are joined across short gaps (a
// voice over the theme). Items equal to the one before (silence, a held note) are left out: silence matches anything.

export const ITEM_SECONDS = 4096 / 3 / 11025; // chromaprint's step at 11025 Hz: 0.12384 s
// Where a stretch from item i0 to i1 is in seconds: from i0's time + START_OFFSET to i1's + END_OFFSET. Measured with
// made-up episodes (a tune between other tunes, test/markers-analysis.test.js): the start within about 0.3 s, the end
// a moment early rather than late, so skipping never cuts into what follows.
export const START_OFFSET = 0.7;
export const END_OFFSET = 1.1;
export const MAX_BIT_DIFF = 6;
export const CORE_ITEMS = 16;
export const CORE_SHARE = 0.6;
export const JOIN_GAP_ITEMS = 28; // 3.5 s
export const MIN_SECONDS = 15; // end credits (and anything shared, unless asked for less)
// Intros can be shorter: a 15 s studio logo or theme measures a little under, its edges trimmed. Not credits: a
// recurring 14 s jingle late in an episode would bring Up next minutes early (both seen on a real library).
export const INTRO_MIN_SECONDS = 12;
export const MAX_INTRO_SECONDS = 150;
export const COMMON_VALUE = 20; // an exact value found more often than this says nothing about the shift
export const TOP_SHIFTS = 8;
export const MIN_VOTES = 3;
export const MAX_PARTNERS = 4;
export const SNAP_SECONDS = 3;
export const CREDITS_TO_END = 20; // credits ending this close to the end of the file run to its end
// Two files of one episode (a second copy, another encode) share all their sound: they aren't compared with each other.
// Known by their numbers, or by sharing more of their start than an intro could be: most of it (COPY_SHARE), and
// longer than MAX_INTRO_SECONDS (so a short episode whose start is all intro isn't taken for a copy).
export const COPY_SHARE = 0.8;
// Bumped when the matching changes: every show's markers are worked out again from the stored fingerprints.
// 2: copies of an episode left out (audit of 30 November 2026). 3: intros from 12 s.
export const MATCH_VERSION = 3;

export function popcount(x) {
  let v = x >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Which items say nothing: the same as the item before (silence, a held note). */
export function staticItems(items) {
  const out = new Uint8Array(items.length);
  for (let i = 1; i < items.length; i++) if (items[i] === items[i - 1]) out[i] = 1;
  return out;
}

/** The time shifts (j − i, a's item i against b's item j) most worth trying, best first. */
function candidateShifts(a, b, staticA, staticB) {
  const index = new Map();
  for (let j = 0; j < b.length; j++) {
    if (staticB[j]) continue;
    const list = index.get(b[j]);
    if (list) list.push(j);
    else index.set(b[j], [j]);
  }
  const votes = new Map();
  for (let i = 0; i < a.length; i++) {
    if (staticA[i]) continue;
    const list = index.get(a[i]);
    if (!list || list.length > COMMON_VALUE) continue;
    for (const j of list) votes.set(j - i, (votes.get(j - i) || 0) + 1);
  }
  return [...votes.entries()]
    .filter(([, n]) => n >= MIN_VOTES)
    .sort((x, y) => y[1] - x[1] || Math.abs(x[0]) - Math.abs(y[0]))
    .slice(0, TOP_SHIFTS)
    .map(([shift]) => shift);
}

/** The stretches a and b share at one shift: [{ from, to, hits }] in a's items (to inclusive). */
function runsAtShift(a, b, staticA, staticB, shift, minSeconds) {
  const from = Math.max(0, -shift);
  const to = Math.min(a.length, b.length - shift); // exclusive
  if (to - from < CORE_ITEMS) return [];
  const hit = new Uint8Array(a.length);
  for (let i = from; i < to; i++) {
    const j = i + shift;
    if (!staticA[i] && !staticB[j] && popcount(a[i] ^ b[j]) <= MAX_BIT_DIFF) hit[i] = 1;
  }
  // Dense windows, each trimmed to its first and last match, merged where they touch or are close.
  const need = Math.ceil(CORE_ITEMS * CORE_SHARE);
  let count = 0;
  for (let i = from; i < from + CORE_ITEMS; i++) count += hit[i];
  const runs = [];
  let open = null;
  for (let w = from; w + CORE_ITEMS <= to; w++) {
    if (w > from) count += hit[w + CORE_ITEMS - 1] - hit[w - 1];
    if (count < need) continue;
    let first = w;
    while (!hit[first]) first++;
    let last = w + CORE_ITEMS - 1;
    while (!hit[last]) last--;
    if (open && first - open.to <= JOIN_GAP_ITEMS) {
      if (last > open.to) open.to = last;
    } else {
      if (open) runs.push(open);
      open = { from: first, to: last };
    }
  }
  if (open) runs.push(open);
  const minItems = Math.ceil(minSeconds / ITEM_SECONDS);
  return runs
    .filter((r) => r.to - r.from + 1 >= minItems)
    .map((r) => {
      let hits = 0;
      for (let i = r.from; i <= r.to; i++) hits += hit[i];
      return { ...r, hits };
    });
}

/**
 * The stretches two fingerprints share, longest first (at most 3): { a: [i0, i1], b: [j0, j1], hits }, in items of
 * each (inclusive), [minSeconds] or longer.
 */
export function sharedRuns(a, b, minSeconds = MIN_SECONDS) {
  if (!a?.length || !b?.length) return [];
  const staticA = staticItems(a);
  const staticB = staticItems(b);
  const shifts = new Set();
  for (const s of candidateShifts(a, b, staticA, staticB)) for (const d of [-1, 0, 1]) shifts.add(s + d);
  const found = [];
  for (const shift of shifts) {
    for (const r of runsAtShift(a, b, staticA, staticB, shift, minSeconds)) found.push({ ...r, shift });
  }
  // The same stretch seen at neighbouring shifts: keep the one with the most matches.
  found.sort((x, y) => y.hits - x.hits || (y.to - y.from) - (x.to - x.from));
  const kept = [];
  for (const r of found) {
    const same = kept.some((k) => Math.abs(k.shift - r.shift) <= 2 && overlap([k.from, k.to], [r.from, r.to]) > 0);
    if (!same) kept.push(r);
  }
  return kept
    .sort((x, y) => (y.to - y.from) - (x.to - x.from))
    .slice(0, 3)
    .map((r) => ({ a: [r.from, r.to], b: [r.from + r.shift, r.to + r.shift], hits: r.hits }));
}

const overlap = ([a0, a1], [b0, b1]) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** A stretch in items of a fingerprint starting at [regionStart] seconds, as seconds of the episode. */
export const runSeconds = ([i0, i1], regionStart) => ({
  start: Math.max(0, regionStart + i0 * ITEM_SECONDS + START_OFFSET),
  end: regionStart + i1 * ITEM_SECONDS + END_OFFSET,
});

const median = (values) => {
  const v = [...values].sort((x, y) => x - y);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/**
 * The stretch most of an episode's partners share with it: candidates ({ start, end, partner }) that overlap by half
 * (of the shorter) are one stretch; the one shared with the most partners wins (ties: the longer), if it's shared with
 * at least [minVotes]. Its median start and end, or null.
 */
export function pickSegment(candidates, minVotes = 1) {
  const clusters = [];
  for (const c of [...candidates].sort((x, y) => (y.end - y.start) - (x.end - x.start))) {
    const home = clusters.find((cl) => {
      const o = overlap([cl.start, cl.end], [c.start, c.end]);
      return o >= 0.5 * Math.min(cl.end - cl.start, c.end - c.start);
    });
    if (home) home.members.push(c);
    else clusters.push({ start: c.start, end: c.end, members: [c] });
  }
  let best = null;
  for (const cl of clusters) {
    const votes = new Set(cl.members.map((m) => m.partner)).size;
    const length = median(cl.members.map((m) => m.end - m.start));
    if (!best || votes > best.votes || (votes === best.votes && length > best.length)) best = { cl, votes, length };
  }
  if (!best || best.votes < minVotes) return null;
  return { start: median(best.cl.members.map((m) => m.start)), end: median(best.cl.members.map((m) => m.end)), votes: best.votes };
}

/** The chapter boundary within [within] seconds of t (not 0), else t. */
export function snapToChapter(t, chapters = [], within = SNAP_SECONDS) {
  let best = t;
  let gap = within;
  for (const c of chapters || []) {
    const s = Number(c.start);
    if (!(s > 0)) continue;
    if (Math.abs(s - t) <= gap) {
      gap = Math.abs(s - t);
      best = s;
    }
  }
  return best;
}

/** An intro as it's kept, or null: 12–150 s, from 0 when it starts within a moment of it. */
export function introRule(seg, chapters) {
  if (!seg) return null;
  let start = seg.start < START_OFFSET + 1.5 ? 0 : snapToChapter(seg.start, chapters);
  const end = snapToChapter(seg.end, chapters);
  if (start < 0) start = 0;
  const length = end - start;
  if (length < INTRO_MIN_SECONDS || length > MAX_INTRO_SECONDS) return null;
  return { start, end };
}

/** End credits as they're kept, or null: 15 s or more in the second half, to the end when they nearly reach it. */
export function creditsRule(seg, duration, chapters) {
  if (!seg || !(duration > 0)) return null;
  const start = snapToChapter(seg.start, chapters);
  let end = Math.min(seg.end, duration);
  if (duration - end <= CREDITS_TO_END) end = duration;
  if (start < duration / 2 || end - start < MIN_SECONDS) return null;
  return { start, end };
}

/** The episodes to compare one with: the same season first (nearest first), then the nearest in the show. */
export function partnersOf(episode, episodes, max = MAX_PARTNERS) {
  return episodes
    .filter((e) => e.id !== episode.id)
    .map((e) => ({ e, same: e.seasonNumber === episode.seasonNumber ? 0 : 1, distance: Math.abs(e.order - episode.order) }))
    .sort((x, y) => x.same - y.same || x.distance - y.distance)
    .slice(0, max)
    .map((x) => x.e);
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

/** The same season and episode number: two files of one episode. */
const sameNumbers = (x, y) => x.seasonNumber != null && x.episodeNumber != null
  && x.seasonNumber === y.seasonNumber && x.episodeNumber === y.episodeNumber;

/**
 * Each episode's intro and end credits from its fingerprints. [episodes]: { id, seasonNumber, episodeNumber, order,
 * duration, chapters, head: { start, items }, tail: { start, items } } (head or tail null when missing). Returns a Map
 * of id → { intro?, credits? } in seconds of each episode. Yields to other work between comparisons.
 */
export async function showMarkers(episodes) {
  const pairs = new Map(); // "lo-hi-part" → runs
  const compare = async (x, y, part) => {
    const [lo, hi] = x.id < y.id ? [x, y] : [y, x];
    const key = `${lo.id}-${hi.id}-${part}`;
    if (!pairs.has(key)) {
      const min = part === 'head' ? INTRO_MIN_SECONDS : MIN_SECONDS;
      pairs.set(key, lo[part] && hi[part] ? sharedRuns(lo[part].items, hi[part].items, min) : []);
      await nextTurn();
    }
    // As seen from x: its own side of each stretch.
    return pairs.get(key).map((r) => (x === lo ? r.a : r.b));
  };
  // Another file of the same episode: by its numbers, or by its sound (see COPY_SHARE).
  const isCopy = async (x, y) => {
    if (sameNumbers(x, y)) return true;
    if (!x.head || !y.head) return false;
    const [longest] = await compare(x, y, 'head'); // longest first
    if (!longest) return false;
    const n = longest[1] - longest[0] + 1;
    return n * ITEM_SECONDS > MAX_INTRO_SECONDS && n >= COPY_SHARE * Math.min(x.head.items.length, y.head.items.length);
  };
  const out = new Map();
  for (const ep of episodes) {
    const partners = [];
    for (const p of partnersOf(ep, episodes, Infinity)) {
      if (partners.length >= MAX_PARTNERS) break;
      if (!(await isCopy(ep, p))) partners.push(p);
    }
    const minVotes = partners.length >= 3 ? 2 : 1;
    const found = {};
    for (const part of ['head', 'tail']) {
      if (!ep[part]) continue;
      const candidates = [];
      for (const p of partners) {
        for (const run of await compare(ep, p, part)) candidates.push({ ...runSeconds(run, ep[part].start), partner: p.id });
      }
      const seg = pickSegment(candidates, minVotes);
      if (part === 'head') {
        const intro = introRule(seg, ep.chapters);
        if (intro) found.intro = intro;
      } else {
        const credits = creditsRule(seg, ep.duration, ep.chapters);
        if (credits) found.credits = credits;
      }
    }
    out.set(ep.id, found);
  }
  return out;
}
