import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { get, run, all, parseJson, tx } from './db.js';
import { getSetting } from './settings.js';
import { tunnelClientAddress } from './remote/tunnel-identity.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_COOKIE = 'rh_session';
const SESSION_DAYS = 30;
// Apps (the Kodi add-on) stay signed in for a year after their last use; they can't show a sign-in page.
const DEVICE_DAYS = 365;
const DAY = 24 * 60 * 60 * 1000;

// ---------- passwords ----------

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltB64, keyB64] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(key, expected);
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 256) return 'Password is too long.';
  return null;
}

/**
 * Sets an account's password (the server's reset-password command, server/cli/reset-password.js). [signOut]: also ends
 * every session it has, so each device signs in again (their app tunnel keys go at the tunnel's next clean-up). Throws
 * on a password that isn't allowed. Resolves how many sessions ended.
 */
export async function setPassword(userId, password, { signOut = false } = {}) {
  const err = validatePassword(password);
  if (err) throw new Error(err);
  const hash = await hashPassword(password);
  let ended = 0;
  tx(() => {
    run('UPDATE users SET password_hash = ? WHERE id = ?', hash, userId);
    if (signOut) ended = run('DELETE FROM sessions WHERE user_id = ?', userId).changes;
  });
  return ended;
}

export function validateUsername(username) {
  if (typeof username !== 'string' || !/^[\w.\- ]{1,40}$/.test(username.trim())) {
    return 'Usernames may contain letters, numbers, spaces, dots, dashes and underscores (max 40).';
  }
  return null;
}

// ---------- sessions ----------

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** The longest an app's sign-in name may be. */
export const DEVICE_NAME_MAX = 80;

/** The names of a person's app sign-ins, lower-cased, leaving out the sign-in [exceptId] (as listDevices names it). */
function deviceNamesInUse(userId, exceptId = null) {
  return new Set(all('SELECT token_hash, device FROM sessions WHERE user_id = ? AND device IS NOT NULL', userId)
    .filter((s) => s.token_hash.slice(0, 16) !== exceptId)
    .map((s) => s.device.toLowerCase()));
}

/**
 * [name], or "name (2)", "name (3)" and so on when another of this person's apps already has it: two TVs of the same
 * model sign in with the same name (an app knows only its model), and the lists and the phone remote need to tell
 * them apart until someone renames them.
 */
