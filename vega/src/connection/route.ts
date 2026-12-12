// Which way reaches Reelhouse from here (android/.../connection/RoutePlanner.kt and Reachability.kt): home addresses
// first (fast, nothing in between), then the app tunnel, then web addresses.

import {ServerInfo} from '../api/types';
import {ActiveTunnel, StoredTunnel, TunnelEngine} from '../tunnel/tunnel';
import {isHomeAddress} from './addresses';

export interface Route {
  /**
   * home: straight to Reelhouse on the home network; tunnel: through the app tunnel (its local address inside the
   * app); web: Reelhouse's web address (dynamic DNS and HTTPS).
   */
  kind: 'home' | 'tunnel' | 'web';
  baseUrl: string;
}

/** Whether Reelhouse answers at an address within a time limit. */
export type Prober = (base: string, timeoutMs: number) => Promise<boolean>;

export const HOME_TIMEOUT_MS = 2000;
/** Includes WireGuard's handshake. */
export const TUNNEL_TIMEOUT_MS = 8000;
export const WEB_TIMEOUT_MS = 6000;

/** Tries all addresses at once and gives the first to answer, or null when none does. */
export function firstReachable(urls: string[], timeoutMs: number, prober: Prober): Promise<string | null> {
  if (urls.length === 0) return Promise.resolve(null);
  return new Promise(resolve => {
    let left = urls.length;
    let done = false;
    for (const url of urls) {
      prober(url, timeoutMs)
        .catch(() => false) // a failed check only means no answer
        .then(ok => {
          left--;
          if (done) return;
          if (ok) {
            done = true;
            resolve(url);
          } else if (left === 0) {
            resolve(null);
          }
        });
    }
  });
}

/** The route chosen (null: none works), the tunnel to keep running (only for a tunnel route) and why there's none. */
export interface RouteChoice {
  route: Route | null;
  tunnel: ActiveTunnel | null;
  problem: string | null;
}

export const UNREACHABLE = "Reelhouse can't be reached from this network";

/**
 * Picks the route: the first home address that answers, else the app tunnel, else the first web address, else
 * none. When nothing answers, the home addresses get a second, longer try (a server busy for a moment, or a TV whose
 * network has only just woken).
 *
 * current: the tunnel already running, if any. It's reused when the tunnel is still the way, with a fresh socket and
 * its endpoint looked up again first (Vega tells the app of no network change, so this is when the TV may have moved
 * networks); stopped otherwise. A tunnel this doesn't return is stopped, so the caller only keeps what it gets back.
 */
export async function planRoute(
  profile: {urls: string[]; tunnel?: StoredTunnel | null},
  current: ActiveTunnel | null,
  engine: TunnelEngine | null,
  prober: Prober,
): Promise<RouteChoice> {
  const homeUrls = profile.urls.filter(isHomeAddress);
  const home = await firstReachable(homeUrls, HOME_TIMEOUT_MS, prober);
  if (home) {
    current?.stop();
    return {route: {kind: 'home', baseUrl: home}, tunnel: null, problem: null};
  }
  let problem: string | null = null;
  const settings = profile.tunnel;
  if (settings && engine) {
    let tunnel = current;
    if (tunnel) {
      try {
        tunnel.rebind();
        await tunnel.setEndpoint(settings.endpoint);
      } catch {
        // tried below all the same
      }
    } else {
      try {
        tunnel = await engine.start(settings);
      } catch (e) {
        problem = `The app tunnel couldn't start: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (tunnel) {
      const answered = await prober(tunnel.baseUrl, TUNNEL_TIMEOUT_MS).catch(() => false);
      if (answered) return {route: {kind: 'tunnel', baseUrl: tunnel.baseUrl}, tunnel, problem: null};
      tunnel.stop();
      problem = "Reelhouse didn't answer through the app tunnel";
    }
  } else {
    current?.stop();
  }
  const web = await firstReachable(
    profile.urls.filter(u => !isHomeAddress(u)),
    WEB_TIMEOUT_MS,
    prober,
  );
  if (web) return {route: {kind: 'web', baseUrl: web}, tunnel: null, problem: null};
  const slowHome = await firstReachable(homeUrls, WEB_TIMEOUT_MS, prober);
  if (slowHome) return {route: {kind: 'home', baseUrl: slowHome}, tunnel: null, problem: null};
  return {route: null, tunnel: null, problem: problem ?? UNREACHABLE};
}

/** The route without a tunnel: the first home address, else the first web address, else none. */
export async function chooseRoute(urls: string[], prober: Prober): Promise<Route | null> {
  return (await planRoute({urls}, null, null, prober)).route;
}

/** Whether info (GET /api/server) is from the paired Reelhouse, as far as the paired server's id shows. */
export function isPairedServer(pairedId: string | null | undefined, info: ServerInfo): boolean {
  return !!info.version && (!pairedId || info.id === pairedId);
}

/** The name to store once the paired Reelhouse has answered: its new name if it was renamed, else null. */
export function renamedTo(stored: string, info: ServerInfo): string | null {
  const name = (info.name ?? '').trim();
  return name && name !== stored ? name : null;
}
