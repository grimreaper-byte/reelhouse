import {AudioTrack, Chapter, SubtitleTrack} from '../src/api/types';
import {
  audioLabel,
  chapterIndex,
  chapterLabel,
  chapterTitle,
  chooseQuality,
  chooseSubtitle,
  codecName,
  DEFAULT_QUALITIES,
  delayLabel,
  delayText,
  errorAtTheEnd,
  JumpWatch,
  markerNameAt,
  markerSpans,
  MEDIA_ERR_ABORTED,
  MEDIA_ERR_DECODE,
  MEDIA_ERR_NETWORK,
  MEDIA_ERR_SRC_NOT_SUPPORTED,
  nextChapter,
  offeredQualities,
  PictureWatch,
  placeNameAt,
  plainLanguage,
  playbackSummary,
  preferredSubtitle,
  previousChapter,
  recoveryFor,
  sameLanguage,
  segmentAt,
  segmentLabel,
  SOUND_STEPS,
  stepLabel,
  SUBTITLE_STEPS,
  subtitleLabel,
  undismiss,
  usableChapters,
  usableMarkers,
} from '../src/player/logic';

const text = (id: string, language: string | null, extra: Partial<SubtitleTrack> = {}): SubtitleTrack => ({
  id,
  language,
  kind: 'text',
  url: `/api/subtitles/1/${id}.vtt`,
  ...extra,
});

describe('quality', () => {
  test('a pick for the place wins, else the original at home and the server default away', () => {
    expect(chooseQuality(true, null, '4m-720')).toBe('original');
    expect(chooseQuality(false, null, '4m-720')).toBe('4m-720');
    expect(chooseQuality(false, '2m-720', '4m-720')).toBe('2m-720');
    expect(chooseQuality(true, '8m-1080', '4m-720')).toBe('8m-1080');
  });

  test('only the qualities the server lists for the file, else all', () => {
    expect(offeredQualities(DEFAULT_QUALITIES, ['original', '4m-720']).map(q => q.id)).toEqual(['original', '4m-720']);
    expect(offeredQualities(DEFAULT_QUALITIES, []).length).toBe(DEFAULT_QUALITIES.length);
    expect(offeredQualities(DEFAULT_QUALITIES, undefined).length).toBe(DEFAULT_QUALITIES.length);
  });
});

describe('languages', () => {
  test('plain codes and the same language across two and three letters', () => {
    expect(plainLanguage('en-US')).toBe('en');
    expect(plainLanguage(' FRE ')).toBe('fre');
    expect(plainLanguage(null)).toBe('');
    expect(sameLanguage('eng', 'en')).toBe(true);
    expect(sameLanguage('en-GB', 'eng')).toBe(true);
    expect(sameLanguage('fre', 'fr')).toBe(true);
    expect(sameLanguage('en', 'fr')).toBe(false);
    expect(sameLanguage(null, null)).toBe(false);
  });
});

describe('subtitles', () => {
  const en = text('s3', 'eng');
  const enSdh = text('s4', 'eng', {title: 'English (SDH)'});
  const enForced = text('s5', 'eng', {forced: true});
  const fr = text('s6', 'fre');
  const frForced = text('s7', 'fre', {forced: true, isDefault: true});
  const pgs: SubtitleTrack = {id: 's8', language: 'eng', kind: 'image', streamIndex: 8};
  const all = [enSdh, en, enForced, fr, frForced, pgs];
  const english = {codes: ['en', 'eng']};

  test('the full track before SDH, never a forced one or a picture one', () => {
    expect(preferredSubtitle(all, ['en', 'eng'])).toBe(en);
    expect(preferredSubtitle([enSdh, enForced], ['en', 'eng'])).toBe(enSdh);
    expect(preferredSubtitle([pgs, enForced], ['en', 'eng'])).toBeNull();
  });

  test('off: none, whatever the sound', () => {
    expect(chooseSubtitle(all, 'fre', null, {...english, mode: 'off'})).toBeNull();
  });

  test('forced (the default mode): the forced track for the sound, else the forced default', () => {
    expect(chooseSubtitle(all, 'eng', null, english)).toBe(enForced);
    expect(chooseSubtitle(all, 'fre', null, {...english, mode: 'forced'})).toBe(frForced);
    expect(chooseSubtitle([en, fr, frForced], 'jpn', null, english)).toBe(frForced);
    expect(chooseSubtitle([en, fr], 'eng', null, english)).toBeNull();
  });

  test('foreign: the preferred language only while the sound is in another', () => {
    const foreign = {...english, mode: 'foreign'};
    expect(chooseSubtitle(all, 'fre', null, foreign)).toBe(en);
    expect(chooseSubtitle(all, 'eng', null, foreign)).toBe(enForced);
    // An unknown sound language is not taken as foreign.
    expect(chooseSubtitle([en, fr], 'und', null, foreign)).toBeNull();
  });

  test('always: the preferred language even for sound in it', () => {
    expect(chooseSubtitle(all, 'eng', null, {...english, mode: 'always'})).toBe(en);
  });

  test('a pick carries on: off, a language, or any track', () => {
    expect(chooseSubtitle(all, 'fre', {off: true}, {...english, mode: 'always'})).toBeNull();
    expect(chooseSubtitle(all, 'eng', {off: false, language: 'fr'}, english)).toBe(fr);
    // No track in the language picked: the defaults decide.
    expect(chooseSubtitle([en, enForced], 'eng', {off: false, language: 'de'}, english)).toBe(enForced);
    expect(chooseSubtitle([enForced, fr], 'eng', {off: false, language: null}, english)).toBe(fr);
  });

  test('tracks without a WebVTT address are never chosen', () => {
    expect(chooseSubtitle([{...en, url: null}], 'fre', null, {...english, mode: 'always'})).toBeNull();
  });
});