export function uniqueDeviceName(userId, name, exceptId = null) {
  const base = String(name).trim().slice(0, DEVICE_NAME_MAX);
  const used = deviceNamesInUse(userId, exceptId);
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = `${base.slice(0, DEVICE_NAME_MAX - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Starts a session; `device` names an app's sign-in (e.g. "Kodi on Living Room TV"), which lasts longer (numbered if
 * the person already has an app of that name, see uniqueDeviceName), and `tunnelPeer` ties an app tunnel key to it
 * (the key goes when the sign-in does, and carries the same name).
 */
export function createSession(userId, req, { device = null, tunnelPeer = null } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  if (device) device = uniqueDeviceName(userId, device);
  if (device && tunnelPeer) run('UPDATE tunnel_peers SET name = ? WHERE id = ?', device, tunnelPeer);
  run(
    'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent, device, tunnel_peer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    sha256(token),
    userId,
    now,
    now,
    now + (device ? DEVICE_DAYS : SESSION_DAYS) * DAY,
    clientIp(req),
    String(req.headers['user-agent'] || '').slice(0, 300),
    device,
    tunnelPeer,
  );
  return token;
}

/** A user's app sign-ins, newest use first; `id` is a short, non-secret handle for signing one out. */
export function listDevices(userId) {
  return all('SELECT token_hash, device, created_at, last_seen_at, ip, tunnel_peer FROM sessions WHERE user_id = ? AND device IS NOT NULL ORDER BY last_seen_at DESC', userId)
    .map((s) => ({ id: s.token_hash.slice(0, 16), name: s.device, createdAt: s.created_at, lastSeenAt: s.last_seen_at, ip: s.ip, tunnelPeer: s.tunnel_peer }));
}

/** Why a sign-in can't be renamed, with the HTTP status to answer. */
export class RenameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * A device's name as an app gives it, on one line: a line break in it could fake a line in the log, and control
 * characters would show as boxes on a TV.
 */
export const cleanDeviceName = (name) => String(name ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Renames one of a person's app sign-ins (and its app tunnel key, which carries the same name). The name is theirs
 * to choose, but no two of their apps may share one. Returns the name as kept; throws RenameError.
 */
export function renameDevice(userId, id, name) {
  const clean = cleanDeviceName(name);
  if (!clean) throw new RenameError(400, 'A name is required');
  if (clean.length > DEVICE_NAME_MAX) throw new RenameError(400, `A name can be up to ${DEVICE_NAME_MAX} characters`);
  const row = /^[0-9a-f]{16}$/.test(String(id))
    ? get('SELECT token_hash, tunnel_peer FROM sessions WHERE user_id = ? AND device IS NOT NULL AND substr(token_hash, 1, 16) = ?', userId, id)
    : null;
  if (!row) throw new RenameError(404, 'No such device');
  if (deviceNamesInUse(userId, id).has(clean.toLowerCase())) throw new RenameError(409, 'Another of your apps is already called that');
  tx(() => {
    run('UPDATE sessions SET device = ? WHERE token_hash = ?', clean, row.token_hash);
    if (row.tunnel_peer) run('UPDATE tunnel_peers SET name = ? WHERE id = ?', clean, row.tunnel_peer);
  });
  return clean;
}

export function removeDevice(userId, id) {
  if (!/^[0-9a-f]{16}$/.test(String(id))) return false;
  return run('DELETE FROM sessions WHERE user_id = ? AND device IS NOT NULL AND substr(token_hash, 1, 16) = ?', userId, id).changes > 0;
}

export function destroySession(token) {
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

export function destroyOtherSessions(userId, keepToken) {
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', userId, keepToken ? sha256(keepToken) : '');
}

export function setSessionCookie(req, res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SESSION_DAYS * DAY,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function sessionToken(req) {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.headers['x-reelhouse-token']) return String(req.headers['x-reelhouse-token']).trim();
  // Media players such as Kodi fetch artwork and video by plain URL, so reads may carry the token in the query.
  if ((req.method === 'GET' || req.method === 'HEAD') && typeof req.query?.['X-Reelhouse-Token'] === 'string') {
    return req.query['X-Reelhouse-Token'];
  }
  return parseCookies(req.headers.cookie)[SESSION_COOKIE] || null;
}

export function loadUser(id) {
  const u = get(
    `SELECT id, username, is_admin, library_access, share_watching, avatar_at, stream_limit, live_tv, live_tv_record, live_tv_series,
            max_age, allow_unrated, created_at FROM users WHERE id = ?`,
    id,
  );
  return u ? toUser(u) : null;
}

function toUser(row) {
  return {
    id: row.id,
    username: row.username,
    isAdmin: !!row.is_admin,
    libraryAccess: parseJson(row.library_access, null),
    // What they watch shows on other people's Home ("Watched by Others").
    shareWatching: !!row.share_watching,
    // Their picture (the address changes with it, so it can be cached for good), or null.
    avatar: row.avatar_at ? `/api/users/${row.id}/avatar?v=${row.avatar_at}` : null,
    // How many devices they may play on at once (an admin sets it), or null for no limit.
    streamLimit: row.stream_limit || null,
    // Live TV (when it's turned on): watching it, scheduling recordings, and series recordings. Admins always may.
    liveTv: !!row.is_admin || !!row.live_tv,
    liveTvRecord: !!row.is_admin || (!!row.live_tv && !!row.live_tv_record),
    liveTvSeries: !!row.is_admin || (!!row.live_tv && !!row.live_tv_record && !!row.live_tv_series),
    // A content rating limit an admin set (server/ratings.js): { maxAge, allowUnrated }, or null. Never for an admin.
    contentLimit: !row.is_admin && row.max_age != null ? { maxAge: row.max_age, allowUnrated: !!row.allow_unrated } : null,
    createdAt: row.created_at,
  };
}

/** Who a session token belongs to right now (null once it has expired or been signed out). */
export function userForSession(token) {
  const s = token ? get('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', sha256(token)) : null;
  return s && s.expires_at > Date.now() ? loadUser(s.user_id) : null;
}

// Express middleware: attaches req.user when a valid session (or play token) is present.
export function authenticate(req, res, next) {
  req.user = null;
  const token = sessionToken(req);
  if (token) {
    const hash = sha256(token);
    const s = get('SELECT user_id, last_seen_at, expires_at, device FROM sessions WHERE token_hash = ?', hash);
    const now = Date.now();
    if (s && s.expires_at > now) {
      req.user = loadUser(s.user_id);
      req.sessionToken = token;
      req.sessionId = hash.slice(0, 16); // as listDevices names a sign-in
      req.device = s.device; // an app's sign-in name (e.g. "Pixel 8"); null for a browser
      // Sliding expiry, written at most once an hour.
      if (now - s.last_seen_at > 60 * 60 * 1000) {
        run(
          'UPDATE sessions SET last_seen_at = ?, expires_at = ?, ip = ? WHERE token_hash = ?',
          now,
          now + (s.device ? DEVICE_DAYS : SESSION_DAYS) * DAY,
          clientIp(req),
          hash,
        );
      }
    } else if (s) {
      run('DELETE FROM sessions WHERE token_hash = ?', hash);
    }
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not signed in', setupRequired: userCount() === 0 });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Admin access required' });
  next();
}

// Mutating API calls must carry this header. Browsers won't send it cross-site without a CORS
// preflight (which we never approve), so together with SameSite cookies this blocks CSRF.
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'reelhouse') {
    return res.status(403).json({ error: 'Missing request header' });
  }
  next();
}

export function userCount() {
  return get('SELECT COUNT(*) AS n FROM users').n;
}

export function pruneSessions() {
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
}

// ---------- library access ----------

export function allowedLibraryIds(user) {
  const ids = all('SELECT id FROM libraries').map((r) => r.id);
  if (!user || user.isAdmin || !Array.isArray(user.libraryAccess)) return ids;
  const allowed = new Set(user.libraryAccess);
  return ids.filter((id) => allowed.has(id));
}

export function canAccessLibrary(user, libraryId) {
  return allowedLibraryIds(user).includes(libraryId);
}

// ---------- play tokens ----------
// Signed, short-lived tokens embedded in media URLs so external players (VLC, downloads,
// Safari's native player) can fetch a stream without the session cookie.

export function signPlayToken(userId, itemId, ttlSeconds = 12 * 60 * 60) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${userId}.${itemId}.${exp}`;
  const sig = crypto.createHmac('sha256', getSetting('secret')).update(payload).digest('base64url');
  return `${userId}.${exp}.${sig}`;
}

