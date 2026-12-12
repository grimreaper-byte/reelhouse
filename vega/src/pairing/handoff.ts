// The TV's listener for "Pair with your phone (away from home)": the Go library (tunnel/vega/handoff) through the
// Turbo Module (src/turbo-modules/RhTunnel.ts), as Vega's JavaScript can't listen on the network. It listens on the
// home network for a pairing link sealed with a key that only the QR code carries; the key stays in Go.

export interface HandoffStarted {
  /** Where the phone sends: this TV's home address and port. */
  address: string;
  /** The QR code's modules, a row a string ('1' dark), without the quiet zone. */
  qr: string[];
  expiresInMs: number;
}

export type HandoffTaken = {state: 'waiting'} | {state: 'arrived'; link: string; from: string} | {state: 'closed'};

export interface Handoff {
  /** Listens (stopping a listener already there); throws an Error saying why it can't. */
  start(name: string): HandoffStarted;
  take(): HandoffTaken;
  stop(): void;
}

interface NativeHandoff {
  handoffStart(name: string): string;
  handoffTake(): string;
  handoffStop(): void;
}

function read(json: string): Record<string, unknown> {
  try {
    const o = JSON.parse(json);
    return o && typeof o === 'object' ? o : {error: 'no answer'};
  } catch {
    return {error: 'no answer'};
  }
}

/** The Go library's listener, or null without the native module (tests, or a build without it). */
export function nativeHandoff(native: NativeHandoff | null): Handoff | null {
  if (!native) return null;
  return {
    start(name) {
      const o = read(native.handoffStart(name));
      if (typeof o.error === 'string') throw new Error(o.error);
      const qr = Array.isArray(o.qr) ? o.qr.filter((r): r is string => typeof r === 'string') : [];
      if (typeof o.address !== 'string' || qr.length === 0) throw new Error('no QR code');
      return {address: o.address, qr, expiresInMs: Number(o.expiresInMs) || 10 * 60_000};
    },
    take() {
      const o = read(native.handoffTake());
      if (o.state === 'arrived' && typeof o.link === 'string') {
        return {state: 'arrived', link: o.link, from: typeof o.from === 'string' ? o.from : ''};
      }
      return o.state === 'waiting' ? {state: 'waiting'} : {state: 'closed'};
    },
    stop() {
      native.handoffStop();
    },
  };
}
