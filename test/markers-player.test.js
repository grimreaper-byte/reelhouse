// Skip intro and Up next in the players (web/js/markers.js; the Android app's PlayerLogic.kt and Kodi's skip.py
// follow the same table): which button shows when, what's off, and dismissing and bringing a button back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markerModes, segmentAt, segmentLabel, undismiss, usableMarkers } from '../web/js/markers.js';

const markers = usableMarkers([
  { type: 'credits', start: 1250, end: 1300 },
  { type: 'intro', start: 60, end: 90 },
  { type: 'intro', start: 100, end: 105 }, // too short
  { type: 'adverts', start: 200, end: 260 }, // not a kind there's a button for
  { type: 'intro', start: Number.NaN, end: 20 },
], 1300);

test('the usable markers: intros and credits of 10 s or more, inside the file, in order', () => {
  assert.deepEqual(markers, [{ type: 'intro', start: 60, end: 90 }, { type: 'credits', start: 1250, end: 1300 }]);
  assert.deepEqual(usableMarkers([{ type: 'credits', start: 1250, end: 1400 }], 1300), [{ type: 'credits', start: 1250, end: 1300 }]);
  assert.deepEqual(usableMarkers(null, 100), []);
  assert.deepEqual(usableMarkers([{ type: 'intro', start: 50, end: 70 }], 0), [{ type: 'intro', start: 50, end: 70 }], 'no duration known yet');
});

test('a button from half a second before a marker until a second before it ends', () => {
  const at = (t, modes, dismissed) => segmentAt(markers, t, modes, dismissed)?.type ?? null;
  assert.equal(at(59.4), null);
  assert.equal(at(59.6), 'intro');
  assert.equal(at(88.9), 'intro');
  assert.equal(at(89.1), null);
  assert.equal(at(600), null);
  assert.equal(at(1250), 'credits');
  assert.equal(at(1299.5), null);
  // Off: no button of that kind.
  assert.equal(at(70, { intro: 'off', credits: 'upnext' }), null);
  assert.equal(at(1260, { intro: 'button', credits: 'off' }), null);
  assert.equal(at(70, { intro: 'auto' }), 'intro', 'auto: the player skips it itself');
  assert.equal(at(70, {}), 'intro', 'anything not said: the default');
});

test('dismissed until the viewer goes back before it', () => {
  const dismissed = new Set(['credits']);
  assert.equal(segmentAt(markers, 1260, undefined, dismissed), null);
  undismiss(markers, 1249, dismissed);
  assert.ok(dismissed.has('credits'), 'a moment before it: still dismissed');
  undismiss(markers, 1200, dismissed);
  assert.ok(!dismissed.has('credits'));
  assert.equal(segmentAt(markers, 1260, undefined, dismissed)?.type, 'credits');
});

test('the modes and the words', () => {
  assert.deepEqual(markerModes(undefined), { intro: 'button', credits: 'upnext' });
  assert.deepEqual(markerModes({ intro: 'auto' }), { intro: 'auto', credits: 'upnext' });
  assert.equal(segmentLabel('intro', true), 'Skip intro');
  assert.equal(segmentLabel('credits', true), 'Play next episode');
  assert.equal(segmentLabel('credits', false), 'Skip credits');
});
