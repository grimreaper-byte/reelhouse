// Keeps the route to the paired Reelhouse (android/.../connection/ConnectionManager.kt, without the tunnel): looks
// for it at start and when asked, and while offline looks again now and then.

import {ReelhouseApi} from '../api/reelhouse';
import {ProfileStore, ServerProfile} from '../store/profileStore';
import {chooseRoute, isPairedServer, Prober, renamedTo, Route} from './route';

export type Phase = 'signedOut' | 'connecting' | 'connected' | 'offline';

export interface ConnectionState {
  phase: Phase;
  route: Route | null;
  problem: string | null;
}

export const OFFLINE_RETRY_FIRST_MS = 30_000;
export const OFFLINE_RETRY_MAX_MS = 300_000;

/** The timers this uses, so tests can run them by hand. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class ConnectionManager {
  private state: ConnectionState;
  private listeners = new Set<(s: ConnectionState) => void>();
  private retryHandle: unknown = null;
  private retryMs = OFFLINE_RETRY_FIRST_MS;
  private checking: Promise<void> | null = null;

  constructor(
    private readonly store: ProfileStore,
    private readonly api: ReelhouseApi,
    private readonly timers: Timers = realTimers,
  ) {
    this.state = {phase: store.profile ? 'connecting' : 'signedOut', route: null, problem: null};
    store.subscribe(p => {
      if (!p) {
        this.stopRetry();
        this.set({phase: 'signedOut', route: null, problem: null});
      } else if (this.state.phase === 'signedOut') {
        this.reconnect(); // just paired, or the stored profile was read at start
      }
    });
  }

  get current(): ConnectionState {
    return this.state;
  }

  /** The current route's address, for API calls. */
  get baseUrl(): string | null {
    return this.state.route?.baseUrl ?? null;
  }

  subscribe(listener: (s: ConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Looks for the route again (at start, after pairing, on "Try again"). Calls during a check share it. */
  reconnect(): Promise<void> {
    if (!this.checking) {
      this.checking = this.evaluate().finally(() => {
        this.checking = null;
      });
    }
    return this.checking;
  }

  /** Signs this device out of Reelhouse (best effort) and forgets the server. */
  async signOut(): Promise<void> {
    const profile = this.store.profile;
    if (!profile) return;
    const base = this.baseUrl;
    if (base) await this.api.logout(base, profile.token).catch(() => undefined);
    await this.store.clear();
  }

  private async evaluate(): Promise<void> {
    for (;;) {
      const profile = this.store.profile;
      if (!profile) return;
      if (this.state.phase !== 'connected') this.set({phase: 'connecting', route: null, problem: null});
      let route: Route | null = null;
      try {
        route = await chooseRoute(profile.urls, this.proberFor(profile));
      } catch {
        route = null; // one failed check never ends the retries
      }
      // Signed out, or paired again, meanwhile: start over with the new profile (or stop without one).
      if (this.store.profile?.token !== profile.token) continue;
      if (route) {
        this.set({phase: 'connected', route, problem: null});
        this.stopRetry();
        this.retryMs = OFFLINE_RETRY_FIRST_MS;
      } else {
        this.set({phase: 'offline', route: null, problem: "Reelhouse can't be reached from this network"});
        this.scheduleRetry();
      }
      return;
    }
  }

  /** While offline, looks again after 30 s, doubling up to 5 minutes. */
  private scheduleRetry() {
    this.stopRetry();
    const wait = this.retryMs;
    this.retryMs = Math.min(wait * 2, OFFLINE_RETRY_MAX_MS);
    this.retryHandle = this.timers.setTimeout(() => {
      this.retryHandle = null;
      if (this.state.phase === 'offline') this.reconnect();
    }, wait);
  }

  private stopRetry() {
    if (this.retryHandle !== null) this.timers.clearTimeout(this.retryHandle);
    this.retryHandle = null;
  }

  /** Reelhouse answers at the address, and (if both know it) it's the one paired; notes a new name. */
  private proberFor(profile: ServerProfile): Prober {
    return async (base, timeoutMs) => {
      const info = await this.api.serverInfo(base, timeoutMs);
      const paired = isPairedServer(profile.serverId, info);
      if (paired) {
        const name = renamedTo(profile.serverName, info);
        if (name) await this.store.update(p => ({...p, serverName: name}));
      }
      return paired;
    };
  }

  private set(s: ConnectionState) {
    this.state = s;
    this.listeners.forEach(l => l(s));
  }
}
