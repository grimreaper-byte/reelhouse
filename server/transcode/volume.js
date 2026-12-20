// Volume normalisation and amplification, for players that can't change the sound themselves: the Vega app's, and the
// web player on an iPhone or iPad. The Android app and other browsers do it as they play (data/playback/VolumeShaper.kt,
// web/js/volume-shaper.js), with the same figures, so all of them sound alike.
//
// Normalisation is a compressor: sound over -36 dBFS grows by only a quarter as much, and all of it is made 16 dB
// louder, so quiet speech comes up and loud scenes stay put. A film made quiet (-31 LUFS) and the same one made loud
// (-19) come out about 3 dB apart. Amplification makes it louder still; the limiter after them keeps it from clipping.

/** The most amplification, in dB. */
export const MAX_BOOST_DB = 30;

const THRESHOLD_DB = -36;
const RATIO = 4;
const MAKEUP_DB = 16.2;
const CEILING = 0.84; // -1.5 dBFS

const linear = (db) => (10 ** (db / 20)).toFixed(5);

/** A player's { boostDb, normalise } made safe, or null when they change nothing. */
export function volumeSettings(raw) {
  const boostDb = Math.min(MAX_BOOST_DB, Math.max(0, Math.round(Number(raw?.boostDb) || 0)));
  const normalise = raw?.normalise === true;
  return boostDb || normalise ? { boostDb, normalise } : null;
}

/**
 * The ffmpeg filters that do it, stereo first (as it's played); none without settings. `from` is where in the film the
 * sound starts (its first timestamp), when that's part-way through: the compressor knows nothing of the sound before
 * it and would let the first instant through far too loud, a pop at every jump into a loud scene. A very short fade
 * gives it time to find the level.
 */
export function volumeFilters(volume, from = 0) {
  if (!volume) return [];
  return [
    'aformat=channel_layouts=stereo',
    volume.normalise && from > 0 && `afade=t=in:st=${from.toFixed(3)}:d=0.03`,
    volume.normalise && `acompressor=threshold=${linear(THRESHOLD_DB)}:ratio=${RATIO}:attack=10:release=400:knee=2.8:makeup=${linear(MAKEUP_DB)}:detection=peak:link=maximum`,
    volume.boostDb > 0 && `volume=${volume.boostDb}dB`,
    `alimiter=limit=${CEILING}:attack=5:release=100:level=0`,
  ].filter(Boolean);
}
