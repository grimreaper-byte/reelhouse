// Reelhouse's API, as the Android app calls it (android/.../data/api/ReelhouseApi.kt). Calls made before there's a
// route (checking an address, pairing, signing in) take the address; the rest go to the current route's address.

import {joinUrl} from '../connection/addresses';
import {ApiError, FetchFn, OfflineError, requestHeaders, requestJson, RequestOptions} from './http';
import {
  Genre,
  PlaybackInfo,
  PlaybackRequest,
  PlayState,
  Quality,
  HomeResponse,
  ItemDetails,
  Library,
  LibraryItemsResponse,
  MeResponse,
  PersonPage,
  Related,
  SearchResults,
  ServerInfo,
  SignInResponse,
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
}

export class ReelhouseApi {
  constructor(private readonly deps: ApiDeps) {}

  // ---------- before a route exists ----------

  /** GET /api/server: answers without a sign-in, so it's also how an address is checked. */
  serverInfo(base: string, timeoutMs = 5000): Promise<ServerInfo> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/server'), {timeoutMs});
  }

  /** Redeems a pairing code (Your account → Apps and devices). No tunnel key: Vega can't run the tunnel. */
  pair(base: string, code: string, device: string): Promise<SignInResponse> {
    return requestJson(this.deps.fetch, joinUrl(base, '/api/auth/pair'), {
      method: 'POST',
      body: {code, device},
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

  /** Home's rows. channels=1: this app knows what a channel in Continue Watching is. */
  home(): Promise<HomeResponse> {
    return this.get('/api/hubs/home?channels=1');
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

  /** A cast member's page; fromItem is the movie or show they were picked from (it tells same-named people apart). */
  person(name: string, fromItem?: number | null): Promise<PersonPage> {
    return this.get(`/api/people?name=${encodeURIComponent(name)}${fromItem != null ? `&item=${fromItem}` : ''}`);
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
  async progress(itemId: number, position: number, duration: number | null, state: PlayState, info: PlaybackInfo): Promise<void> {
    await this.call('/api/progress', {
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

  // ---------- plumbing ----------

  /** A signed-in call over the current route. A 401 means this device was signed out at Reelhouse. */
  async call<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const base = this.deps.base();
    if (!base) throw new OfflineError();
    try {
      return await requestJson<T>(this.deps.fetch, joinUrl(base, path), {...opts, token: this.deps.token()});
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) this.deps.onUnauthorized?.();
      throw e;
    }
  }

  get<T>(path: string): Promise<T> {
    return this.call<T>(path);
  }
}
