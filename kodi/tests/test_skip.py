# Skip intro and Up next in Kodi (skip.py): the same rules as the web player and the app (test/markers-player.test.js,
# MarkersTest.kt), and the dialog's behaviour with Kodi stubbed out: when a button is due, what OK, Back and the
# arrows do, Up next's countdown, an automatic skip, the next episode from Kodi's playlist or as the screens play it.
import json
import unittest

import helpers  # noqa: F401  (puts the add-on on sys.path)
import kodistubs

kodistubs.install()

import xbmc  # noqa: E402

from resources.lib import service, skip, utils  # noqa: E402

MARKERS = [
    {'type': 'credits', 'start': 1250, 'end': 1300},
    {'type': 'intro', 'start': 60, 'end': 90},
    {'type': 'intro', 'start': 100, 'end': 105},   # too short
    {'type': 'adverts', 'start': 200, 'end': 260},  # not a kind there's a button for
    {'type': 'intro', 'start': 'x', 'end': 20},
]


class RulesTests(unittest.TestCase):
    def setUp(self):
        skip.set_defaults(None)

    def test_the_usable_markers(self):
        self.assertEqual(skip.usable_markers(MARKERS, 1300), [
            {'type': 'intro', 'start': 60.0, 'end': 90.0}, {'type': 'credits', 'start': 1250.0, 'end': 1300.0}])
        self.assertEqual(skip.usable_markers([{'type': 'credits', 'start': 1250, 'end': 1400}], 1300)[0]['end'], 1300)
        self.assertEqual(skip.usable_markers(None, 100), [])
        self.assertEqual(len(skip.usable_markers([{'type': 'intro', 'start': 50, 'end': 70}], None)), 1)

    def test_a_button_from_half_a_second_before_until_a_second_before_the_end(self):
        markers = skip.usable_markers(MARKERS, 1300)

        def at(t, mode=None, dismissed=()):
            seg = skip.segment_at(markers, t, mode, dismissed)
            return seg and seg['type']
        self.assertIsNone(at(59.4))
        self.assertEqual(at(59.6), 'intro')
        self.assertEqual(at(88.9), 'intro')
        self.assertIsNone(at(89.1))
        self.assertEqual(at(1250), 'credits')
        self.assertIsNone(at(1299.5))
        self.assertIsNone(at(70, {'intro': 'off', 'credits': 'upnext'}))
        self.assertIsNone(at(1260, {'intro': 'button', 'credits': 'off'}))
        self.assertEqual(at(70, {'intro': 'auto'}), 'intro')
        dismissed = {'credits'}
        self.assertIsNone(at(1260, dismissed=dismissed))
        skip.undismiss(markers, 1249, dismissed)
        self.assertIn('credits', dismissed)
        skip.undismiss(markers, 1200, dismissed)
        self.assertNotIn('credits', dismissed)

    def test_the_servers_choices_and_the_next_episodes_name(self):
        self.assertEqual(skip.modes(), {'intro': 'button', 'credits': 'upnext'})
        skip.set_defaults({'markers': {'intro': 'auto', 'credits': 'off', 'other': 'x'}})
        self.assertEqual(skip.modes(), {'intro': 'auto', 'credits': 'off'})
        skip.set_defaults({'audio': {}})  # an older server: the defaults again
        self.assertEqual(skip.modes(), {'intro': 'button', 'credits': 'upnext'})
        self.assertEqual(skip.next_label({'seasonNumber': 1, 'episodeNumber': 2, 'title': 'Two'}), 'S1 · E2 — Two')
        self.assertEqual(skip.next_label({'title': 'A Special'}), 'A Special')
        # Audit 30 November: as the screens and the web app write them (it said "S1 · ENone", "S0 · E2").
        self.assertEqual(skip.next_label({'seasonNumber': 1, 'episodeNumber': None, 'title': 'News'}), 'S1 — News')
        self.assertEqual(skip.next_label({'seasonNumber': 0, 'episodeNumber': 2, 'title': 'Xmas'}), 'Special · E2 — Xmas')
        self.assertEqual(skip.next_label({'seasonNumber': 1, 'episodeNumber': 3, 'episodeEnd': 4, 'title': 'Two'}), 'S1 · E3–4 — Two')


class FakeDialog(object):
    def __init__(self):
        self.focus, self.closed, self.ready_now = 0, 0, True

    def setFocusId(self, control_id):
        self.focus = control_id

    def getFocusId(self):
        return self.focus

    def close(self):
        self.closed += 1


class FakePlayer(object):
    """The service's player, as far as the controls use it."""
    def __init__(self):
        self.position, self.finished, self.current, self.live = 0.0, 0, {'id': 11}, None
        self.service = type('S', (), {'send': lambda *a: None})()

    def finish_here(self):
        self.finished += 1


