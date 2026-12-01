// Skip intro's matcher (server/markers/match.js) with made-up fingerprints: shared stretches found at any offset
// through a few changed bits, short gaps bridged, silence and short or unrelated stretches ignored, the stretch most
// episodes share winning over a recap two share, and the rules intros and credits are kept by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ITEM_SECONDS, MIN_SECONDS, creditsRule, introRule, partnersOf, pickSegment, popcount, runSeconds, sharedRuns,
  showMarkers, snapToChapter, staticItems,
} from '../server/markers/match.js';

// A seeded random number generator, so the made-up fingerprints are the same every run.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0);
  };
}

const noise = (n, seed) => {
  const r = random(seed);
  return Array.from({ length: n }, () => r());
};

/** Items with a few bits changed (what the same sound decoded again looks like). */
function blur(items, seed, maxBits = 3) {
  const r = random(seed);
  return items.map((v) => {
    let x = v;
    const bits = r() % (maxBits + 1);
    for (let k = 0; k < bits; k++) x ^= 1 << (r() % 32);
    return x >>> 0;
  });
}

const items = (n) => Math.round(n / ITEM_SECONDS);

/** A fingerprint: random sound, with [shared] put in at [at] items. */
function episode(length, seed, inserts = []) {
  const out = noise(length, seed);
  for (const { at, values } of inserts) for (let i = 0; i < values.length && at + i < length; i++) out[at + i] = values[i];
  return Uint32Array.from(out);
}

const THEME = noise(items(30), 999); // a 30 s intro tune

test('popcount and static items', () => {
  assert.equal(popcount(0), 0);
  assert.equal(popcount(0xffffffff), 32);
  assert.equal(popcount(0x80000001), 2);
  assert.deepEqual([...staticItems([5, 5, 7, 7, 7, 2])], [0, 1, 0, 1, 1, 0]);
});

test('a shared stretch is found at different offsets, through a few changed bits', () => {
  const a = episode(4000, 1, [{ at: 300, values: THEME }]);
  const b = episode(4000, 2, [{ at: 1200, values: blur(THEME, 7) }]);
  const runs = sharedRuns(a, b);
  assert.equal(runs.length, 1);
  const [r] = runs;
  assert.ok(Math.abs(r.a[0] - 300) <= 2 && Math.abs(r.a[1] - (300 + THEME.length - 1)) <= 2, `a ${r.a}`);
  assert.ok(Math.abs(r.b[0] - 1200) <= 2 && Math.abs(r.b[1] - (1200 + THEME.length - 1)) <= 2, `b ${r.b}`);
});

test('a short break in the tune (a voice over it) is bridged; a long one splits it', () => {
  const voiced = [...THEME];
  for (let i = 100; i < 100 + items(2); i++) voiced[i] = noise(1, i)[0];
  const a = episode(3000, 3, [{ at: 200, values: THEME }]);
  const b = episode(3000, 4, [{ at: 900, values: voiced }]);
  const [r] = sharedRuns(a, b);
  assert.ok(r.a[1] - r.a[0] >= THEME.length - 4, 'one stretch across the 2 s');
  const split = [...THEME];
  for (let i = 100; i < 100 + items(8); i++) split[i] = noise(1, i + 5000)[0];
  const runs = sharedRuns(a, episode(3000, 4, [{ at: 900, values: split }]));
  assert.ok(runs.every((x) => x.a[1] - x.a[0] < THEME.length - items(6)), 'not one stretch across 8 s');
});

test('silence matches nothing, and too short or unrelated stretches give nothing', () => {
  const silence = new Array(items(20)).fill(0x1234abcd);
  assert.deepEqual(sharedRuns(episode(2000, 5, [{ at: 100, values: silence }]), episode(2000, 6, [{ at: 700, values: silence }])), []);
  const short = THEME.slice(0, items(MIN_SECONDS - 5));
  assert.deepEqual(sharedRuns(episode(2000, 7, [{ at: 100, values: short }]), episode(2000, 8, [{ at: 400, values: short }])), []);
  assert.deepEqual(sharedRuns(episode(2000, 9), episode(2000, 10)), []);
  assert.deepEqual(sharedRuns(new Uint32Array(0), episode(10, 1)), []);
});

