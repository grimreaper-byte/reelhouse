import {Channel, Programme} from '../src/api/types';
import {
  airing,
  canLoadMore,
  CHUNK,
  channelTitle,
  clock,
  dayChip,
  dayFrom,
  dayLabel,
  dayNow,
  episodeText,
  firstHighlight,
  followNow,
  genreColour,
  genreGroup,
  guideRows,
  halfHours,
  lengthText,
  markedRecording,
  mergeEvents,
  mix,
  progress,
  recordAction,
  recordedText,
  recordingLabel,
  scrollToShow,
  seriesAction,
  showName,
  span,
  startOfDay,
  todayStart,
} from '../src/livetv/guide';

/** Local time, as the TV keeps it (epoch seconds). */
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime() / 1000;

const NOW = at(2026, 12, 11, 20, 10); // a Friday

const prog = (o: Partial<Programme> & {id: number; start: number; stop: number}): Programme => ({
  channel: 'c1',
  title: `P${o.id}`,
  ...o,
});

describe('days and times', () => {
  test("today's guide starts at the half hour before the current one", () => {
    expect(todayStart(NOW)).toBe(at(2026, 12, 11, 19, 30));
    expect(todayStart(at(2026, 12, 11, 20, 0))).toBe(at(2026, 12, 11, 19, 30));
    expect(dayFrom(0, NOW)).toBe(at(2026, 12, 11, 19, 30));
    expect(dayFrom(2, NOW)).toBe(at(2026, 12, 13));
  });

  test('a guide left open moves on with the time, keeping at least six hours', () => {
    const from = todayStart(NOW);
    expect(followNow(from, from + CHUNK, NOW + 600)).toBeNull(); // 20:20: same start
    const later = at(2026, 12, 11, 21, 5);
    expect(followNow(from, from + CHUNK, later)).toEqual([at(2026, 12, 11, 20, 30), at(2026, 12, 12, 2, 30)]);
    // More loaded already: kept.
    expect(followNow(from, from + 3 * CHUNK, later)?.[1]).toBe(from + 3 * CHUNK);
  });

  test('past midnight, the day picked keeps its date', () => {
    const then = at(2026, 12, 11, 23, 50);
    const after = at(2026, 12, 12, 0, 10);
    expect(dayNow(1, then, after)).toBe(0); // tomorrow's guide is today's
    expect(dayNow(3, then, after)).toBe(2);
    expect(dayNow(0, then, after)).toBe(0); // never before today
    expect(dayNow(2, then, then + 60)).toBe(2);
  });

  test('midnights and labels', () => {
    expect(startOfDay(1, NOW)).toBe(at(2026, 12, 12));
    expect(dayLabel(NOW, NOW)).toBe('Today');
    expect(dayLabel(at(2026, 12, 12, 9), NOW)).toBe('Tomorrow');
    expect(dayLabel(at(2026, 12, 10, 9), NOW)).toBe('Yesterday');
    expect(dayLabel(at(2026, 12, 16, 9), NOW)).toBe('Wednesday 16 Dec');
    expect(dayChip(0, NOW)).toBe('Today');
    expect(dayChip(1, NOW)).toBe('Tomorrow');
    expect(dayChip(2, NOW)).toBe('Sunday');
    expect(dayChip(6, NOW)).toBe('Thursday');
  });

  test('the clock is 24 hours, and the half hours along the top', () => {
    expect(clock(at(2026, 12, 11, 9, 5))).toBe('09:05');
    expect(clock(at(2026, 12, 11, 21, 30))).toBe('21:30');
    expect(halfHours(at(2026, 12, 11, 20), at(2026, 12, 11, 21, 30)).map(clock)).toEqual(['20:00', '20:30', '21:00']);
  });

  test('more hours load up to a day and an hour from the day start', () => {
    const start = at(2026, 12, 12);
    expect(canLoadMore(start + CHUNK, start)).toBe(true);
    expect(canLoadMore(start + 24 * 3600, start)).toBe(true);
    expect(canLoadMore(start + 25 * 3600, start)).toBe(false);
  });
});

