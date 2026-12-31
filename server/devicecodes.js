// Signing in a TV by approving it on a phone (or in a browser). The TV (the Vega app, the Android app on a TV, the
// Kodi add-on) asks for a short code and shows it, then asks every couple of seconds whether it has been approved.
// Someone signed in to Reelhouse approves it (Sign in a TV, in the Android app or the web app's Settings), and the
// TV's next look collects its own sign-in, with the app tunnel's settings when it sent a key of its own. Nothing
// has to listen on the TV, and the TV never sees a password.
//
// The TV has to reach Reelhouse to ask for a code: at home (it finds the server with server/remote/discovery.js) or
// at a web address. Away from home with neither, the Android app's "Pair with your phone" is the way (the phone
// hands the TV a pairing over the Wi-Fi they share).
//
// Codes are kept in memory only: a restart forgets them (the TV then asks for a new one). An approved TV's sign-in
// is made when the TV collects it, so nothing is left behind if it never does.
import crypto from 'node:crypto';
import { get, run } from './db.js';
import { getSetting } from './settings.js';
import { cleanDeviceName, createSession, loadUser, clientIp, isPrivateIp, ipInCidr, viaUntrustedProxy } from './auth.js';
import { createPeer, syncPeers } from './remote/apptunnel.js';
import { tunnelClientAddress } from './remote/tunnel-identity.js';
import { currentTunnelSettings, isWireGuardKey } from './pairing.js';
import { logger } from './lib/log.js';

const log = logger('auth');

export const CODE_MINUTES = 10;
/** How often the TV should ask, in seconds. */
export const POLL_SECONDS = 2;
// No 0/O, 1/I/L or U: easy to read off a TV and type.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 6;
// Anyone who can reach Reelhouse may ask for a code, so how many wait at once is capped: a few per address (asking
// again drops the oldest), and a ceiling over all.
export const MAX_PER_ADDRESS = 3;
export const MAX_WAITING = 100;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const normalizeTvCode = (code) => String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const display = (code) => `${code.slice(0, 3)}-${code.slice(3)}`;

/** id → { id, code, pollHash, device, publicKey, ip, home, createdAt, expiresAt, approvedBy, approvedAt } */
const codes = new Map();

function dropExpired(now = Date.now()) {
  for (const [id, c] of codes) if (c.expiresAt < now) codes.delete(id);
}

/**
 * Whether a request comes from the home network: a private address, not through WireGuard, the app tunnel or a
 * reverse proxy Reelhouse doesn't trust (where the device is isn't known then).
 */
function fromHome(req, ip = clientIp(req)) {
  if (tunnelClientAddress(req) || viaUntrustedProxy(req)) return false;
  const wg = getSetting('wireguard');
  if (wg.enabled && ipInCidr(ip, wg.subnet)) return false;
  return isPrivateIp(ip);
}

/**
 * Whether a phone at [ip] is on the same network as a waiting TV: both at home, or the same known address (through
 * a proxy Reelhouse doesn't trust, every device has the proxy's address, so it says nothing).
 */
function sameNetwork(entry, req, ip) {
  if (fromHome(req, ip) && entry.home) return true;
  return entry.known && !viaUntrustedProxy(req) && entry.ip === ip;
}

function newCode() {
  for (;;) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    if (![...codes.values()].some((c) => c.code === code)) return code;
  }
}

export class TvCodeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * A TV asks for a code. `publicKey`: the TV's own app tunnel key, for a TV that can use the tunnel (its private key
 * never leaves the TV). Returns { code, poll, expiresAt, expiresIn, interval }: the TV shows `code` and keeps `poll`
 * secret. `expiresIn` (seconds) is what a TV should go by: its clock may not agree with this server's.
 */
