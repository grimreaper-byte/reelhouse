// Turns a pairing code (or a password) into a stored profile with this device's sign-in, as the Android app's
// Pairer does (android/.../data/pairing/Pairer.kt): at home a code is sent with this TV's own app tunnel key, so the
// tunnel works once the TV is away from home, and its private key never leaves the TV. A password sign-in has no
// tunnel (Reelhouse gives tunnel keys only with pairing codes). "Sign in with your phone" (startTvCode, checkTvCode)
// shows a code to approve on a phone instead of typing one. A whole pairing link (pairWithLink, sent by a phone to
// "Pair with your phone (away from home)") pairs at home the same way, and away from home through the tunnel, with
// the key Reelhouse put in the link.

import {ApiError, NetworkError} from '../api/http';
import {ReelhouseApi} from '../api/reelhouse';
import {SignInResponse} from '../api/types';
import {normalizeAddress, orderAddresses} from '../connection/addresses';
import {firstReachable, isPairedServer, Prober} from '../connection/route';
import {ServerProfile} from '../store/profileStore';
import {ActiveTunnel, isTunnelSettings, KeyPair, storedTunnel, TunnelEngine, updatedFrom} from '../tunnel/tunnel';
import type {PairingPayload} from './pairingLink';

/** Something to tell the person, in words for them. */
export class PairingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairingError';
  }
}

export const DIRECT_TIMEOUT_MS = 2500;
/** Reelhouse through the tunnel while pairing, WireGuard's first handshake included (the Android app's too). */
export const PAIR_TUNNEL_TIMEOUT_MS = 12_000;

/** A TV's code waiting to be approved on a phone (Pairer.startTvCode); poll and privateKey stay on the TV. */
export interface TvCodeWait {
  base: string;
  code: string;
  poll: string;
  expiresAt: number;
  intervalMs: number;
  serverName: string | null;
  privateKey: string | null;
}

/** The code ran out (or Reelhouse forgot it): ask for a new one. */
export class TvCodeExpired extends Error {
  constructor() {
    super('The code ran out');
    this.name = 'TvCodeExpired';
  }
}

/** A pairing code as it's typed: capitals, letters, digits, dashes and spaces only, 12 at most. */
export function cleanCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z\- ]/g, '')
    .slice(0, 12);
}

/** Whether a code has enough letters and digits to send (codes are XXXX-XXXX). */
export function codeReady(code: string): boolean {
  return code.replace(/[^0-9A-Za-z]/g, '').length >= 8;
}

export class Pairer {
  constructor(
    private readonly api: ReelhouseApi,
    private readonly deviceName: string,
    private readonly now: () => number = Date.now,
    /** Makes this TV's tunnel key; null without the app tunnel. */
    private readonly engine: TunnelEngine | null = null,
  ) {}

  /** Pairs with a code made in Reelhouse (Your account → Apps and devices), at an address typed in. */
  async pairWithCode(address: string, code: string): Promise<ServerProfile> {
    const base = await this.reachable(address);
    const keys = this.newKeys();
    const res = await this.redeem(() => this.api.pair(base, code.trim(), this.deviceName, keys?.publicKey ?? null));
    const profile = await this.profile(res, base);
    return keys && isTunnelSettings(res.tunnel)
      ? {...profile, tunnel: storedTunnel(res.tunnel, keys.privateKey)}
      : profile;
  }

