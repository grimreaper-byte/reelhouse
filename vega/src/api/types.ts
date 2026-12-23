// What Reelhouse's API answers (server/routes/*.js), as the Android app reads it (data/model/Models.kt). Fields a
// newer or older server adds or leaves out are fine: everything not always sent is optional.

import type {VolumeSettings} from '../player/volume';

export interface NetworkInfo {
  ip?: string | null;
  local?: boolean;
  wireguard?: boolean;
  tunnel?: boolean;
}

/** GET /api/server (no sign-in needed): also how the app checks that an address reaches Reelhouse. */
export interface ServerInfo {
  /** Stable for a Reelhouse install (older servers don't send it). */
  id?: string | null;
  name?: string;
  version?: string;
  setupRequired?: boolean;
  network?: NetworkInfo | null;
}

export interface User {
  id: number;
  username: string;
  isAdmin?: boolean;
  /** Their picture's address on Reelhouse (it changes with the picture), or null. */
  avatar?: string | null;
}

/** POST /api/auth/pair and POST /api/auth/device. */
export interface SignInResponse {
  token: string;
  user: User;
  /** This device's app tunnel settings (pairing with a code while Reelhouse's app tunnel is on), or null. */
  tunnel?: TunnelSettings | null;
  server?: {name?: string; version?: string} | null;
}

/** POST /api/auth/tv-code (server/devicecodes.js): the code a TV shows, and the secret it asks about it with. */
export interface TvCodeStarted {
  code: string;
  poll: string;
  expiresAt?: number;
  /** Seconds the code lasts: counted on the TV's clock, which may not agree with the server's. */
  expiresIn?: number;
  interval?: number;
  server?: {id?: string; name?: string; version?: string} | null;
}

/** POST /api/auth/tv-code/poll: waiting | expired | approved (once, with the TV's sign-in). */
export interface TvCodePoll {
  status: 'waiting' | 'expired' | 'approved' | string;
  token?: string;
  user?: User;
  tunnel?: TunnelSettings | null;
  server?: {name?: string; version?: string} | null;
}

/** A device's app tunnel settings, as Reelhouse sends them: never the device's private key (tunnel/README.md). */
export interface TunnelSettings {
  /** host:port of Reelhouse's WireGuard endpoint (a dynamic DNS name, usually). */
  endpoint: string;
  /** The endpoint's public key. */
  publicKey: string;
  presharedKey?: string | null;
  /** This device's address inside the tunnel. */
  address: string;
  /** Reelhouse inside the tunnel, e.g. http://10.78.0.1. */
  url: string;
}

/** The preferred audio language (null: the file's default track), with every code a file may use for it. */
export interface AudioDefaults {
  language?: string | null;
  codes?: string[];
}

/** off | forced | foreign | always, and that language's codes. */
export interface SubtitleDefaults {
  mode?: string;
  language?: string | null;
  codes?: string[];
}

export interface Defaults {
  remoteQuality?: string;
  allowDownloads?: boolean;
  audio?: AudioDefaults;
  subtitles?: SubtitleDefaults;
  markers?: {intro?: string; credits?: string};
  /** This Reelhouse says what's been added (from 0.33.0), for the notes in the corner. */
  tellsAdded?: boolean;
}

/** GET /api/me */
export interface MeResponse {
  user: User;
  /**
   * This TV's sign-in as Your account → Apps and devices lists it: Reelhouse numbers a second TV of the same model
   * ("Amazon AFTCA002 (2)"), and it can be renamed there or here. Missing from servers before 0.31.0.
   */
  device?: {id: string; name: string} | null;
  network?: NetworkInfo | null;
  defaults?: Defaults;
  liveTv?: {available?: boolean; canRecord?: boolean; radio?: boolean};
  /** filmPages: titles that aren't on the server have a page (server 0.32.0), which this app's Requests needs. */
  requests?: {available?: boolean; count?: number; filmPages?: boolean};
}

// ---------- browsing (Models.kt) ----------

export interface Library {
  id: number;
  name: string;
  /** movie | show */
  type: string;
  /** The one picked in Settings → Libraries (see libraryIconName); none from older servers. */
  icon?: string | null;
  count?: number;
}

export interface Images {
  poster?: string | null;
  backdrop?: string | null;
  thumb?: string | null;
}

export interface ItemState {
  /** Seconds. */
  position?: number;
  watched?: boolean;
  viewCount?: number;
}