describe('programmes', () => {
  const p = prog({id: 1, start: at(2026, 12, 11, 20), stop: at(2026, 12, 11, 21)});

  test('on now, how far through, how long', () => {
    expect(airing(p, NOW)).toBe(true);
    expect(progress(p, NOW)).toBeCloseTo(10 / 60);
    expect(lengthText(p, NOW)).toBe('50 min left');
    expect(lengthText(p, at(2026, 12, 11, 19))).toBe('60 min');
    expect(airing(p, at(2026, 12, 11, 21))).toBe(false);
  });

  test("genre groups and Kodi's colours", () => {
    expect(genreGroup({...p, genre: [0x14]})).toBe(1);
    expect(genreGroup({...p, genre: [0x00, 0xb2]})).toBe(11);
    expect(genreGroup({...p, genre: [0xf0]})).toBeNull();
    expect(genreGroup(p)).toBeNull();
    expect(genreColour(4)).toBe('#ED0E28');
    expect(genreColour(null)).toBeNull();
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#22262B', '#ED0E28', 0)).toBe('#22262B');
  });

  test('episodes as Reelhouse writes them', () => {
    expect(episodeText({...p, season: 2, episode: 5})).toBe('S2 · E5');
    expect(episodeText({...p, episodeLabel: 'Series 3, Ep 2'})).toBe('Series 3, Ep 2');
    expect(episodeText({...p, episode: 4})).toBe('Episode 4');
    expect(episodeText(p)).toBeNull();
  });

  test('show names lose "New:"', () => {
    expect(showName('New: Gardeners')).toBe('Gardeners');
    expect(showName('  new :Gardeners')).toBe('Gardeners');
    expect(showName('Newsnight')).toBe('Newsnight');
  });

  test('channel titles', () => {
    expect(channelTitle({uuid: 'a', name: 'Test One', number: 1})).toBe('1 · Test One');
    expect(channelTitle({uuid: 'a', name: 'Test One', number: 7.1})).toBe('7.1 · Test One');
    expect(channelTitle({uuid: 'a', name: 'Test One'})).toBe('Test One');
  });
});

describe('recording', () => {
  const later = prog({id: 2, start: at(2026, 12, 11, 22), stop: at(2026, 12, 11, 23)});
  const over = prog({id: 3, start: at(2026, 12, 11, 18), stop: at(2026, 12, 11, 19)});

  test('what the guide offers', () => {
    expect(recordAction(later, NOW, true)).toBe('record');
    expect(recordAction(later, NOW, false)).toBeNull();
    expect(recordAction(over, NOW, true)).toBeNull();
    expect(recordAction({...later, dvr: {uuid: 'd', state: 'scheduled'}}, NOW, true)).toBe('cancel');
    expect(recordAction({...later, dvr: {uuid: 'd', state: 'scheduled', series: 's'}}, NOW, true)).toBe('skip');
    expect(recordAction({...later, dvr: {uuid: 'd', state: 'skipped', series: 's'}}, NOW, true)).toBe('restore');
    expect(recordAction({...later, dvr: {uuid: 'd', state: 'recording'}}, NOW, true)).toBe('stop');
    // Someone else's: only they or an admin can change it.
    expect(recordAction({...later, dvr: {uuid: 'd', state: 'scheduled', canChange: false}}, NOW, true)).toBeNull();
  });

  test('series recordings', () => {
    expect(seriesAction(later, NOW, true)).toBe('recordSeries');
    expect(seriesAction(later, NOW, false)).toBeNull();
    expect(seriesAction({...later, dvr: {uuid: 'd', series: 's'}}, NOW, false)).toBe('cancelSeries');
    expect(seriesAction({...later, dvr: {uuid: 'd', series: 's', canChange: false}}, NOW, true)).toBeNull();
    expect(seriesAction(over, NOW, true)).toBeNull();
  });

  test('labels and marks', () => {
    expect(recordingLabel({uuid: 'd'})).toBe('Will be recorded');
    expect(recordingLabel({uuid: 'd', state: 'scheduled', series: 's'})).toBe('Series recording');
    expect(recordingLabel({uuid: 'd', state: 'recording'})).toBe('Recording now');
    expect(recordingLabel({uuid: 'd', state: 'completed'})).toBe('Recorded');
    expect(markedRecording({...later, dvr: {uuid: 'd'}})).toBe(true);
    expect(markedRecording({...later, dvr: {uuid: 'd', state: 'skipped'}})).toBe(false);
    expect(markedRecording(later)).toBe(false);
    expect(recordedText('record', 'News')).toBe('“News” will be recorded');
    expect(recordedText('skip', 'News')).toBe('Episode skipped');
  });
});