class ControlsTests(unittest.TestCase):
    def setUp(self):
        skip.set_defaults(None)
        kodistubs.PROPERTIES.clear()
        del kodistubs.PLAYED[:]
        del kodistubs.BUILTINS[:]
        del kodistubs.NOTIFICATIONS[:]
        self.spawned = []
        self.controls = skip.SkipControls(spawn=self.spawned.append, now=lambda: 0.0)
        self.player = FakePlayer()
        self._queued = skip.next_queued
        self.played = []
        self._play = skip.remote.play
        skip.remote.play = lambda item_id, start, player=None, fresh=True: self.played.append((item_id, start, fresh))

    def tearDown(self):
        skip.next_queued = self._queued
        skip.remote.play = self._play
        skip.set_defaults(None)

    def start(self, nxt=True):
        info = {'id': 11, 'duration': 1300, 'markers': MARKERS, 'next': {'id': 12, 'label': 'S1 · E2 — Two'} if nxt else None}
        self.controls.start(info, self.player)
        self.dialog = FakeDialog()
        self.controls.dialog = self.dialog

    def shown(self):
        return kodistubs.PROPERTIES.get(skip.SHOWING)

    def test_skip_intro_shows_for_the_intro_and_ok_goes_past_it(self):
        self.start()
        self.assertEqual(len(self.spawned), 1, 'the dialog thread')
        self.controls.tick(30, False)
        self.assertEqual(self.shown(), '')
        self.controls.tick(60, False)
        self.assertEqual(self.shown(), 'button')
        self.assertEqual(kodistubs.PROPERTIES[skip.LABEL], utils.string(30146))
        self.assertEqual(self.dialog.focus, skip.SKIP_BUTTON)
        self.assertEqual(self.controls.for_phone(), {'type': 'intro', 'next': False})
        self.controls.on_click(self.dialog, skip.SKIP_BUTTON)
        self.assertIn(('seek', 90.0), kodistubs.PLAYED)
        self.assertEqual(self.player.position, 90.0)
        self.assertEqual(self.shown(), '')
        self.assertGreaterEqual(self.dialog.closed, 1)
        self.assertIsNone(self.controls.for_phone())

    def test_the_arrows_wind_on_and_back_and_back_puts_the_button_away(self):
        self.start()
        self.controls.tick(70, False)
        self.controls.on_action(self.dialog, skip.ACTION_RIGHT)
        self.assertIn(('seek', 10.0), kodistubs.PLAYED)  # the stub's player is at 0
        self.controls.on_action(self.dialog, skip.ACTION_NAV_BACK)
        self.assertEqual(self.shown(), '')
        self.controls.tick(75, False)
        self.assertEqual(self.shown(), '', 'put away for this intro')
        self.controls.tick(40, False)  # back before it
        self.controls.tick(61, False)
        self.assertEqual(self.shown(), 'button')

    def test_kodis_own_controls_open_over_it(self):
        self.start()
        self.controls.tick(70, False)
        self.controls.on_action(self.dialog, skip.ACTION_SHOW_OSD)
        self.assertEqual(kodistubs.BUILTINS, ['ActivateWindow(videoosd)'])
        self.assertEqual(self.dialog.closed, 1)
        self.assertEqual(self.shown(), 'button', 'still due: back when Kodi\'s controls close')

    def test_skipped_by_itself_once_when_the_admin_says_so(self):
        skip.set_defaults({'markers': {'intro': 'auto'}})
        self.start()
        self.controls.tick(61, False)
        self.assertEqual(kodistubs.PLAYED, [('seek', 90.0)])
        self.assertEqual(len(kodistubs.NOTIFICATIONS), 1)
        self.controls.tick(70, False)  # wound back into it: not skipped again
        self.assertEqual(len(kodistubs.PLAYED), 1)
        self.controls.tick(30, False)  # back before it: it is next time
        self.controls.tick(61, False)
        self.assertEqual(len(kodistubs.PLAYED), 2)

    def test_up_next_counts_only_while_playing_then_plays_the_queued_episode(self):
        skip.next_queued = lambda item_id: item_id == 12
        self.start()
        self.controls.tick(1250, False)
        self.assertEqual(self.shown(), 'upnext')
        self.assertEqual(kodistubs.PROPERTIES[skip.NEXT_TITLE], 'S1 · E2 — Two')
        self.assertEqual(self.dialog.focus, skip.PLAY_NOW)
        self.assertEqual(self.controls.for_phone(), {'type': 'credits', 'next': True})
        for _ in range(5):
            self.controls.tick(1251, True)  # paused: no counting
        self.assertEqual(self.controls.left, skip.UP_NEXT_SECONDS)
        for n in range(skip.UP_NEXT_SECONDS - 1):
            self.controls.tick(1252 + n, False)
        self.assertNotIn('playnext', kodistubs.PLAYED)
        self.controls.tick(1262, False)
        self.assertIn('playnext', kodistubs.PLAYED)
        self.assertEqual(self.shown(), '')

    def test_from_kodis_library_the_next_episode_plays_as_the_screens_play_it(self):
        skip.next_queued = lambda item_id: False
        self.start()
        self.controls.tick(1250, False)
        self.controls.on_click(self.dialog, skip.PLAY_NOW)
        self.spawned[-1]()
        self.assertEqual(self.played, [(12, 0, False)], 'its subtitles carry on')

    def test_the_file_ending_while_up_next_counts_goes_on_to_the_next_episode(self):
        # Audit 30 November: played from Kodi's own library, Kodi stops at the end of the file, and the countdown went
        # with it: nothing played next (the web player and the app carry on counting, then play it).
        skip.next_queued = lambda item_id: False
        self.start()
        self.controls.tick(1290, False)
        self.assertEqual(self.shown(), 'upnext')
        self.controls.ended()
        self.assertEqual(self.shown(), '')
        self.spawned[-1]()
        self.assertEqual(self.played, [(12, 0, False)])

    def test_the_file_ending_with_the_season_queued_or_up_next_put_away_plays_nothing_more(self):
        skip.next_queued = lambda item_id: item_id == 12
        self.start()
        self.controls.tick(1290, False)
        skip.next_queued = lambda item_id: False  # Kodi's playlist may already have moved on when it says the file ended
        before = len(self.spawned)
        self.controls.ended()
        self.assertEqual(len(self.spawned), before, "Kodi's playlist plays it by itself")
        self.start()
        self.controls.tick(1290, False)
        self.controls.on_action(self.dialog, skip.ACTION_NAV_BACK)  # Watch credits
        before = len(self.spawned)
        self.controls.ended()
        self.assertEqual(len(self.spawned), before, 'Up next was put away')
        self.assertEqual(self.played, [])

    def test_watch_credits_lets_them_play(self):
        self.start()
        self.controls.tick(1250, False)
        self.controls.on_action(self.dialog, skip.ACTION_NAV_BACK)
        self.assertEqual(self.shown(), '')
        self.controls.tick(1270, False)
        self.assertEqual(self.shown(), '')
        self.assertNotIn('playnext', kodistubs.PLAYED)

    def test_skip_credits_after_the_last_episode_ends_it(self):
        self.start(nxt=False)
        self.controls.tick(1255, False)
        self.assertEqual(self.shown(), 'button')
        self.assertEqual(kodistubs.PROPERTIES[skip.LABEL], utils.string(30147))
        self.assertFalse(self.controls.skip('intro'), 'the phone saw another button')
        self.assertTrue(self.controls.skip('credits'))
        self.assertEqual(self.player.finished, 1)
        self.assertFalse(self.controls.skip(), 'nothing left to skip')

    def test_nothing_without_markers_or_with_both_off(self):
        self.controls.start({'id': 11, 'markers': []}, self.player)
        self.assertEqual(self.spawned, [])
        self.controls.tick(60, False)
        self.assertNotIn(skip.SHOWING, kodistubs.PROPERTIES)
        skip.set_defaults({'markers': {'intro': 'off', 'credits': 'off'}})
        self.start()
        self.controls.tick(60, False)
        self.controls.tick(1260, False)
        self.assertEqual(self.shown(), '')


