// Intros and end credits from a file's own chapter names ("Intro", "Opening", "OP", "End Credits", "ED"…), as many
// anime and some TV releases have them: worked out when an episode is played, nothing stored. They win over the ones
// found by listening (server/markers/match.js).

const INTRO = /^(intro(duction)?|opening( (credits|titles|theme|song|sequence))?|op ?\d*|titles?|title sequence|main titles?|theme( song)?|generique( de debut)?|vorspann)$/;
const CREDITS = /^((end(ing)?|closing) ?(credits|titles|theme|song)?|credits|ed ?\d*|outro|generique de fin|abspann)$/;

/** A chapter title as compared: lower case, no accents, no "Chapter 3 -" before it, separators as spaces. */
export function chapterName(title) {
  return String(title ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^chapter\s*\d+\s*[-–:.]\s*/, '')
    .replace(/[_\-–.:()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const isIntroChapter = (title) => INTRO.test(chapterName(title));
export const isCreditsChapter = (title) => CREDITS.test(chapterName(title));

/**
 * The intro and end credits a file's chapters name: [{ type, start, end, source: 'chapters' }]. An intro chapter in
 * the first half lasting 5 s to 10 minutes; credits in the second half lasting 5 s or more (to the next chapter, or
 * the end of the file for the last).
 */
export function chapterMarkers(chapters, duration) {
  const list = (Array.isArray(chapters) ? chapters : [])
    .filter((c) => Number.isFinite(Number(c?.start)))
    .map((c) => ({ start: Number(c.start), end: Number(c.end), title: c.title }))
    .sort((a, b) => a.start - b.start);
  const d = Number(duration) || (list.length ? list.at(-1).end : 0);
  const endOf = (c, i) => (Number.isFinite(c.end) && c.end > c.start ? c.end : list[i + 1]?.start ?? d);
  const out = [];
  const intro = list.findIndex((c, i) => isIntroChapter(c.title) && c.start < d / 2 && endOf(c, i) - c.start >= 5 && endOf(c, i) - c.start <= 600);
  if (intro >= 0) out.push({ type: 'intro', start: list[intro].start, end: endOf(list[intro], intro), source: 'chapters' });
  const credits = list.findIndex((c, i) => isCreditsChapter(c.title) && c.start >= d / 2 && endOf(c, i) - c.start >= 5);
  if (credits >= 0) out.push({ type: 'credits', start: list[credits].start, end: Math.min(endOf(list[credits], credits), d || Infinity), source: 'chapters' });
  return out;
}
