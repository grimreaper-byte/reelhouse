# Skip intro, and Up next when an episode's end credits start, in Kodi: the same rules as the web player
# (web/js/markers.js) and the Android app (PlayerLogic.kt). The server sends an episode's markers with its playback
# (plugin.play hands them to the service), and what to do at each with its defaults (Settings → Intros & credits).
#
# While a button is due, a small dialog of the add-on's own sits over the picture (reelhouse-skip.xml), as Reelhouse's
# live TV controls do (live_osd.py): a dialog over the picture gets the remote first, so OK presses the button. Kodi's
# own controls open over it (the dialog steps aside while they're open), and play/pause and the like still reach
# Kodi's player.
import re
import threading
import time

import xbmc
import xbmcgui

from . import remote, utils
from .ui import model
from .utils import string

LAYOUT = 'reelhouse-skip.xml'
# Home window properties the layout goes by (a dialog doesn't draw changes to its own once it's open).
SHOWING, LABEL, NEXT_TITLE, COUNTDOWN = 'reelhouse.skip', 'reelhouse.skiplabel', 'reelhouse.skipnext', 'reelhouse.skipcount'
SKIP_BUTTON, PLAY_NOW, WATCH_CREDITS = 401, 402, 403

DEFAULT_MODES = {'intro': 'button', 'credits': 'upnext'}
UP_NEXT_SECONDS = 10
MIN_LENGTH = 10  # seconds: anything shorter gets no button
SEEK = 10        # left and right with the Skip button showing wind back and on, as with Kodi's own player
STEP_ASIDE = 1   # seconds before the dialog comes back after handing the remote to Kodi's controls

ACTION_LEFT, ACTION_RIGHT, ACTION_UP, ACTION_DOWN = 1, 2, 3, 4
ACTION_PREVIOUS_MENU, ACTION_SHOW_INFO, ACTION_STOP, ACTION_SHOW_OSD, ACTION_NAV_BACK = 10, 11, 13, 24, 92
ACTION_CONTEXT_MENU, ACTION_MENU = 117, 163
BACK = (ACTION_PREVIOUS_MENU, ACTION_NAV_BACK)
TO_KODI = (ACTION_UP, ACTION_DOWN, ACTION_SHOW_OSD, ACTION_CONTEXT_MENU, ACTION_MENU)

_modes = dict(DEFAULT_MODES)


def set_defaults(defaults):
    """Takes the server's defaults (the event stream's hello, and its defaults event when an admin changes them):
    defaults.markers = {intro: button|auto|off, credits: upnext|off}. Older servers send none: the defaults."""
    markers = (defaults or {}).get('markers') if isinstance(defaults, dict) else None
    _modes.clear()
    _modes.update(DEFAULT_MODES)
    if isinstance(markers, dict):
        _modes.update((k, v) for k, v in markers.items() if k in DEFAULT_MODES and isinstance(v, str))


def modes():
    return dict(_modes)


# ---------- the rules (no Kodi needed) ----------

def usable_markers(markers, duration=None):
    """The markers worth a button: an intro or credits of 10 s or more, inside the file, in order."""
    d = duration if isinstance(duration, (int, float)) and duration > 0 else float('inf')
    out = []
    for m in markers or []:
        if not isinstance(m, dict) or m.get('type') not in ('intro', 'credits'):
            continue
        try:
            start, end = max(0.0, float(m['start'])), min(float(m['end']), d)
        except (KeyError, TypeError, ValueError):
            continue
        if start == start and end == end and end - start >= MIN_LENGTH and start < d:  # (NaN is never equal)
            out.append({'type': m['type'], 'start': start, 'end': end})
    return sorted(out, key=lambda m: m['start'])


def segment_at(markers, t, mode=None, dismissed=()):
    """The marker to show a button for at t (seconds of the film), or None: from half a second before it starts until
    a second before it ends, unless its kind is off or the viewer dismissed it."""
    mode = mode or DEFAULT_MODES
    for m in markers or []:
        if mode.get(m['type'], DEFAULT_MODES[m['type']]) == 'off' or m['type'] in dismissed:
            continue
        if m['start'] - 0.5 <= t < m['end'] - 1:
            return m
    return None


def undismiss(markers, t, dismissed):
    """Going back to before a dismissed marker (more than 2 s before its start) brings its button back."""
    for m in markers or []:
        if m['type'] in dismissed and t < m['start'] - 2:
            dismissed.discard(m['type'])


def next_label(item):
    """'S1 · E2 — Pilot' for the episode Up next names, its number as the screens write it ('Special · E2', 'S1 · E3–4',
    'S1' when it has none)."""
    if not isinstance(item, dict):
        return ''
    return ' — '.join(p for p in (model.episode_label(item), item.get('title') or '') if p)


