// The web players' mini player (web/js/player-dock.js): what leaving a player's page does, and which pages are a
// player's. The dock itself (adopting a player, the bar) is checked in a real browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPlayerPage, onLeave } from '../web/js/player-dock.js';

test('the players’ pages', () => {
  for (const path of ['/play/12', '/livetv/watch/0a1b2c', '/radio/listen/0a1b2c']) assert.equal(isPlayerPage(path), true, path);
  for (const path of ['/', '/item/12', '/library/3', '/livetv', '/radio', '/play', '/playlists/1', '/search', '', null, undefined]) {
    assert.equal(isPlayerPage(path), false, String(path));
  }
});

test('leaving a player’s page for another page shrinks it into the bar', () => {
  assert.equal(onLeave({}, '/item/12'), 'minimise', 'Back to the film’s page');
  assert.equal(onLeave({ stopping: false }, '/'), 'minimise', 'Home');
  assert.equal(onLeave({ stopping: false }, '/livetv'), 'minimise', 'Back to the guide');
});

test('Stop, or another player’s page taking its place, stops it', () => {
  assert.equal(onLeave({ stopping: true }, '/item/12'), 'stop', 'Stop pressed');
  assert.equal(onLeave({}, '/play/13'), 'stop', 'the next episode');
  assert.equal(onLeave({}, '/livetv/watch/0a1b2c'), 'stop', 'a channel from the phone');
  assert.equal(onLeave({}, '/radio/listen/0a1b2c'), 'stop', 'a radio station');
});