/** A live TV channel (Continue Watching, when Settings → Live TV shows channels there). */
export interface Channel {
  uuid: string;
  name: string;
  number?: number | null;
  radio?: boolean;
  /** /api/livetv/channels/<uuid>/icon?v=…, or null when Tvheadend has no logo for it. */
  icon?: string | null;
}

// ---------- live TV (server/routes/livetv.js; LiveTvModels.kt) ----------

/**
 * Scheduled or recording in Tvheadend. state: scheduled | recording | skipped | completed | failed; canChange: whether
 * this account may cancel or stop it (its own; any, for an admin); series: the series recording that made it.
 */
export interface Dvr {
  uuid: string;
  state?: string;
  canChange?: boolean;
  series?: string | null;
}

/** One guide entry (publicEvent); times in epoch seconds. The API fills in a missing title. */
export interface Programme {
  id: number;
  channel: string;
  start: number;
  stop: number;
  title: string;
  subtitle?: string | null;
  summary?: string | null;
  description?: string | null;
  season?: number | null;
  episode?: number | null;
  episodeLabel?: string | null;
  /** ETSI EN 300 468 content types, e.g. 0x14 (comedy). */
  genre?: number[];
  genreName?: string | null;
  dvr?: Dvr | null;
}

/** GET /api/livetv/guide: [from, to) with every channel and what's on them. */
export interface GuideResponse {
  from: number;
  to: number;
  now: number;
  channels: Channel[];
  events: Programme[];
  canRecord?: boolean;
  /** This account may set series recordings. */
  canRecordSeries?: boolean;
}

/** GET /api/livetv/channels/<uuid>/now */
export interface NowNext {
  now?: Programme | null;
  next?: Programme | null;
}

/** POST /api/livetv/play/<uuid>: the live stream started for this TV. */
export interface LivePlayInfo {
  playId: string;
  /** /api/live/<playId>/index.m3u8 (the session id is the key; it needs no sign-in). */
  url: string;
  radio?: boolean;
  channel?: Channel | null;
  /** What it's converted at, and the qualities worth offering for this channel. */
  quality?: string | null;
  qualities?: string[];
  now?: Programme | null;
  next?: Programme | null;
  /** As for films (PlaybackInfo). */
  volumeLimits?: {boostDb?: number};
}

/** The live player's heartbeat: stopped frees Tvheadend's tuner at once. */
export type LiveState = 'playing' | 'paused' | 'stopped';

export interface CastMember {
  name: string;
  role?: string | null;
  profile?: string | null;
  /** On the page of a film that isn't on the server. */
  tmdbId?: number | null;
}

export interface VideoInfo {
  codec?: string | null;
  width?: number | null;
  height?: number | null;
  bitDepth?: number | null;
  hdr?: string | null;
}

export interface AudioInfo {
  index?: number | null;
  codec?: string | null;
  channels?: number | null;
  language?: string | null;
  title?: string | null;
  isDefault?: boolean;
}

export interface SubtitleInfo {
  index?: number | null;
  codec?: string | null;
  language?: string | null;
  title?: string | null;
  forced?: boolean;
  format?: string | null;
}

export interface MediaInfo {
  container?: string | null;
  duration?: number | null;
  bitrate?: number | null;
  fileSize?: number | null;
  video?: VideoInfo | null;
  audio?: AudioInfo[];
  subtitles?: SubtitleInfo[];
  external?: SubtitleInfo[];
}

/** One copy of a film that has more than one; Play plays the first (the best). */
export interface Version {
  id: number;
  /** SD, 720p, 1080p, 4K… */
  label: string;
  width?: number | null;
  height?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  container?: string | null;
  fileSize?: number | null;
  bitrate?: number | null;
  media?: MediaInfo | null;
}

