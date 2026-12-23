import { h, icon, clear, setChildren, formatTime, languageName, codecLabel, channelsLabel, copiedLabel, episodeLabel, imgUrl } from '../dom.js';
import { api } from '../api.js';
import { browserCaps, VOLUME_SETTABLE } from '../caps.js';
import { back, navigate } from '../router.js';
import { preferredQuality, savePreferredQuality, getPrefs, setPrefs, state } from '../state.js';
import { chooseSubtitle, preferredSubtitle } from '../subtitle-choice.js';
import { toast } from '../components.js';
import { playerOpened, playerClosed, controlsChanged } from '../remote-target.js';
import { toggleFullscreen, playerLeft } from '../fullscreen.js';
import { loadHls } from '../hls-loader.js';
import { usableChapters, chapterIndex, nextChapter, previousChapter, chapterTitle, chapterLabel } from '../chapters.js';
import { usableMarkers, markerModes, segmentAt, undismiss } from '../markers.js';
import { adopt, released, dockedPlayer, miniChanged, onLeave } from '../player-dock.js';
import { miniBar } from '../mini-bar.js';
import { SHAPES_SOUND, VolumeShaper, volumeRequest } from '../volume-shaper.js';
import { volumeRows } from './volume-panel.js';

const REPORT_EVERY_MS = 10000;
const HIDE_CONTROLS_MS = 3000;
const SYNC_STEP_MS = 50;
const SYNC_APPLY_DELAY_MS = 900; // let the user finish nudging before restarting a conversion
const UP_NEXT_SECONDS = 10;
const ITEM_PREFS_KEY = 'reelhouse.itemPrefs';
const ITEM_PREFS_MAX = 300;
// The subtitles showing when the player moves on to the next or previous episode, for that one to start with:
// { id: the episode's, shown: { language } or null for off }. Anything else starts with subtitles off.
let carriedSubtitles = null;

// Per-item choices worth remembering between plays: the audio track and sync offsets,
// as { audio: streamIndex, audioDelay: { [streamIndex]: ms }, subDelay: { [trackId]: ms } }.
function loadItemPrefs(itemId) {
  try {
    return JSON.parse(localStorage.getItem(ITEM_PREFS_KEY))?.[itemId] || {};
  } catch {
    return {};
  }
}

function saveItemPrefs(itemId, rec) {
  try {
    const all = JSON.parse(localStorage.getItem(ITEM_PREFS_KEY)) || {};
    all[itemId] = { ...rec, t: Date.now() };
    const ids = Object.keys(all);
    if (ids.length > ITEM_PREFS_MAX) {
      ids.sort((a, b) => (all[a].t || 0) - (all[b].t || 0));
      for (const id of ids.slice(0, ids.length - ITEM_PREFS_MAX)) delete all[id];
    }
    localStorage.setItem(ITEM_PREFS_KEY, JSON.stringify(all));
  } catch {
    // storage unavailable — the choices just won't be remembered
  }
}

/** Copy of a { key: ms } map with one entry set (zero removes it). */
function withDelay(map, key, ms) {
  const next = { ...map };
  if (ms) next[key] = ms;
  else delete next[key];
  return next;
}

const clampMs = (value, max) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
};


const formatOffset = (ms) => (ms ? `${ms > 0 ? '+' : '−'}${Math.abs(ms)} ms` : '0 ms');

/**
 * A film's or episode's page. The player itself lives in the shell's dock (player-dock.js), not on the page, so it
 * can shrink into the bar at the bottom when the page is left (left()) and carry on while the viewer browses.
 */
export async function playerView(ctx) {
  // In the bar already (or this page drawn again): full screen, as it is; nothing starts again. Its page's "Play from
  // start" (?t=0) goes back to the beginning (audit of 5 December: it carried on where the bar was).
  const docked = dockedPlayer();
  if (docked instanceof Player && String(docked.item.id) === ctx.params.id) {
    docked.maximise();
    if (ctx.query.t === '0') docked.seekTo(0);
    ctx.onCleanup(() => docked.left());
    return h('div');
  }
  const data = await loadItem(ctx.params.id, ctx.signal);
  if (ctx.signal.aborted) return h('div');
  if (!data.playable) {
    navigate(`/item/${data.item.id}`, { replace: true });
    return h('div');
  }
  const player = new Player({ ...data, startAt: Number(ctx.query.t) || 0 });
  ctx.onCleanup(() => player.left());
  return h('div');
}

/** What the player needs of a film or episode: { item, show, qualities, playable }. */
async function loadItem(id, signal) {
  const [data, { qualities }] = await Promise.all([
    api.get(`/api/items/${id}`, { signal }),
    api.get('/api/qualities', { signal }),
  ]);
  return { ...data, qualities, playable: ['movie', 'episode'].includes(data.item.type) };
}

function trackLabel(t) {
  const parts = [languageName(t.language) || (t.external ? 'External' : 'Unknown')];
  if (t.title && !/^(sdh|forced)$/i.test(t.title)) parts.push(t.title);
  if (t.forced) parts.push('Forced');
  if (/sdh/i.test(t.title || '')) parts.push('SDH');
  parts.push(codecLabel(t.codec));
  return parts.join(' · ');
}

function audioLabel(a) {
  return [languageName(a.language) || 'Unknown', a.title, `${codecLabel(a.codec)} ${channelsLabel(a.channels)}`].filter(Boolean).join(' · ');
}

class Player {
  constructor({ item, show, qualities, startAt, mini = false }) {
    this.item = item;
    this.show = show;
    this.qualities = qualities;
    // In the bar at the bottom of the page (player-dock.js) rather than full screen.
    this.mini = mini;
    // Stop was pressed (or the last episode ended): leaving the page stops the player rather than shrinking it.
    this.stopping = false;
    this.info = null;
    this.hls = null;
    // Seconds to add to the video element's clock for the film's: a copied picture's stream starts with the film's
    // first keyframe, a little after 0 in some films (the server's timelineStart).
    this.timeShift = 0;
    this.destroyed = false;
    this.restarts = 0;
    this.mediaRecoveries = 0;
    this.forceTranscode = false;
    this.convertSound = false; // sound copied into a stream didn't play here: converted, the picture still copied
    this.subtitle = null; // selected text track
    this.subsInitialized = false;
    this.lastReport = 0;
    this.dragging = false;
    this.showRemaining = false;
    this.panel = null;
    this.startSeq = 0;
    this.resumeAt = null; // position a (re)start will resume at, while the new stream loads
    // Skip intro and Up next at the credits (markers.js): the episode's markers, the one a button shows for now, and
    // the kinds the viewer dismissed (Watch credits; an intro skipped by itself).
    this.markers = [];
    this.segment = null;
    this.dismissed = new Set();
    // How the first start went, for the phone remote: 'playing', 'blocked' (the browser wants a press of Play) or
    // 'failed'.
    this.started = new Promise((resolve) => {
      this.markStarted = resolve;
    });
    const prefs = getPrefs();
    this.itemPrefs = loadItemPrefs(item.id);
    const audioIndex = this.itemPrefs.audio ?? null;
    this.prefs = {
      quality: preferredQuality(),
      audioIndex,
      burnSubtitle: null,
      // Positive = later, negative = earlier.
      audioOffsetMs: audioIndex != null ? this.itemPrefs.audioDelay?.[audioIndex] || 0 : 0,
      subtitleOffsetMs: 0,
    };
    this.build(prefs);
    this.bind();
    adopt(this); // onto the page; the player there before (the bar's) stops
    playerOpened(this);
    void this.start(startAt);
  }

  // ---------- DOM ----------

