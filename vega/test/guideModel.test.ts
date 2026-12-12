import {ApiError} from '../src/api/http';
import {Channel, GuideResponse, Programme} from '../src/api/types';
import {CHUNK, todayStart} from '../src/livetv/guide';
import {GuideApi, GuideModel} from '../src/livetv/GuideModel';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime() / 1000;

const TV: Channel = {uuid: 'tv1', name: 'Test One', number: 1};
const RADIO: Channel = {uuid: 'r1', name: 'Test Radio One', number: 701, radio: true};

function setup(start = at(2026, 12, 11, 20, 10)) {
  let now = start;
  const calls: [number, number][] = [];
  let failNext: Error | null = null;
  const api = {
    guide: jest.fn(async (from: number, asked: number): Promise<GuideResponse> => {
      calls.push([from, asked]);
      const to = Math.min(asked, from + 24 * 3600); // the server answers a day at most
      if (failNext) {
        const e = failNext;
        failNext = null;
        throw e;
      }
      const events: Programme[] = [];
      for (let t = from; t < to; t += 3600) {
        events.push({id: t, channel: 'tv1', start: t, stop: t + 3600, title: `At ${t}`});
        events.push({id: t + 1, channel: 'r1', start: t, stop: t + 3600, title: `Radio ${t}`});
      }
      return {from, to, now, channels: [TV, RADIO], events, canRecord: true, canRecordSeries: true};
    }),
    record: jest.fn(async (_id: number): Promise<unknown> => ({dvrUuid: 'd1'})),
    recordSeries: jest.fn(async (_id: number): Promise<{already?: boolean}> => ({already: false})),
    cancelSeries: jest.fn(async (_uuid: string) => {}),
    changeRecording: jest.fn(async (_uuid: string, _action: string) => {}),
  };
  const model = new GuideModel(api as GuideApi, false, () => now);
  return {
    model,
    api,
    calls,
    setNow: (t: number) => (now = t),
    failOnce: (e: Error) => (failNext = e),
  };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

test("today's guide: six hours from just before now, TV channels only", async () => {
  const t = setup();
  t.model.reload();
  await flush();
  const s = t.model.getState();
  expect(t.calls).toEqual([[at(2026, 12, 11, 19, 30), at(2026, 12, 11, 19, 30) + CHUNK]]);
  expect(s.loaded).toBe(true);
  expect(s.channels.map(c => c.uuid)).toEqual(['tv1']);
  expect(s.generation).toBe(1);
  expect(s.canRecord).toBe(true);
});

test('radio keeps the stations', async () => {
  const t = setup();
  const radio = new GuideModel(t.api as GuideApi, true, () => at(2026, 12, 11, 20, 10));
  radio.reload();
  await flush();
  expect(radio.getState().channels.map(c => c.uuid)).toEqual(['r1']);
});

test('another day from its midnight; reloading keeps the hours and moves today on', async () => {
  const t = setup();
  t.model.pickDay(2);
  await flush();
  expect(t.model.getState()).toMatchObject({day: 2, from: at(2026, 12, 13), generation: 1});
  t.model.reload();
  await flush();
  expect(t.calls[1]).toEqual([at(2026, 12, 13), at(2026, 12, 13) + CHUNK]);
  expect(t.model.getState().generation).toBe(1); // the grid stays where it is

  t.model.pickDay(0);
  await flush();
  t.setNow(at(2026, 12, 11, 21, 5));
  t.model.reload();
  await flush();
  expect(t.calls[3][0]).toBe(todayStart(at(2026, 12, 11, 21, 5)));
});

test('more hours as the grid nears its end, up to a day and an hour', async () => {
  const t = setup();
  t.model.pickDay(1);
  await flush();
  const from = at(2026, 12, 12);
  for (let i = 1; i <= 5; i++) {
    await t.model.loadMore();
    await flush();
  }
  // 6 h, then 12, 18, 24 and 30: past a day and an hour, no more.
  expect(t.model.getState().to).toBe(from + 5 * CHUNK);
  expect(t.calls.length).toBe(5);
  expect(new Set(t.model.getState().events.map(e => e.id)).size).toBe(t.model.getState().events.length);
});

test("the minute's reload of more than a day: asked in pieces, so the last hours stay", async () => {
  const t = setup();
  t.model.pickDay(1);
  await flush();
  const from = at(2026, 12, 12);
  for (let i = 1; i <= 4; i++) {
    await t.model.loadMore();
    await flush();
  }
  expect(t.model.getState().to).toBe(from + 5 * CHUNK);
  const late = (s: {events: Programme[]}) => s.events.filter(e => e.channel === 'tv1' && e.start >= from + 24 * 3600).length;
  expect(late(t.model.getState())).toBe(6);
  t.model.reload();
  await flush();
  expect(t.model.getState().to).toBe(from + 5 * CHUNK);
  expect(late(t.model.getState())).toBe(6);
  expect(t.calls.every(([f, to]) => to - f <= 24 * 3600)).toBe(true);
});

test('a failure: said with nothing yet, kept quiet with a guide on screen', async () => {
  const t = setup();
  t.failOnce(new ApiError(503, 'Tvheadend is not answering'));
  t.model.reload();
  await flush();
  expect(t.model.getState()).toMatchObject({loaded: false, error: 'Tvheadend is not answering'});
  t.model.reload();
  await flush();
  expect(t.model.getState()).toMatchObject({loaded: true, error: null});
  t.failOnce(new ApiError(503, 'Tvheadend is not answering'));
  t.model.reload();
  await flush();
  expect(t.model.getState()).toMatchObject({loaded: true, message: null});
  t.failOnce(new ApiError(503, 'Tvheadend is not answering'));
  t.model.pickDay(3);
  await flush();
  expect(t.model.getState()).toMatchObject({loaded: true, day: 0, message: 'Tvheadend is not answering'});
});

describe('recording from the guide', () => {
  const p: Programme = {id: 42, channel: 'tv1', start: at(2026, 12, 11, 22), stop: at(2026, 12, 11, 23), title: 'New: News'};

  test('record, then the guide again', async () => {
    const t = setup();
    t.model.reload();
    await flush();
    await t.model.record(p, 'record');
    await flush();
    expect(t.api.record).toHaveBeenCalledWith(42);
    expect(t.model.getState().message).toBe('“New: News” will be recorded');
    expect(t.calls.length).toBe(2);
    t.model.messageShown();
    expect(t.model.getState().message).toBeNull();
  });

  test('cancel, skip, restore and stop change the recording', async () => {
    const t = setup();
    const dvr = {uuid: 'd9', state: 'scheduled'};
    await t.model.record({...p, dvr}, 'cancel');
    await t.model.record({...p, dvr}, 'skip');
    await t.model.record({...p, dvr}, 'restore');
    await t.model.record({...p, dvr}, 'stop');
    expect(t.api.changeRecording.mock.calls).toEqual([
      ['d9', 'cancel'],
      ['d9', 'cancel'],
      ['d9', 'record'],
      ['d9', 'stop'],
    ]);
  });

  test('series: the show without "New:", on its channel; cancelling one', async () => {
    const t = setup();
    await t.model.series(p, 'recordSeries', 'Test One');
    expect(t.model.getState().message).toBe('Every episode of “News” on Test One will be recorded');
    t.api.recordSeries.mockResolvedValueOnce({already: true});
    await t.model.series(p, 'recordSeries', null);
    expect(t.model.getState().message).toBe('You already have a series recording of “News” on this channel');
    await t.model.series({...p, dvr: {uuid: 'd1', series: 's7'}}, 'cancelSeries', null);
    expect(t.api.cancelSeries).toHaveBeenCalledWith('s7');
    expect(t.model.getState().message).toBe('Series recording cancelled');
  });

  test("a refusal is said", async () => {
    const t = setup();
    t.api.record.mockRejectedValueOnce(new ApiError(403, "Your account can't schedule recordings"));
    await t.model.record(p, 'record');
    expect(t.model.getState().message).toBe("Your account can't schedule recordings");
  });
});
