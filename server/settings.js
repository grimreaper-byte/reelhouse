import crypto from 'node:crypto';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { all, run, tx } from './db.js';
import { codesFor, languageOfRegion } from './media/languages.js';

export const settingsEvents = new EventEmitter();

const DEFAULTS = {
  serverName: process.env.REELHOUSE_SERVER_NAME || os.hostname(),
  port: 8484,
  bindAddress: '0.0.0.0',
  trustProxy: false,
  secret: null, // generated on first run

  // Library
  scanIntervalMinutes: 60,
  watchFolders: true,

  // Metadata
  tmdbApiKey: '',
  metadataLanguage: 'en-US',
  preferLocalArtwork: true,

  // Transcoder
  ffmpegPath: '',
  ffprobePath: '',
  encoder: 'libx264',
  vaapiDevice: '/dev/dri/renderD128',
  x264Preset: 'veryfast',
  maxTranscodes: 3,
  transcodeDir: '',
  tonemapHdr: true,
  remoteQuality: 'original', // nothing converted that needn't be; a slow upload can pick lower
  allowDownloads: false, // servers set up before this default keep theirs (migration v18)

  // Languages (Settings → Languages): the sound track and the subtitles films and episodes start with, everywhere.
  audioLanguage: '', // a language id (server/media/languages.js); '' plays the file's default track
  subtitleMode: 'forced', // off (forced ones too) | forced (only a file's forced ones) | foreign | always
  subtitleLanguage: '', // for foreign and always; '' is the metadata language's

  // Intros & credits (server/markers/): what players do at an episode's intro and end credits, and when Reelhouse
  // listens to episodes to find them (in the server's own time; from later than to runs overnight, equal all day;
  // newEpisodes: new ones also as soon as a scan finds them).
  introMode: 'button', // button (Skip intro) | auto (skipped by itself) | off
  creditsMode: 'upnext', // upnext (Up next when the credits start; Skip credits after a show's last episode) | off
  markerAnalysis: { enabled: true, from: '02:00', to: '06:00', newEpisodes: true },

  // Requests (server/requests.js): anyone can ask for a film that isn't on the server; finding films needs tmdbApiKey.
  requestsEnabled: true,
  requestsLimit: 0, // the most requests one person (not an admin) can have waiting at once; 0: no limit
  // The Search button admins have on each request: the website (an id of REQUEST_SITES, 'custom' for the address in
  // url, '' for no button), and whether the year is searched for with the title.
  requestsSearch: { site: '', url: '', year: true },

  // Home's Coming soon row (server/coming-soon.js): films and shows out in the next months, from TMDB (needs tmdbApiKey).
  comingSoon: false,
  comingSoonAllLanguages: false, // off: only titles made in English or the metadata language

  // Remote access
  https: {
    mode: 'off', // off | custom | letsencrypt
    port: 8443,
    certPath: '',
    keyPath: '',
    domain: '',
    email: '',
    challenge: 'dns-01', // dns-01 (via DDNS provider) | http-01 (needs port 80)
    staging: false,
    agreeTos: false,
  },
  ddns: {
    provider: 'none', // none | external (kept updated elsewhere) | duckdns | cloudflare | noip | dyndns2 | namecheap | custom
    hostname: '',
    token: '',
    username: '',
    password: '',
    zone: '',
    server: '',
    url: '',
    intervalMinutes: 5,
  },
  upnp: {
    enabled: false,
    externalPort: 0, // 0 = same as the internal port
    openWebPort: false, // the web port is only needed for direct access (Option 3), not for the app tunnel or WireGuard
  },
  wireguard: {
    enabled: false,
    privateKey: '',
    publicKey: '',
    listenPort: 51820,
    subnet: '10.77.0.0/24',
    endpoint: '',
    dns: '',
    peers: [], // { id, name, privateKey, publicKey, presharedKey, address, createdAt }
  },
  // The WireGuard endpoint built into Reelhouse for its apps (tunnel/ helper). Only Reelhouse is reachable
  // through it; each paired device's key lives in the tunnel_peers table.
  appTunnel: {
    enabled: false,
    privateKey: '',
    publicKey: '',
    listenPort: 51821,
    subnet: '10.78.0.0/24',
    endpoint: '',
  },
  // Live TV from Tvheadend (server/livetv/): its address (http://host:9981, plus any web root), the account Reelhouse
  // signs in with, the recording profile used when someone records from the guide ('' = Tvheadend's default), and
  // whether the channels someone has been watching go in their Continue Watching (server/livetv/recent-channels.js).
  liveTv: {
    enabled: false,
    url: '',
    username: '',
    password: '',
    dvrConfig: '',
    inContinueWatching: false,
  },
};

// Settings that must never be sent to the browser in clear text.
export const SECRET_PATHS = [
  'secret',
  'tmdbApiKey',
  'ddns.token',
  'ddns.password',
  'wireguard.privateKey',
  'appTunnel.privateKey',
  'liveTv.password',
];

let cache = null;