  build(prefs) {
    this.video = h('video', { playsinline: true, preload: 'auto', 'webkit-playsinline': true });
    this.video.volume = prefs.volume ?? 1;
    this.video.muted = !!prefs.muted;
    this.shaper = new VolumeShaper(this.video); // volume normalisation and amplification

    this.subsEl = h('div.subs', { 'aria-live': 'off' });
    this.centerEl = h('div.player-center');
    const isEp = this.item.type === 'episode';
    const t1 = isEp && this.show ? this.show.title : this.item.title;
    const t2 = isEp ? `${episodeLabel(this.item)} — ${this.item.title}` : this.item.year || '';

    this.playBtn = h('button.pbtn.play-main', { 'aria-label': 'Play', title: 'Play/pause (Space)', onClick: () => this.togglePlay() }, icon('play', 26));
    // Volume: a vertical slider that pops up above the speaker button (hover with a mouse, tap on
    // touch screens), so it needs no room in the bar. iOS ignores page volume, so it only gets mute.
    const touch = matchMedia('(pointer: coarse)').matches;
    this.muteBtn = h('button.pbtn', {
      'aria-label': 'Mute', title: 'Mute (M)',
      onClick: () => (touch && VOLUME_SETTABLE ? this.toggleVolumePopup() : this.toggleMute()),
    }, icon(this.video.muted ? 'mute' : 'volume', 22));
    const level = this.video.muted ? 0 : this.video.volume;
    this.volumeRange = h('input.vol-range', {
      type: 'range', min: '0', max: '1', step: '0.05', value: String(level),
      'aria-label': 'Volume', 'aria-orientation': 'vertical',
      onInput: (e) => {
        this.video.volume = Number(e.target.value);
        this.video.muted = this.video.volume === 0;
      },
    });
    this.volumeLabel = h('div.vol-label', String(Math.round(level * 100)));
    this.volumeEl = h('div.volume',
      VOLUME_SETTABLE && h('div.vol-pop', this.volumeLabel, h('div.vol-track', this.volumeRange)),
      this.muteBtn);
    this.timeNow = h('span', '0:00');
    this.timeTotal = h('span', ' / 0:00');
    this.timeEl = h('div.time', { title: 'Show time remaining', onClick: () => { this.showRemaining = !this.showRemaining; this.updateTime(); } }, this.timeNow, this.timeTotal);
    this.prevBtn = h('button.pbtn', { 'aria-label': 'Previous episode', title: 'Previous episode (P)', hidden: true, onClick: () => this.playPrev() }, icon('skipPrev', 22));
    this.nextBtn = h('button.pbtn', { 'aria-label': 'Next episode', title: 'Next episode (N)', hidden: true, onClick: () => this.playNext() }, icon('skipNext', 22));
    // Films (or episodes) with chapters in the file: jump between them.
    this.prevChapterBtn = h('button.pbtn', { 'aria-label': 'Previous chapter', title: 'Previous chapter (Page Up)', hidden: true, onClick: () => this.skipChapter(-1) }, icon('chapterPrev', 22));
    this.nextChapterBtn = h('button.pbtn', { 'aria-label': 'Next chapter', title: 'Next chapter (Page Down)', hidden: true, onClick: () => this.skipChapter(1) }, icon('chapterNext', 22));
    this.subsBtn = h('button.pbtn', { 'aria-label': 'Audio and subtitles', title: 'Audio & subtitles', onClick: () => this.togglePanel('av') }, icon('subtitles', 22));
    this.settingsBtn = h('button.pbtn', { 'aria-label': 'Playback settings', title: 'Settings', onClick: () => this.togglePanel('settings') }, icon('settings', 22));
    this.fsBtn = h('button.pbtn', { 'aria-label': 'Fullscreen', title: 'Fullscreen (F)', onClick: () => this.toggleFullscreen() }, icon('fullscreen', 22));
    const pipBtn = document.pictureInPictureEnabled
      ? h('button.pbtn.hide-sm', { 'aria-label': 'Picture in picture', title: 'Picture in picture', onClick: () => this.togglePip() }, icon('pip', 22))
      : null;

    this.seekBuffer = h('div.seek-buffer');
    this.seekFill = h('div.seek-fill');
    this.seekThumb = h('div.seek-thumb');
    this.seekTip = h('div.seek-tip');
    this.chapterMarks = h('div');
    this.markerMarks = h('div');
    this.seekTrack = h('div.seek-track', this.seekBuffer, this.markerMarks, this.chapterMarks, this.seekFill, this.seekThumb);
    this.seekEl = h('div.seek', { role: 'slider', 'aria-label': 'Seek', tabindex: '0' }, this.seekTrack, this.seekTip);

    this.panelEl = h('div.player-panel', { hidden: true });
    this.msgEl = h('div.player-msg', { hidden: true });
    this.upNextEl = h('div.up-next', { hidden: true });
    this.skipBtn = h('button.skip-segment', { hidden: true, onClick: () => this.skipSegment() });

    // The bar at the bottom of the page it shrinks into (the video itself is its picture, see app.css).
    this.miniPlayBtn = h('button.pbtn', { 'aria-label': 'Play', title: 'Play/pause', onClick: () => this.togglePlay() }, icon('play', 24));
    this.miniNextBtn = h('button.pbtn', { 'aria-label': 'Next episode', title: 'Next episode', hidden: true, onClick: () => this.playNext() }, icon('skipNext', 20));
    this.miniMuteBtn = h('button.pbtn.mini-mute', { 'aria-label': 'Mute', title: 'Mute', onClick: () => this.toggleMute() }, icon(this.video.muted ? 'mute' : 'volume', 20));
    this.miniTime = h('div.mini-time');
    this.miniBar = miniBar({
      buttons: [
        h('button.pbtn.mini-skip', { 'aria-label': 'Back 10 seconds', title: 'Back 10s', onClick: () => this.seekBy(-10) }, icon('back10', 20)),
        this.miniPlayBtn,
        h('button.pbtn.mini-skip', { 'aria-label': 'Forward 30 seconds', title: 'Forward 30s', onClick: () => this.seekBy(30) }, icon('fwd30', 20)),
        this.miniNextBtn,
      ],
      tools: [this.miniTime, this.miniMuteBtn],
      seek: (ratio) => this.seekTo(ratio * this.duration()),
      onExpand: () => this.expand(),
      onClose: () => this.stop(),
    });
    this.miniBar.set({ text: t1, href: `/item/${this.item.id}`, sub: t2 ? String(t2) : '' });

    // The poster (an episode's is its series' or show's) in the bar's left corner, beside what's playing. Without one,
    // or if it can't be loaded, the bar is as it was.
    const poster = this.item.images?.poster;
    const artEl = poster ? h('img.ctl-art', { src: imgUrl(poster, 60), alt: '', draggable: 'false', onError: () => { artEl.remove(); this.root.classList.remove('with-art'); } }) : null;

    this.root = h(`div.player${this.mini ? '.mini.steady' : ''}${artEl ? '.with-art' : ''}`,
      this.video,
      this.subsEl,
      this.centerEl,
      h('div.player-top',
        h('button.pbtn', { 'aria-label': 'Minimise', title: 'Minimise (Esc)', onClick: () => this.exit() }, icon('chevronDown', 24)),
      ),
      this.bottomEl = h('div.player-bottom',
        artEl,
        this.seekEl,
        // Three zones: what's playing on the left, transport in the middle (play sits exactly in the
        // centre of the bar), and the other tools on the right.
        this.controlsEl = h('div.controls',
          h('div.ctl-info', h('div.t1', { title: t1 }, t1), t2 && h('div.t2', { title: String(t2) }, t2), this.timeEl),
          this.beforeEl = h('div.ctl-side.ctl-before',
            this.prevBtn,
            this.prevChapterBtn,
            h('button.pbtn', { 'aria-label': 'Back 10 seconds', title: 'Back 10s (←)', onClick: () => this.seekBy(-10) }, icon('back10', 22)),
          ),
          this.playBtn,
          this.afterEl = h('div.ctl-side.ctl-after',
            h('button.pbtn', { 'aria-label': 'Forward 30 seconds', title: 'Forward 30s (→)', onClick: () => this.seekBy(30) }, icon('fwd30', 22)),
            this.nextChapterBtn,
            this.nextBtn,
            h('button.pbtn.ctl-stop', { 'aria-label': 'Stop', title: 'Stop (X)', onClick: () => this.stop() }, icon('stop', 20)),
          ),
          h('div.ctl-tools',
            this.subsBtn,
            this.settingsBtn,
            pipBtn,
            this.fsBtn,
            this.volumeEl,
          ),
        ),
      ),
      this.panelEl,
      this.skipBtn,
      this.upNextEl,
      this.msgEl,
      this.miniBar.el,
    );
    this.setSpinner(true);
  }

