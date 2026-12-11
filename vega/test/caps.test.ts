import {capsFrom, CHECKS, deviceCaps, forgetCaps, pictureConfig} from '../src/player/caps';
import {PlayerPrefs} from '../src/store/playerPrefs';

describe('caps', () => {
  beforeEach(forgetCaps);

  test('H.264 and the common sound always; the rest as decodingInfo says', () => {
    const caps = capsFrom(new Set(['hevc', 'eac3']));
    expect(caps.video).toEqual(['h264', 'hevc']);
    expect(caps.audio).toEqual(['aac', 'mp3', 'flac', 'opus', 'eac3']);
    expect(caps.containers).not.toContain('avi');
    expect(caps.audioTracks).toBe(false);
  });

  test('asked once; a check that fails counts as no', async () => {
    const asked: object[] = [];
    const decodingInfo = jest.fn(async (config: object) => {
      asked.push(config);
      const c = config as {video?: {contentType: string}; audio?: {contentType: string}};
      if (c.audio?.contentType.includes('ec-3')) throw new Error('no');
      return {supported: !!c.video?.contentType.includes('hvc1') || !!c.audio?.contentType.includes('ac-3')};
    });
    const caps = await deviceCaps(decodingInfo);
    expect(caps.video).toEqual(['h264', 'hevc', 'hevc10']);
    expect(caps.audio).toContain('ac3');
    expect(caps.audio).not.toContain('eac3');
    expect(asked.length).toBe(CHECKS.length);
    await deviceCaps(decodingInfo);
    expect(decodingInfo).toHaveBeenCalledTimes(CHECKS.length);
  });

  test("a file's picture at its own size, or nothing to ask", () => {
    expect(pictureConfig('hevc', 3840, 2160)).toMatchObject({type: 'file', video: {width: 3840, height: 2160}});
    expect(pictureConfig('mpeg2video', 720, 576)).toBeNull();
    expect(pictureConfig('h264', null, 1080)).toBeNull();
    expect(pictureConfig(null, 1920, 1080)).toBeNull();
  });
});

describe('player prefs', () => {
  const memoryStore = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: jest.fn(async (k: string) => data.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        data.set(k, v);
      }),
      removeItem: jest.fn(async (k: string) => {
        data.delete(k);
      }),
    };
  };

  test('home and away kept apart, read once', async () => {
    const store = memoryStore();
    const prefs = new PlayerPrefs(store);
    expect(await prefs.quality(true)).toBeNull();
    await prefs.setQuality(false, '2m-720');
    expect(await prefs.quality(false)).toBe('2m-720');
    expect(await prefs.quality(true)).toBeNull();
    expect(store.getItem).toHaveBeenCalledTimes(1);
    expect(await new PlayerPrefs(store).quality(false)).toBe('2m-720');
  });

  test('a store that fails: nothing remembered between runs, but this run keeps the pick', async () => {
    const failing = {
      getItem: jest.fn(async () => {
        throw new Error('broken');
      }),
      setItem: jest.fn(async () => {
        throw new Error('broken');
      }),
      removeItem: jest.fn(async () => {}),
    };
    const prefs = new PlayerPrefs(failing);
    expect(await prefs.quality(true)).toBeNull();
    await prefs.setQuality(true, '4m-720');
    expect(await prefs.quality(true)).toBe('4m-720');
  });
});