test('the stretch most partners share wins; a recap shared with one loses', () => {
  const recap = noise(items(40), 4242);
  const candidates = [
    { start: 60, end: 90, partner: 1 }, { start: 60.5, end: 90.2, partner: 2 }, { start: 59.8, end: 89.9, partner: 3 },
    { start: 2, end: 42, partner: 1 }, // the recap: longer, but only one partner shares it
  ];
  const seg = pickSegment(candidates, 2);
  assert.equal(seg.votes, 3);
  assert.ok(Math.abs(seg.start - 60) < 0.6 && Math.abs(seg.end - 90) < 0.3);
  assert.equal(pickSegment([{ start: 2, end: 42, partner: 1 }], 2), null, 'one partner is not enough when 3 were asked');
  assert.ok(recap.length > 0);
});

test('partners: the same season first, nearest first', () => {
  const eps = [
    { id: 1, seasonNumber: 1, order: 0 }, { id: 2, seasonNumber: 1, order: 1 }, { id: 3, seasonNumber: 1, order: 2 },
    { id: 4, seasonNumber: 2, order: 3 }, { id: 5, seasonNumber: 2, order: 4 },
  ];
  assert.deepEqual(partnersOf(eps[3], eps).map((e) => e.id), [5, 3, 2, 1]);
  assert.deepEqual(partnersOf(eps[0], eps, 2).map((e) => e.id), [2, 3]);
});

test('intros: 15 to 150 s, from 0 when they start right at it, snapped to a chapter nearby', () => {
  assert.equal(introRule({ start: 10, end: 20 }), null, 'too short');
  assert.equal(introRule({ start: 10, end: 200 }), null, 'too long');
  assert.deepEqual(introRule({ start: 1.2, end: 40 }), { start: 0, end: 40 });
  assert.deepEqual(introRule({ start: 61.5, end: 92.2 }, [{ start: 0 }, { start: 60 }, { start: 93 }]), { start: 60, end: 93 });
});

test('credits: in the second half, to the end when they nearly reach it, a scene after them kept', () => {
  assert.deepEqual(creditsRule({ start: 1250, end: 1290 }, 1300), { start: 1250, end: 1300 });
  assert.deepEqual(creditsRule({ start: 1200, end: 1250 }, 1300), { start: 1200, end: 1250 }, 'a scene after the credits');
  assert.equal(creditsRule({ start: 500, end: 560 }, 1300), null, 'before halfway');
  assert.equal(creditsRule({ start: 1290, end: 1300 }, 1300), null, 'too short');
  assert.equal(snapToChapter(100, [{ start: 0 }, { start: 105 }]), 100, 'beyond 3 s');
});

test('a show: each episode gets the intro and credits its partners share, in its own seconds', async () => {
  const CREDITS = noise(items(40), 777);
  const eps = [20, 47.3, 5.05, 75.5].map((introAt, k) => {
    const head = episode(items(150), 100 + k, [{ at: items(introAt), values: blur(THEME, k) }]);
    const tailStart = 1300 - 360;
    const tail = episode(items(365), 200 + k, [{ at: items(1300 - 40 - tailStart), values: blur(CREDITS, k + 10) }]);
    return { id: k + 1, seasonNumber: 1, order: k, duration: 1300, chapters: [], head: { start: 0, items: head }, tail: { start: tailStart, items: tail }, introAt };
  });
  const found = await showMarkers(eps);
  for (const ep of eps) {
    const { intro, credits } = found.get(ep.id);
    assert.ok(intro, `episode ${ep.id} has an intro`);
    const expect = runSeconds([items(ep.introAt), items(ep.introAt) + THEME.length - 1], 0);
    assert.ok(Math.abs(intro.start - (ep.introAt < 2.2 ? 0 : expect.start)) < 0.5, `episode ${ep.id} intro start ${intro.start}`);
    assert.ok(Math.abs(intro.end - expect.end) < 0.5, `episode ${ep.id} intro end ${intro.end}`);
    assert.ok(credits && Math.abs(credits.start - 1260) < 1.5 && credits.end === 1300, `episode ${ep.id} credits ${JSON.stringify(credits)}`);
  }
  // One episode alone, or without a tail: nothing to compare, nothing found.
  const alone = await showMarkers([eps[0]]);
  assert.deepEqual(alone.get(1), {});
});

