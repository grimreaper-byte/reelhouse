import {ApiError} from '../src/api/http';
import {ReelhouseApi} from '../src/api/reelhouse';
import {fakeFetch} from './fakeFetch';

const BASE = 'http://reelhouse.test:8599';
const LIST = '/api/live/abc/index.m3u8';

function api(answers: Parameters<typeof fakeFetch>[0]) {
  const f = fakeFetch(answers);
  return {api: new ReelhouseApi({fetch: f.fetch, base: () => BASE, token: () => 'tok'}), calls: f.calls};
}

describe("a live stream's playlist", () => {
  test('there: ready', async () => {
    const {api: a} = api({[`GET ${BASE}${LIST}`]: {body: '#EXTM3U'}});
    await expect(a.livePlaylistReady(LIST)).resolves.toBe(true);
  });

  test('"Not ready": not yet', async () => {
    const {api: a} = api({[`GET ${BASE}${LIST}`]: {status: 404, body: 'Not ready'}});
    await expect(a.livePlaylistReady(LIST)).resolves.toBe(false);
  });

  test("the server's reason when it stopped", async () => {
    const {api: a} = api({[`GET ${BASE}${LIST}`]: {status: 410, body: 'No free tuner'}});
    await expect(a.livePlaylistReady(LIST)).rejects.toEqual(new ApiError(410, 'No free tuner'));
    const {api: b} = api({[`GET ${BASE}${LIST}`]: {status: 404, body: 'Session expired'}});
    await expect(b.livePlaylistReady(LIST)).rejects.toEqual(new ApiError(404, 'Session expired'));
  });
});

test('starting a channel names the one it leaves, and guide entries get a title', async () => {
  const {api: a, calls} = api({
    [`POST ${BASE}/api/livetv/play/ch%201`]: {
      body: {playId: 'p2', url: LIST, now: {id: 1, channel: 'ch 1', start: 0, stop: 60}},
    },
    [`GET ${BASE}/api/livetv/guide?from=100&to=200`]: {
      body: {from: 0, to: 200, now: 150, channels: [], events: [{id: 1, channel: 'x', start: 0, stop: 60, title: ''}]},
    },
  });
  const info = await a.playLive('ch 1', '4m-720', 'p1');
  expect(calls[0].body).toEqual({quality: '4m-720', previousSession: 'p1'});
  expect(calls[0].headers.Authorization).toBe('Bearer tok');
  expect(info.now?.title).toBe('Untitled');
  await a.playLive('ch 1', 'original', null);
  expect(calls[1].body).toEqual({quality: 'original'});
  await a.playLive('ch 1', 'original', null, {boostDb: 5, normalise: false});
  expect(calls[2].body).toEqual({quality: 'original', volume: {boostDb: 5, normalise: false}});
  const g = await a.guide(100, 200);
  expect(g.events[0].title).toBe('Untitled');
  expect(g.canRecord).toBe(false);
});
