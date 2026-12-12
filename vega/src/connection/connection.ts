// Keeps the route to the paired Reelhouse (android/.../connection/ConnectionManager.kt): looks for it at start and
// when asked, and while offline looks again now and then; runs the app tunnel while that's the route, and stops it
// a minute after the app leaves the screen.

import {ReelhouseApi} from '../api/reelhouse';
import {ProfileStore, ServerProfile} from '../store/profileStore';
import {ActiveTunnel, sameTunnel, TunnelEngine, TunnelStatus, updatedFrom} from '../tunnel/tunnel';
import {isPairedServer, planRoute, Prober, renamedTo, Route, RouteChoice, UNREACHABLE} from './route';

export type Phase = 'signedOut' | 'connecting' | 'connected' | 'offline';

export interface ConnectionState {
  phase: Phase;
  route: Route | null;
  problem: string | null;
}

export const OFFLINE_RETRY_FIRST_MS = 30_000;
export const OFFLINE_RETRY_MAX_MS = 300_000;
/** How long the tunnel keeps running after the app leaves the screen. */
export const PAUSE_AFTER_MS = 60_000;

/** The timers this uses, so tests can run them by hand. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class ConnectionManager {
  private state: ConnectionState;
  private listeners = new Set<(s: ConnectionState) => void>();
  private retryHandle: unknown = null;
  private retryMs = OFFLINE_RETRY_FIRST_MS;
  private checking: Promise<void> | null = null;
  private tunnel: ActiveTunnel | null = null;

  constructor(
    private readonly store: ProfileStore,
    private readonly api: ReelhouseApi,
    private readonly timers: Timers = realTimers,
    /** The app tunnel's engine; null without one (then only home and web addresses). */
    private readonly engine: TunnelEngine | null = null,
  ) {
    this.state = {phase: store.profile ? 'connecting' : 'signedOut', route: null, problem: null};
    store.subscribe(p => {
      if (!p) {
        this.stopRetry();
        this.stopTunnel();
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

  /**
   * A call on the current route got no answer: looks for the route again (as the Android app does after a failed
   * request), staying "connected" meanwhile. Another address takes over, or it's offline and looks again later.
   * While offline or already looking, nothing more.
   */
  recheck(): void {
    if (this.state.phase === 'connected') this.reconnect().catch(() => {});
  }

  /**
   * The app came on screen (true) or left it (false). A minute after it leaves, the tunnel stops (no need for
   * WireGuard's keepalives while nobody looks), timed by the tunnel itself: Vega pauses the app's JavaScript in the
   * background. Back on screen within the minute, the tunnel carries on; later, the route is looked for again.
   */
  setForeground(active: boolean): void {
    const tunnel = this.tunnel;
    if (!active) {
      tunnel?.stopAfter(PAUSE_AFTER_MS);
      return;
    }
    if (tunnel) {
      tunnel.stopAfter(-1);
      if (!tunnel.isRunning()) {
        this.tunnel = null;
        if (this.state.route?.kind === 'tunnel') this.set({phase: 'connecting', route: null, problem: null});
      }
    }
    if (this.state.phase !== 'connected' && this.state.phase !== 'signedOut') this.reconnect().catch(() => {});
  }

  /** The running tunnel's state (Settings), or null when none runs. */
  tunnelStatus(): TunnelStatus | null {
    return this.tunnel?.status() ?? null;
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
      let choice: RouteChoice;
      try {
        choice = await planRoute(profile, this.tunnel, this.engine, this.proberFor(profile));
      } catch {
        this.stopTunnel(); // one failed check never ends the retries
        choice = {route: null, tunnel: null, problem: UNREACHABLE};
      }
      this.tunnel = choice.tunnel;
      // Signed out, or paired again, meanwhile: start over with the new profile (or stop without one).
      if (this.store.profile?.token !== profile.token) {
        this.stopTunnel();
        continue;
      }
      const route: Route | null = choice.route;
      if (route) {
        this.set({phase: 'connected', route, problem: null});
        this.stopRetry();
        this.retryMs = OFFLINE_RETRY_FIRST_MS;
        await this.refreshTunnelSettings();
      } else {
        this.set({phase: 'offline', route: null, problem: choice.problem ?? UNREACHABLE});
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

  /**
   * The home IP or the endpoint's port may have changed since pairing: takes Reelhouse's current tunnel settings,
   * and points a running tunnel at a new endpoint. Best effort: the next connect asks again.
   */
  private async refreshTunnelSettings(): Promise<void> {
    const profile = this.store.profile;
    const stored = profile?.tunnel;
    if (!profile || !stored) return;
    const fresh = await this.api.tunnel().catch(() => null);
    if (!fresh) return;
    const updated = updatedFrom(stored, fresh);
    if (sameTunnel(updated, stored)) return;
    // Only onto the same sign-in: not a profile paired again meanwhile.
    await this.store.update(p => (p.token === profile.token ? {...p, tunnel: updated} : p));
    if (updated.endpoint !== stored.endpoint) await this.tunnel?.setEndpoint(updated.endpoint).catch(() => {});
  }

  private stopTunnel() {
    this.tunnel?.stop();
    this.tunnel = null;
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