describe('chapters', () => {
  const ch = (start: number, title?: string): Chapter => ({start, end: start + 100, title});
  const list = usableChapters([ch(300), ch(0, 'Opening'), ch(100, 'Chapter 2'), ch(200, 'The Heist')]);

  test('in order, and none unless there are two', () => {
    expect(list.map(c => c.start)).toEqual([0, 100, 200, 300]);
    expect(usableChapters([ch(0)])).toEqual([]);
    expect(usableChapters(null)).toEqual([]);
  });

  test('the chapter playing, with half a second of slack before a start', () => {
    expect(chapterIndex(list, 50)).toBe(0);
    expect(chapterIndex(list, 99.6)).toBe(1);
    expect(chapterIndex(list, 250)).toBe(2);
  });

  test('next: the one after, none in the last', () => {
    expect(nextChapter(list, 50)).toEqual({index: 1, start: 100});
    expect(nextChapter(list, 99.6)).toEqual({index: 2, start: 200});
    expect(nextChapter(list, 350)).toBeNull();
  });

  test('previous: the start of this one, or the one before within 3 s of its start', () => {
    expect(previousChapter(list, 150)).toEqual({index: 1, start: 100});
    expect(previousChapter(list, 101)).toEqual({index: 0, start: 0});
    expect(previousChapter(list, 1)).toEqual({index: 0, start: 0});
  });

  test('titles only when they say something', () => {
    expect(chapterTitle(ch(0, 'Chapter 03'))).toBeNull();
    expect(chapterTitle(ch(0, '00:05:12.000'))).toBeNull();
    expect(chapterTitle(ch(0, '12'))).toBeNull();
    expect(chapterTitle(ch(0, ' The Heist '))).toBe('The Heist');
    expect(chapterLabel(list, 2)).toBe('Chapter 3 of 4 · The Heist');
    expect(chapterLabel(list, 1)).toBe('Chapter 2 of 4');
  });
});