export function startTvCode(req, { device, publicKey = null } = {}) {
  const name = cleanDeviceName(device).slice(0, 80);
  if (!name) throw new TvCodeError('A device name is required');
  if (publicKey !== null && !isWireGuardKey(publicKey)) throw new TvCodeError('publicKey must be a WireGuard public key');
  const now = Date.now();
  dropExpired(now);
  const ip = clientIp(req);
  const mine = [...codes.values()].filter((c) => c.ip === ip && !c.approvedBy).sort((a, b) => a.createdAt - b.createdAt);
  for (const c of mine.slice(0, Math.max(0, mine.length - MAX_PER_ADDRESS + 1))) codes.delete(c.id);
  if (codes.size >= MAX_WAITING) throw new TvCodeError('Too many TVs are waiting to sign in. Try again in a few minutes.', 429);
  const poll = crypto.randomBytes(32).toString('base64url');
  const entry = {
    id: crypto.randomBytes(8).toString('hex'),
    code: newCode(),
    pollHash: sha256(poll),
    device: name,
    publicKey,
    ip, // also what the most codes per address counts by
    known: !viaUntrustedProxy(req),
    home: fromHome(req, ip),
    createdAt: now,
    expiresAt: now + CODE_MINUTES * 60 * 1000,
    approvedBy: null,
    approvedAt: null,
  };
  codes.set(entry.id, entry);
  return { code: display(entry.code), poll, expiresAt: entry.expiresAt, expiresIn: CODE_MINUTES * 60, interval: POLL_SECONDS };
}

/**
 * The TV asks whether its code has been approved: { status: 'waiting' }, { status: 'expired' } (unknown, expired or
 * already collected: ask for a new code), or, once, { status: 'approved', token, user, tunnel }.
 */
export async function pollTvCode(req, poll) {
  dropExpired();
  const hash = sha256(String(poll || ''));
  const entry = [...codes.values()].find((c) => c.pollHash === hash);
  if (!entry) return { status: 'expired' };
  if (!entry.approvedBy) return { status: 'waiting' };
  codes.delete(entry.id); // collected once
  const user = loadUser(entry.approvedBy);
  if (!user) return { status: 'expired' };
  let peerId = null;
  const cfg = getSetting('appTunnel');
  if (cfg.enabled && entry.publicKey && !get('SELECT 1 FROM tunnel_peers WHERE public_key = ?', entry.publicKey)) {
    // The key made here is never used: the TV made its own, so the server only ever has the public half.
    const peer = createPeer(user.id, entry.device);
    run('UPDATE tunnel_peers SET public_key = ? WHERE id = ?', entry.publicKey, peer.id);
    syncPeers();
    peerId = peer.id;
  }
  const token = createSession(user.id, req, { device: entry.device, tunnelPeer: peerId });
  log.info(`"${entry.device}" signed in as "${user.username}" (approved on another device)`);
  return { status: 'approved', token, user, tunnel: peerId ? await currentTunnelSettings(peerId) : null };
}

const listed = (c) => ({ id: c.id, code: display(c.code), device: c.device, home: c.home, createdAt: c.createdAt, expiresAt: c.expiresAt });

/**
 * The TVs waiting for a code that this person may approve without typing it: the ones on the same network (both at
 * home, or the same address). A TV elsewhere needs its code typed.
 */
export function waitingTvCodes(req) {
  dropExpired();
  const ip = clientIp(req);
  return [...codes.values()]
    .filter((c) => !c.approvedBy && sameNetwork(c, req, ip))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(listed);
}

/**
 * Approves a waiting TV as this user: by `id` (one waitingTvCodes listed) or by the `code` the TV shows. Returns
 * the TV as listed; throws a TvCodeError when there's no such TV waiting.
 */
export function approveTvCode(user, req, { id = null, code = null } = {}) {
  dropExpired();
  let entry = null;
  if (id) {
    entry = codes.get(String(id));
    if (entry && !sameNetwork(entry, req, clientIp(req))) entry = null;
  } else {
    const wanted = normalizeTvCode(code);
    entry = [...codes.values()].find((c) => c.code === wanted) || null;
  }
  if (!entry || entry.approvedBy) {
    throw new TvCodeError(id ? 'That TV isn’t waiting to sign in any more.' : 'No TV is showing that code. Check it, or start again on the TV.', 404);
  }
  entry.approvedBy = user.id;
  entry.approvedAt = Date.now();
  log.info(`User "${user.username}" approved "${entry.device}" to sign in`);
  return listed(entry);
}

/** Tests: forget every code. */
export function clearTvCodesForTests() {
  codes.clear();
}