export function verifyPlayToken(token, itemId) {
  if (typeof token !== 'string') return null;
  const [userId, exp, sig] = token.split('.');
  if (!userId || !exp || !sig) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  const payload = `${userId}.${itemId}.${exp}`;
  const expected = crypto.createHmac('sha256', getSetting('secret')).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return loadUser(Number(userId));
}

// ---------- login throttling ----------

// Wrong tries are counted per address (typed TV codes and Change password: per person). Each is kept with the account
// it was at, and a sign-in that works forgets only its own account's: someone with an account of their own could
// otherwise sign in between guesses at somebody else's password and never be locked out.
const failures = new Map(); // key -> { wrong: Map(account id -> how many), checking, until, last }
const MAX_FAILURES = 8;
const LOCKOUT_MS = 15 * 60 * 1000;
// What a try at no known account counts for: a name nobody has, or a wrong code. No sign-in forgets these (if one did,
// the lock would tell which names exist).
const NO_ACCOUNT = 0;

const wrongTries = (f) => [...f.wrong.values()].reduce((sum, n) => sum + n, 0);
// Over: its lock has ended, or its last wrong try was longer ago than a lock lasts.
const isOver = (f, now) => !f.checking && (f.until ? f.until <= now : now - f.last >= LOCKOUT_MS);

function failuresOf(key) {
  const now = Date.now();
  // Forget the ones that are over, so many distinct attackers can't grow this map without bound.
  if (failures.size > 1000) {
    for (const [k, f] of failures) if (isOver(f, now)) failures.delete(k);
  }
  let f = failures.get(key);
  if (!f || isOver(f, now)) {
    f = { wrong: new Map(), checking: 0, until: 0, last: now };
    failures.set(key, f);
  }
  return f;
}