function load() {
  cache = structuredClone(DEFAULTS);
  for (const row of all('SELECT key, value FROM settings')) {
    try {
      const value = JSON.parse(row.value);
      if (isPlainObject(DEFAULTS[row.key]) && isPlainObject(value)) {
        cache[row.key] = { ...DEFAULTS[row.key], ...value };
      } else {
        cache[row.key] = value;
      }
    } catch {
      // ignore corrupt values; defaults apply
    }
  }
  if (!cache.secret) {
    cache.secret = crypto.randomBytes(32).toString('base64url');
    persist({ secret: cache.secret });
  }
  // Environment override (not saved), handy when the saved port is taken.
  if (process.env.PORT) cache.port = Number(process.env.PORT);
}

function persist(partial) {
  tx(() => {
    for (const [key, value] of Object.entries(partial)) {
      run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        JSON.stringify(value),
      );
    }
  });
}

const isPlainObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

export function getSettings() {
  if (!cache) load();
  return cache;
}

export function getSetting(key) {
  return getSettings()[key];
}

/** True when the setting has been saved (as opposed to still using its default). */
export function isSettingStored(key) {
  return all('SELECT 1 FROM settings WHERE key = ?', key).length > 0;
}

/**
 * Merge a partial update into the settings. Object-valued settings are merged one level deep,
 * so `{ ddns: { token: 'x' } }` only changes the token.
 */
export function updateSettings(partial) {
  const current = getSettings();
  const changed = {};
  for (const [key, value] of Object.entries(partial)) {
    if (!(key in DEFAULTS)) continue;
    const next = isPlainObject(DEFAULTS[key]) && isPlainObject(value) ? { ...current[key], ...value } : value;
    if (JSON.stringify(next) !== JSON.stringify(current[key])) {
      changed[key] = next;
      current[key] = next;
    }
  }
  if (Object.keys(changed).length) {
    persist(changed);
    settingsEvents.emit('change', changed);
  }
  return changed;
}

/**
 * This install's id: stable, and revealing nothing of the secret it's derived from. Apps check it before they send
 * a pairing code or their sign-in to an address (a home address may be someone else's on another network).
 */
export function serverId() {
  return crypto.createHash('sha256').update(`reelhouse-server-id:${getSetting('secret')}`).digest('hex').slice(0, 20);
}

/** The subtitle modes of Settings → Languages, in the order it lists them. */
export const SUBTITLE_MODES = ['off', 'forced', 'foreign', 'always'];
/** What players do at an intro, and when the end credits start (Settings → Intros & credits). */
export const INTRO_MODES = ['button', 'auto', 'off'];
export const CREDITS_MODES = ['upnext', 'off'];

/** The preferred subtitle language's id: the one set, else the metadata language's. */
export const subtitleLanguage = () => getSetting('subtitleLanguage') || languageOfRegion(getSetting('metadataLanguage'));

// What apps follow from the server's settings: their quality away from home, whether they may download, and the
// sound track and subtitles to start with (each language with all the codes files use for it, so players only
// look a track's up), and what to do at an episode's intro and end credits. The metadata language is the subtitle
// language when none is set.
export const APP_DEFAULT_KEYS = [
  'remoteQuality', 'allowDownloads', 'audioLanguage', 'subtitleMode', 'subtitleLanguage', 'metadataLanguage', 'introMode', 'creditsMode',
];
export function appDefaults() {
  const audio = getSetting('audioLanguage') || null;
  const subtitles = subtitleLanguage();
  return {
    remoteQuality: getSetting('remoteQuality'),
    allowDownloads: !!getSetting('allowDownloads'),
    audio: { language: audio, codes: audio ? codesFor(audio) : [] },
    subtitles: { mode: getSetting('subtitleMode'), language: subtitles, codes: codesFor(subtitles) },
    markers: { intro: getSetting('introMode'), credits: getSetting('creditsMode') },
    // Not a choice: this Reelhouse tells apps what's been added (server/added.js); older ones don't (before 0.33.0).
    tellsAdded: true,
  };
}

export const MASK = '••••••••';

// A copy of the settings safe to send to an admin's browser: secrets replaced with a mask.
export function publicSettings() {
  const copy = structuredClone(getSettings());
  delete copy.secret;
  for (const p of SECRET_PATHS) {
    const [a, b] = p.split('.');
    if (b) {
      if (copy[a]?.[b]) copy[a][b] = MASK;
    } else if (copy[a]) copy[a] = MASK;
  }
  if (copy.wireguard?.peers) {
    copy.wireguard.peers = copy.wireguard.peers.map(({ privateKey, presharedKey, ...rest }) => rest);
  }
  return copy;
}

// Drops masked values from an incoming update so unchanged secrets are kept.
export function stripMasked(update) {
  const out = structuredClone(update);
  for (const p of SECRET_PATHS) {
    const [a, b] = p.split('.');
    if (b) {
      if (out[a]?.[b] === MASK) delete out[a][b];
    } else if (out[a] === MASK) delete out[a];
  }
  delete out.secret;
  return out;
}
