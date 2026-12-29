import {ITEM_CHOICES_MAX, PlayerPrefs, withChoices, withDelay} from '../src/store/playerPrefs';

function storage(start: Record<string, string> = {}) {
  const m = new Map(Object.entries(start));
  return {
    m,
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      m.set(k, v);
    },
    removeItem: async (k: string) => {
      m.delete(k);
    },
  };
}

test('the quality at home and away, each kept apart; null goes back to the default', async () => {
  const s = storage();
  const p = new PlayerPrefs(s);
  expect(await p.quality(true)).toBeNull();
  await p.setQuality(true, '4m-720');
  expect(await p.quality(true)).toBe('4m-720');
  expect(await p.quality(false)).toBeNull();
  expect(await new PlayerPrefs(s).quality(true)).toBe('4m-720');
  await p.setQuality(true, null);
  expect(await new PlayerPrefs(s).quality(true)).toBeNull();
});

test('the volume settings; damaged or too far ones are made safe', async () => {
  const s = storage();
  const p = new PlayerPrefs(s);
  expect(await p.volume()).toEqual({boostDb: 0, normalise: false});
  await p.setVolume({boostDb: 12, normalise: true});
  expect(await new PlayerPrefs(s).volume()).toEqual({boostDb: 12, normalise: true});
  await p.setVolume({boostDb: 0, normalise: false});
  expect(s.m.size).toBe(0);
  expect(await new PlayerPrefs(storage({'reelhouse.volume': '{"boostDb":900,"normalise":1}'})).volume()).toEqual({boostDb: 30, normalise: false});
  expect(await new PlayerPrefs(storage({'reelhouse.volume': 'nonsense'})).volume()).toEqual({boostDb: 0, normalise: false});
});

test("the player's own volume: 100 until it's changed, remembered; damaged or too far ones are made safe", async () => {
  const s = storage();
  const p = new PlayerPrefs(s);
  expect(await p.level()).toBe(100);
  await p.setLevel(50);
  expect(await p.level()).toBe(50);
  expect(await new PlayerPrefs(s).level()).toBe(50);
  await p.setLevel(100);
  expect(s.m.size).toBe(0);
  for (const [kept, level] of [['900', 100], ['-3', 1], ['0', 1], ['nonsense', 100], ['', 100]] as const) {
    expect(await new PlayerPrefs(storage({'reelhouse.level': kept})).level()).toBe(level);
  }
});

test('whether the time counts down', async () => {
  const s = storage();
  const p = new PlayerPrefs(s);
  expect(await p.timeRemaining()).toBe(false);
  await p.setTimeRemaining(true);
  expect(await new PlayerPrefs(s).timeRemaining()).toBe(true);
  await p.setTimeRemaining(false);
  expect(await new PlayerPrefs(s).timeRemaining()).toBe(false);
});

test("a film's sound track and delays, read back; forgotten on signing out", async () => {
  const s = storage();
  const p = new PlayerPrefs(s);
  expect(await p.itemChoices(5)).toEqual({});
  await p.setItemChoices(5, {audio: 2, audioDelay: {2: 100}});
  await p.setItemChoices(6, {subDelay: {s3: -1000}});
  const again = new PlayerPrefs(s);
  expect(await again.itemChoices(5)).toMatchObject({audio: 2, audioDelay: {2: 100}});
  expect(await again.itemChoices(6)).toMatchObject({subDelay: {s3: -1000}});
  await again.forgetItems();
  expect(await again.itemChoices(5)).toEqual({});
  expect(await new PlayerPrefs(s).itemChoices(5)).toEqual({});
});

test('damaged, or storage that fails: none, and it still works', async () => {
  expect(await new PlayerPrefs(storage({'reelhouse.items': '{oops'})).itemChoices(5)).toEqual({});
  expect(await new PlayerPrefs(storage({'reelhouse.items': '[1]'})).itemChoices(5)).toEqual({});
  const broken = () => Promise.reject(new Error('full'));
  const p = new PlayerPrefs({getItem: broken, setItem: broken, removeItem: broken});
  await p.setItemChoices(5, {audio: 1});
  expect(await p.itemChoices(5)).toMatchObject({audio: 1});
});

test('a delay per track; 0 takes it out', () => {
  expect(withDelay(undefined, '2', 50)).toEqual({2: 50});
  expect(withDelay({1: 30, 2: 50}, '2', 0)).toEqual({1: 30});
});

test('the longest unchanged go once there are too many', () => {
  const all = {1: {t: 10}, 2: {t: 30}, 3: {t: 20}};
  expect(Object.keys(withChoices(all, 4, {audio: 1}, 40, 3)).sort()).toEqual(['2', '3', '4']);
  expect(Object.keys(withChoices(all, 1, {audio: 1}, 40, 3)).sort()).toEqual(['1', '2', '3']);
  expect(ITEM_CHOICES_MAX).toBe(300); // the web player's
});
