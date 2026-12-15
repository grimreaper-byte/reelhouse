# This device's "Pause live TV (uses InputStream FFmpeg Direct)" switch: on, a channel plays through FFmpeg Direct
# (it can pause); off, through Kodi's own player (no pause), for a Kodi where FFmpeg Direct's start hangs (a LibreELEC
# box, 13 December 2026). Also what the phone is told and the one offer to install FFmpeg Direct.
import json
import unittest

import helpers  # noqa: F401  (puts the add-on on sys.path)
import kodistubs

kodistubs.install()

import xbmc  # noqa: E402

from resources.lib import connection, plugin, remote, service, utils  # noqa: E402

ENABLED = 'System.AddonIsEnabled({})'.format(utils.TIMESHIFT_PLAYER)


class FakeApi(object):
    base_url = 'http://rh'

    def __init__(self, radio=False):
        self.radio, self.posted = radio, []

    def post(self, path, body):
        self.posted.append((path, body))
        return {'playId': 'live-1', 'url': '/api/live/live-1/index.m3u8', 'radio': self.radio,
                'channel': {'name': 'Test One', 'radio': self.radio}, 'now': {'title': 'News'}}

    def media_url(self, path, **params):
        return 'http://rh' + path


class LivePauseTests(unittest.TestCase):
    def setUp(self):
        kodistubs.PROPERTIES.clear()
        kodistubs.SETTINGS.pop(utils.LIVE_PAUSE_SETTING, None)
        self.api = FakeApi()
        self.saved = (connection.api, plugin.wait_for_playlist, xbmc.getCondVisibility)
        connection.api = lambda: self.api
        plugin.wait_for_playlist = lambda url, timeout=25: True
        self.installed = True
        xbmc.getCondVisibility = lambda c: self.installed and c == ENABLED

    def tearDown(self):
        connection.api, plugin.wait_for_playlist, xbmc.getCondVisibility = self.saved
        kodistubs.SETTINGS.pop(utils.LIVE_PAUSE_SETTING, None)

    def started(self):
        item = plugin.start_channel('uuid-1')
        return item, json.loads(kodistubs.PROPERTIES[utils.LIVE_PROPERTY])

    def test_on_by_default_a_channel_plays_through_ffmpeg_direct(self):
        item, live = self.started()
        self.assertEqual(item.properties.get('inputstream'), utils.TIMESHIFT_PLAYER)
        self.assertEqual(item.properties.get('inputstream.ffmpegdirect.stream_mode'), 'timeshift')
        self.assertEqual(item.path, 'http://rh/api/live/live-1/index.m3u8')
        self.assertTrue(live['pause'])

    def test_switched_off_kodis_own_player_plays_it(self):
        kodistubs.SETTINGS[utils.LIVE_PAUSE_SETTING] = 'false'
        item, live = self.started()
        self.assertEqual(item.properties, {})
        self.assertEqual(item.path, 'http://rh/api/live/live-1/index.m3u8')
        self.assertFalse(live['pause'])

    def test_without_ffmpeg_direct_or_for_radio_no_pause_whatever_the_switch(self):
        self.installed = False
        item, live = self.started()
        self.assertEqual((item.properties, live['pause']), ({}, False))
        self.installed = True
        self.api.radio = True
        item, live = self.started()
        self.assertEqual((item.properties, live['pause']), ({}, False))

    def test_the_phone_is_offered_pause_only_when_the_channel_can(self):
        owner = type('Owner', (), {'send': lambda _self, *args: None})()
        player = service.Player(owner, controls=type('C', (), {'tick': lambda s: None, 'stop': lambda s: None})())
        saved_rpc = utils.rpc
        utils.rpc = lambda method, **params: {}
        try:
            player.live = {'playId': 'live-1', 'pause': False}
            self.assertFalse(remote.controls_now(player)['canPause'])
            player.live = {'playId': 'live-1', 'pause': True}
            self.assertTrue(remote.controls_now(player)['canPause'])
            # Started by an add-on from before the switch: as a channel started now would be.
            player.live = {'playId': 'live-1'}
            self.assertTrue(remote.controls_now(player)['canPause'])
            kodistubs.SETTINGS[utils.LIVE_PAUSE_SETTING] = 'false'
            self.assertFalse(remote.controls_now(player)['canPause'])
        finally:
            utils.rpc = saved_rpc

    def test_ffmpeg_direct_isnt_offered_with_the_switch_off(self):
        from resources.lib.ui import app
        screens = app.App.__new__(app.App)  # without signing in
        screens.me = {'liveTv': {'available': True}}
        kodistubs.SETTINGS.pop(app.TIMESHIFT_ASKED, None)
        self.installed = False
        xbmc.getCondVisibility = lambda c: False  # not installed
        try:
            self.assertTrue(screens.timeshift_wanted())
            kodistubs.SETTINGS[utils.LIVE_PAUSE_SETTING] = 'false'
            self.assertFalse(screens.timeshift_wanted())
        finally:
            kodistubs.SETTINGS.pop(app.TIMESHIFT_ASKED, None)


if __name__ == '__main__':
    unittest.main()
