import {cuesAt, parseLine, parseTime, parseVtt} from '../src/player/vtt';

describe('times', () => {
  test('hours optional, commas taken, short fractions padded', () => {
    expect(parseTime('01:02:03.456')).toBeCloseTo(3723.456);
    expect(parseTime('02:03.5')).toBeCloseTo(123.5);
    expect(parseTime('00:00:01,250')).toBeCloseTo(1.25);
    expect(parseTime('nonsense')).toBeNaN();
  });
});

describe('lines', () => {
  test('italic and bold kept, other tags dropped, entities decoded', () => {
    expect(parseLine('<i>Hello</i> there')).toEqual([{text: 'Hello', italic: true}, {text: ' there'}]);
    expect(parseLine('<v Bob>Fish &amp; chips</v>')).toEqual([{text: 'Fish & chips'}]);
    expect(parseLine('<b><i>Loud</i></b>')).toEqual([{text: 'Loud', italic: true, bold: true}]);
    expect(parseLine('<c.yellow>a</c> &lt;b&gt; &#233;')).toEqual([{text: 'a <b> é'}]);
  });
});

const FILE = `WEBVTT

NOTE a comment with --> inside
is skipped

STYLE
::cue { color: yellow }

1
00:00:05.000 --> 00:00:07.000
First line
<i>second line</i>

00:00:06.000 --> 00:00:08.000 line:0 align:center
A sign at the top

00:00:01.000 --> 00:00:02.000
Earlier

00:00:09.000 --> 00:00:09.000
Empty time

00:00:10.000 --> 00:00:11.000 line:85%

`;

describe('files', () => {
  const cues = parseVtt(FILE);

  test('cues in order, notes and styles and empty ones left out', () => {
    expect(cues.map(c => c.start)).toEqual([1, 5, 6]);
    expect(cues[1].lines).toEqual([[{text: 'First line'}], [{text: 'second line', italic: true}]]);
    expect(cues[1].top).toBe(false);
    expect(cues[2].top).toBe(true);
  });

  test('a byte order mark and Windows line ends', () => {
    expect(parseVtt('﻿WEBVTT\r\n\r\n00:00:01.000 --> 00:00:02.000\r\nHi\r\n').length).toBe(1);
  });

  test('the cues showing at a time, overlapping ones together', () => {
    expect(cuesAt(cues, 0.5)).toEqual([]);
    expect(cuesAt(cues, 1.5).map(c => c.start)).toEqual([1]);
    expect(cuesAt(cues, 2)).toEqual([]); // the end is not included
    expect(cuesAt(cues, 6.5).map(c => c.start)).toEqual([5, 6]);
    expect(cuesAt(cues, 7.5).map(c => c.start)).toEqual([6]);
    expect(cuesAt(cues, 100)).toEqual([]);
    expect(cuesAt([], 1)).toEqual([]);
  });
});

describe('damaged files', () => {
  test('a character number past Unicode is left as it is, and the rest of the file still shows', () => {
    expect(parseLine('Hi &#x110000; &#99999999; there')).toEqual([{text: 'Hi &#x110000; &#99999999; there'}]);
    const cues = parseVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOdd &#1114112;\n\n00:00:03.000 --> 00:00:04.000\nFine\n');
    expect(cues.map(c => c.lines[0][0].text)).toEqual(['Odd &#1114112;', 'Fine']);
  });
});
