// A stand-in for the app tunnel's engine: each start gives Reelhouse a local address of its own, as the Go proxy does.

import {ActiveTunnel, StoredTunnel, TunnelEngine, TunnelStatus} from '../src/tunnel/tunnel';

export const TUNNEL: StoredTunnel = {
  endpoint: 'home.example.com:51821',
  publicKey: 'server-pub',
  presharedKey: 'psk',
  address: '10.78.0.5',
  url: 'http://10.78.0.1',
  privateKey: 'tv-priv',
};

export interface FakeTunnel extends ActiveTunnel {
  stopped: boolean;
  endpoint: string;
  rebinds: number;
  settings: StoredTunnel;
  /** The stop asked for later (stopAfter), or null. */
  stopAfterMs: number | null;
}

export function fakeEngine(opts: {failStart?: string} = {}) {
  const started: FakeTunnel[] = [];
  const engine: TunnelEngine = {
    newKeyPair: () => ({privateKey: 'tv-priv', publicKey: 'tv-pub'}),
    start: async settings => {
      if (opts.failStart) throw new Error(opts.failStart);
      const n = started.length + 1;
      const t: FakeTunnel = {
        baseUrl: `http://127.0.0.1:4000${n}/secret${n}`,
        stopped: false,
        endpoint: settings.endpoint,
        rebinds: 0,
        settings,
        stopAfterMs: null,
        status: (): TunnelStatus => ({lastHandshake: 100, rxBytes: 2_000_000, txBytes: 1000, endpoint: t.endpoint}),
        rebind: () => {
          t.rebinds++;
        },
        setEndpoint: async ep => {
          t.endpoint = ep;
        },
        stop: () => {
          t.stopped = true;
        },
        stopAfter: ms => {
          t.stopAfterMs = ms < 0 ? null : ms;
        },
        isRunning: () => !t.stopped,
      };
      started.push(t);
      return t;
    },
  };
  return {engine, started};
}
