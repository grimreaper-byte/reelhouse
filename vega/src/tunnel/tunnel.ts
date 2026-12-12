// The app tunnel: Reelhouse's own WireGuard endpoint (tunnel/README.md), which lets this TV reach Reelhouse away from
// home without HTTPS or another open port. As the Android app keeps it (android/.../data/tunnel/Tunnels.kt and
// data/store/ServerStore.kt): what's stored, and what starts and runs one (src/tunnel/goTunnel.ts, a fake in tests).

import {TunnelSettings} from '../api/types';

export type {TunnelSettings};

/** What this TV keeps: Reelhouse's tunnel settings plus its own private key (made here, never sent anywhere). */
export interface StoredTunnel extends TunnelSettings {
  privateKey: string;
}

export interface TunnelStatus {
  /** Unix seconds of WireGuard's last handshake; 0: none yet. */
  lastHandshake: number;
  rxBytes: number;
  txBytes: number;
  endpoint?: string | null;
  lastError?: string | null;
}

export const NO_STATUS: TunnelStatus = {lastHandshake: 0, rxBytes: 0, txBytes: 0};

/** A running tunnel: Reelhouse at a local address inside this app. */
export interface ActiveTunnel {
  /** Use this as Reelhouse's address (http://127.0.0.1:<port>/<secret>): API calls, pictures and the player. */
  readonly baseUrl: string;
  status(): TunnelStatus;
  /** A fresh UDP socket (after a network change). */
  rebind(): void;
  /** Points the tunnel at an endpoint (host:port), looking a name up again. */
  setEndpoint(endpoint: string): Promise<void>;
  stop(): void;
  /** Stops it after ms milliseconds (timed outside JavaScript, which Vega pauses in the background); -1: calls it off. */
  stopAfter(ms: number): void;
  /** False once it has stopped (stopAfter's time ran out, or another tunnel took its place). */
  isRunning(): boolean;
}

export interface KeyPair {
  privateKey: string;
  publicKey: string;
}

/** Starts tunnels and makes keys. */
export interface TunnelEngine {
  start(settings: StoredTunnel): Promise<ActiveTunnel>;
  newKeyPair(): KeyPair;
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Whether Reelhouse's answer holds usable tunnel settings. */
export function isTunnelSettings(t: unknown): t is TunnelSettings {
  const o = t as Partial<TunnelSettings> | null;
  return (
    !!o &&
    nonEmpty(o.endpoint) &&
    nonEmpty(o.publicKey) &&
    nonEmpty(o.address) &&
    nonEmpty(o.url) &&
    (o.presharedKey == null || typeof o.presharedKey === 'string')
  );
}

export function isStoredTunnel(t: unknown): t is StoredTunnel {
  return isTunnelSettings(t) && nonEmpty((t as Partial<StoredTunnel>).privateKey);
}

/** The settings to keep after pairing: Reelhouse's plus this TV's private key. */
export function storedTunnel(settings: TunnelSettings, privateKey: string): StoredTunnel {
  const {endpoint, publicKey, presharedKey, address, url} = settings;
  return {endpoint, publicKey, presharedKey: presharedKey ?? null, address, url, privateKey};
}

/** The same tunnel with what Reelhouse now says (GET /api/me/tunnel; it never sends this TV's private key). */
export function updatedFrom(current: StoredTunnel, fresh: TunnelSettings): StoredTunnel {
  return {
    endpoint: fresh.endpoint || current.endpoint,
    publicKey: fresh.publicKey || current.publicKey,
    presharedKey: fresh.presharedKey ?? current.presharedKey ?? null,
    address: fresh.address || current.address,
    url: fresh.url || current.url,
    privateKey: current.privateKey,
  };
}

export function sameTunnel(a: StoredTunnel, b: StoredTunnel): boolean {
  return (
    a.endpoint === b.endpoint &&
    a.publicKey === b.publicKey &&
    (a.presharedKey ?? null) === (b.presharedKey ?? null) &&
    a.address === b.address &&
    a.url === b.url &&
    a.privateKey === b.privateKey
  );
}
