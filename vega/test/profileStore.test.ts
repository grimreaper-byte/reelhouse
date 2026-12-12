import {KeyValueStore, ProfileStore, ServerProfile} from '../src/store/profileStore';

export function memoryStore(initial: Record<string, string> = {}): KeyValueStore & {data: Record<string, string>} {
  const data = {...initial};
  return {
    data,
    getItem: async k => data[k] ?? null,
    setItem: async (k, v) => {
      data[k] = v;
    },
    removeItem: async k => {
      delete data[k];
    },
  };
}

export const PROFILE: ServerProfile = {
  serverId: 'srv-1',
  serverName: 'Home Reelhouse',
  urls: ['http://192.168.0.3:8484'],
  token: 'tok-123',
  user: {id: 2, username: 'tester'},
  deviceName: 'Amazon AFTCA002',
  pairedAt: 1,
};

describe('ProfileStore', () => {
  it('keeps a profile and reads it back', async () => {
    const kv = memoryStore();
    await new ProfileStore(kv).save(PROFILE);
    expect(await new ProfileStore(kv).load()).toEqual(PROFILE);
  });

  it('drops damaged or incomplete entries instead of trusting them', async () => {
    for (const bad of ['{not json', JSON.stringify({...PROFILE, token: ''}), JSON.stringify({...PROFILE, urls: []})]) {
      const store = new ProfileStore(memoryStore({'reelhouse.profile.v1': bad}));
      expect(await store.load()).toBeNull();
      expect(store.profile).toBeNull();
    }
  });

  it('keeps the app tunnel, and drops only a damaged one', async () => {
    const tunnel = {
      endpoint: 'home.example.com:51821',
      publicKey: 'server-pub',
      presharedKey: null,
      address: '10.78.0.5',
      url: 'http://10.78.0.1',
      privateKey: 'tv-priv',
    };
    const kv = memoryStore();
    await new ProfileStore(kv).save({...PROFILE, tunnel});
    expect((await new ProfileStore(kv).load())?.tunnel).toEqual(tunnel);
    const damaged = JSON.stringify({...PROFILE, tunnel: {...tunnel, privateKey: ''}});
    expect(await new ProfileStore(memoryStore({'reelhouse.profile.v1': damaged})).load()).toEqual(PROFILE);
  });

  it('tells listeners about saves, changes and clearing', async () => {
    const kv = memoryStore();
    const store = new ProfileStore(kv);
    const seen: (string | null)[] = [];
    store.subscribe(p => seen.push(p?.serverName ?? null));
    await store.save(PROFILE);
    await store.update(p => ({...p, serverName: 'Renamed'}));
    await store.clear();
    expect(seen).toEqual(['Home Reelhouse', 'Renamed', null]);
    expect(kv.data).toEqual({});
  });
});