  /**
   * Pairs with a whole pairing link (a phone sent it: src/pairing/qrPairing.ts). Where one of its addresses is the
   * link's own Reelhouse (at home), as with a typed code: this TV's own tunnel key. Anywhere else, through the tunnel
   * with the key Reelhouse made for it, which is kept. Reelhouse decides whether the code ran out (this TV's clock
   * may not agree with its expiresAt).
   */
  async pairWithLink(link: PairingPayload): Promise<ServerProfile> {
    const sameServer: Prober = async (base, timeoutMs) =>
      isPairedServer(link.id, await this.api.serverInfo(base, timeoutMs));
    const direct = await firstReachable(orderAddresses(link.urls), DIRECT_TIMEOUT_MS, sameServer);
    if (direct) {
      const keys = link.tunnel ? this.newKeys() : null;
      const res = await this.redeem(() => this.api.pair(direct, link.code, this.deviceName, keys?.publicKey ?? null));
      const profile = await this.profile(res, direct, link.urls, link.server);
      return keys && isTunnelSettings(res.tunnel)
        ? {...profile, tunnel: storedTunnel(res.tunnel, keys.privateKey)}
        : profile;
    }
    const settings = link.tunnel;
    if (!settings || !isTunnelSettings(settings)) {
      throw new PairingError(
        "Reelhouse can't be reached from here, and its app tunnel is off. Pair at home, or turn the tunnel on in " +
          'Reelhouse (Settings → Remote access) and send the pairing again.',
      );
    }
    if (!settings.privateKey) throw new PairingError('This pairing has no tunnel key. Send a new one from the phone.');
    if (!this.engine) throw new PairingError("This TV can't run the app tunnel, so it can only pair at home.");
    const stored = storedTunnel(settings, settings.privateKey);
    let tunnel: ActiveTunnel;
    try {
      tunnel = await this.engine.start(stored);
    } catch (e) {
      throw new PairingError(`The tunnel couldn't start: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const answers = await this.api
        .serverInfo(tunnel.baseUrl, PAIR_TUNNEL_TIMEOUT_MS)
        .then(info => isPairedServer(link.id, info))
        .catch(() => false);
      if (!answers) {
        throw new PairingError(
          "Reelhouse didn't answer through the tunnel. Check that its app tunnel port is forwarded on the router, or " +
            'pair at home.',
        );
      }
      const res = await this.redeem(() => this.api.pair(tunnel.baseUrl, link.code, this.deviceName, null));
      const profile = await this.profile(res, tunnel.baseUrl, link.urls, link.server);
      return {...profile, tunnel: isTunnelSettings(res.tunnel) ? updatedFrom(stored, res.tunnel) : stored};
    } finally {
      tunnel.stop();
    }
  }

  /**
   * "Sign in with your phone" (server/devicecodes.js): asks Reelhouse at `address` for a code to show, sending this
   * TV's own tunnel key (its private half stays here).
   */
  async startTvCode(address: string): Promise<TvCodeWait> {
    const base = await this.reachable(address);
    const keys = this.newKeys();
    const res = await this.redeem(() => this.api.startTvCode(base, this.deviceName, keys?.publicKey ?? null));
    const interval = Math.min(30, Math.max(1, Number(res.interval) || 2));
    return {
      base,
      code: res.code,
      poll: res.poll,
      // On the TV's clock: it may be far from the server's (expiresAt is the server's).
      expiresAt: this.now() + Math.min(3600, res.expiresIn && res.expiresIn > 0 ? res.expiresIn : 600) * 1000,
      intervalMs: interval * 1000,
      serverName: res.server?.name ?? null,
      privateKey: keys?.privateKey ?? null,
    };
  }

  /**
   * Whether the code has been approved: the stored profile once it has, null while it waits. Throws TvCodeExpired
   * when it ran out (or Reelhouse restarted): ask for a new one.
   */
  async checkTvCode(wait: TvCodeWait): Promise<ServerProfile | null> {
    const res = await this.redeem(() => this.api.pollTvCode(wait.base, wait.poll));
    if (res.status === 'waiting') return null;
    if (res.status !== 'approved') throw new TvCodeExpired();
    if (!res.token || !res.user) throw new PairingError('Reelhouse sent no sign-in');
    const profile = await this.profile({token: res.token, user: res.user, server: res.server}, wait.base);
    const named =
      profile.serverName === 'Reelhouse' && wait.serverName ? {...profile, serverName: wait.serverName} : profile;
    return wait.privateKey && isTunnelSettings(res.tunnel)
      ? {...named, tunnel: storedTunnel(res.tunnel, wait.privateKey)}
      : named;
  }

  private newKeys(): KeyPair | null {
    try {
      return this.engine?.newKeyPair() ?? null;
    } catch {
      return null; // signed in without the tunnel rather than not at all
    }
  }

  /** Signs in with a username and password. */
  async signIn(address: string, username: string, password: string): Promise<ServerProfile> {
    const base = await this.reachable(address);
    const res = await this.redeem(() => this.api.signIn(base, username.trim(), password, this.deviceName));
    return this.profile(res, base);
  }

  /** `address` as a base URL once Reelhouse answers there; a PairingError saying why not. */
  async reachable(address: string): Promise<string> {
    let base: string;
    try {
      base = normalizeAddress(address);
    } catch (e) {
      throw new PairingError(e instanceof Error ? e.message : "That doesn't look like an address");
    }
    let answers = false;
    try {
      answers = !!(await this.api.serverInfo(base, DIRECT_TIMEOUT_MS * 2)).version;
    } catch {
      answers = false;
    }
    if (!answers) {
      throw new PairingError(
        `Reelhouse didn't answer at ${base}. Check the address and that this TV is on the same network.`,
      );
    }
    return base;
  }

  private async redeem<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (e) {
      if (e instanceof ApiError) throw new PairingError(e.message || 'Reelhouse refused the sign-in');
      if (e instanceof NetworkError) throw new PairingError(`Reelhouse couldn't be reached: ${e.message}`);
      throw e;
    }
  }

  /** `urls`: the addresses to keep (a link's, never the tunnel's address inside the app); `base` answers now. */
  private async profile(
    res: SignInResponse,
    base: string,
    urls: string[] = [base],
    fallbackName?: string,
  ): Promise<ServerProfile> {
    const info = await this.api.serverInfo(base, 5000).catch(() => null);
    return {
      serverId: info?.id ?? null,
      serverName: res.server?.name || info?.name || fallbackName || 'Reelhouse',
      urls: orderAddresses(urls),
      token: res.token,
      user: res.user,
      deviceName: this.deviceName,
      pairedAt: this.now(),
    };
  }
}
