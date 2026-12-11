// A stand-in for fetch: answers by "METHOD url", records every call.

import {FetchFn} from '../src/api/http';

export interface FakeAnswer {
  status?: number;
  body?: unknown;
  /** Throw instead of answering (no network). */
  fail?: string;
  /** Never answer (until aborted). */
  hang?: boolean;
}

export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export function fakeFetch(answers: Record<string, FakeAnswer | ((call: Call) => FakeAnswer)>) {
  const calls: Call[] = [];
  const fetch: FetchFn = (url, init) => {
    const method = init.method ?? 'GET';
    const call: Call = {
      method,
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const entry = answers[`${method} ${url}`];
    const answer = typeof entry === 'function' ? entry(call) : entry;
    if (!answer) return Promise.reject(new Error(`Network request failed (${method} ${url})`));
    if (answer.fail) return Promise.reject(new Error(answer.fail));
    if (answer.hang) {
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
      });
    }
    const status = answer.status ?? 200;
    const text = answer.body === undefined ? '' : typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    return Promise.resolve({ok: status >= 200 && status < 300, status, text: async () => text} as Response);
  };
  return {fetch, calls};
}
