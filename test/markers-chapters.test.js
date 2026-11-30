// Skip intro from chapter names (server/markers/chapters.js): which names are an intro or end credits, and where.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chapterMarkers, chapterName, isCreditsChapter, isIntroChapter } from '../server/markers/chapters.js';

test('names of intros and credits, in their usual spellings; recaps and previews are neither', () => {
  for (const t of ['Intro', 'Opening', 'OP', 'OP1', 'Opening Credits', 'Title Sequence', 'Main Titles', 'Theme Song', 'Chapter 2 - Intro', 'Générique', 'Vorspann']) {
    assert.ok(isIntroChapter(t), t);
  }
  for (const t of ['End Credits', 'Credits', 'Ending', 'ED', 'ED2', 'Closing Credits', 'Outro', 'End Titles', 'Générique de fin', 'Abspann']) {
    assert.ok(isCreditsChapter(t), t);
  }
  for (const t of ['Prologue', 'Recap', 'Previously', 'Preview', 'Next Episode', 'Part A', 'Chapter 1', '', null]) {
    assert.ok(!isIntroChapter(t) && !isCreditsChapter(t), String(t));
  }
  assert.equal(chapterName('Chapter 03 – Opening_Theme'), 'opening theme');
});

test('the markers: the intro in the first half, credits in the second, each to where its chapter ends', () => {
  const chapters = [
    { start: 0, end: 90, title: 'Prologue' },
    { start: 90, end: 180, title: 'Opening' },
    { start: 180, end: 1300, title: 'Part A' },
    { start: 1300, end: 1390, title: 'Ending' },
    { start: 1390, end: 1420, title: 'Preview' },
  ];
  assert.deepEqual(chapterMarkers(chapters, 1420), [
    { type: 'intro', start: 90, end: 180, source: 'chapters' },
    { type: 'credits', start: 1300, end: 1390, source: 'chapters' },
  ]);
  // "Credits" at the start isn't the end credits; a last chapter without an end runs to the end of the file.
  assert.deepEqual(chapterMarkers([{ start: 0, title: 'Credits' }, { start: 30, title: 'Story' }, { start: 1250, title: 'End Credits' }], 1300), [
    { type: 'credits', start: 1250, end: 1300, source: 'chapters' },
  ]);
  assert.deepEqual(chapterMarkers(null, 100), []);
  assert.deepEqual(chapterMarkers([{ start: 0, end: 2, title: 'Intro' }], 100), [], 'too short to be one');
});