describe('the grid', () => {
  const ch = (uuid: string, radio = false): Channel => ({uuid, name: uuid, radio});
  const from = at(2026, 12, 11, 19, 30);

  test('rows in channel order, programmes in time order', () => {
    const rows = guideRows(
      [ch('c1'), ch('c2'), ch('c3')],
      [
        prog({id: 2, channel: 'c1', start: at(2026, 12, 11, 21), stop: at(2026, 12, 11, 22)}),
        prog({id: 1, channel: 'c1', start: at(2026, 12, 11, 20), stop: at(2026, 12, 11, 21)}),
        prog({id: 3, channel: 'c2', start: at(2026, 12, 11, 20), stop: at(2026, 12, 11, 22)}),
        prog({id: 9, channel: 'gone', start: at(2026, 12, 11, 20), stop: at(2026, 12, 11, 22)}),
      ],
    );
    expect(rows.map(r => [r.channel.uuid, r.programmes.map(p => p.id)])).toEqual([
      ['c1', [1, 2]],
      ['c2', [3]],
      ['c3', []],
    ]);
  });

  test("the focus starts on what's on now on the first channel with anything", () => {
    const rows = guideRows(
      [ch('c0'), ch('c1')],
      [
        prog({id: 1, channel: 'c1', start: at(2026, 12, 11, 19), stop: at(2026, 12, 11, 20)}),
        prog({id: 2, channel: 'c1', start: at(2026, 12, 11, 20), stop: at(2026, 12, 11, 21)}),
      ],
    );
    expect(firstHighlight(rows, NOW, from)?.id).toBe(2);
    // Another day: its first programme after the start.
    expect(firstHighlight(rows, at(2026, 12, 11, 18), at(2026, 12, 11, 19, 30))?.id).toBe(1);
    expect(firstHighlight([], NOW, from)).toBeNull();
  });

  test('later hours add only new programmes', () => {
    const a = prog({id: 1, start: 0, stop: 10});
    const b = prog({id: 2, start: 10, stop: 20});
    expect(mergeEvents([a, b], [{...b, title: 'again'}, prog({id: 3, start: 20, stop: 30})]).map(p => p.id)).toEqual([
      1, 2, 3,
    ]);
  });

  test('spans are clipped to the hours shown', () => {
    const to = from + CHUNK;
    expect(span(prog({id: 1, start: from - 600, stop: from + 1200}), from, to)).toEqual({startMin: 0, endMin: 20});
    expect(span(prog({id: 2, start: to - 600, stop: to + 600}), from, to)).toEqual({startMin: 350, endMin: 360});
  });

  test('scrolling brings the programme with the focus into sight', () => {
    // In sight already.
    expect(scrollToShow(100, 150, 300, 800, 2000)).toBe(100);
    // Off to the left: its start at the left.
    expect(scrollToShow(400, 150, 500, 800, 2000)).toBe(150);
    // Off to the right: its end in sight.
    expect(scrollToShow(0, 700, 1000, 800, 2000)).toBe(200);
    // Longer than the view: its start at the left.
    expect(scrollToShow(0, 300, 1500, 800, 2000)).toBe(300);
    // Never past the end.
    expect(scrollToShow(0, 2500, 3000, 800, 2000)).toBe(2000);
  });
});
