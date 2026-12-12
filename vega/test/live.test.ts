import {Channel} from '../src/api/types';
import {BehindClock, behindText, nowRefreshDelayMs, StreamToStop, zapTarget} from '../src/livetv/live';

const ch = (uuid: string, radio = false): Channel => ({uuid, name: uuid, radio});

describe('changing channel', () => {
  const list = [ch('a'), ch('r1', true), ch('b'), ch('c'), ch('r2', true)];

  test('up and down go round the channels of the same kind', () => {
    expect(zapTarget(list, 'a', false, 1)?.uuid).toBe('b');
    expect(zapTarget(list, 'c', false, 1)?.uuid).toBe('a');
    expect(zapTarget(list, 'a', false, -1)?.uuid).toBe('c');
    expect(zapTarget(list, 'r1', true, 1)?.uuid).toBe('r2');
    expect(zapTarget(list, 'r2', true, 1)?.uuid).toBe('r1');
  });

  test('a channel found to be radio goes on to radio stations', () => {
    expect(zapTarget(list, 'b', true, 1)?.uuid).toBe('r2');
  });

  test('nowhere to go', () => {
    expect(zapTarget([ch('a')], 'a', false, 1)).toBeNull();
    expect(zapTarget(list, 'gone', false, 1)).toBeNull();
  });
});

test('how far behind live it says', () => {
  expect(behindText(0)).toBeNull();
  expect(behindText(10_000)).toBeNull();
  expect(behindText(20_000)).toBe('<1 min behind');
  expect(behindText(185_000)).toBe('3 min behind');
});

test("asking again what's on: just after it ends, within limits", () => {
  const now = 1_000_000_000_000;
  expect(nowRefreshDelayMs(now / 1000 + 60, now)).toBe(62_000);
  expect(nowRefreshDelayMs(now / 1000 - 60, now)).toBe(5_000);
  expect(nowRefreshDelayMs(now / 1000 + 7200, now)).toBe(30 * 60_000);
  expect(nowRefreshDelayMs(null, now)).toBe(5 * 60_000);
});

describe('the stream to stop', () => {
  test('kept until the server takes a start that names it', () => {
    const s = new StreamToStop();
    expect(s.starting(null)).toBeNull();
    expect(s.starting('one')).toBe('one');
    // A second quick change before the first got there: still the first.
    expect(s.starting(null)).toBe('one');
    s.started();
    expect(s.take()).toBeNull();
  });

  test('leaving takes it', () => {
    const s = new StreamToStop();
    s.starting('one');
    expect(s.take()).toBe('one');
    expect(s.take()).toBeNull();
  });
});

test('behind live: the clock against the stream', () => {
  const b = new BehindClock();
  expect(b.behindMs(5000, 3)).toBe(0); // not started
  b.atLive(10_000, 100);
  expect(b.behindMs(20_000, 110)).toBe(0); // playing along
  expect(b.behindMs(80_000, 110)).toBe(60_000); // paused a minute
  expect(b.behindMs(90_000, 120)).toBe(60_000); // playing on, as far behind
  b.atLive(90_000, 0); // back to live (a new stream starts its clock again)
  expect(b.behindMs(91_000, 1)).toBe(0);
  b.reset();
  expect(b.started).toBe(false);
});