describe('markers', () => {
  const markers = usableMarkers(
    [
      {type: 'credits', start: 1300, end: 1500},
      {type: 'intro', start: 60, end: 120},
      {type: 'intro', start: 10, end: 15}, // too short
      {type: 'recap', start: 0, end: 50}, // not a kind with a button
    ],
    1400,
  );
  const modes = {intro: 'button', credits: 'upnext'};

  test('intros and credits of 10 s or more, cut at the end of the file, in order', () => {
    expect(markers).toEqual([
      {type: 'intro', start: 60, end: 120},
      {type: 'credits', start: 1300, end: 1400},
    ]);
  });

  test('a button from half a second before until a second before the end', () => {
    expect(segmentAt(markers, 59, modes, new Set())).toBeNull();
    expect(segmentAt(markers, 59.6, modes, new Set())?.type).toBe('intro');
    expect(segmentAt(markers, 118.9, modes, new Set())?.type).toBe('intro');
    expect(segmentAt(markers, 119, modes, new Set())).toBeNull();
    expect(segmentAt(markers, 1350, modes, new Set())?.type).toBe('credits');
  });

  test('off, or dismissed: no button', () => {
    expect(segmentAt(markers, 70, {...modes, intro: 'off'}, new Set())).toBeNull();
    expect(segmentAt(markers, 1350, {...modes, credits: 'off'}, new Set())).toBeNull();
    expect(segmentAt(markers, 70, modes, new Set(['intro']))).toBeNull();
  });

  test('going back more than 2 s before a dismissed one brings it back', () => {
    const dismissed = new Set(['intro', 'credits']);
    undismiss(markers, 1299, dismissed);
    expect([...dismissed].sort()).toEqual(['credits', 'intro']);
    undismiss(markers, 59, dismissed);
    expect([...dismissed]).toEqual(['intro']);
    undismiss(markers, 57, dismissed);
    expect([...dismissed]).toEqual([]);
  });

  test("the button's words", () => {
    expect(segmentLabel('intro', true)).toBe('Skip intro');
    expect(segmentLabel('credits', true)).toBe('Play next episode');
    expect(segmentLabel('credits', false)).toBe('Skip credits');
  });

  test('the intro and credits as stretches of the seek bar, none without a duration', () => {
    expect(markerSpans(markers, 1400)).toEqual([
      {from: 60 / 1400, to: 120 / 1400},
      {from: 1300 / 1400, to: 1},
    ]);
    // Measured against a longer stream all the same; beyond a shorter one, cut at its end or left out.
    expect(markerSpans([{type: 'credits', start: 1500, end: 1800}], 2000)).toEqual([{from: 0.75, to: 0.9}]);
    expect(
      markerSpans(
        [
          {type: 'credits', start: 50, end: 120},
          {type: 'credits', start: 150, end: 160},
        ],
        100,
      ),
    ).toEqual([{from: 0.5, to: 1}]);
    expect(markerSpans(markers, null)).toEqual([]);
    expect(markerSpans(markers, 0)).toEqual([]);
    expect(markerSpans(markers, NaN)).toEqual([]);
  });

  test('the name by the time says Intro or Credits while it is in one', () => {
    expect(markerNameAt(markers, 59.9)).toBeNull();
    expect(markerNameAt(markers, 60)).toBe('Intro');
    expect(markerNameAt(markers, 119.9)).toBe('Intro');
    expect(markerNameAt(markers, 120)).toBeNull();
    expect(markerNameAt(markers, 1399)).toBe('Credits');
    expect(markerNameAt([], 60)).toBeNull();
  });

  test("else the chapter's own name, as the web's bar says it", () => {
    const chapters: Chapter[] = [
      {start: 0, end: 300, title: 'Opening'},
      {start: 300, end: 900, title: 'Chapter 2'},
      {start: 900, end: 1400, title: null},
    ];
    expect(placeNameAt(markers, chapters, 10)).toBe('Opening');
    expect(placeNameAt(markers, chapters, 60)).toBe('Intro');
    expect(placeNameAt(markers, chapters, 130)).toBe('Opening');
    expect(placeNameAt(markers, chapters, 1000)).toBeNull();
    expect(placeNameAt(markers, chapters, 1399)).toBe('Credits');
    expect(placeNameAt(markers, [], 10)).toBeNull();
  });
});

describe('delays', () => {
  test('in words, as the Android app', () => {
    expect(SOUND_STEPS.map(stepLabel)).toEqual(['−50', '−10', '+10', '+50']);
    expect(SUBTITLE_STEPS.map(stepLabel)).toEqual(['−1 s', '−50', '+50', '+1 s']);
    expect([0, 350, -50, 1000, -1500, 1050, 600_000].map(delayLabel)).toEqual([
      '0 ms',
      '+350 ms',
      '−50 ms',
      '+1 s',
      '−1.5 s',
      '+1.05 s',
      '+600 s',
    ]);
    expect(delayText(0, 'sound')).toBe('0 ms');
    expect(delayText(350, 'sound')).toBe('+350 ms · sound later');
    expect(delayText(-1000, 'subtitles')).toBe('−1 s · subtitles earlier');
  });
});

