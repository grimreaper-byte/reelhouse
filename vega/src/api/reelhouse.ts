// Reelhouse's API, as the Android app calls it (android/.../data/api/ReelhouseApi.kt). Calls made before there's a
// route (checking an address, pairing, signing in) take the address; the rest go to the current route's address.

import {joinUrl} from '../connection/addresses';
import {ApiError, FetchFn, NetworkError, OfflineError, requestHeaders, requestJson, RequestOptions} from './http';
import {VolumeSettings} from '../player/volume';
import {RemoteControls} from '../remote/remote';
import {
  Channel,
  FilmPage,
  FilmRequest,
  FilmResult,
  Genre,
  GuideResponse,
  LivePlayInfo,
  LiveState,
  NowNext,
  PlaybackInfo,
  Programme,
  PlaybackRequest,
  PlayState,
  ProgressAnswer,
  Quality,
  HomeResponse,
  ItemDetails,
  Library,
  LibraryItemsResponse,
  MeResponse,
  PersonPage,
  Related,
  RequestsResponse,
  SearchResults,
  ServerInfo,
  SignInResponse,
  TvCodePoll,
  TvCodeStarted,
  TunnelSettings,
} from './types';

export interface LibraryQuery {
  sort: string;
  descending: boolean;
  filter?: string | null;
  genre?: string | null;
}

/** The query string for a library's items. */
export function libraryQuery(o: LibraryQuery): string {
  const q = [`sort=${encodeURIComponent(o.sort)}`, `order=${o.descending ? 'desc' : 'asc'}`];
  if (o.filter) q.push(`filter=${encodeURIComponent(o.filter)}`);
  if (o.genre) q.push(`genre=${encodeURIComponent(o.genre)}`);
  return q.join('&');
}

export interface ApiDeps {
  fetch: FetchFn;
  /** The current route's address, or null while there's none. */
  base: () => string | null;
  /** This device's sign-in, or null when signed out. */
  token: () => string | null;
  /** Reelhouse no longer knows this device's sign-in (it was signed out there). */
  onUnauthorized?: () => void;
  /** A signed-in call got no answer at all on the current route: it may have gone (another network, a new address). */
  onUnreachable?: () => void;
}

export class ReelhouseApi {
  constructor(private readonly deps: ApiDeps) {}

  // ---------- before a route exists ----------

