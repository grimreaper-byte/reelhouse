import {RemotePrefs} from '../src/store/remotePrefs';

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

test('phones may control this TV unless switched off; others at home only when switched on', async () => {
  const p = new RemotePrefs(storage());
  expect(await p.load()).toEqual({target: true, shared: false});
});

test('kept, and read back', async () => {
  const s = storage();
  const p = new RemotePrefs(s);
  await p.load();
  const seen: unknown[] = [];
  p.subscribe(v => seen.push(v));
  await p.setShared(true);
  await p.setTarget(false);
  await p.setTarget(false); // the same again: nothing
  expect(seen).toEqual([
    {target: true, shared: true},
    {target: false, shared: true},
  ]);
  const again = new RemotePrefs(s);
  expect(await again.load()).toEqual({target: false, shared: true});
});

test("storage that can't be read: the defaults", async () => {
  const s = storage();
  s.getItem = async () => {
    throw new Error('broken');
  };
  expect(await new RemotePrefs(s).load()).toEqual({target: true, shared: false});
});