/** A movie, show, season or episode (serializeItem in server/items.js), or a channel in Continue Watching. */
export interface Item {
  /** None on a channel, nor on a film or show that isn't on the server (tmdbId). */
  id: number;
  tmdbId?: number | null;
  libraryId?: number | null;
  /** movie | show | season | episode | channel */
  type: string;
  title: string;
  year?: number | null;
  showId?: number | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeEnd?: number | null;
  airDate?: string | null;
  rating?: number | null;
  contentRating?: string | null;
  /** Seconds. */
  duration?: number | null;
  images?: Images;
  state?: ItemState;
  videoResolution?: string | null;
  leafCount?: number | null;
  viewedLeafCount?: number | null;
  childCount?: number | null;
  overview?: string | null;
  show?: {id: number; title: string; poster?: string | null} | null;
  newCount?: number | null;
  channel?: Channel | null;
  // Only on detail pages:
  /** The day it's out (a film that isn't on the server, while that's still to come). */
  comingOn?: string | null;
  tagline?: string | null;
  genres?: string[];
  cast?: CastMember[];
  directors?: string[];
  studio?: string | null;
  media?: MediaInfo | null;
  versions?: Version[];
  /** Set on one of a film's other copies: the film (its best copy). */
  versionOf?: number | null;
  /** In "More with <actor>" rows and on a person's page: the part they played. */
  role?: string | null;
  /** On a person's page: they directed it. */
  directed?: boolean;
  /** Home's "Watched by Others": who (most recent first), with pictures from server 0.29.0, and when (ms). */
  watchedBy?: string[];
  watchedByUsers?: User[];
  watchedAt?: number | null;
}

export interface Hub {
  id: string;
  title: string;
  /** poster | landscape */
  style?: string;
  libraryId?: number | null;
  items?: Item[];
}

/** GET /api/hubs/home */
export interface HomeResponse {
  hubs?: Hub[];
  libraries?: Library[];
}

/** GET /api/libraries/:id/items */
export interface LibraryItemsResponse {
  library: Library;
  items?: Item[];
}

export interface Genre {
  genre: string;
  n?: number;
}

export interface SeasonRef {
  id: number;
  title: string;
  seasonNumber?: number | null;
}

/** GET /api/items/:id: the item plus what its page shows around it. */
export interface ItemDetails {
  item: Item;
  /** A show's seasons, a season's episodes. */
  children?: Item[];
  /** The next episode to watch. */
  onDeck?: Item | null;
  show?: Item | null;
  season?: Item | null;
  /** A season's siblings. */
  seasons?: SeasonRef[];
  prev?: Item | null;
  next?: Item | null;
}

export interface CastRow {
  name: string;
  profile?: string | null;
  items?: Item[];
}

/** GET /api/items/:id/related */
export interface Related {
  similar?: Item[];
  byCast?: CastRow[];
}

/** A movie someone has been in that isn't on the server (from TMDB; nothing to open). */
export interface OtherMovie {
  tmdbId: number;
  title: string;
  year?: number | null;
  role?: string | null;
  poster?: string | null;
}

/** Who someone is, from TMDB (dates are YYYY-MM-DD; age is their age at death if they've died). */
export interface PersonInfo {
  biography?: string | null;
  birthday?: string | null;
  deathday?: string | null;
  birthplace?: string | null;
  age?: number | null;
}

/** GET /api/people: a cast member's titles on the server, then their other movies. */
export interface PersonPage {
  name: string;
  profile?: string | null;
  info?: PersonInfo | null;
  items?: Item[];
  /** status: ok | off (no TMDB key) | unknown (TMDB doesn't know them) | failed. */
  others?: {status?: string; items?: OtherMovie[]};
  /** Those movies have a page to open (server 0.32.0). */
  filmPages?: boolean;
}

/** GET /api/search */
export interface SearchResults {
  movies?: Item[];
  shows?: Item[];
  episodes?: Item[];
  /** Titles matched by cast or director. */
  people?: Item[];
}

// ---------- films and shows that aren't on the server, and Requests (server/films.js, server/requests.js) ----------

/** Who asked for a film or show. */
export interface RequestedBy {
  id: number;
  username: string;
  mine?: boolean;
  /** Your own, or any for an admin. */
  canRemove?: boolean;
}

/** How many requests this account may have waiting at once, and how many it has. */
export interface RequestLimit {
  max: number;
  open: number;
}

/** GET /api/films/:tmdbId and /api/shows/:tmdbId: what TMDB knows of it, and asking for it. */
export interface FilmPage {
  /** As one on the server, without an id, a file or a watched state. */
  film: Item;
  /** It's on the server after all (it has arrived since, say): its item. */
  itemId?: number | null;
  request?: RequestedBy | null;
  requests?: {enabled?: boolean; limit?: RequestLimit | null};
}

/** One found on TMDB to ask for: on the server (the item to open), already asked for, or neither. */
export interface FilmResult {
  /** movie | show */
  type?: string;
  tmdbId: number;
  title: string;
  year?: number | null;
  poster?: string | null;
  onServer?: number | null;
  request?: RequestedBy | null;
}

export interface FilmRequest {
  id: number;
  /** movie | show */
  type?: string;
  tmdbId: number;
  title: string;
  year?: number | null;
  poster?: string | null;
  /** Epoch milliseconds. */
  requestedAt: number;
  user: User;
  canRemove?: boolean;
}

