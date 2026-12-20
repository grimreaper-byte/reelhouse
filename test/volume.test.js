// Volume normalisation and amplification done by the server (server/transcode/volume.js): what a player may ask for,
// that only the sound is converted for it, and what it does to quiet and loud sound.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-volume-'));
process.env.REELHOUSE_DATA = dir;
const { openDb, closeDb } = await import('../server/db.js');
const { decide, qualityById } = await import('../server/transcode/profile.js');
const { buildArgs, buildCopyArgs } = await import('../server/transcode/hls.js');
const { liveArgs } = await import('../server/transcode/live.js');
const { MAX_BOOST_DB, volumeFilters, volumeSettings } = await import('../server/transcode/volume.js');

openDb(':memory:');
after(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const caps = { containers: ['mp4', 'mkv'], video: ['h264'], audio: ['aac'], copyVideo: ['h264'] };
const media = (container = 'mkv') => ({
  container, bitrate: 5_000_000, duration: 600,
  video: { index: 0, codec: 'h264', profile: 'High', bitDepth: 8, width: 1920, height: 1080, fps: '25/1' },
  audio: [{ index: 1, codec: 'aac', channels: 6, isDefault: true }], subtitles: [],
});

test('what a player asks for is made safe; nothing to do is nothing', () => {
  assert.deepEqual(volumeSettings({ boostDb: 12, normalise: true }), { boostDb: 12, normalise: true });
  assert.deepEqual(volumeSettings({ boostDb: 999 }), { boostDb: MAX_BOOST_DB, normalise: false });
  for (const none of [undefined, null, {}, { boostDb: 0, normalise: false }, { boostDb: -5 }, { boostDb: 'x;y', normalise: 'yes' }]) {
    assert.equal(volumeSettings(none), null);
  }
  assert.deepEqual(volumeFilters(null), []);
});

test('only the sound is converted for it, and only when asked', () => {
  assert.equal(decide(media(), caps).mode, 'direct');
  const d = decide(media(), caps, { volume: { boostDb: 6, normalise: false } });
  assert.deepEqual([d.mode, d.reasons, d.videoCopy, d.volume], ['hls', ['volume settings'], true, { boostDb: 6, normalise: false }]);
  // Only a Matroska file's picture can be copied; Kodi plays the file itself; a film without sound has none to change.
  assert.equal(decide(media('mp4'), caps, { volume: { boostDb: 6 } }).videoCopy, false);
  assert.equal(decide(media(), caps, { volume: { boostDb: 6 }, direct: true }).mode, 'direct');
  assert.equal(decide({ ...media(), audio: [] }, caps, { volume: { boostDb: 6 } }).mode, 'direct');
});

const after1 = (args, flag) => args[args.indexOf(flag) + 1];

test('the filters go with every kind of conversion', () => {
  const session = (opts) => ({
    media: media(), item: { file_path: 'film.mkv' }, dir, run: 1, duration: 600, segmentCount: 100, segmentStart: (n) => n * 6,
    decision: decide(media(), caps, { volume: { boostDb: 6, normalise: true }, ...opts }),
  });
  const all = /^aformat=channel_layouts=stereo,acompressor=[^,]+,volume=6dB,alimiter=[^,]+$/;
  assert.match(after1(buildArgs(session({ quality: '4m-720' }), 0), '-af'), all);
  assert.match(after1(buildCopyArgs(session(), 0), '-af'), all);
  assert.match(after1(buildCopyArgs(session(), 5), '-af'), /^atrim=start=[^,]+,aformat=/);
  // Started part-way through: a short fade from there, for the compressor to find the level.
  assert.match(after1(buildArgs(session({ quality: '4m-720' }), 3), '-af'), /^aformat=[^,]+,afade=t=in:st=18\.000:d=0\.03,acompressor=/);
  // With a sound delay the sound comes through the graph, so they go there.
  const delayed = buildArgs(session({ audioOffsetMs: 200 }), 3);
  assert.equal(delayed.includes('-af'), false);
  assert.match(after1(delayed, '-filter_complex'), /\[1:1\]atrim=start=18\.000,aformat=.*alimiter=[^;]*\[aout\]$/);
  const live = { quality: qualityById('original'), radio: true, dir, volume: { boostDb: 3, normalise: false } };
  assert.equal(after1(liveArgs(live, 'http://x/'), '-af'), 'aformat=channel_layouts=stereo,volume=3dB,alimiter=limit=0.84:attack=5:release=100:level=0');
  assert.equal(liveArgs({ ...live, volume: null }, 'http://x/').includes('-af'), false);
});

let hasFfmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
} catch {
  hasFfmpeg = false;
}

/** The loudness (dB, mean) of a tone of [level] dBFS once the filters have settled, and its highest peak. */
function heard(level, volume) {
  const { stderr } = spawnSync('ffmpeg', ['-nostats', '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=4,volume=${level + 18.06}dB,aformat=channel_layouts=5.1`,
    '-af', [...volumeFilters(volume), 'atrim=start=2', 'volumedetect'].join(','), '-f', 'null', '-'], { encoding: 'utf8' });
  return { mean: Number(/mean_volume: (\S+)/.exec(stderr)[1]), max: Number(/max_volume: (\S+)/.exec(stderr)[1]) };
}

test('quiet comes up, loud stays put, and nothing clips', { skip: !hasFfmpeg && 'ffmpeg not installed' }, () => {
  const on = { boostDb: 0, normalise: true };
  const quiet = heard(-40, on);
  const loud = heard(-10, on);
  assert.ok(loud.mean - quiet.mean < 14, `30 dB apart, now ${(loud.mean - quiet.mean).toFixed(1)}`);
  assert.ok(loud.mean - quiet.mean > 6, 'loud is still louder');
  // Amplified: as many dB louder while there's room, then held under the top.
  const was = heard(-40, { boostDb: 1, normalise: false }).mean;
  assert.ok(Math.abs(heard(-40, { boostDb: 13, normalise: false }).mean - was - 12) < 0.3);
  assert.ok(heard(-6, { boostDb: 30, normalise: true }).max <= -1.4);
});

test('a jump into loud sound does not start with a pop', { skip: !hasFfmpeg && 'ffmpeg not installed' }, () => {
  const tone = path.join(dir, 'loud.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=8,volume=8dB', tone]);
  // As buildArgs starts a conversion: the film's own timestamps, from the time asked for.
  const from = (start, ...rest) => {
    const { stderr } = spawnSync('ffmpeg', ['-nostats', '-ss', String(start), '-i', tone, '-copyts', '-start_at_zero',
      '-af', [...volumeFilters({ boostDb: 0, normalise: true }, start), ...rest, 'volumedetect'].join(','), '-f', 'null', '-'], { encoding: 'utf8' });
    return Number(/max_volume: (\S+)/.exec(stderr)[1]);
  };
  const settled = from(4, 'atrim=start=6');
  assert.ok(settled > -20, `sound comes through (${settled} dB)`);
  assert.ok(from(4) - settled < 2, `starts at ${from(4)} dB, settles at ${settled} dB`);
});
