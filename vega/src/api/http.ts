// One JSON request to Reelhouse, with the headers every call needs and a time limit.

import {APP_VERSION} from '../version';

/** Reelhouse answered with an error (its message, from {"error": "..."}, is meant for people). */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Reelhouse couldn't be reached at all (no answer, refused, timed out). */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

/** A call that needs a route while there is none. */
export class OfflineError extends Error {
  constructor() {
    super("Reelhouse can't be reached right now");
    this.name = 'OfflineError';
  }
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Signs the request in (Authorization: Bearer). */
  token?: string | null;
  timeoutMs?: number;
}

export const USER_AGENT = `Reelhouse-Vega/${APP_VERSION}`;

/** The headers for a request: X-Requested-With always (Reelhouse refuses changes without it), a JSON body's type. */
export function requestHeaders(opts: RequestOptions): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'reelhouse',
    'User-Agent': USER_AGENT,
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  return headers;
}

/** Sends a request and reads its JSON answer; throws ApiError for an error answer, NetworkError for none. */
export async function requestJson<T>(fetchFn: FetchFn, url: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 30_000;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let res: Response;
  let text: string;
  try {
    res = await fetchFn(url, {
      method,
      headers: requestHeaders(opts),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : method === 'GET' ? undefined : '{}',
      signal: controller.signal,
    });
    text = await res.text();
  } catch (e) {
    if (timedOut) throw new NetworkError(`No answer within ${Math.max(1, Math.round(timeoutMs / 1000))} s`);
    throw new NetworkError(e instanceof Error && e.message ? e.message : 'network error');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ApiError(res.status, errorMessage(text) ?? `Reelhouse answered ${res.status}`);
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(res.status, "Reelhouse's answer couldn't be read");
  }
}

function errorMessage(text: string): string | null {
  try {
    const body = JSON.parse(text);
    return typeof body?.error === 'string' && body.error ? body.error : null;
  } catch {
    return null;
  }
}

/** What to tell the person about a failed call. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError || e instanceof OfflineError) return e.message;
  if (e instanceof NetworkError) return "Reelhouse couldn't be reached";
  return e instanceof Error && e.message ? e.message : 'Something went wrong';
}