def next_queued(item_id):
    """Whether Kodi's video playlist plays [item_id] next (the screens or the phone queued the season)."""
    playlist = xbmc.PlayList(xbmc.PLAYLIST_VIDEO)
    pos = playlist.getposition()
    if pos < 0 or pos + 1 >= playlist.size():
        return False
    return re.search(r'[?&]id={}(?:&|$)'.format(int(item_id)), playlist[pos + 1].getPath() or '') is not None


# ---------- the dialog ----------

class SkipDialog(xbmcgui.WindowXMLDialog):
    owner = None

    def onInit(self):
        self.owner.ready(self)

    def onAction(self, action):
        self.owner.on_action(self, action.getId())

    def onClick(self, control_id):
        self.owner.on_click(self, control_id)


def start_thread(target):
    thread = threading.Thread(target=target)
    thread.daemon = True
    thread.start()
    return thread


class SkipControls(object):
    """Driven by the service's player: start() as a Reelhouse item starts, stop() as it stops, tick() every second."""

    def __init__(self, spawn=start_thread, now=time.time):
        self.spawn = spawn
        self.now = now
        self.lock = threading.RLock()
        self.player = None
        self.markers = []
        self.next = None        # the episode after this one: {'id', 'label'}
        self.dismissed = set()
        self.segment = None     # the marker a button shows for now
        self.kind = ''          # '' | 'button' (Skip intro / Skip credits) | 'upnext'
        self.left = 0           # Up next's countdown
        self.queued = False     # Kodi's playlist plays the next episode by itself (the screens or the phone queued it)
        self.active = False
        self.dialog = None
        self.thread = None
        self.quiet_until = 0.0

    # ----- from the service -----

    def start(self, info, player):
        with self.lock:
            self.player = player
            self.markers = usable_markers(info.get('markers'), info.get('duration'))
            nxt = info.get('next')
            self.next = nxt if isinstance(nxt, dict) and nxt.get('id') else None
            self.dismissed = set()
            self.segment, self.kind = None, ''
            self.queued = False
            self.active = bool(self.markers)
        if self.active:
            self.draw()
        if self.active and not (self.thread and self.thread.is_alive()):
            self.thread = self.spawn(self.run)

    def stop(self):
        with self.lock:
            was = self.active or self.kind
            self.active = False
            self.markers = []
            self.segment, self.kind = None, ''
        self.close()
        if was:
            self.draw()

    def tick(self, position, paused):
        """Every second while a Reelhouse item plays: which button is due, Up next's countdown, an automatic skip."""
        if not self.active:
            return
        seek_to = go_next = None
        with self.lock:
            undismiss(self.markers, position, self.dismissed)
            mode = modes()
            seg = segment_at(self.markers, position, mode, self.dismissed)
            if seg and seg['type'] == 'intro' and mode['intro'] == 'auto':
                self.dismissed.add('intro')  # skipped once; going back before it brings it back
                seek_to, seg = seg['end'], None
            # Up next from the credits stays to the end of the file, unless the viewer goes back before the credits.
            if seg is None and self.kind == 'upnext' and position >= self.segment['start'] - 0.5:
                seg = self.segment
            changed = seg is not self.segment
            if changed:
                self.segment = seg
                self.kind = '' if seg is None else 'upnext' if seg['type'] == 'credits' and self.next else 'button'
                self.left = UP_NEXT_SECONDS
            elif self.kind == 'upnext' and not paused:
                self.left -= 1
                if self.left <= 0:
                    go_next = self.next
        if seek_to is not None:
            self.seek(seek_to)
            utils.notify(string(30151), time_ms=2000)
        if go_next:
            self.play_next()
            return
        if changed and self.kind == 'upnext':
            self.queued = next_queued(self.next['id'])  # while this one plays, before Kodi's playlist moves on
        self.draw()
        if changed:
            if not self.kind:
                self.close()
            elif self.dialog is not None:
                self.focus(self.dialog, SKIP_BUTTON if self.kind == 'button' else PLAY_NOW)
            remote.report_controls(self.player)

    def for_phone(self):
        """What the phone remote shows a button for: {'type', 'next'} or None."""
        seg = self.segment
        return {'type': seg['type'], 'next': self.kind == 'upnext'} if seg else None

    # ----- what the buttons do -----

    def skip(self, kind=None):
        """The button (or the phone): past the intro; at the credits, the next episode, or the end of this one (it
        counts as watched). [kind]: the one the phone saw, which must still be showing. False when nothing is."""
        with self.lock:
            seg = self.segment
            if not seg or (kind and kind != seg['type']):
                return False
        if seg['type'] == 'intro':
            self.seek(seg['end'])
            self.put_away(None)
        elif self.next:
            self.play_next()
        else:
            self.stop()
            if self.player is not None:
                self.player.finish_here()
        return True

    def ended(self):
        """The file has ended. Up next counting from the credits goes on to the next episode now, as in the web player
        and the app (Kodi has stopped: played from its own library, nothing else would play it), unless Kodi's playlist
        moves on to it by itself."""
        with self.lock:
            nxt = self.next if self.kind == 'upnext' else None
            queued = self.queued
        self.stop()
        if nxt and not queued:
            self.spawn(lambda: remote.play(nxt['id'], 0, fresh=False))

    def watch_credits(self):
        """Up next put away: the credits play, and the episode ends as Kodi ends it."""
        self.put_away('credits')

    def put_away(self, dismiss):
        with self.lock:
            if dismiss:
                self.dismissed.add(dismiss)
            self.segment, self.kind = None, ''
        self.close()
        self.draw()
        remote.report_controls(self.player)

    def play_next(self):
        nxt = self.next
        self.stop()
        if not nxt:
            return
        if next_queued(nxt['id']):
            xbmc.Player().playnext()  # the season the screens or the phone queued
        else:
            # Played from Kodi's own library: the next one as the screens play it, the rest of the season after it,
            # keeping the subtitles that were on.
            self.spawn(lambda: remote.play(nxt['id'], 0, fresh=False))

    def seek(self, to):
        try:
            xbmc.Player().seekTime(to)
        except RuntimeError:
            return
        if self.player is not None:
            self.player.position = to

    # ----- the dialog's thread -----

    def run(self):
        """Puts the dialog over the picture while a button is due, full screen, with Kodi's own controls closed."""
        monitor = xbmc.Monitor()
        while not monitor.abortRequested() and self.active:
            if self.kind and self.now() >= self.quiet_until and xbmc.getCondVisibility(
                    'Window.IsActive(fullscreenvideo) + Player.HasVideo + !Window.IsActive(videoosd)'):
                dialog = SkipDialog(LAYOUT, utils.addon().getAddonInfo('path'), 'Default', '1080i')
                dialog.owner = self
                dialog.ready_now = False
                self.dialog = dialog
                dialog.doModal()
                self.dialog = None
                del dialog
                continue
            if monitor.waitForAbort(0.25):
                break
        self.thread = None

    def close(self):
        dialog = self.dialog
        if dialog is not None:
            dialog.close()

    def ready(self, dialog):
        dialog.ready_now = True
        self.focus(dialog, PLAY_NOW if self.kind == 'upnext' else SKIP_BUTTON)

    def on_action(self, dialog, action):
        if action in BACK:
            self.put_away('credits' if self.kind == 'upnext' else self.segment['type'] if self.segment else None)
        elif action == ACTION_STOP:
            self.close()
            xbmc.Player().stop()
        elif action in (ACTION_LEFT, ACTION_RIGHT) and self.kind == 'button':
            try:
                at = xbmc.Player().getTime()
            except RuntimeError:
                return
            self.seek(max(0.0, at + (SEEK if action == ACTION_RIGHT else -SEEK)))
        elif action in TO_KODI or action == ACTION_SHOW_INFO:
            # Kodi's own controls (or its info): the dialog steps aside while they're open.
            self.quiet_until = self.now() + STEP_ASIDE
            self.close()
            xbmc.executebuiltin('Action(Info)' if action == ACTION_SHOW_INFO else 'ActivateWindow(videoosd)')

    def on_click(self, dialog, control):
        if control == SKIP_BUTTON:
            self.skip()
        elif control == PLAY_NOW:
            self.play_next()
        elif control == WATCH_CREDITS:
            self.watch_credits()

    @staticmethod
    def focus(dialog, control):
        """A button just made to show can't take the focus until Kodi's next frame."""
        if not getattr(dialog, 'ready_now', False):
            return
        for _ in range(10):
            dialog.setFocusId(control)
            if dialog.getFocusId() == control:
                return
            xbmc.sleep(40)

    def draw(self):
        """What the dialog says, as home window properties (a dialog doesn't draw changes to its own once open)."""
        home = xbmcgui.Window(utils.HOME)
        seg = self.segment
        home.setProperty(SHOWING, self.kind)
        home.setProperty(LABEL, (string(30146) if seg['type'] == 'intro' else string(30147)) if self.kind == 'button' else '')
        home.setProperty(NEXT_TITLE, (self.next or {}).get('label') or '' if self.kind == 'upnext' else '')
        home.setProperty(COUNTDOWN, string(30149).replace('%d', str(max(self.left, 1))) if self.kind == 'upnext' else '')