describe('trouble', () => {
  test('a file the TV can not play is converted once, then given up on', () => {
    expect(recoveryFor(MEDIA_ERR_DECODE, false, false)).toBe('convert');
    expect(recoveryFor(MEDIA_ERR_SRC_NOT_SUPPORTED, false, false)).toBe('convert');
    expect(recoveryFor(MEDIA_ERR_DECODE, true, true)).toBe('restart');
    expect(recoveryFor(MEDIA_ERR_DECODE, false, true)).toBe('fail');
    expect(recoveryFor(MEDIA_ERR_NETWORK, false, false)).toBe('reconnect');
    expect(recoveryFor(MEDIA_ERR_ABORTED, false, false)).toBe('fail');
    expect(recoveryFor(null, false, false)).toBe('fail');
  });

  test('an error in the last 15 s is the end, unless it was stopped', () => {
    expect(errorAtTheEnd(MEDIA_ERR_DECODE, 1290, 1300)).toBe(true);
    expect(errorAtTheEnd(MEDIA_ERR_NETWORK, 1285, 1300)).toBe(true);
    expect(errorAtTheEnd(MEDIA_ERR_DECODE, 1280, 1300)).toBe(false);
    expect(errorAtTheEnd(MEDIA_ERR_ABORTED, 1299, 1300)).toBe(false);
    expect(errorAtTheEnd(MEDIA_ERR_DECODE, 10, null)).toBe(false);
  });

  test('no picture after 3 s of playing; pauses and seeking back start the wait again', () => {
    const w = new PictureWatch(3);
    const feed = (from: number, to: number) => {
      let last = false;
      for (let t = from; t <= to + 1e-9; t += 0.25) last = w.noPicture(true, t);
      return last;
    };
    expect(feed(0, 2.5)).toBe(false);
    expect(w.noPicture(false, 2.6)).toBe(false);
    expect(feed(2.75, 5.5)).toBe(false); // the pause started it again
    expect(feed(5.75, 5.75)).toBe(true);
    expect(w.noPicture(true, 1)).toBe(false); // back
    expect(feed(1.25, 3.75)).toBe(false);
    expect(feed(4, 4)).toBe(true);
  });

  test('a jump forward (the start from a resume point) is not time spent playing', () => {
    const w = new PictureWatch(3);
    expect(w.noPicture(true, 0.28)).toBe(false);
    expect(w.noPicture(true, 1431.87)).toBe(false);
    let last = false;
    for (let t = 1432.12; t < 1434.8; t += 0.25) last = w.noPicture(true, t);
    expect(last).toBe(false);
    expect(w.noPicture(true, 1434.9)).toBe(true);
  });
});

describe('words', () => {
  test('codec names', () => {
    expect(codecName('eac3')).toBe('E-AC3');
    expect(codecName('ac3')).toBe('AC3');
    expect(codecName('pcm_s16le')).toBe('PCM');
    expect(codecName('webvtt')).toBeNull();
    expect(codecName(null)).toBeNull();
  });

  test('track labels without repeats', () => {
    const a: AudioTrack = {index: 1, language: 'eng', title: 'Commentary', codec: 'ac3', channels: 6} as AudioTrack;
    expect(audioLabel(a)).toBe('English · Commentary · AC3 · 5.1');
    expect(subtitleLabel(text('s3', 'eng', {title: 'English', forced: true}))).toBe('English · Forced');
    expect(subtitleLabel(text('x1', null, {external: true}))).toBe('Unknown language · File');
    expect(subtitleLabel(text('s4', 'eng', {title: 'English (SDH)'}))).toBe('English (SDH)');
    expect(subtitleLabel(text('s5', 'cze', {title: 'Čeština'}))).toBe('Czech · Čeština');
  });

  test('how it plays', () => {
    expect(playbackSummary({playId: 'p', mode: 'direct', url: '/x'}, 'Original')).toBe('Direct play · Original');
    expect(playbackSummary({playId: 'p', mode: 'hls', url: '/x', reasons: ['sound']}, null)).toBe('Converting (sound)');
    // The file's own picture in a stream: only the sound can differ.
    const copied = {playId: 'p', mode: 'hls', url: '/x', videoCopy: true, audioIndex: 1, reasons: ['mkv container']};
    expect(playbackSummary({...copied, audioCopy: true}, 'Original')).toBe('Original picture and sound');
    expect(playbackSummary(copied, 'Original')).toBe('Original picture, stereo sound');
    expect(playbackSummary({...copied, reasons: ['mkv container', 'dts audio']}, 'Original')).toBe('Original picture, stereo sound (dts audio)');
    expect(playbackSummary({...copied, audioIndex: null}, 'Original')).toBe('Original picture');
  });
});

describe('the place after a jump', () => {
  test('the one asked for until the clock runs on near it', () => {
    const w = new JumpWatch(12);
    expect(w.position(94)).toBe(94); // no jump: the clock
    w.jump(10);
    for (const clock of [10, 94.5, 94.5, 94.5, 10.03]) {
      w.look(clock);
      expect(w.position(clock)).toBe(10);
    }
    w.look(10.28);
    expect(w.position(10.28)).toBe(10.28);
    expect(w.position(60)).toBe(60); // over
  });

  test('a clock that runs on somewhere else for a while is believed', () => {
    const w = new JumpWatch(12);
    w.jump(600);
    for (let i = 0; i < 12; i++) w.look(i * 0.25); // the first look is a hop back, then 11 steps
    expect(w.position(2.75)).toBe(600);
    w.look(3);
    expect(w.position(3)).toBe(3);
  });

  test('paused: the place asked for', () => {
    const w = new JumpWatch(12);
    w.jump(300);
    for (let i = 0; i < 100; i++) w.look(120);
    expect(w.position(120)).toBe(300);
    w.clear();
    expect(w.position(120)).toBe(120);
  });
});
