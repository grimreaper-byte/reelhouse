// When Skip intro's listening runs (server/markers/scheduler.js): the window (across midnight, all day), starting and
// stopping with it, waiting while the server is busy, an admin's Analyse now and Stop. Driven with a made-up clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, inWindow, nextWindowStart, parseTime } from '../server/markers/scheduler.js';

const at = (hh, mm) => new Date(2026, 10, 29, hh, mm);

test('times and the window', () => {
  assert.equal(parseTime('02:00'), 120);
  assert.equal(parseTime('23:59'), 1439);
  for (const bad of ['2:00', '24:00', '12:60', '', null, 'noon']) assert.equal(parseTime(bad), null, String(bad));
  assert.ok(!inWindow(at(1, 59), '02:00', '06:00'));
  assert.ok(inWindow(at(2, 0), '02:00', '06:00'));
  assert.ok(inWindow(at(5, 59), '02:00', '06:00'));
  assert.ok(!inWindow(at(6, 0), '02:00', '06:00'));
  // Across midnight.
  assert.ok(inWindow(at(23, 30), '23:00', '04:00'));
  assert.ok(inWindow(at(3, 0), '23:00', '04:00'));
  assert.ok(!inWindow(at(12, 0), '23:00', '04:00'));
  // The same time twice: all day.
  assert.ok(inWindow(at(12, 0), '03:00', '03:00'));
  assert.ok(!inWindow(at(3, 0), 'x', '04:00'));
  assert.deepEqual(nextWindowStart(at(10, 0), '02:00', '06:00'), new Date(2026, 10, 30, 2, 0));
  assert.deepEqual(nextWindowStart(at(1, 0), '02:00', '06:00'), new Date(2026, 10, 29, 2, 0));
  assert.equal(nextWindowStart(at(1, 0), '02:00', '02:00'), null);
});

/** A scheduler on a made-up clock with [n] episodes to do; each takes until [release] is called. */
function harness({ n = 3, enabled = true, from = '02:00', to = '06:00', available = true, newEpisodes = false, fresh = 0 } = {}) {
  const h = {
    clock: at(1, 0), busy: null, left: n, fresh, scopes: [], done: [], prepared: 0, finished: 0, pending: null,
    cfg: { enabled, from, to, newEpisodes },
  };
  h.scheduler = createScheduler({
    now: () => h.clock,
    config: () => h.cfg,
    available: () => available,
    busy: () => h.busy,
    waitMs: 5,
    prepare: async () => { h.prepared++; },
    finish: async () => { h.finished++; },
    hasNew: () => h.fresh > 0,
    next: ({ signal, onCurrent, scope }) => {
      h.scopes.push(scope);
      // [fresh] of the episodes left are new ones.
      if (h.left === 0 || (scope === 'new' && h.fresh === 0)) return Promise.resolve(false);
      onCurrent({ itemId: h.left });
      return new Promise((resolve, reject) => {
        h.pending = () => {
          h.left--;
          if (h.fresh > 0) h.fresh--;
          h.done.push(h.left);
          resolve('done');
        };
        signal.addEventListener('abort', () => reject(Object.assign(new Error('stopped'), { name: 'AbortError' })), { once: true });
      });
    },
  });
  h.step = async () => {
    for (let i = 0; i < 20 && !h.pending; i++) await new Promise((r) => setTimeout(r, 2));
    const p = h.pending;
    h.pending = null;
    p?.();
    await new Promise((r) => setTimeout(r, 2));
  };
  return h;
}

test('it starts in the window, works through what is left, and stops there', async () => {
  const h = harness();
  assert.equal(h.scheduler.tick(), null, 'before the window');
  h.clock = at(2, 0);
  const run = h.scheduler.tick();
  assert.ok(run);
  await h.step();
  await h.step();
  await h.step();
  await run;
  assert.equal(h.left, 0);
  assert.equal(h.scheduler.state.lastRun.ended, 'done');
  assert.equal(h.scheduler.state.lastRun.analysed, 3);
  assert.equal(h.finished, 1);
  // Nothing left: not started again in this window until a library changes.
  assert.equal(h.scheduler.tick(), null);
  h.left = 1;
  h.scheduler.poke();
  const again = h.scheduler.tick();
  await h.step();
  await again;
  assert.equal(h.left, 0);
});

test('the end of the window stops it mid-episode; that episode is still to do', async () => {
  const h = harness();
  h.clock = at(5, 30);
  const run = h.scheduler.tick();
  await h.step();
  for (let i = 0; i < 20 && !h.pending; i++) await new Promise((r) => setTimeout(r, 2));
  h.clock = at(6, 0);
  h.scheduler.tick();
  await run;
  assert.equal(h.left, 2, 'one done, the next stopped');
  assert.equal(h.scheduler.state.lastRun.ended, 'window');
  assert.equal(h.scheduler.state.running, false);
});

