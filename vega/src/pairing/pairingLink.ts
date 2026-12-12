// A pairing link, as a phone sends one to this TV ("Pair with your phone (away from home)", src/pairing/qrPairing.ts):
// reelhouse://pair?d=<base64url JSON> (server/pairing.js), read as the Android app's PairingLink.kt does.

import {TunnelSettings} from '../api/types';
import {PairingError} from './pairer';

/** The tunnel in a pairing link: Reelhouse's settings plus a private key it made for this device. */
export interface LinkTunnel extends TunnelSettings {
  privateKey?: string | null;
}

/** What a pairing link carries. */
export interface PairingPayload {
  v: number;
  /** The server's name. */
  server: string;
  /** The server's id (GET /api/server); older servers leave it out. */
  id: string | null;
  code: string;
  /** The server's clock (ms); this TV's may not agree, so Reelhouse alone decides whether it ran out. */
  expiresAt: number;
  /** Reelhouse's addresses: home ones, then web ones. */
  urls: string[];
  tunnel: LinkTunnel | null;
}

/** The newest pairing format this app reads; a newer server marks changes it can't with a higher v. */
export const LINK_VERSION = 1;

export function isPairingLink(text: string): boolean {
  return /^reelhouse:\/\/pair\?/i.test(text.trim());
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url (or plain base64), with or without padding, to bytes; null when it isn't. */
export function base64UrlBytes(input: string): number[] | null {
  const s = input.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (s.length % 4 === 1) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return out;
}

/** UTF-8 bytes as text; null when they aren't UTF-8. */
export function utf8Text(bytes: number[]): string | null {
  try {
    return decodeURIComponent(bytes.map(b => '%' + b.toString(16).padStart(2, '0')).join(''));
  } catch {
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Reads a pairing link; a PairingError in words for the person pairing. */
export function parsePairingLink(text: string): PairingPayload {
  const link = text.trim();
  if (!isPairingLink(link)) throw new PairingError("That isn't a Reelhouse pairing link.");
  const query = link.slice(link.indexOf('?') + 1);
  const d = query
    .split('&')
    .map(part => [part.split('=')[0], part.slice(part.indexOf('=') + 1)] as const)
    .find(([key]) => key === 'd')?.[1];
  if (!d) throw new PairingError('That pairing link is incomplete.');
  let parsed: unknown = null;
  try {
    const bytes = base64UrlBytes(decodeURIComponent(d));
    const json = bytes ? utf8Text(bytes) : null;
    parsed = json ? JSON.parse(json) : null;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object') throw new PairingError("That pairing link couldn't be read.");
  const raw = parsed as Record<string, unknown>;
  const v = typeof raw.v === 'number' ? raw.v : 1;
  if (v > LINK_VERSION) throw new PairingError('This pairing link is from a newer Reelhouse. Update the app.');
  const code = str(raw.code)?.trim();
  if (!code) throw new PairingError('That pairing link is incomplete.');
  const t = raw.tunnel as Record<string, unknown> | null | undefined;
  const tunnel: LinkTunnel | null =
    t && typeof t === 'object'
      ? {
          endpoint: str(t.endpoint) ?? '',
          publicKey: str(t.publicKey) ?? '',
          privateKey: str(t.privateKey),
          presharedKey: str(t.presharedKey),
          address: str(t.address) ?? '',
          url: str(t.url) ?? '',
        }
      : null;
  return {
    v,
    server: str(raw.server) || 'Reelhouse',
    id: str(raw.id),
    code,
    expiresAt: typeof raw.expiresAt === 'number' ? raw.expiresAt : 0,
    urls: Array.isArray(raw.urls) ? raw.urls.filter((u): u is string => typeof u === 'string' && u.length > 0) : [],
    tunnel,
  };
}