class ServiceTests(unittest.TestCase):
    """The service's player hands Reelhouse's items, with their markers, to the controls."""

    def test_an_item_with_markers_starts_them_and_leaving_it_stops_them(self):
        calls = []
        fake = type('Skips', (), {
            'start': lambda _s, info, player: calls.append(('start', info.get('markers'), (info.get('next') or {}).get('id'))),
            'stop': lambda _s: calls.append('stop'),
            'tick': lambda _s, position, paused: calls.append(('tick', position)),
            'for_phone': lambda _s: None,
        })()
        owner = type('Owner', (), {'send': lambda *a: None})()
        player = service.Player(owner, controls=type('C', (), {'tick': lambda s: None, 'start': lambda *a: None, 'stop': lambda s: None})(), skips=fake)
        kodistubs.PROPERTIES[utils.PLAYING_PROPERTY] = json.dumps({
            'id': 11, 'playId': 'p', 'duration': 1300, 'markers': [{'type': 'intro', 'start': 60, 'end': 90}],
            'next': {'id': 12, 'label': 'S1 · E2 — Two'},
        })
        player.playing_file = 'http://rh:8484/api/stream/11?X-Reelhouse-Token=t'
        player.onAVStarted()
        self.assertEqual(calls[0], ('start', [{'type': 'intro', 'start': 60, 'end': 90}], 12))
        player.tick()
        self.assertEqual(calls[-1][0], 'tick')
        player.onPlayBackStopped()
        self.assertIn('stop', calls)


if __name__ == '__main__':
    unittest.main()