test('two files of one episode are not compared with each other (by their numbers, or by their sound)', async () => {
  // Audit 30 November: a copy shares all its sound, so with few other episodes the intro was stretched past 150 s
  // (and dropped) and the credits started far too early (the median of the whole tail and the real credits).
  const CREDITS = noise(items(40), 778);
  const make = (id, episodeNumber, introAt, seed) => ({
    id, seasonNumber: 1, episodeNumber, order: id, duration: 1300, chapters: [], introAt,
    head: { start: 0, items: episode(items(330), seed, [{ at: items(introAt), values: blur(THEME, seed) }]) },
    tail: { start: 940, items: episode(items(365), seed + 50, [{ at: items(1300 - 40 - 940), values: blur(CREDITS, seed) }]) },
  });
  const copyOf = (ep, id, episodeNumber) => ({
    ...ep, id, episodeNumber, order: id,
    head: { start: 0, items: Uint32Array.from(blur([...ep.head.items], id + 300, 2)) },
    tail: { start: 940, items: Uint32Array.from(blur([...ep.tail.items], id + 400, 2)) },
  });
  const a = make(1, 1, 20, 11);
  const b = make(3, 2, 61.5, 13);
  for (const [what, copy] of [['numbered alike', copyOf(a, 2, 1)], ['numbered wrongly', copyOf(a, 2, 7)]]) {
    const found = await showMarkers([a, copy, b]);
    for (const ep of [a, copy, b]) {
      const { intro, credits } = found.get(ep.id);
      const expect = runSeconds([items(ep.introAt), items(ep.introAt) + THEME.length - 1], 0);
      assert.ok(intro && Math.abs(intro.start - expect.start) < 0.5 && Math.abs(intro.end - expect.end) < 0.5,
        `${what}: episode ${ep.id}'s intro ${JSON.stringify(intro)}, expected ${JSON.stringify(expect)}`);
      assert.ok(credits && Math.abs(credits.start - 1260) < 1.5 && credits.end === 1300, `${what}: episode ${ep.id}'s credits ${JSON.stringify(credits)}`);
    }
  }
  // Short episodes whose start is nearly all intro (50 s of 55) aren't copies of each other: the intro is under 150 s.
  const SHORT_THEME = noise(items(50), 990);
  const short = [1, 2, 3].map((n) => ({
    id: 10 + n, seasonNumber: 1, episodeNumber: n, order: n, duration: 220, chapters: [], tail: null,
    head: { start: 0, items: episode(items(55), 60 + n, [{ at: items(2), values: blur(SHORT_THEME, n) }]) },
  }));
  const foundShort = await showMarkers(short);
  for (const ep of short) assert.ok(foundShort.get(ep.id).intro, `short episode ${ep.id} has its intro`);
});

test('a 13 s intro is kept (a short logo or theme); 13 s shared near the end is not taken for the credits', async () => {
  // Seen on a real library: a studio's 15 s logo and a sitcom's theme measured just under 15 s, and a 14 s jingle late
  // in a sketch show's episodes would have brought Up next minutes early as "credits".
  const SHORT = noise(items(13), 1013);
  const STING = noise(items(13), 1014);
  const eps = [2, 30, 61.5, 9].map((introAt, k) => ({
    id: k + 1, seasonNumber: 1, episodeNumber: k + 1, order: k, duration: 1300, chapters: [], introAt,
    head: { start: 0, items: episode(items(200), 500 + k, [{ at: items(introAt), values: blur(SHORT, k + 1) }]) },
    tail: { start: 940, items: episode(items(365), 600 + k, [{ at: items(1300 - 20 - 940), values: blur(STING, k + 1) }]) },
  }));
  const found = await showMarkers(eps);
  for (const ep of eps) {
    const { intro, credits } = found.get(ep.id);
    const expect = runSeconds([items(ep.introAt), items(ep.introAt) + SHORT.length - 1], 0);
    assert.ok(intro && Math.abs(intro.end - expect.end) < 0.5, `episode ${ep.id}'s intro ${JSON.stringify(intro)}`);
    assert.equal(credits, undefined, `episode ${ep.id}: 13 s isn't credits`);
  }
  assert.equal(introRule({ start: 30, end: 41 }), null, 'under 12 s');
  assert.ok(introRule({ start: 30, end: 43 }));
});