test('it waits while the server is busy, and says why', async () => {
  const h = harness({ n: 1 });
  h.clock = at(3, 0);
  h.busy = 'Someone is watching';
  const run = h.scheduler.tick();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.scheduler.state.waiting, 'Someone is watching');
  assert.equal(h.pending, null, 'nothing started');
  h.busy = null;
  await h.step();
  await run;
  assert.equal(h.left, 0);
});

test('new episodes are listened to as soon as a scan finds them, only those, outside the window', async () => {
  const h = harness({ n: 5, newEpisodes: true, fresh: 2 });
  h.clock = at(14, 0);
  assert.equal(h.scheduler.tick(), null, 'nothing before a scan');
  const run = h.scheduler.poke();
  assert.ok(run, 'a scan found new episodes');
  await h.step();
  await h.step();
  await run;
  assert.deepEqual([h.left, h.fresh], [3, 0], 'the two new ones, not the three waiting for the window');
  assert.ok(h.scopes.every((s) => s === 'new'));
  assert.equal(h.scheduler.state.lastRun.newOnly, true);
  assert.equal(h.scheduler.tick(), null, 'done: nothing until the next scan or the window');
  assert.equal(h.scheduler.poke(), null, 'a scan with nothing new: no run');
  // The window still does the rest: the new-episode run didn't count as having done everything.
  h.clock = at(2, 30);
  const night = h.scheduler.tick();
  assert.ok(night);
  for (let i = 0; i < 3; i++) await h.step();
  await night;
  assert.equal(h.left, 0);
  assert.equal(h.scopes.at(-1), 'all');
});

test('with the switch off, a scan leaves new episodes for the window', async () => {
  const h = harness({ n: 2, newEpisodes: false, fresh: 2 });
  h.clock = at(14, 0);
  assert.equal(h.scheduler.poke(), null);
  assert.equal(h.scheduler.tick(), null);
  const off = harness({ n: 2, enabled: false, newEpisodes: true, fresh: 1 });
  off.clock = at(14, 0);
  const run = off.scheduler.poke();
  assert.ok(run, 'the window switched off: new episodes still, when that one is on');
  await off.step();
  await run;
  assert.equal(off.left, 1);
});

test('Analyse now runs outside the window until done; Stop stops it; nothing runs without fingerprints or when off', async () => {
  const h = harness({ n: 2, enabled: false });
  assert.equal(h.scheduler.tick(), null, 'switched off');
  const run = h.scheduler.analyseNow();
  await h.step();
  await h.step();
  await run;
  assert.equal(h.left, 0);
  assert.equal(h.scheduler.state.manual, false, 'done: back to the window');

  const s = harness({ n: 5, enabled: false });
  const run2 = s.scheduler.analyseNow();
  await s.step();
  for (let i = 0; i < 20 && !s.pending; i++) await new Promise((r) => setTimeout(r, 2));
  s.scheduler.stop();
  await run2;
  assert.equal(s.scheduler.state.lastRun.ended, 'stopped');
  assert.equal(s.left, 4);

  const none = harness({ available: false });
  none.clock = at(3, 0);
  assert.equal(none.scheduler.tick(), null);
  assert.equal(none.scheduler.analyseNow(), null);
});

test('the server gets a turn between episodes, even ones passed over at once (their files offline)', async () => {
  // Audit 30 November: episodes whose files couldn't be reached were each over without a wait, so a run went through
  // every one of them (a whole library on an unplugged drive) without anything else on the server getting a look in.
  let calls = 0;
  const scheduler = createScheduler({
    now: () => at(3, 0),
    config: () => ({ enabled: true, from: '02:00', to: '06:00', newEpisodes: false }),
    available: () => true,
    busy: () => null,
    prepare: async () => {},
    finish: async () => {},
    next: async () => (++calls > 50 ? false : 'missing'),
  });
  let seenAt = null;
  setImmediate(() => { seenAt = calls; });
  await scheduler.tick();
  assert.equal(calls, 51);
  assert.ok(seenAt != null && seenAt < 5, `the server's turn came after ${seenAt} episodes`);
  assert.equal(scheduler.state.lastRun.ended, 'done');
  assert.equal(scheduler.state.lastRun.missing, 50, 'Settings says some files couldn’t be reached');
  assert.equal(scheduler.state.idle, true, 'not again in this window: a scan or the next window tries them');
});
