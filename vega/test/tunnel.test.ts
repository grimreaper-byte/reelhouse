import {goTunnelEngine, NativeTunnel, readStatus} from '../src/tunnel/goTunnel';
import {
  isStoredTunnel,
  isTunnelSettings,
  NO_STATUS,
  sameTunnel,
  storedTunnel,
  TunnelSettings,
  updatedFrom,
} from '../src/tunnel/tunnel';
import {TUNNEL} from './fakeTunnel';

const SETTINGS: TunnelSettings = {
  endpoint: 'home.example.com:51821',
  publicKey: 'server-pub',
  presharedKey: 'psk',
  address: '10.78.0.5',
  url: 'http://10.78.0.1',
};

describe('tunnel settings', () => {
  it("takes only Reelhouse's complete settings", () => {
    expect(isTunnelSettings(SETTINGS)).toBe(true);
    expect(isTunnelSettings({...SETTINGS, presharedKey: null})).toBe(true);
    expect(isTunnelSettings({...SETTINGS, presharedKey: undefined})).toBe(true);
    expect(isTunnelSettings({...SETTINGS, endpoint: ''})).toBe(false);
    expect(isTunnelSettings({...SETTINGS, url: undefined})).toBe(false);
    expect(isTunnelSettings({...SETTINGS, presharedKey: 5})).toBe(false);
    expect(isTunnelSettings(null)).toBe(false);
    expect(isStoredTunnel(TUNNEL)).toBe(true);
    expect(isStoredTunnel(SETTINGS)).toBe(false); // no private key
  });

  it("keeps Reelhouse's settings with this TV's private key, and nothing else", () => {
    const extra = {...SETTINGS, privateKey: 'sent by mistake', other: 1} as TunnelSettings;
    expect(storedTunnel(extra, 'tv-priv')).toEqual(TUNNEL);
    expect(storedTunnel({...SETTINGS, presharedKey: undefined}, 'k').presharedKey).toBeNull();
  });

  it("takes Reelhouse's newer settings, keeping the private key", () => {
    const fresh = {...SETTINGS, endpoint: 'new.example.com:51822', presharedKey: undefined};
    const u = updatedFrom(TUNNEL, fresh);
    expect(u).toEqual({...TUNNEL, endpoint: 'new.example.com:51822'});
    expect(sameTunnel(u, TUNNEL)).toBe(false);
    expect(sameTunnel(updatedFrom(TUNNEL, SETTINGS), TUNNEL)).toBe(true);
    expect(updatedFrom(TUNNEL, {...SETTINGS, url: ''}).url).toBe(TUNNEL.url);
  });
});

/** The native module as the Go library answers. */
function fakeNative() {
  const calls: string[] = [];
  let running = false;
  const native: NativeTunnel & {failNext?: string} = {
    generateKeyPair: () => JSON.stringify({privateKey: 'priv', publicKey: 'pub'}),
    start: async config => {
      calls.push(`start ${config}`);
      if (native.failNext) return JSON.stringify({error: native.failNext});
      running = true;
      return JSON.stringify({proxyUrl: 'http://127.0.0.1:41234/abc'});
    },
    setEndpoint: async ep => {
      calls.push(`setEndpoint ${ep}`);
      return running ? JSON.stringify({ok: true}) : JSON.stringify({error: "the tunnel isn't running"});
    },
    rebind: () => {
      calls.push('rebind');
      return JSON.stringify({ok: true});
    },
    status: () =>
      running
        ? JSON.stringify({running: true, lastHandshake: 1700, rxBytes: 5, txBytes: 6, endpoint: '1.2.3.4:51821'})
        : JSON.stringify({running: false}),
    stop: () => {
      calls.push('stop');
      running = false;
    },
    stopAfter: ms => {
      calls.push(`stopAfter ${ms}`);
    },
  };
  return {native, calls};
}

describe('goTunnelEngine', () => {
  it('is null without the native module', () => {
    expect(goTunnelEngine(null)).toBeNull();
  });

  it("makes key pairs, and starts with the stored settings (the pre-shared key only when there's one)", async () => {
    const {native, calls} = fakeNative();
    const engine = goTunnelEngine(native)!;
    expect(engine.newKeyPair()).toEqual({privateKey: 'priv', publicKey: 'pub'});
    const t = await engine.start(TUNNEL);
    expect(t.baseUrl).toBe('http://127.0.0.1:41234/abc');
    expect(JSON.parse(calls[0].slice(6))).toEqual({
      privateKey: 'tv-priv',
      publicKey: 'server-pub',
      endpoint: 'home.example.com:51821',
      address: '10.78.0.5',
      url: 'http://10.78.0.1',
      presharedKey: 'psk',
    });
    await engine.start({...TUNNEL, presharedKey: null});
    expect(JSON.parse(calls[1].slice(6))).not.toHaveProperty('presharedKey');
  });

  it("turns the library's errors into thrown errors", async () => {
    const {native} = fakeNative();
    const engine = goTunnelEngine(native)!;
    native.failNext = 'bad key';
    await expect(engine.start(TUNNEL)).rejects.toThrow('bad key');
    native.generateKeyPair = () => 'not json';
    expect(() => engine.newKeyPair()).toThrow("isn't JSON");
  });

  it('reads the status, and none while stopped', async () => {
    const {native} = fakeNative();
    const t = await goTunnelEngine(native)!.start(TUNNEL);
    expect(t.status()).toEqual({
      lastHandshake: 1700,
      rxBytes: 5,
      txBytes: 6,
      endpoint: '1.2.3.4:51821',
      lastError: null,
    });
    t.stop();
    expect(t.status()).toEqual(NO_STATUS);
    expect(readStatus('{oops')).toEqual(NO_STATUS);
  });

  it("won't let an old tunnel's handle stop or move the one started after it", async () => {
    const {native, calls} = fakeNative();
    const engine = goTunnelEngine(native)!;
    const first = await engine.start(TUNNEL);
    const second = await engine.start(TUNNEL);
    first.stop();
    first.rebind();
    first.stopAfter(60_000);
    await first.setEndpoint('elsewhere:1');
    expect(first.status()).toEqual(NO_STATUS);
    expect(first.isRunning()).toBe(false);
    expect(calls.filter(c => !c.startsWith('start'))).toEqual([]);
    expect(second.status().rxBytes).toBe(5);
    expect(second.isRunning()).toBe(true);
    second.rebind();
    await second.setEndpoint('new:51821');
    second.stopAfter(60_000);
    second.stopAfter(-1);
    second.stop();
    second.stop(); // only once
    expect(second.isRunning()).toBe(false);
    expect(calls.filter(c => !c.startsWith('start'))).toEqual([
      'rebind',
      'setEndpoint new:51821',
      'stopAfter 60000',
      'stopAfter -1',
      'stop',
    ]);
  });
});
