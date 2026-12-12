// The paired Reelhouse and this device's sign-in, kept in the app's own storage (AsyncStorage on Vega: the app's
// private data, cleared when the app is removed). Android encrypts it with a Keystore key; Vega has no such store
// for apps yet.

import {User} from '../api/types';
import {isStoredTunnel, StoredTunnel} from '../tunnel/tunnel';

export interface ServerProfile {
  /** From GET /api/server; null for servers that don't send one. */
  serverId: string | null;
  serverName: string;
  /** Direct addresses: home addresses first, then web addresses. */
  urls: string[];
  token: string;
  user: User;
  deviceName: string;
  /** The app tunnel (paired with a code while Reelhouse's app tunnel was on), with this TV's own key; else none. */
  tunnel?: StoredTunnel | null;
  pairedAt: number;
}

/** The part of AsyncStorage this needs (so tests can pass a map). */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const KEY = 'reelhouse.profile.v1';

/** Whether something read back is a usable profile (a damaged or older entry is dropped, not trusted). */
export function isProfile(p: unknown): p is ServerProfile {
  const o = p as Partial<ServerProfile> | null;
  return (
    !!o &&
    typeof o.token === 'string' &&
    o.token.length > 0 &&
    typeof o.serverName === 'string' &&
    Array.isArray(o.urls) &&
    o.urls.length > 0 &&
    o.urls.every(u => typeof u === 'string') &&
    !!o.user &&
    typeof o.user.username === 'string'
  );
}

/** A damaged tunnel entry goes on its own: the sign-in still works at home and at the web address. */
function withUsableTunnel(p: ServerProfile): ServerProfile {
  const {tunnel, ...rest} = p;
  return isStoredTunnel(tunnel) ? {...rest, tunnel} : rest;
}

export class ProfileStore {
  private current: ServerProfile | null = null;
  private listeners = new Set<(p: ServerProfile | null) => void>();

  constructor(private readonly kv: KeyValueStore) {}

  get profile(): ServerProfile | null {
    return this.current;
  }

  /** Reads the stored profile (once, at start). */
  async load(): Promise<ServerProfile | null> {
    let parsed: unknown = null;
    try {
      const text = await this.kv.getItem(KEY);
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    this.current = isProfile(parsed) ? withUsableTunnel(parsed) : null;
    this.emit();
    return this.current;
  }

  async save(profile: ServerProfile): Promise<void> {
    await this.kv.setItem(KEY, JSON.stringify(profile));
    this.current = profile;
    this.emit();
  }

  /** Changes the stored profile, if there is one (e.g. the server was renamed). */
  async update(change: (p: ServerProfile) => ServerProfile): Promise<void> {
    if (this.current) await this.save(change(this.current));
  }

  async clear(): Promise<void> {
    this.current = null;
    this.emit();
    await this.kv.removeItem(KEY);
  }

  subscribe(listener: (p: ServerProfile | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.listeners.forEach(l => l(this.current));
  }
}
