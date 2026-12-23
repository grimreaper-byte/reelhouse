// Finding Reelhouse on the home network (server/remote/discovery.js), for every way of signing in at home: the Go
// library sends the question as a broadcast (Vega's JavaScript has no UDP) and hands back the answers as they came;
// this reads them.

export interface FoundServer {
  id: string;
  name: string;
  version: string;
  /** Where to reach it: the address that answered, at the port it gave. */
  base: string;
}

/** How long to wait for answers. */
export const LOOK_MS = 1500;

interface Raw {
  from?: unknown;
  text?: unknown;
}

/** One answer from `from`, or null for anything else. */
export function parseAnswer(from: string, text: string): FoundServer | null {
  let a: {reelhouse?: unknown; id?: unknown; name?: unknown; version?: unknown; port?: unknown};
  try {
    a = JSON.parse(text);
  } catch {
    return null;
  }
  if (!a || a.reelhouse !== 1 || typeof a.id !== 'string' || !a.id) return null;
  const port = Number(a.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(from)) return null;
  return {
    id: a.id,
    name: typeof a.name === 'string' && a.name ? a.name : 'Reelhouse',
    version: typeof a.version === 'string' ? a.version : '',
    base: `http://${from}:${port}`,
  };
}

/** The Go library's answer ([{from, text}], or {"error"}): each Reelhouse once, in the order they answered. */
export function parseAnswers(json: string): FoundServer[] {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: FoundServer[] = [];
  for (const raw of list as Raw[]) {
    if (typeof raw?.from !== 'string' || typeof raw?.text !== 'string') continue;
    const s = parseAnswer(raw.from, raw.text);
    if (s && !out.some(o => o.id === s.id)) out.push(s);
  }
  return out;
}

/** Looks for waitMs and answers what it found. */
export type Looker = (waitMs: number) => Promise<FoundServer[]>;

/** The native module's look; null without the module (then the TV asks for the address). */
export function nativeLooker(native: {discover(waitMs: number): Promise<string>} | null): Looker | null {
  if (!native) return null;
  return async waitMs => parseAnswers(await native.discover(waitMs));
}