/** GET /api/requests: newest first. available: films can be looked for (the server has a TMDB key). */
export interface RequestsResponse {
  available?: boolean;
  requests?: FilmRequest[];
  limit?: RequestLimit | null;
}

// ---------- playing (android/.../data/playback/PlaybackModels.kt, server/routes/playback.js) ----------

/** What this TV plays itself, in the names the server's playback decision uses (server/transcode/profile.js). */
export interface Caps {
  containers: string[];
  video: string[];
  audio: string[];
  /** Vega's player has no audio track list in URL mode: a file's other sound tracks come converted. */
  audioTracks: boolean;
  /** Pictures the player can take copied into the server's HLS segments (the sound or file converted around them). */
  copyVideo?: string[];
  /** Sound the player can take copied into them with the picture (else it's converted to stereo). */
  copyAudio?: string[];
  mse: boolean;
  nativeHls: boolean;
}

/** POST /api/playback/:id */
export interface PlaybackRequest {
  caps: Caps;
  quality: string;
  audioIndex?: number | null;
  burnSubtitle?: number | null;
  /** How much later the sound comes (ms): the server converts for it, as Vega's player can't move its sound. */
  audioOffsetMs?: number;
  /** How much later burned-in subtitles come (ms); the app draws the others itself. */
  subtitleOffsetMs?: number;
  /** Volume normalisation and amplification (player/volume.ts); null: the sound as it is. */
  volume?: VolumeSettings | null;
  forceTranscode?: boolean;
  /** The conversion this one replaces; the server stops it. */
  previousSession?: string | null;
}

export interface AudioTrack {
  index: number;
  codec?: string | null;
  channels?: number | null;
  language?: string | null;
  title?: string | null;
  isDefault?: boolean;
}

export interface SubtitleTrack {
  /** s<stream index> for subtitles in the file, x<n> for files next to it. */
  id: string;
  streamIndex?: number | null;
  language?: string | null;
  title?: string | null;
  codec?: string | null;
  /** Already only where the server believes it (server/media/forced.js). */
  forced?: boolean;
  isDefault?: boolean;
  external?: boolean;
  /** text (WebVTT at url) | image (only burned in) | unsupported */
  kind?: string;
  url?: string | null;
}

export interface Chapter {
  start: number;
  end?: number | null;
  title?: string | null;
}

/** An intro or end credits (type: intro | credits), in seconds of the film. */
export interface Marker {
  type: string;
  start: number;
  end: number;
  source?: string | null;
}

/** The server's decision: play the file as it is ("direct") or a conversion ("hls"), and what's in it. */
export interface PlaybackInfo {
  playId: string;
  mode: string;
  url: string;
  sessionId?: string | null;
  reasons?: string[];
  /** A stream whose picture is the file's own, copied (only the sound or the file around it is converted). */
  videoCopy?: boolean;
  /** Its sound is the file's own too (else, and from older servers, it's converted to stereo). */
  audioCopy?: boolean;
  quality?: string;
  /** The qualities worth offering for this file (empty from older servers). */
  qualities?: string[];
  duration?: number | null;
  audioIndex?: number | null;
  burnSubtitle?: number | null;
  audioTracks?: AudioTrack[];
  subtitleTracks?: SubtitleTrack[];
  video?: {codec?: string | null; width?: number | null; height?: number | null; hdr?: string | null} | null;
  chapters?: Chapter[];
  markers?: Marker[];
  /** Where a converted stream's time 0 is in the film (seconds): a copied picture starts at its first keyframe. */
  timelineStart?: number;
  next?: Item | null;
  prev?: Item | null;
  /** The delays the server applied, and how far each can go either way (ms). */
  audioOffsetMs?: number;
  subtitleOffsetMs?: number;
  offsetLimits?: {audioMs?: number; subtitleMs?: number};
  /** There when this server can change the volume (0.33.0 on), and how far. */
  volumeLimits?: {boostDb?: number};
}

export interface Quality {
  id: string;
  label: string;
  height?: number | null;
  bitrate?: number | null;
}

/** What POST /api/progress answers, as far as the player needs it. */
export interface ProgressAnswer {
  /** Whether the stream's sound is the file's own: false when it was to be copied and couldn't be after all. */
  audioCopy?: boolean;
}

/** POST /api/progress states. */
export type PlayState = 'playing' | 'paused' | 'stopped' | 'ended';