/** How many seconds [key] has to wait before its next try; 0: none. */
export function loginBlocked(key) {
  const f = failures.get(key);
  const now = Date.now();
  if (!f || isOver(f, now)) return 0;
  if (f.until > now) return Math.ceil((f.until - now) / 1000);
  // Tries still being checked may all turn out wrong, so they count until it's known.
  return wrongTries(f) + f.checking >= MAX_FAILURES ? 1 : 0;
}

export function recordLoginFailure(key, account = NO_ACCOUNT) {
  const f = failuresOf(key);
  f.last = Date.now();
  f.wrong.set(account, (f.wrong.get(account) || 0) + 1);
  if (wrongTries(f) >= MAX_FAILURES) {
    f.until = f.last + LOCKOUT_MS;
    f.wrong.clear();
  }
}

/** [account] signed in from [key]: its own wrong tries there are forgotten, and nobody else's. */
export function clearLoginFailures(key, account) {
  const f = failures.get(key);
  if (!f) return;
  f.wrong.delete(account);
  if (!f.wrong.size && !f.checking && !f.until) failures.delete(key);
}

/**
 * A try by [key] at [account]'s password (undefined: a name nobody has): resolves what [check] does, whether it was
 * right, and counts it. It counts while it's still being checked too, which takes a moment, so guesses sent all at once
 * don't slip past the lock before the first is found wrong. Ask loginBlocked first, with nothing awaited in between.
 */
export async function tryLogin(key, account, check) {
  const f = failuresOf(key);
  f.checking++;
  let ok = false;
  try {
    ok = await check();
  } finally {
    f.checking--;
  }
  if (ok) clearLoginFailures(key, account);
  else recordLoginFailure(key, account);
  return ok;
}

// ---------- network helpers ----------

export function clientIp(req) {
  // Through the app tunnel, the device's tunnel address is the client's address.
  const tunnelled = tunnelClientAddress(req);
  if (tunnelled) return tunnelled;
  const ip = (getSetting('trustProxy') ? req.ip : req.socket?.remoteAddress) || '';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

// What a reverse proxy adds to say whom it forwards a request for.
const FORWARDED_HEADERS = ['forwarded', 'x-forwarded-for', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip'];
let untrustedProxySeen = 0;

/**
 * Whether a request came through a reverse proxy that Reelhouse isn't set to trust (Settings → Server → Behind a
 * reverse proxy): it then sees the proxy's address, not the device's, so where the device is isn't known. A proxy on
 * the same machine (or the home network) would otherwise make everyone coming from the internet look as if they were
 * at home. The app tunnel's own proxy sends none of these headers.
 * With the setting on, the same goes for a proxy that isn't at home (HOME_PROXIES in server/app.js), for one that
 * doesn't give the address in X-Forwarded-For, and for a list with more in front of the address that's believed:
 * another proxy on the way, or a visitor making them up.
 */
export function viaUntrustedProxy(req) {
  if (!req?.headers || !FORWARDED_HEADERS.some((name) => req.headers[name])) return false;
  // Trusted only once the running server does (the setting takes effect at a restart): until then the address is
  // still the proxy's.
  if (getSetting('trustProxy') && req.app?.get('trust proxy') && req.app.get('trust proxy fn')(req.socket?.remoteAddress, 0)) {
    const listed = String(req.headers['x-forwarded-for'] ?? '').split(',').filter((a) => a.trim()).length;
    if (listed > 0 && listed <= req.ips.length) return false;
  }
  untrustedProxySeen = Date.now();
  return true;
}

/** When a request last came through a reverse proxy Reelhouse doesn't trust; 0: none since it started. */
export function untrustedProxySeenAt() {
  return untrustedProxySeen;
}

export function isPrivateIp(ip) {
  if (!ip) return false;
  if (ip === '::1' || ip.startsWith('127.')) return true;
  if (ip.includes(':')) {
    const lower = ip.toLowerCase();
    return lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

export function ipInCidr(ip, cidr) {
  if (!ip || !cidr || ip.includes(':')) return false;
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const toInt = (s) => s.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (toInt(ip) & mask) === (toInt(base) & mask);
}