  bind() {
    const v = this.video;
    const on = (el, ev, fn, opts) => {
      el.addEventListener(ev, fn, opts);
      (this.unbinders ||= []).push(() => el.removeEventListener(ev, fn, opts));
    };
    on(v, 'play', () => this.updatePlayState());
    on(v, 'pause', () => {
      this.updatePlayState();
      this.report('paused');
    });
    on(v, 'playing', () => {
      this.resumeAt = null;
      this.setSpinner(false);
      this.hideMessage();
      this.updatePlayState();
      clearTimeout(this.healthyTimer);
      this.healthyTimer = setTimeout(() => {
        this.restarts = 0;
        this.mediaRecoveries = 0;
      }, 15000);
    });
    on(v, 'waiting', () => this.setSpinner(true));
    on(v, 'seeking', () => this.setSpinner(true));
    on(v, 'canplay', () => {
      this.setSpinner(false);
      if (this.resumeAt != null && Math.abs(v.currentTime + this.timeShift - this.resumeAt) < 3) this.resumeAt = null;
    });
    on(v, 'timeupdate', () => this.onTime());
    on(v, 'progress', () => this.updateBuffer());
    on(v, 'durationchange', () => this.updateTime());
    on(v, 'ended', () => this.onEnded());
    on(v, 'error', () => this.onVideoError());
    on(v, 'volumechange', () => {
      this.muteBtn.replaceChildren(icon(v.muted || v.volume === 0 ? 'mute' : 'volume', 22));
      this.muteBtn.setAttribute('aria-label', v.muted ? 'Unmute' : 'Mute');
      this.miniMuteBtn.replaceChildren(icon(v.muted || v.volume === 0 ? 'mute' : 'volume', 20));
      this.miniMuteBtn.setAttribute('aria-label', v.muted ? 'Unmute' : 'Mute');
      this.volumeRange.value = String(v.muted ? 0 : v.volume);
      this.volumeLabel.textContent = String(v.muted ? 0 : Math.round(v.volume * 100));
      setPrefs({ volume: v.volume, muted: v.muted });
      controlsChanged();
    });
    // A tap outside the (touch-opened) volume slider closes it, without also acting on the video.
    on(document, 'pointerdown', (e) => {
      if (!this.volumeOpen || this.volumeEl.contains(e.target)) return;
      this.toggleVolumePopup(false);
      if (e.target === v) this.swallowClick = true;
    }, true);
    on(v, 'click', () => {
      if (this.swallowClick) this.swallowClick = false;
      else if (this.mini) this.expand(); // the bar's picture: full screen again
      else if (this.panel) this.closePanel();
      else if (matchMedia('(pointer: coarse)').matches) this.toggleControls();
      else this.togglePlay();
    });
    on(v, 'dblclick', () => {
      if (!this.mini) this.toggleFullscreen();
    });
    // iOS native fullscreen hides our custom subtitle layer; hand rendering to the browser meanwhile.
    on(v, 'webkitbeginfullscreen', () => {
      if (this.trackEl) this.trackEl.track.mode = 'showing';
    });
    on(v, 'webkitendfullscreen', () => {
      if (this.trackEl) this.trackEl.track.mode = 'hidden';
    });

    // Subtitles, panels and Up Next sit just above the control bar, which is taller on phones (two rows).
    if ('ResizeObserver' in window) {
      const measure = () => {
        const padTop = parseFloat(getComputedStyle(this.bottomEl).paddingTop) || 0;
        this.root.style.setProperty('--bar-h', `${Math.round(this.bottomEl.offsetHeight - padTop)}px`);
      };
      const ro = new ResizeObserver(measure);
      ro.observe(this.bottomEl);
      (this.unbinders ||= []).push(() => ro.disconnect());
    }

    on(this.root, 'mousemove', () => this.poke());
    on(this.root, 'touchstart', () => this.poke(), { passive: true });
    on(document, 'keydown', (e) => this.onKey(e));
    on(document, 'fullscreenchange', () => {
      this.fsBtn.replaceChildren(icon(document.fullscreenElement ? 'exitFullscreen' : 'fullscreen', 22));
    });
    on(window, 'pagehide', () => this.report('stopped', { keepalive: true }));

    // Seek bar
    const posFromEvent = (e) => {
      const r = this.seekTrack.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
      return { ratio: r.width ? x / r.width : 0, x };
    };
    on(this.seekEl, 'pointermove', (e) => {
      const { ratio, x } = posFromEvent(e);
      this.seekTip.style.left = `${x}px`;
      const at = ratio * this.duration();
      const chapter = this.chapters?.[chapterIndex(this.chapters, at)];
      const marker = this.markers.find((m) => at >= m.start && at < m.end);
      const name = marker ? (marker.type === 'intro' ? 'Intro' : 'Credits') : chapter && chapterTitle(chapter);
      this.seekTip.textContent = name ? `${formatTime(at)} · ${name}` : formatTime(at);
      if (this.dragging) this.renderProgress(ratio * this.duration());
    });
    on(this.seekEl, 'pointerdown', (e) => {
      this.dragging = true;
      this.seekEl.classList.add('dragging');
      this.seekEl.setPointerCapture(e.pointerId);
      const { ratio } = posFromEvent(e);
      this.renderProgress(ratio * this.duration());
    });
    const endDrag = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.seekEl.classList.remove('dragging');
      const { ratio } = posFromEvent(e);
      this.seekTo(ratio * this.duration());
    };
    on(this.seekEl, 'pointerup', endDrag);
    on(this.seekEl, 'pointercancel', () => {
      this.dragging = false;
      this.seekEl.classList.remove('dragging');
    });
    on(this.seekEl, 'keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation();
      if (e.key === 'ArrowLeft') this.seekBy(-10);
      if (e.key === 'ArrowRight') this.seekBy(10);
    });

    this.reportTimer = setInterval(() => {
      if (!this.video.paused) this.report('playing');
    }, REPORT_EVERY_MS);
  }

  // ---------- playback ----------

  async start(at, { forceTranscode = false } = {}) {
    // A newer start (e.g. another sync nudge) supersedes this one.
    const seq = ++this.startSeq;
    const stale = () => this.destroyed || seq !== this.startSeq;
    this.setSpinner(true);
    this.hideMessage();
    const previousSession = this.info?.sessionId;
    this.resumeAt = at;
    this.teardownMedia();
    if (forceTranscode) this.forceTranscode = true;
    let info;
    try {
      info = await api.post(`/api/playback/${this.item.id}`, {
        caps: this.convertSound ? { ...browserCaps(), copyAudio: [] } : browserCaps(),
        quality: this.prefs.quality,
        audioIndex: this.prefs.audioIndex,
        burnSubtitle: this.prefs.burnSubtitle,
        audioOffsetMs: this.prefs.audioOffsetMs,
        subtitleOffsetMs: this.prefs.subtitleOffsetMs,
        forceTranscode: this.forceTranscode,
        volume: volumeRequest(),
        previousSession,
      });
    } catch (err) {
      if (stale()) return;
      this.markStarted('failed');
      this.showMessage('Can’t play this right now', err.message, [{ label: 'Try again', primary: true, onClick: () => this.start(at) }]);
      return;
    }
    if (stale()) {
      if (info.sessionId && info.sessionId !== this.info?.sessionId) api.del(`/api/hls/${info.sessionId}`).catch(() => {});
      return;
    }
    this.info = info;
    this.timeShift = info.mode === 'hls' ? info.timelineStart || 0 : 0;
    this.shiftCues();
    // The server falls back to the default track if a remembered one no longer exists.
    if (this.prefs.audioIndex != null && info.audioIndex !== this.prefs.audioIndex) {
      this.prefs.audioIndex = info.audioIndex;
      this.prefs.audioOffsetMs = info.audioOffsetMs || 0;
    }
    this.nextBtn.hidden = !info.next;
    this.miniNextBtn.hidden = !info.next;
    this.prevBtn.hidden = !info.prev;
    this.chapters = usableChapters(info.chapters);
    this.prevChapterBtn.hidden = this.nextChapterBtn.hidden = !this.chapters.length;
    // Four buttons beside play (an episode with chapters): the sides make room, both alike so play stays centred.
    const shown = (el) => [...el.children].filter((b) => !b.hidden).length;
    this.controlsEl.classList.toggle('four', Math.max(shown(this.beforeEl), shown(this.afterEl)) > 3);
    this.renderChapters();
    this.markers = usableMarkers(info.markers, info.duration);
    this.renderMarkers();
    this.updateMediaSession();
    if (!this.subsInitialized) {
      this.subsInitialized = true;
      this.pickDefaultSubtitle();
    }

    const caps = browserCaps();
    // Direct play can "work" with sound but no picture when the browser accepts the file but can't
    // decode its video; watch the first seconds and convert if no frames come out. Same for a copied picture.
    this.pictureWatch = (info.mode === 'direct' || info.videoCopy) && info.video ? { from: null } : null;
    if (info.mode === 'direct') {
      this.video.src = info.url;
      this.seekOnLoad(at);
    } else {
      const Hls = caps.mse ? await loadHls().catch(() => null) : null;
      if (stale()) return;
      if (Hls?.isSupported()) {
        this.attachHls(Hls, info.url, at);
      } else if (caps.nativeHls) {
        this.video.src = info.url;
        this.seekOnLoad(at);
      } else {
        this.markStarted('failed');
        this.showMessage('Unsupported browser', 'This browser can’t play converted video streams.', []);
        return;
      }
    }
    this.applySubtitle();
    this.refreshPanel();
    controlsChanged(); // the phone remote: this stream's audio and subtitle tracks
    try {
      await this.video.play();
      this.markStarted('playing');
    } catch (err) {
      if (err.name === 'NotAllowedError') {
        this.setSpinner(false);
        this.showBigPlay();
        this.markStarted('blocked');
      }
    }
  }

  attachHls(Hls, url, at) {
    const hls = new Hls({
      startPosition: at > 0 ? Math.max(0, at - this.timeShift) : -1,
      maxBufferLength: 30,
      maxMaxBufferLength: 120,
      backBufferLength: 30,
      fragLoadPolicy: {
        default: {
          // Converting can take a while to produce the first segment after a seek.
          maxTimeToFirstByteMs: 90000,
          maxLoadTimeMs: 180000,
          timeoutRetry: { maxNumRetry: 3, retryDelayMs: 500, maxRetryDelayMs: 2000 },
          errorRetry: { maxNumRetry: 4, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
        },
      },
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (this.hls !== hls) return;
      // 404 = the server dropped this session (e.g. after a long pause). Re-requesting the same
      // URL can't help, so start a fresh session at the current position right away.
      if (data.response?.code === 404) {
        this.retryOrFail('session expired');
        return;
      }
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.mediaRecoveries < 2) {
        this.mediaRecoveries++;
        hls.recoverMediaError();
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.info?.audioCopy) {
        // Perhaps only the sound copied with the picture: that's converted first.
        console.warn('[player] copied sound failed:', data.details, data.error?.message || data.reason || '');
        this.convertSound = true;
        this.mediaRecoveries = 0;
        void this.start(this.currentTime());
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.info?.videoCopy) {
        // The browser couldn't take the picture copied as it is: convert it too.
        console.warn('[player] copied picture failed:', data.details, data.error?.message || data.reason || '');
        toast('This browser can’t show this file’s picture as it is — converting it instead');
        void this.start(this.currentTime(), { forceTranscode: true });
        return;
      }
      // Network errors (e.g. the server dropped an idle session) or unrecoverable media errors:
      // start a fresh session at the current position.
      // The browser's own reason (e.g. why a buffer append failed) only goes to the console.
      console.warn('[player] stream error:', data.type, data.details, data.error?.message || data.reason || '');
      this.retryOrFail(`${data.type}: ${data.details}`);
    });
    hls.loadSource(url);
    hls.attachMedia(this.video);
    this.hls = hls;
  }

  retryOrFail(detail) {
    const at = this.currentTime();
    if (this.restarts < 3) {
      this.restarts++;
      void this.start(at);
    } else {
      this.showMessage('Playback stopped', `The stream failed repeatedly (${detail}).`, [
        { label: 'Retry', primary: true, onClick: () => { this.restarts = 0; this.start(at); } },
      ]);
    }
  }

  onVideoError() {
    if (this.hls || !this.info) return; // hls.js reports its own errors
    const code = this.video.error?.code;
    if (this.info.mode === 'direct' && !this.forceTranscode) {
      // The browser claimed it could play the file but couldn't — fall back to converting.
      toast('Direct play failed — converting the video instead');
      void this.start(this.currentTime(), { forceTranscode: true });
      return;
    }
    this.retryOrFail(`media error ${code}`);
  }

  seekOnLoad(at) {
    if (!(at > 0)) return;
    const go = () => {
      this.video.currentTime = Math.max(0, at - this.timeShift);
    };
    if (this.video.readyState >= 1) go();
    else this.video.addEventListener('loadedmetadata', go, { once: true });
  }

  teardownMedia() {
    if (this.hls) {
      this.hls.destroy();
      this.hls = null;
    }
    this.video.removeAttribute('src');
    this.video.load();
  }

  restartWithSameTime() {
    const at = this.currentTime();
    const wasPaused = this.video.paused;
    void this.start(at).then(() => {
      if (wasPaused) this.video.pause();
    });
  }

  currentTime() {
    // While a restart loads, the element is empty (time 0); report where playback will resume.
    if (this.resumeAt != null) return this.resumeAt;
    return (this.video.currentTime || 0) + this.timeShift;
  }

  duration() {
    const d = this.video.duration;
    return Number.isFinite(d) && d > 0 ? d + this.timeShift : this.info?.duration || this.item.duration || 0;
  }

  togglePlay() {
    if (this.video.paused) {
      this.hideBigPlay();
      this.video.play().catch(() => this.showBigPlay());
    } else {
      this.video.pause();
    }
  }

  seekTo(t) {
    const d = this.duration();
    this.resumeAt = null;
    this.video.currentTime = Math.max(0, Math.min(Math.max(t, 0), Math.max(d - 1, 0)) - this.timeShift);
    this.renderProgress(this.currentTime());
    this.poke();
  }

  seekBy(delta) {
    this.seekTo(this.currentTime() + delta);
    this.osd(`${delta > 0 ? '+' : '−'}${Math.abs(delta)}s`);
  }

  /** To the next chapter (by > 0), or back to this one's start (the one before, just after a start). */
  skipChapter(by) {
    if (!this.chapters?.length) return;
    const target = by > 0 ? nextChapter(this.chapters, this.currentTime()) : previousChapter(this.chapters, this.currentTime());
    if (!target) {
      this.osd('This is the last chapter');
      return;
    }
    this.seekTo(target.start);
    this.osd(chapterLabel(this.chapters, target.index));
  }

  toggleVolumePopup(open = !this.volumeOpen) {
    this.volumeOpen = open;
    this.volumeEl.classList.toggle('open', open);
    this.poke();
  }

  toggleMute() {
    this.video.muted = !this.video.muted;
    if (!this.video.muted && this.video.volume === 0) this.video.volume = 0.5;
  }

  /** The whole page full screen (fullscreen.js), so the next episode keeps it. */
  toggleFullscreen() {
    return toggleFullscreen(this.video);
  }

  async togglePip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await this.video.requestPictureInPicture();
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  /** Leave the player's page (← and Esc): the player carries on in the bar at the bottom (left()). */
  exit() {
    back(`/item/${this.item.id}`);
  }

  /** Stop playback and leave the player; the position is saved, so Resume continues from here. */
  stop() {
    clearTimeout(this.applyTimer);
    this.video.pause();
    this.finish();
  }

  /** Playback ends here (Stop, the end of the last episode): the player goes, rather than into the bar. */
  finish() {
    this.stopping = true;
    if (this.mini) this.destroy();
    else this.exit(); // its page's cleanup stops it (left())
  }

  playPrev() {
    if (this.info?.prev) this.goOn(this.info.prev.id);
  }

  playNext() {
    if (this.info?.next) this.goOn(this.info.next.id);
  }

  /**
   * On to another episode. Full screen, its page takes this one's place (and Back still goes back to where the player
   * was opened from); in the bar, it plays there, the page staying as it is.
   */
  goOn(id) {
    this.carrySubtitles(id);
    if (this.mini) void this.goOnInBar(id);
    else navigate(`/play/${id}`, { replace: true, state: { internal: history.state?.internal } });
  }

  async goOnInBar(id) {
    let data;
    try {
      data = await loadItem(id);
    } catch (err) {
      if (!this.destroyed) toast(err.message, { error: true });
      return;
    }
    if (dockedPlayer() !== this) return; // stopped, or another player took over, while it loaded
    if (!this.mini) {
      this.goOn(id); // made full screen meanwhile
      return;
    }
    if (data.playable) new Player({ ...data, startAt: 0, mini: true }); // takes this one's place in the bar
  }

  // ---------- full screen, or in the bar at the bottom of the page (player-dock.js) ----------

  /** Its page was left: into the bar (Back, Esc), or stopped (Stop, or another player's page took its place). */
  left() {
    if (this.destroyed || this.mini) return;
    if (location.pathname === `/play/${this.item.id}`) return; // the same page drawn again: it stays
    if (onLeave(this, location.pathname) === 'stop') this.destroy();
    else this.minimise();
  }

  /** Into the bar at the bottom of the page, playing on while the viewer browses. */
  minimise() {
    if (this.mini || this.destroyed) return;
    this.mini = true;
    if (this.panel) this.closePanel();
    if (this.volumeOpen) this.toggleVolumePopup(false);
    clearTimeout(this.idleTimer);
    this.root.classList.remove('idle');
    this.root.classList.add('mini');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.updateMini();
    miniChanged();
  }

  /** Full screen again (its page was opened: expand()). */
  maximise() {
    if (!this.mini || this.destroyed) return;
    this.mini = false;
    this.root.classList.remove('mini', 'steady');
    miniChanged();
    this.poke();
  }

  /** From the bar: back to its page, full screen. */
  expand() {
    navigate(`/play/${this.item.id}`);
  }

  /** The bar's line along the top and its time. */
  updateMini() {
    if (!this.mini) return;
    const t = this.currentTime();
    const d = this.duration();
    this.miniBar.progress(d ? t / d : 0);
    this.miniTime.textContent = `${formatTime(t)} / ${formatTime(d)}`;
  }

  /**
   * The episode the player goes on to starts with the subtitles showing now (a burned-in one's language too); with
   * them off, it starts with them off, forced ones too (turned off is meant to stay off).
   */
  carrySubtitles(id) {
    const shown = this.currentSubtitleTrack();
    carriedSubtitles = { id, off: !shown && !!this.subsTurnedOff, shown: shown && !shown.forced ? { language: shown.language || null } : null };
  }

  // ---------- progress & UI updates ----------

  /** A progress report now, not at the next heartbeat (after the phone remote changed something). */
  reportNow() {
    this.lastReport = 0;
    this.report(this.video.paused ? 'paused' : 'playing');
  }

  report(state, { keepalive = false } = {}) {
    if (!this.info || this.stoppedReported) return;
    if (state === 'playing' && Date.now() - this.lastReport < REPORT_EVERY_MS - 500) return;
    if (state === 'stopped') this.stoppedReported = true;
    const t = this.currentTime();
    this.lastReport = Date.now();
    const info = this.info;
    api.post('/api/progress', {
      itemId: this.item.id,
      position: t,
      duration: this.duration(),
      state,
      playId: info.playId,
      mode: info.mode,
      quality: info.quality,
    }, { keepalive }).then((r) => {
      if (this.info !== info || !info.audioCopy || r?.audioCopy !== false) return;
      info.audioCopy = false; // it couldn't be copied into the stream after all, so it's stereo
      this.refreshPanel();
    }).catch(() => {});
  }

  onTime() {
    if (!this.dragging) this.renderProgress(this.currentTime());
    this.updateTime();
    this.updateBuffer();
    this.checkPicture();
    this.updateSegment();
    this.updateMini();
  }

  checkPicture() {
    const w = this.pictureWatch;
    if (!w || this.video.paused || this.video.seeking) return;
    // Background tabs may skip decoding video on purpose: only judge while the page is visible.
    if (document.hidden) {
      w.from = null;
      return;
    }
    const t = this.video.currentTime;
    if (w.from == null || t < w.from) {
      w.from = t;
      return;
    }
    if (t - w.from < 3) return;
    this.pictureWatch = null;
    const frames = this.video.getVideoPlaybackQuality?.().totalVideoFrames;
    if (this.video.videoWidth === 0 || frames === 0) {
      toast('This browser can’t show this file’s picture — converting it instead');
      void this.start(this.currentTime(), { forceTranscode: true });
    }
  }

  renderProgress(t) {
    const d = this.duration();
    const pct = d ? Math.min(100, (t / d) * 100) : 0;
    this.seekFill.style.width = `${pct}%`;
    this.seekThumb.style.left = `${pct}%`;
    this.seekEl.setAttribute('aria-valuenow', String(Math.round(t)));
  }

  updateBuffer() {
    const b = this.video.buffered;
    const t = this.currentTime();
    const d = this.duration();
    if (!d) return;
    for (let i = 0; i < b.length; i++) {
      const [start, end] = [b.start(i) + this.timeShift, b.end(i) + this.timeShift];
      if (start <= t + 0.5 && end >= t) {
        this.seekBuffer.style.left = `${(start / d) * 100}%`;
        this.seekBuffer.style.width = `${((end - start) / d) * 100}%`;
        return;
      }
    }
    this.seekBuffer.style.width = '0';
  }

  updateTime() {
    const t = this.currentTime();
    const d = this.duration();
    this.timeNow.textContent = this.showRemaining ? `-${formatTime(d - t)}` : formatTime(t);
    this.timeTotal.textContent = ` / ${formatTime(d)}`;
  }

  updatePlayState() {
    const paused = this.video.paused;
    this.playBtn.replaceChildren(icon(paused ? 'play' : 'pause', 26));
    this.playBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    this.miniPlayBtn.replaceChildren(icon(paused ? 'play' : 'pause', 24));
    this.miniPlayBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
    if (!paused) this.hideBigPlay();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = paused ? 'paused' : 'playing';
    this.poke();
  }

  renderChapters() {
    clear(this.chapterMarks);
    const d = this.info?.duration;
    const chapters = this.chapters || [];
    if (!d || !chapters.length) return;
    for (const c of chapters.slice(1)) {
      this.chapterMarks.append(h('div.chapter-mark', { style: { left: `${(c.start / d) * 100}%` }, title: c.title || '' }));
    }
  }

  /** The intro and end credits as lighter bands on the seek bar. */
  renderMarkers() {
    clear(this.markerMarks);
    const d = this.info?.duration;
    if (!d) return;
    for (const m of this.markers) {
      this.markerMarks.append(h('div.marker-range', {
        style: { left: `${(m.start / d) * 100}%`, width: `${((m.end - m.start) / d) * 100}%` },
      }));
    }
  }

  setSpinner(on) {
    if (on) {
      if (!this.centerEl.querySelector('.spinner') && !this.centerEl.querySelector('.big-play')) {
        this.centerEl.replaceChildren(h('div.spinner'));
      }
    } else if (this.centerEl.querySelector('.spinner')) {
      clear(this.centerEl);
    }
  }

  showBigPlay() {
    this.centerEl.replaceChildren(h('button.big-play', { 'aria-label': 'Play', onClick: () => this.togglePlay() }, icon('play', 36)));
  }

  hideBigPlay() {
    if (this.centerEl.querySelector('.big-play')) clear(this.centerEl);
  }

  showMessage(title, text, actions) {
    this.setSpinner(false);
    this.msgEl.replaceChildren(
      h('h3', title),
      h('p', text),
      h('div.btn-row', { style: { justifyContent: 'center' } },
        actions.map((a) => h(`button.btn${a.primary ? '.btn-primary' : ''}`, { onClick: a.onClick }, a.label)),
        // Nothing playing to carry on with in the bar: this one stops the player.
        h('button.btn', { onClick: () => this.finish() }, this.mini ? 'Close' : 'Back')),
    );
    this.msgEl.hidden = false;
  }

  hideMessage() {
    this.msgEl.hidden = true;
  }

  osd(text) {
    this.osdEl?.remove();
    this.osdEl = h('div.osd', text);
    this.root.append(this.osdEl);
    const el = this.osdEl;
    setTimeout(() => el.remove(), 700);
  }

  // Controls auto-hide while playing.
  poke() {
    this.root.classList.remove('idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (!this.mini && !this.video.paused && !this.panel && !this.dragging && !this.volumeOpen) this.root.classList.add('idle');
    }, HIDE_CONTROLS_MS);
  }

  toggleControls() {
    if (this.root.classList.contains('idle')) this.poke();
    else if (!this.video.paused) this.root.classList.add('idle');
  }

  onKey(e) {
    // In the bar the keys are the page's (arrows and Space scroll it); a keyboard's media keys still work (Media Session).
    if (this.mini) return;
    if (e.target.closest?.('input, select, textarea') && e.target.type !== 'range') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const handled = () => {
      e.preventDefault();
      this.poke();
    };
    if (k === ' ' || k === 'k') { handled(); this.togglePlay(); }
    else if (k === 'ArrowLeft' || k === 'j') { handled(); this.seekBy(-10); }
    else if (k === 'ArrowRight' || k === 'l') { handled(); this.seekBy(k === 'l' ? 10 : 30); }
    else if (k === 'ArrowUp') { handled(); this.video.volume = Math.min(1, this.video.volume + 0.1); this.video.muted = false; this.osd(`Volume ${Math.round(this.video.volume * 100)}%`); }
    else if (k === 'ArrowDown') { handled(); this.video.volume = Math.max(0, this.video.volume - 0.1); this.osd(`Volume ${Math.round(this.video.volume * 100)}%`); }
    else if (k === 'f') { handled(); this.toggleFullscreen(); }
    else if (k === 'x') { handled(); this.stop(); }
    else if (k === 'm') { handled(); this.toggleMute(); }
    else if (k === 'c') { handled(); this.cycleSubtitles(); }
    else if (k === 's' && this.segment) { handled(); this.skipSegment(); }
    else if (k === 'g' || k === 'h') { handled(); this.nudgeSubtitles(k === 'h' ? SYNC_STEP_MS : -SYNC_STEP_MS); }
    else if (k === 'n' && this.info?.next) { handled(); this.playNext(); }
    else if (k === 'p' && this.info?.prev) { handled(); this.playPrev(); }
    else if ((k === 'PageUp' || k === 'PageDown') && this.chapters?.length) { handled(); this.skipChapter(k === 'PageDown' ? 1 : -1); }
    else if (k === 'Escape') {
      if (this.panel) { handled(); this.closePanel(); }
      else if (!document.fullscreenElement) { handled(); this.exit(); }
    }
  }

  // ---------- audio & subtitle tracks ----------

  textTracks() {
    return (this.info?.subtitleTracks || []).filter((t) => t.kind === 'text');
  }

  currentAudioIndex() {
    return this.prefs.audioIndex ?? this.info?.audioIndex ?? null;
  }

  /** The subtitle track on screen: a text track, or an image track burned in by the server. */
  currentSubtitleTrack() {
    if (this.subtitle) return this.subtitle;
    if (this.prefs.burnSubtitle == null) return null;
    return this.info?.subtitleTracks?.find((t) => t.streamIndex === this.prefs.burnSubtitle) || null;
  }

  rememberItemPrefs(patch) {
    this.itemPrefs = { ...this.itemPrefs, ...patch };
    saveItemPrefs(this.item.id, this.itemPrefs);
  }

  offsetLimits() {
    return this.info?.offsetLimits || { audioMs: 10000, subtitleMs: 600000 };
  }

  selectAudio(a) {
    if (a.index === this.currentAudioIndex()) return;
    this.prefs.audioIndex = a.index;
    // Each track keeps its own sync offset (a dub can be out of sync differently).
    this.prefs.audioOffsetMs = this.itemPrefs.audioDelay?.[a.index] || 0;
    this.rememberItemPrefs({ audio: a.index });
    this.refreshPanel();
    this.restartWithSameTime();
    controlsChanged();
  }

  /**
   * Subtitles start off, except a file's own forced ones (the parts in another language) for the audio playing; the
   * server says which tracks really are forced (server/media/forced.js). Going on to the next or previous episode, the
   * subtitles that were showing carry on, and subtitles turned off stay off.
   */
  pickDefaultSubtitle() {
    const tracks = this.info?.subtitleTracks || [];
    const from = carriedSubtitles?.id === this.item.id ? carriedSubtitles : null;
    const carried = from?.shown || null;
    carriedSubtitles = null;
    // Turned off in the episode before: off here too, and on to the next.
    if (from?.off) this.subsTurnedOff = true;
    // Else what the episode before showed, or as Settings → Languages says (subtitle-choice.js).
    const audio = (this.info?.audioTracks || []).find((a) => a.index === this.currentAudioIndex());
    const pick = chooseSubtitle(tracks, {
      audioLanguage: audio?.language,
      carried: from?.off ? { off: true } : carried,
      subtitles: state.me?.defaults?.subtitles,
    });
    this.subtitle = pick;
    this.prefs.subtitleOffsetMs = (pick && this.itemPrefs.subDelay?.[pick.id]) || 0;
  }

  selectSubtitle(track) {
    this.subsTurnedOff = !track; // chosen: Off stays off for the episodes after this one
    this.prefs.subtitleOffsetMs = (track && this.itemPrefs.subDelay?.[track.id]) || 0;
    // Image subtitles (PGS/VobSub) must be burned into the video by the server.
    if (track?.kind === 'image') {
      this.subtitle = null;
      this.prefs.burnSubtitle = track.streamIndex;
      this.refreshPanel();
      this.restartWithSameTime();
      return;
    }
    const wasBurning = this.prefs.burnSubtitle != null;
    this.prefs.burnSubtitle = null;
    this.subtitle = track;
    if (wasBurning) this.restartWithSameTime();
    else this.applySubtitle();
    this.refreshPanel();
    controlsChanged();
  }

  // ---------- the phone remote (remote-target.js) ----------

  /** What the phone may change here: the audio and subtitle tracks (as the Audio & subtitles panel offers), volume. */
  remoteControls() {
    const audio = (this.info?.audioTracks || []).map((a) => ({ id: `a${a.index}`, label: audioLabel(a) }));
    const subtitles = (this.info?.subtitleTracks || []).filter((t) => t.kind !== 'unsupported')
      .map((t) => ({ id: String(t.id), label: trackLabel(t) }));
    const audioIndex = this.currentAudioIndex();
    const sub = this.currentSubtitleTrack();
    return {
      audio,
      audioId: audioIndex != null ? `a${audioIndex}` : audio[0]?.id ?? null,
      subtitles,
      subtitleId: sub ? String(sub.id) : null,
      volume: VOLUME_SETTABLE ? Math.round(this.video.volume * 100) : null,
      muted: this.video.muted,
      canPause: true,
      segment: this.segment ? { type: this.segment.type, next: this.segment.type === 'credits' && !!this.info?.next } : null,
    };
  }

  /** The phone picked an audio track ([id] from remoteControls); false when there's no such track. */
  remoteAudio(id) {
    const a = (this.info?.audioTracks || []).find((t) => `a${t.index}` === id);
    if (!a) return false;
    this.selectAudio(a);
    return true;
  }

  /** The phone picked subtitles ([id] from remoteControls, or null for none); false when there's no such track. */
  remoteSubtitle(id) {
    if (id == null) {
      this.selectSubtitle(null);
      return true;
    }
    const t = (this.info?.subtitleTracks || []).find((s) => String(s.id) === id && s.kind !== 'unsupported');
    if (!t) return false;
    this.selectSubtitle(t);
    return true;
  }

  cycleSubtitles() {
    const tracks = this.textTracks();
    if (!tracks.length) return;
    // From off, the preferred language's first (Settings → Languages), then the others in the list's order.
    const preferred = preferredSubtitle(tracks, state.me?.defaults?.subtitles?.codes);
    const order = preferred ? [preferred, ...tracks.filter((t) => t.id !== preferred.id)] : tracks;
    const i = this.subtitle ? order.findIndex((t) => t.id === this.subtitle.id) : -1;
    const next = i + 1 < order.length ? order[i + 1] : null;
    this.selectSubtitle(next);
    this.osd(next ? `Subtitles: ${trackLabel(next)}` : 'Subtitles off');
  }

  applySubtitle() {
    this.trackEl?.remove();
    this.trackEl = null;
    clear(this.subsEl);
    this.subsBtn.classList.toggle('active', !!this.subtitle || this.prefs.burnSubtitle != null);
    const t = this.subtitle;
    if (!t) return;
    const el = h('track', { kind: 'subtitles', src: t.url, srclang: t.language || 'und', label: trackLabel(t) });
    this.video.append(el);
    el.track.mode = 'hidden';
    this.cueTimes = new WeakMap();
    el.addEventListener('load', () => this.shiftCues());
    el.addEventListener('error', () => toast('Could not load subtitles', { error: true }));
    // Render cues ourselves so they can move above the controls.
    el.track.addEventListener('cuechange', () => this.renderCues());
    this.trackEl = el;
  }

  renderCues() {
    clear(this.subsEl);
    for (const cue of Array.from(this.trackEl?.track.activeCues || [])) {
      const span = h('span.cue');
      span.append(typeof cue.getCueAsHTML === 'function' ? cue.getCueAsHTML() : document.createTextNode(cue.text));
      this.subsEl.append(span, h('br'));
    }
  }

  /**
   * Text subtitles are synced in the browser: every cue moves by the offset from its original time (and onto the video
   * element's clock, see timeShift).
   */
  shiftCues() {
    const cues = this.trackEl?.track.cues;
    if (!cues) return; // not loaded yet — the load handler calls this again
    const offset = this.prefs.subtitleOffsetMs / 1000 - this.timeShift;
    for (const cue of Array.from(cues)) {
      let orig = this.cueTimes.get(cue);
      if (!orig) this.cueTimes.set(cue, (orig = [cue.startTime, cue.endTime]));
      cue.startTime = Math.max(0, orig[0] + offset);
      cue.endTime = Math.max(0, orig[1] + offset);
    }
  }

  // ---------- sync offsets (positive = later, negative = earlier) ----------

  setAudioOffset(value) {
    const index = this.currentAudioIndex();
    if (index == null) return 0;
    const ms = clampMs(value, this.offsetLimits().audioMs);
    if (ms !== this.prefs.audioOffsetMs) {
      this.prefs.audioOffsetMs = ms;
      this.rememberItemPrefs({ audio: index, audioDelay: withDelay(this.itemPrefs.audioDelay, index, ms) });
      // Browsers can't shift audio against the picture, so the server re-converts with the offset.
      this.scheduleRestart();
    }
    this.updateSyncControls();
    return ms;
  }

  setSubtitleOffset(value) {
    const track = this.currentSubtitleTrack();
    if (!track) return 0;
    const ms = clampMs(value, this.offsetLimits().subtitleMs);
    if (ms !== this.prefs.subtitleOffsetMs) {
      this.prefs.subtitleOffsetMs = ms;
      this.rememberItemPrefs({ subDelay: withDelay(this.itemPrefs.subDelay, track.id, ms) });
      if (this.subtitle) this.shiftCues();
      else this.scheduleRestart(); // burned-in subtitles are shifted by the server
    }
    this.updateSyncControls();
    return ms;
  }

  nudgeSubtitles(delta) {
    if (!this.currentSubtitleTrack()) {
      this.osd('Subtitles are off');
      return;
    }
    this.osd(`Subtitle delay ${formatOffset(this.setSubtitleOffset(this.prefs.subtitleOffsetMs + delta))}`);
  }

  scheduleRestart() {
    clearTimeout(this.applyTimer);
    this.applyTimer = setTimeout(() => {
      this.applyTimer = null;
      this.restartWithSameTime();
    }, SYNC_APPLY_DELAY_MS);
  }

  updateSyncControls() {
    this.syncControls?.audio?.set(this.prefs.audioOffsetMs);
    this.syncControls?.subs?.set(this.currentSubtitleTrack() ? this.prefs.subtitleOffsetMs : 0);
  }

  /** "Delay" row: −/+ buttons around a millisecond field that takes negative and positive values. */
  syncRow({ key, label, noun, verb, limit, value, disabled, disabledHint, onChange }) {
    const input = h('input.pp-ms', {
      type: 'number', step: String(SYNC_STEP_MS), min: String(-limit), max: String(limit),
      value: String(value), disabled, 'data-k': `${key}-ms`, 'aria-label': `${label} delay in milliseconds`,
      onChange: () => set(onChange(input.value === '' ? current : input.value)),
      onKeydown: (e) => {
        if (e.key === 'Enter' || e.key === 'Escape') input.blur();
      },
    });
    const hint = h('div.pp-sync-hint');
    const reset = h('button.pp-reset', { 'data-k': `${key}-reset`, disabled, onClick: () => set(onChange(0)) }, 'Reset');
    let current = value;
    const set = (ms) => {
      current = ms;
      input.value = String(ms);
      reset.hidden = !ms;
      hint.textContent = disabled ? disabledHint : ms ? `${noun} ${verb} ${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'}` : 'No delay';
    };
    const step = (sign) => h('button.pp-step', {
      'data-k': `${key}-${sign > 0 ? 'plus' : 'minus'}`,
      'aria-label': `${label} ${SYNC_STEP_MS} ms ${sign > 0 ? 'later' : 'earlier'}`,
      title: `${sign > 0 ? '+' : '−'}${SYNC_STEP_MS} ms (${sign > 0 ? 'later' : 'earlier'})`,
      disabled,
      onClick: () => set(onChange(current + sign * SYNC_STEP_MS)),
    }, icon(sign > 0 ? 'plus' : 'minus', 16));
    set(value);
    const el = h('div.pp-sync',
      h('div.pp-sync-row', h('span.pp-sync-label', label), step(-1), input, h('span.pp-unit', 'ms'), step(1), reset),
      hint);
    return { el, set };
  }

  // ---------- panels ----------

  togglePanel(name) {
    if (this.panel === name) this.closePanel();
    else this.openPanel(name);
  }

  closePanel() {
    this.panel = null;
    this.panelSub = null;
    this.syncControls = null;
    this.panelEl.hidden = true;
    this.poke();
  }

  /** Re-render the open panel (e.g. after a restart) without losing keyboard focus or a half-typed value. */
  refreshPanel() {
    if (!this.panel) return;
    const focused = this.panelEl.contains(document.activeElement) ? document.activeElement : null;
    if (focused?.matches('input')) return;
    const key = focused?.closest('[data-k]')?.dataset.k;
    this.openPanel(this.panel, this.panelSub);
    if (key) this.panelEl.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus();
  }

  openPanel(name, sub) {
    this.panel = name;
    this.panelSub = sub || null;
    this.syncControls = null;
    this.panelEl.hidden = false;
    this.panelEl.classList.remove('wide');
    clear(this.panelEl);
    const item = (label, { value, selected, onClick, chevron, key } = {}) => h('button.pp-item', { onClick, 'data-k': key, 'aria-pressed': selected == null ? null : String(!!selected) },
      h('span.tick', selected ? icon('check', 18) : null),
      h('span', label),
      value != null && h('span.val', value),
      chevron && icon('chevronRight', 16));
    const head = (title, backTo) => h('div.pp-head',
      backTo && h('button', { 'aria-label': 'Back', onClick: () => this.openPanel(backTo) }, icon('chevronLeft', 18)),
      title);

    if (name === 'av') {
      const audioTracks = this.info?.audioTracks || [];
      const subTracks = (this.info?.subtitleTracks || []).filter((t) => t.kind !== 'unsupported');
      const audioIndex = this.currentAudioIndex();
      const subTrack = this.currentSubtitleTrack();
      const audioCol = audioTracks.length > 1 && h('div.pp-col',
        h('div.pp-section', 'Audio'),
        audioTracks.map((a) => item(audioLabel(a), { key: `a${a.index}`, selected: a.index === audioIndex, onClick: () => this.selectAudio(a) })));
      const subCol = h('div.pp-col',
        h('div.pp-section', 'Subtitles'),
        item('Off', { key: 'soff', selected: !subTrack, onClick: () => this.selectSubtitle(null) }),
        subTracks.map((t) => item(trackLabel(t), { key: `s${t.id}`, selected: subTrack?.id === t.id, onClick: () => this.selectSubtitle(t) })),
        !subTracks.length && h('div.pp-empty', 'This video has no subtitles.'));
      const limits = this.offsetLimits();
      this.syncControls = {
        audio: audioTracks.length ? this.syncRow({
          key: 'ad', label: 'Audio', noun: 'Audio', verb: 'plays', limit: limits.audioMs,
          value: this.prefs.audioOffsetMs, onChange: (ms) => this.setAudioOffset(ms),
        }) : null,
        subs: this.syncRow({
          key: 'sd', label: 'Subtitles', noun: 'Subtitles', verb: 'show', limit: limits.subtitleMs,
          value: subTrack ? this.prefs.subtitleOffsetMs : 0, disabled: !subTrack, disabledHint: 'Turn on subtitles to adjust their timing.',
          onChange: (ms) => this.setSubtitleOffset(ms),
        }),
      };
      this.panelEl.classList.toggle('wide', !!audioCol);
      setChildren(this.panelEl,
        head('Audio & subtitles'),
        h(`div.pp-cols${audioCol ? '.two' : ''}`, audioCol, subCol),
        h('div.pp-section.pp-rule', 'Sync'),
        this.syncControls.audio?.el,
        this.syncControls.subs.el,
        h('div.pp-note',
          'Out of sync? Positive values play it later, negative values earlier (G / H nudge subtitles by 50 ms).',
          audioTracks.length > 0 && ' Changing the audio delay converts the video while it’s set.',
          subTracks.some((t) => t.kind === 'image') && ' Image-based subtitles (PGS/VobSub) are burned into the picture, which also needs converting.'),
      );
      return;
    }

    if (name === 'settings' && !sub) {
      const q = this.qualities.find((x) => x.id === (this.info?.quality || this.prefs.quality));
      const audio = this.info?.audioTracks?.find((a) => a.index === this.info.audioIndex);
      const reasons = this.info?.reasons || [];
      setChildren(this.panelEl,
        head('Playback'),
        item('Quality', { value: q?.label || 'Original', chevron: true, onClick: () => this.openPanel('settings', 'quality') }),
        item('Audio & subtitles', { value: audio ? languageName(audio.language) || 'Track' : null, chevron: true, onClick: () => this.openPanel('av') }),
        volumeRows((v) => {
          this.shaper.set(v);
          if (!SHAPES_SOUND) this.scheduleRestart(); // the server's work there
        }),
        h('div.pp-note', this.info?.mode === 'direct'
          ? 'Direct Play — streaming the original file.'
          : this.info?.videoCopy ? `${copiedLabel(this.info)}.`
            : `Converting (${reasons.join(', ') || 'requested'}).`),
      );
      return;
    }
    if (sub === 'quality') {
      // Only the original and presets below it (the server's list for this file); what's playing is ticked.
      const offered = this.info?.qualities;
      const current = this.info?.quality || this.prefs.quality;
      setChildren(this.panelEl, head('Quality', 'settings'), this.qualities.filter((q) => !offered || offered.includes(q.id)).map((q) => item(q.label, {
        selected: q.id === current,
        onClick: () => {
          this.prefs.quality = q.id;
          savePreferredQuality(q.id);
          this.forceTranscode = false;
          this.closePanel();
          this.restartWithSameTime();
        },
      })));
    }
  }

  // ---------- end of playback ----------

  onEnded() {
    this.report('ended');
    const next = this.info?.next;
    if (!next) {
      setTimeout(() => {
        if (!this.destroyed) this.finish();
      }, 1500);
      return;
    }
    // Up next from the end credits carries on counting, now as at any end: there are no credits left to watch, so its
    // other button is Cancel. Otherwise it starts now.
    if (this.countdownTimer && this.upNextFromCredits) {
      this.upNextFromCredits = false;
      const cancel = h('button.btn', { onClick: () => this.hideUpNext() }, 'Cancel');
      this.upNextOther?.replaceWith(cancel);
      this.upNextOther = cancel;
    } else if (!this.countdownTimer) {
      this.showUpNext();
    }
  }

  /**
   * The next episode, with a countdown to playing it. From the end credits ([fromCredits]) it counts only while the
   * video plays, and "Watch credits" lets them play (and the episode end) instead.
   */
  showUpNext({ fromCredits = false } = {}) {
    const next = this.info?.next;
    if (!next || this.countdownTimer) return;
    let remaining = UP_NEXT_SECONDS;
    const countdown = h('span', String(remaining));
    this.upNextOther = fromCredits
      ? h('button.btn', { onClick: () => this.watchCredits() }, 'Watch credits')
      : h('button.btn', { onClick: () => this.hideUpNext() }, 'Cancel');
    setChildren(this.upNextEl,
      next.images.thumb ? h('img', { src: imgUrl(next.images.thumb, 340), alt: '' }) : null,
      h('div.un-body',
        h('div.un-label', 'Up next'),
        h('div.un-title', `${episodeLabel(next)} — ${next.title}`),
        h('div.btn-row',
          h('button.btn.btn-primary', { onClick: () => this.playNext() }, icon('play', 18), h('span', 'Play now (', countdown, ')')),
          this.upNextOther,
        ),
      ),
    );
    this.upNextEl.hidden = false;
    this.upNextFromCredits = fromCredits;
    this.poke();
    this.countdownTimer = setInterval(() => {
      if (this.dragging) return; // the seek bar is being dragged: where to is the viewer's say
      if (fromCredits && this.video.paused && !this.video.ended) return;
      remaining--;
      countdown.textContent = String(remaining);
      if (remaining <= 0) {
        this.hideUpNext();
        this.playNext();
      }
    }, 1000);
  }

  hideUpNext() {
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    this.upNextEl.hidden = true;
    this.upNextFromCredits = false;
  }

  /** Up next from the credits put away: the credits play, and the episode ends as usual. */
  watchCredits() {
    this.dismissed.add('credits');
    this.hideUpNext();
    this.showSegment(null);
  }

  // ---------- Skip intro, and Up next at the end credits (markers.js) ----------

  /** On every time update: the button (or Up next) for the intro or credits playing now, as the server says. */
  updateSegment() {
    if (!this.markers.length || this.resumeAt != null || this.video.seeking) return;
    const t = this.currentTime();
    undismiss(this.markers, t, this.dismissed);
    const modes = markerModes(state.me?.defaults?.markers);
    const seg = segmentAt(this.markers, t, modes, this.dismissed);
    if (seg?.type === 'intro' && modes.intro === 'auto') {
      this.dismissed.add('intro'); // skipped once; going back before it brings it back
      this.seekTo(seg.end);
      this.osd('Skipped intro');
      this.showSegment(null);
      return;
    }
    // Up next from the credits stays to the end of the file, unless the viewer goes back before the credits.
    if (!seg && this.upNextFromCredits && this.segment?.type === 'credits' && t >= this.segment.start - 0.5) return;
    this.showSegment(seg);
  }

  showSegment(seg) {
    if (seg === this.segment) return;
    this.segment = seg;
    if (this.upNextFromCredits && seg?.type !== 'credits') this.hideUpNext();
    if (!seg) {
      this.skipBtn.hidden = true;
    } else if (seg.type === 'credits' && this.info?.next) {
      this.skipBtn.hidden = true;
      this.showUpNext({ fromCredits: true });
    } else {
      const label = seg.type === 'intro' ? 'Skip intro' : 'Skip credits';
      this.skipBtn.replaceChildren(h('span', label), icon('skipNext', 20));
      this.skipBtn.setAttribute('aria-label', label);
      this.skipBtn.title = `${label} (S)`;
      this.skipBtn.hidden = false;
    }
    controlsChanged();
  }

  /**
   * The button pressed (or S, or the phone): past the intro; at the credits, the next episode, or the end of this one
   * (it counts as watched). [type]: the kind the phone saw, which must still be showing. False when nothing is.
   */
  skipSegment(type = this.segment?.type) {
    const seg = this.segment;
    if (!seg || seg.type !== type) return false;
    if (seg.type === 'intro') {
      this.seekTo(seg.end);
      this.showSegment(null);
    } else if (this.info?.next) {
      this.hideUpNext();
      this.playNext();
    } else {
      this.video.pause();
      this.report('ended');
      this.stoppedReported = true;
      this.finish();
    }
    return true;
  }

  updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const isEp = this.item.type === 'episode';
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.item.title,
        artist: isEp ? `${this.show?.title || ''} · ${episodeLabel(this.item)}` : String(this.item.year || ''),
        artwork: this.item.images.poster ? [{ src: imgUrl(this.item.images.poster, 320), sizes: '320x480', type: 'image/jpeg' }] : [],
      });
      navigator.mediaSession.setActionHandler('seekbackward', () => this.seekBy(-10));
      navigator.mediaSession.setActionHandler('seekforward', () => this.seekBy(30));
      // A keyboard's or headset's next/previous: the next episode, or else the next chapter.
      const chapters = this.chapters?.length;
      navigator.mediaSession.setActionHandler('nexttrack', this.info?.next ? () => this.playNext() : chapters ? () => this.skipChapter(1) : null);
      navigator.mediaSession.setActionHandler('previoustrack', this.info?.prev ? () => this.playPrev() : chapters ? () => this.skipChapter(-1) : null);
    } catch {
      // older browsers
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.report('stopped', { keepalive: true });
    this.destroyed = true;
    playerClosed(this);
    clearInterval(this.reportTimer);
    clearInterval(this.countdownTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.healthyTimer);
    clearTimeout(this.applyTimer);
    for (const fn of this.unbinders || []) fn();
    if (this.info?.sessionId) api.del(`/api/hls/${this.info.sessionId}`, { keepalive: true }).catch(() => {});
    this.teardownMedia();
    this.shaper.close();
    released(this); // off the page (or out of the bar)
    playerLeft(); // full screen ends, unless the next episode is taking this player's place
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  }
}
