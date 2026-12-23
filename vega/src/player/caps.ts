// What this TV plays itself, in the names Reelhouse's playback decision uses (server/transcode/profile.js); anything
// else the server converts. As android/.../data/playback/DeviceCaps.kt, but asked of Vega's Media Capabilities
// (decodingInfo), which isn't always right: the emulator says yes to HEVC it can't play. The player's fallbacks (an
// error, or no picture in 3 s → converted) cover that.

import {Caps} from '../api/types';

/** Containers Vega's player reads in URL mode (MKV and MP4 checked in the spike). Never AVI (the server converts). */
export const CONTAINERS = ['mp4', 'mkv', 'webm', 'ts'];

/** Sound every Vega device decodes (Amazon's media-player requirements). */
const ALWAYS_AUDIO = ['aac', 'mp3', 'flac', 'opus'];

/** Pictures the server can copy into its segments that this player takes there (AV1 and VP9 don't go in MPEG-TS). */
const COPIED = ['h264', 'hevc', 'hevc10'];

/**
 * Sound the server can copy into them with the picture, so that surround sound stays surround. AAC (7.1 is named apart:
 * browsers can't take that) and both kinds of Dolby played so on the Fire TV Stick 4K Select, jumps included, on
 * 22 December 2026.
 */
const COPIED_AUDIO = ['aac', 'ac3', 'eac3'];

/** A codec in the server's names and how decodingInfo is asked about it. */
interface Check {
  name: string;
  video?: {contentType: string; width: number; height: number; bitrate: number; framerate: number};
  audio?: {contentType: string; channels: string; bitrate: number; samplerate: number};
}

// Seen on the Fire TV Stick 4K Select (Vega OS 2.1) with an HD TV that takes only plain sound, 13 December 2026:
// - Dolby sound is asked as `audio/mp4; codecs="ac-3"` / `"ec-3"`, which says no there, rightly: Vega sends Dolby
//   out as it is (passthrough) and that TV can't take it, so a file played as it is never starts. The bare
//   `audio/ac3` and `audio/eac3` say yes whatever the TV, like the bare `video/hevc` says yes to 4K on an HD screen.
// - DTS isn't claimed at all: `audio/mp4; codecs="dtsc"` says yes there though Vega also sends DTS out as it is and
//   that TV can't take it (the player hung the same way), so the server converts DTS sound (the picture copied).
// - 10-bit HEVC is asked at 1080p: the stick says no to any 4K picture on an HD TV, and a 4K file is asked about
//   again at its own size (pictureConfig), so asking at 4K here sent 1080p 10-bit files to be converted too.
export const CHECKS: Check[] = [
  {name: 'hevc', video: {contentType: 'video/mp4; codecs="hvc1.1.6.L120.90"', width: 1920, height: 1080, bitrate: 8e6, framerate: 24}},
  {name: 'hevc10', video: {contentType: 'video/mp4; codecs="hvc1.2.4.L120.90"', width: 1920, height: 1080, bitrate: 1e7, framerate: 24}},
  {name: 'av1', video: {contentType: 'video/mp4; codecs="av01.0.08M.08"', width: 1920, height: 1080, bitrate: 8e6, framerate: 24}},
  {name: 'vp9', video: {contentType: 'video/webm; codecs="vp9"', width: 1920, height: 1080, bitrate: 8e6, framerate: 24}},
  {name: 'ac3', audio: {contentType: 'audio/mp4; codecs="ac-3"', channels: '6', bitrate: 640_000, samplerate: 48_000}},
  {name: 'eac3', audio: {contentType: 'audio/mp4; codecs="ec-3"', channels: '6', bitrate: 640_000, samplerate: 48_000}},
];

/** The capabilities for what decodingInfo said yes to (pure, tested). */
export function capsFrom(supported: ReadonlySet<string>): Caps {
  const video = ['h264'];
  for (const v of ['hevc', 'hevc10', 'av1', 'vp9']) if (supported.has(v)) video.push(v);
  const audio = [...ALWAYS_AUDIO];
  for (const a of ['ac3', 'eac3']) if (supported.has(a)) audio.push(a);
  return {
    containers: CONTAINERS,
    video,
    audio,
    // URL mode lists no sound tracks to switch between: another than the file's default comes converted.
    audioTracks: false,
    // Pictures copied into the server's segments (the sound or the file converted around them) play like any HLS:
    // H.264, and HEVC where the TV decodes it. Without HEVC here the server would convert the whole picture of every
    // HEVC film with Dolby or DTS sound, or started from a point (an MKV; see NO_JUMPS in PlayerController.ts).
    copyVideo: video.filter(v => COPIED.includes(v)),
    copyAudio: [...audio.filter(a => COPIED_AUDIO.includes(a)), 'aac-7.1'],
    mse: false,
    nativeHls: true,
  };
}

export type DecodingInfo = (config: object) => Promise<{supported: boolean}>;

let cached: Promise<Caps> | null = null;

/** This TV's capabilities, asked once (a check that fails counts as no). */
export function deviceCaps(decodingInfo: DecodingInfo): Promise<Caps> {
  if (!cached) {
    cached = (async () => {
      const yes = new Set<string>();
      for (const c of CHECKS) {
        const config = {
          type: 'file',
          ...(c.video ? {video: {...c.video, hasAlphaChannel: false}} : {}),
          ...(c.audio ? {audio: {...c.audio, spatialRendering: false}} : {}),
        };
        try {
          if ((await decodingInfo(config)).supported) yes.add(c.name);
        } catch {
          // not supported, as far as this TV says
        }
      }
      console.info(`Reelhouse: this TV plays ${[...yes].join(', ') || 'only the basics'} itself`);
      return capsFrom(yes);
    })();
  }
  return cached;
}

/** For the tests. */
export function forgetCaps(): void {
  cached = null;
}

/** The decodingInfo question for a file's picture at its own size (a 4K film may be too big for an HD stick). */
export function pictureConfig(codec: string | null | undefined, width: number | null | undefined, height: number | null | undefined): object | null {
  const types: Record<string, string> = {
    h264: 'video/mp4; codecs="avc1.640028"',
    hevc: 'video/mp4; codecs="hvc1.1.6.L150.90"',
    av1: 'video/mp4; codecs="av01.0.12M.08"',
    vp9: 'video/webm; codecs="vp9"',
  };
  const contentType = codec ? types[codec] : undefined;
  if (!contentType || !width || !height || width <= 0 || height <= 0) return null;
  return {type: 'file', video: {contentType, width, height, bitrate: 8e6, framerate: 24, hasAlphaChannel: false}};
}
