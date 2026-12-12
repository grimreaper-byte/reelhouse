// The app tunnel's engine: the Go library (tunnel/vega, the Android app's tunnel/mobile built for Vega) through its
// Turbo Module (src/turbo-modules/RhTunnel.ts). The Go side runs one tunnel at a time, so a tunnel started later makes
// an earlier handle inert: stopping that old handle can't stop the new tunnel.

import type {RhTunnel} from '../turbo-modules/RhTunnel';
import {ActiveTunnel, KeyPair, NO_STATUS, StoredTunnel, TunnelEngine, TunnelStatus} from './tunnel';

export type NativeTunnel = Pick<
  RhTunnel,
  'generateKeyPair' | 'start' | 'setEndpoint' | 'rebind' | 'status' | 'stop' | 'stopAfter'
>;

/** A Go answer: its JSON, or an Error with its "error". */
function answer(json: string): Record<string, unknown> {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error(`The tunnel gave an answer that isn't JSON: ${json.slice(0, 80)}`);
  }
  if (!o || typeof o !== 'object') throw new Error('The tunnel gave no answer');
  const r = o as Record<string, unknown>;
  if (r.error) throw new Error(String(r.error));
  return r;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function readStatus(json: string): TunnelStatus {
  try {
    const o = answer(json);
    if (o.running === false) return NO_STATUS;
    return {
      lastHandshake: num(o.lastHandshake),
      rxBytes: num(o.rxBytes),
      txBytes: num(o.txBytes),
      endpoint: typeof o.endpoint === 'string' ? o.endpoint : null,
      lastError: typeof o.lastError === 'string' ? o.lastError : null,
    };
  } catch {
    return NO_STATUS;
  }
}

function isRunning(json: string): boolean {
  try {
    return answer(json).running === true;
  } catch {
    return false;
  }
}

/** The engine over the native module; null without it (tests, or a build without the tunnel). */
export function goTunnelEngine(native: NativeTunnel | null): TunnelEngine | null {
  if (!native) return null;
  let generation = 0;
  return {
    newKeyPair(): KeyPair {
      const o = answer(native.generateKeyPair());
      if (typeof o.privateKey !== 'string' || typeof o.publicKey !== 'string')
        throw new Error('The tunnel made no key pair');
      return {privateKey: o.privateKey, publicKey: o.publicKey};
    },
    async start(settings: StoredTunnel): Promise<ActiveTunnel> {
      const mine = ++generation;
      const config: Record<string, string> = {
        privateKey: settings.privateKey,
        publicKey: settings.publicKey,
        endpoint: settings.endpoint,
        address: settings.address,
        url: settings.url,
      };
      if (settings.presharedKey) config.presharedKey = settings.presharedKey;
      const o = answer(await native.start(JSON.stringify(config)));
      const baseUrl = typeof o.proxyUrl === 'string' ? o.proxyUrl : '';
      if (!baseUrl) throw new Error('The tunnel started without a local address');
      const current = () => generation === mine;
      return {
        baseUrl,
        status: () => (current() ? readStatus(native.status()) : NO_STATUS),
        rebind: () => {
          if (current()) answer(native.rebind());
        },
        setEndpoint: async endpoint => {
          if (current()) answer(await native.setEndpoint(endpoint));
        },
        stop: () => {
          if (!current()) return;
          generation++;
          native.stop();
        },
        stopAfter: ms => {
          if (current()) native.stopAfter(ms);
        },
        isRunning: () => current() && isRunning(native.status()),
      };
    },
  };
}