  /** GET /api/server: answers without a sign-in, so it's also how an address is checked. */
  serverInfo(base: string, timeoutMs = 5000): Promise<ServerInfo> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/server'), {timeoutMs});
  }

  /**
   * Redeems a pairing code (Your account → Apps and devices). publicKey: this TV's own app tunnel key, so its private
   * key never leaves it; the answer then carries the tunnel's settings (when Reelhouse's app tunnel is on).
   */
  pair(base: string, code: string, device: string, publicKey: string | null = null): Promise<SignInResponse> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/auth/pair'), {
      method: 'POST',
      body: publicKey ? {code, device, publicKey} : {code, device},
      timeoutMs: 20_000,
    });
  }

  /**
   * "Sign in with your phone" (server/devicecodes.js): asks for a code to show. publicKey: this TV's own app tunnel
   * key, as with pair().
   */
  startTvCode(base: string, device: string, publicKey: string | null = null): Promise<TvCodeStarted> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/auth/tv-code'), {
      method: 'POST',
      body: publicKey ? {device, publicKey} : {device},
      timeoutMs: 20_000,
    });
  }

  /** Whether the code has been approved on a phone yet. */
  pollTvCode(base: string, poll: string): Promise<TvCodePoll> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/auth/tv-code/poll'), {
      method: 'POST',
      body: {poll},
      timeoutMs: 20_000,
    });
  }

  signIn(base: string, username: string, password: string, device: string): Promise<SignInResponse> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/auth/device'), {
      method: 'POST',
      body: {username, password, device},
      timeoutMs: 20_000,
    });
  }

  /** Ends this device's sign-in. Takes the token, since it may already be forgotten here. */
  async logout(base: string, token: string): Promise<void> {
    await requestJson(this.deps.fetch, joinUrl(base, '/api/auth/logout'), {method: 'POST', token, timeoutMs: 8000});
  }

  // ---------- signed in, over the current route ----------

  me(): Promise<MeResponse> {
    return this.get('/api/me');
  }

  /** Renames one of this person's apps (this TV: me().device.id); answers with the name as Reelhouse keeps it. */
  async renameDevice(id: string, name: string): Promise<string> {
    const res = await this.call<{name?: string}>(`/api/me/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: {name},
      timeoutMs: 15_000,
    });
    return res.name ?? name;
  }

  /** This device's current app tunnel settings (the endpoint can change after pairing), or null: none for it. */
  async tunnel(): Promise<TunnelSettings | null> {
    return (await this.get<{tunnel?: TunnelSettings | null}>('/api/me/tunnel')).tunnel ?? null;
  }

  /**
   * Home's rows. channels=1 and soon=1: this app knows what a channel in Continue Watching is, and a film or show that
   * isn't on the server (Coming soon).
   */
  home(): Promise<HomeResponse> {
    return this.get('/api/hubs/home?channels=1&soon=1');
  }

  async libraries(): Promise<Library[]> {
    return (await this.get<{libraries?: Library[]}>('/api/libraries')).libraries ?? [];
  }

  /** sort: title | year | added | rating | released | duration; filter: unwatched | watched | inprogress. */
  libraryItems(id: number, o: LibraryQuery): Promise<LibraryItemsResponse> {
    return this.get(`/api/libraries/${id}/items?${libraryQuery(o)}`);
  }

  async genres(libraryId: number): Promise<Genre[]> {
    return (await this.get<{genres?: Genre[]}>(`/api/libraries/${libraryId}/genres`)).genres ?? [];
  }

  item(id: number): Promise<ItemDetails> {
    return this.get(`/api/items/${id}`);
  }

  related(id: number): Promise<Related> {
    return this.get(`/api/items/${id}/related`);
  }

  search(query: string): Promise<SearchResults> {
    return this.get(`/api/search?q=${encodeURIComponent(query)}`);
  }

  /**
   * A cast member's page; fromItem is the movie or show they were picked from (it tells same-named people apart), or
   * tmdbId their own TMDB id, from one that isn't on the server.
   */
  person(name: string, fromItem?: number | null, tmdbId?: number | null): Promise<PersonPage> {
    const from = `${fromItem != null ? `&item=${fromItem}` : ''}${tmdbId != null ? `&tmdb=${tmdbId}` : ''}`;
    return this.get(`/api/people?name=${encodeURIComponent(name)}${from}`);
  }

  // ---------- films and shows that aren't on the server, and Requests ----------

  /** The page of a film (or show) that isn't on the server, by its TMDB id. */
  film(tmdbId: number, show: boolean): Promise<FilmPage> {
    return this.get(`/api/${show ? 'shows' : 'films'}/${tmdbId}`);
  }

  /** The films and shows on the server that go with it. */
  filmRelated(tmdbId: number, show: boolean): Promise<Related> {
    return this.get(`/api/${show ? 'shows' : 'films'}/${tmdbId}/related`);
  }

  requests(): Promise<RequestsResponse> {
    return this.get('/api/requests');
  }

  /** Films and shows on TMDB to ask for (a trailing year narrows it down). */
  async searchTitles(query: string): Promise<FilmResult[]> {
    return (await this.get<{results?: FilmResult[]}>(`/api/requests/search?shows=1&q=${encodeURIComponent(query)}`)).results ?? [];
  }

  async addRequest(tmdbId: number, show: boolean): Promise<FilmRequest> {
    const body = {tmdbId, type: show ? 'show' : 'movie'};
    return (await this.call<{request: FilmRequest}>('/api/requests', {method: 'POST', body, timeoutMs: 20_000})).request;
  }

  async removeRequest(id: number): Promise<void> {
    await this.call(`/api/requests/${id}`, {method: 'DELETE', timeoutMs: 15_000});
  }

  /** Everyone's (admins). */
  async removeAllRequests(): Promise<void> {
    await this.call('/api/requests', {method: 'DELETE', timeoutMs: 15_000});
  }

  /** Marks a movie or episode, or everything in a show or season, watched or unwatched. */
  async setWatched(id: number, watched: boolean): Promise<void> {
    await this.call(`/api/items/${id}/watched`, {method: 'POST', body: {watched}, timeoutMs: 20_000});
  }

  // ---------- playing ----------

  /** Asks the server how to play an item on this TV; may start a conversion. */
  playback(id: number, request: PlaybackRequest): Promise<PlaybackInfo> {
    return this.call(`/api/playback/${id}`, {method: 'POST', body: request, timeoutMs: 60_000});
  }

  /** Reports where it's got to (the resume point; "ended" marks it watched). */
  progress(itemId: number, position: number, duration: number | null, state: PlayState, info: PlaybackInfo): Promise<ProgressAnswer> {
    return this.call('/api/progress', {
      method: 'POST',
      body: {
        itemId,
        position,
        ...(duration != null ? {duration} : {}),
        state,
        playId: info.playId,
        mode: info.mode,
        quality: info.quality ?? 'original',
      },
      timeoutMs: 10_000,
    });
  }

  /** Stops a conversion that's no longer needed. */
  async endSession(sessionId: string): Promise<void> {
    await this.call(`/api/hls/${encodeURIComponent(sessionId)}`, {method: 'DELETE', timeoutMs: 5_000});
  }

  async qualities(): Promise<Quality[]> {
    return (await this.get<{qualities?: Quality[]}>('/api/qualities')).qualities ?? [];
  }

  /** A WebVTT file the server made (its address carries its own token). */
  async text(path: string, timeoutMs = 15_000): Promise<string> {
    const base = this.deps.base();
    if (!base) throw new OfflineError();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.deps.fetch(joinUrl(base, path), {
        headers: requestHeaders({token: this.deps.token()}),
        signal: controller.signal,
      });
      if (!res.ok) throw new ApiError(res.status, `HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  /** The address of something on the current route (a stream, which carries its own token), or null offline. */
  url(path: string): string | null {
    const base = this.deps.base();
    return base ? joinUrl(base, path) : null;
  }

  // ---------- live TV (server/routes/livetv.js) ----------

  /** The guide for [from, to) in epoch seconds (the server rounds from down to the half hour; a day at most). */
  async guide(from: number, to: number): Promise<GuideResponse> {
    const g = await this.get<Partial<GuideResponse>>(`/api/livetv/guide?from=${from}&to=${to}`);
    return {
      from: g.from ?? from,
      to: g.to ?? to,
      now: g.now ?? Math.floor(Date.now() / 1000),
      channels: g.channels ?? [],
      events: (g.events ?? []).map(withTitle),
      canRecord: !!g.canRecord,
      canRecordSeries: !!g.canRecordSeries,
    };
  }

  async channels(): Promise<Channel[]> {
    return (await this.get<{channels?: Channel[]}>('/api/livetv/channels')).channels ?? [];
  }

  async nowAndNext(channel: string): Promise<NowNext> {
    const n = await this.get<NowNext>(`/api/livetv/channels/${encodeURIComponent(channel)}/now`);
    return {now: n.now ? withTitle(n.now) : null, next: n.next ? withTitle(n.next) : null};
  }

  /**
   * Starts a channel for this TV. previousSession: the channel being changed from, stopped by the server once the
   * new one has started (so its tuner is free, and the change doesn't count as a second stream).
   */
  async playLive(
    channel: string,
    quality: string,
    previousSession: string | null,
    volume: VolumeSettings | null = null,
  ): Promise<LivePlayInfo> {
    const info = await this.call<LivePlayInfo>(`/api/livetv/play/${encodeURIComponent(channel)}`, {
      method: 'POST',
      body: {quality, ...(volume ? {volume} : {}), ...(previousSession ? {previousSession} : {})},
      timeoutMs: 60_000,
    });
    return {
      ...info,
      now: info.now ? withTitle(info.now) : null,
      next: info.next ? withTitle(info.next) : null,
    };
  }

  /** Whether a live stream's playlist has its first seconds yet (it answers 404 "Not ready" until then). */
  async livePlaylistReady(path: string): Promise<boolean> {
    const base = this.deps.base();
    if (!base) throw new OfflineError();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    let status: number;
    let text: string;
    try {
      const res = await this.deps.fetch(joinUrl(base, path), {headers: requestHeaders({}), signal: controller.signal});
      if (res.ok) return true;
      status = res.status;
      text = await res.text().catch(() => '');
    } finally {
      clearTimeout(timer);
    }
    if (status === 404 && text.startsWith('Not ready')) return false;
    throw new ApiError(status, text.trim() || `The live stream stopped (${status})`);
  }

  /** The live player's heartbeat (every 10 s): playing | paused | stopped (stopped frees the tuner at once). */
  async liveProgress(playId: string, state: LiveState): Promise<void> {
    await this.call('/api/livetv/progress', {method: 'POST', body: {playId, state}, timeoutMs: 10_000});
  }

  async record(eventId: number): Promise<{dvrUuid?: string | null}> {
    return this.call('/api/livetv/record', {method: 'POST', body: {eventId}, timeoutMs: 30_000});
  }

  /** Every episode of a guide entry's show on its channel, from now on. already: this account had one. */
  async recordSeries(eventId: number): Promise<{uuid?: string | null; already?: boolean}> {
    return this.call('/api/livetv/series', {method: 'POST', body: {eventId}, timeoutMs: 30_000});
  }

  /** Ends a series recording: what it had scheduled goes; what's recording or recorded stays. */
  async cancelSeries(uuid: string): Promise<void> {
    await this.call(`/api/livetv/series/${encodeURIComponent(uuid)}/cancel`, {method: 'POST', timeoutMs: 30_000});
  }

  /**
   * action: cancel (a scheduled recording; one a series recording made is skipped) | record (one that was skipped) |
   * stop (one that's recording now).
   */
  async changeRecording(dvrUuid: string, action: 'cancel' | 'record' | 'stop'): Promise<void> {
    await this.call(`/api/livetv/recordings/${encodeURIComponent(dvrUuid)}/${action}`, {
      method: 'POST',
      timeoutMs: 30_000,
    });
  }

  // ---------- the phone remote (server/remote.js), this TV's side ----------

  /** What this TV offers a phone now (its tracks and volume; null: nothing plays). */
  async remoteStatus(controls: RemoteControls | null): Promise<void> {
    await this.call('/api/remote/status', {method: 'POST', body: controls ?? {}, timeoutMs: 15_000});
  }

  /** This TV's answer to a phone's command (null problem: done). */
  async remoteDone(commandId: string, problem: string | null): Promise<void> {
    await this.call(`/api/remote/commands/${encodeURIComponent(commandId)}/done`, {
      method: 'POST',
      body: problem == null ? {ok: true} : {ok: false, problem},
      timeoutMs: 15_000,
    });
  }

  // ---------- plumbing ----------

  /**
   * A signed-in call over the current route. A 401 means this device was signed out at Reelhouse; no answer at all
   * means the route may have gone, so it's looked for again.
   */
  async call<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const base = this.deps.base();
    if (!base) throw new OfflineError();
    try {
      return await requestJson<T>(this.deps.fetch, joinUrl(base, path), {...opts, token: this.deps.token()});
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) this.deps.onUnauthorized?.();
      if (e instanceof NetworkError) this.deps.onUnreachable?.();
      throw e;
    }
  }

  get<T>(path: string): Promise<T> {
    return this.call<T>(path);
  }
}

/** A guide entry with a title, as the Android app's model defaults it. */
function withTitle(p: Programme): Programme {
  return p.title ? p : {...p, title: 'Untitled'};
}
