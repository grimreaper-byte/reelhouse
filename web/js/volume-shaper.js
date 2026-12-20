// Volume normalisation (quiet speech louder, loud scenes quieter) and amplification, for everything played in this
// browser. Done here with Web Audio, to the same curve as the server (server/transcode/volume.js) and the Android app
// use, so a change is heard at once and nothing is converted for it. iOS plays its sound past the page: there the
// server does it (volumeRequest), and a change starts the stream again.
import { VOLUME_SETTABLE } from './caps.js';
import { getPrefs, setPrefs } from './state.js';

export const MAX_BOOST_DB = 30;
const Context = window.AudioContext || window.webkitAudioContext;
/** This browser does it itself. */
export const SHAPES_SOUND = VOLUME_SETTABLE && !!Context;

/** The settings of this browser: { boostDb: 0–30, normalise }. */
export function volumeSettings() {
  const { volumeBoost, volumeNormalise } = getPrefs();
  return { boostDb: Math.max(0, Math.min(MAX_BOOST_DB, Math.round(Number(volumeBoost)) || 0)), normalise: !!volumeNormalise };
}

export const saveVolumeSettings = ({ boostDb, normalise }) => setPrefs({ volumeBoost: boostDb, volumeNormalise: normalise });

const isOn = (v) => v.normalise || v.boostDb > 0;

/** What to ask the server for with a film or channel: nothing where the browser does it. */
export function volumeRequest() {
  const v = volumeSettings();
  return SHAPES_SOUND || !isOn(v) ? undefined : v;
}

const gainOf = (db) => 10 ** (db / 20);

// The browser's compressor makes up for what it takes away by itself (0.6 of it: 16.2 dB for normalising, as the
// others are set to). It starts a little lower than theirs.
const NORMALISE = { threshold: -36, knee: 10, ratio: 4, attack: 0.01, release: 0.4 };
const PLAIN = { threshold: 0, knee: 0, ratio: 1, attack: 0.01, release: 0.4 };
const NORMALISE_TRIM_DB = 1.2;
// Keeps the top under full scale, so nothing distorts; what it makes up is taken off again after it.
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 };
const LIMITER_MAKEUP_DB = 0.6 * 3 * (1 - 1 / 20);

// One for the page, made the first time it's needed and asleep while no player uses it.
let context = null;
const users = new Set();

/**
 * The settings on one player's video. Its sound is taken into Web Audio only once a setting is on and the browser
 * lets the page make sound (there's no way back for a video after that, so from then on "off" is sound passed on as
 * it is).
 */
export class VolumeShaper {
  constructor(video) {
    this.video = video;
    this.nodes = null;
    this.settings = volumeSettings();
    this.onVolume = () => this.level();
    this.onPlay = () => this.apply();
    this.onState = () => this.apply();
    if (!SHAPES_SOUND) return;
    video.addEventListener('volumechange', this.onVolume);
    video.addEventListener('playing', this.onPlay);
    this.apply();
  }

  set(settings) {
    this.settings = settings;
    this.apply();
  }

  apply() {
    if (!SHAPES_SOUND || this.closed) return;
    const on = isOn(this.settings);
    if (!this.nodes && !on) return;
    if (!users.has(this)) {
      context ??= new Context();
      users.add(this);
      context.addEventListener('statechange', this.onState);
    }
    // Asleep until the page may make sound (a press anywhere): the video's own sound plays on meanwhile.
    if (context.state !== 'running') {
      context.resume().catch(() => {});
      if (!this.nodes) return;
    }
    this.nodes ??= this.build();
    const { source, pre, even, boost } = this.nodes;
    source.disconnect();
    source.connect(on ? pre : context.destination);
    for (const [name, value] of Object.entries(this.settings.normalise ? NORMALISE : PLAIN)) even[name].value = value;
    boost.gain.value = gainOf(this.settings.boostDb + (this.settings.normalise ? NORMALISE_TRIM_DB : 0));
    this.level();
  }

  build() {
    const source = context.createMediaElementSource(this.video);
    const pre = context.createGain();
    const even = context.createDynamicsCompressor();
    const boost = context.createGain();
    const limiter = context.createDynamicsCompressor();
    for (const [name, value] of Object.entries(LIMITER)) limiter[name].value = value;
    const post = context.createGain();
    pre.connect(even).connect(boost).connect(limiter).connect(post).connect(context.destination);
    return { source, pre, even, boost, post };
  }

  /**
   * The volume slider comes after the rest: turned down, the sound would otherwise be quiet sound to bring up. The
   * video puts it on its sound before this, so it's taken off first and put on last.
   */
  level() {
    if (!this.nodes) return;
    const { volume } = this.video;
    this.nodes.pre.gain.value = 1 / Math.max(volume, 0.01);
    this.nodes.post.gain.value = volume * gainOf(-LIMITER_MAKEUP_DB);
  }

  close() {
    this.closed = true;
    this.video.removeEventListener('volumechange', this.onVolume);
    this.video.removeEventListener('playing', this.onPlay);
    this.nodes?.source.disconnect();
    this.nodes?.post.disconnect();
    this.nodes = null;
    if (!users.delete(this)) return;
    context.removeEventListener('statechange', this.onState);
    if (!users.size) context.suspend().catch(() => {});
  }
}
