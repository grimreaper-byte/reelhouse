// Turns a pairing code (or a password) into a stored profile with this device's sign-in, as the Android app's
// Pairer does at home (android/.../data/pairing/Pairer.kt): a code is sent with this TV's own app tunnel key, so the
// tunnel works once the TV is away from home, and its private key never leaves the TV. A password sign-in has no
// tunnel (Reelhouse gives tunnel keys only with pairing codes).

import {ApiError, NetworkError} from '../api/http';
import {ReelhouseApi} from '../api/reelhouse';
import {SignInResponse} from '../api/types';
import {normalizeAddress, orderAddresses} from '../connection/addresses';
import {ServerProfile} from '../store/profileStore';
import {isTunnelSettings, KeyPair, storedTunnel, TunnelEngine} from '../tunnel/tunnel';

/** Something to tell the person, in words for them. */
export class PairingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairingError';
  }
}

export const DIRECT_TIMEOUT_MS = 2500;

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
    let keys: KeyPair | null = null;
    try {
      keys = this.engine?.newKeyPair() ?? null;
    } catch {
      keys = null; // paired without the tunnel rather than not at all
    }
    const res = await this.redeem(() => this.api.pair(base, code.trim(), this.deviceName, keys?.publicKey ?? null));
    const profile = await this.profile(res, base);
    return keys && isTunnelSettings(res.tunnel)
      ? {...profile, tunnel: storedTunnel(res.tunnel, keys.privateKey)}
      : profile;
  }

  /** Signs in with a username and password. */
  async signIn(address: string, username: string, password: string): Promise<ServerProfile> {
    const base = await this.reachable(address);
    const res = await this.redeem(() => this.api.signIn(base, username.trim(), password, this.deviceName));
    return this.profile(res, base);
  }

  private async reachable(address: string): Promise<string> {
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

  private async redeem(call: () => Promise<SignInResponse>): Promise<SignInResponse> {
    try {
      return await call();
    } catch (e) {
      if (e instanceof ApiError) throw new PairingError(e.message || 'Reelhouse refused the sign-in');
      if (e instanceof NetworkError) throw new PairingError(`Reelhouse couldn't be reached: ${e.message}`);
      throw e;
    }
  }

  private async profile(res: SignInResponse, base: string): Promise<ServerProfile> {
    const info = await this.api.serverInfo(base, 5000).catch(() => null);
    return {
      serverId: info?.id ?? null,
      serverName: res.server?.name || info?.name || 'Reelhouse',
      urls: orderAddresses([base]),
      token: res.token,
      user: res.user,
      deviceName: this.deviceName,
      pairedAt: this.now(),
    };
  }
}
