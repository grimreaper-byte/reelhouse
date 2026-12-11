// Which address reaches Reelhouse from here (android/.../connection/RoutePlanner.kt and Reachability.kt, without
// the tunnel: Vega can't run it). Home addresses first (fast, nothing in between), then web addresses.

import {ServerInfo} from '../api/types';
import {isHomeAddress} from './addresses';

export interface Route {
  /** home: straight to Reelhouse on the home network; web: its web address (dynamic DNS and HTTPS). */
  kind: 'home' | 'web';
  baseUrl: string;
}

/** Whether Reelhouse answers at an address within a time limit. */
export type Prober = (base: string, timeoutMs: number) => Promise<boolean>;

export const HOME_TIMEOUT_MS = 2000;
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

/**
 * The route to use: the first home address that answers, else the first web address, else none. When nothing
 * answers, the home addresses get a second, longer try: with no tunnel to fall back on, a server busy for a moment
 * (a library scan) or a TV whose network has only just woken would otherwise mean "can't be reached" until the next
 * look, 30 s later.
 */
export async function chooseRoute(urls: string[], prober: Prober): Promise<Route | null> {
  const homeUrls = urls.filter(isHomeAddress);
  const home = await firstReachable(homeUrls, HOME_TIMEOUT_MS, prober);
  if (home) return {kind: 'home', baseUrl: home};
  const web = await firstReachable(
    urls.filter(u => !isHomeAddress(u)),
    WEB_TIMEOUT_MS,
    prober,
  );
  if (web) return {kind: 'web', baseUrl: web};
  const slowHome = await firstReachable(homeUrls, WEB_TIMEOUT_MS, prober);
  return slowHome ? {kind: 'home', baseUrl: slowHome} : null;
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
