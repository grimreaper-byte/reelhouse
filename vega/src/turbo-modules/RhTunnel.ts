// The app tunnel's native module (kepler/turbo-modules/RhTunnel.cpp over the Go library in tunnel/vega): Reelhouse's
// own WireGuard tunnel inside the app, as the Android app runs it (tunnel/mobile). Every answer is JSON, with
// {"error": "…"} when something failed; src/tunnel/goTunnel.ts reads them. After changing this interface, make the
// C++ spec again (vega/README.md, "The app tunnel").
import type {KeplerTurboModule} from '@amazon-devices/keplerscript-turbomodule-api';
import {TurboModuleRegistry} from '@amazon-devices/keplerscript-turbomodule-api';

export interface RhTunnel extends KeplerTurboModule {
  /** {"privateKey", "publicKey"}: this TV's own WireGuard key pair. */
  generateKeyPair: () => string;
  /** {"publicKey"} for a private key. */
  publicKeyOf: (privateKey: string) => string;
  /** Brings the tunnel up (stopping one already running): {"proxyUrl"}, Reelhouse's address inside the app. */
  start: (configJson: string) => Promise<string>;
  /** Points the running tunnel at a new endpoint (host:port; a name is looked up again): {"ok": true}. */
  setEndpoint: (endpoint: string) => Promise<string>;
  /** A fresh UDP socket, for after the network changed: {"ok": true}. */
  rebind: () => string;
  /** {"running", "lastHandshake" (unix seconds, 0: none yet), "rxBytes", "txBytes", "endpoint", "lastError"}. */
  status: () => string;
  stop: () => void;
  /**
   * Stops the running tunnel after ms milliseconds, unless asked again first; a negative ms calls that off. A timer
   * in Go, as Vega pauses the app's JavaScript (and its timers) in the background.
   */
  stopAfter: (ms: number) => void;
  /**
   * Looks for Reelhouse on the home network for waitMs milliseconds (Vega's JavaScript has no UDP):
   * [{"from", "text"}], the answers as they came; src/pairing/discovery.ts reads them.
   */
  discover: (waitMs: number) => Promise<string>;
  /**
   * "Pair with your phone (away from home)": listens on the home network for a phone's pairing, sealed with a key
   * only the QR code carries (src/pairing/qrPairing.ts): {"address", "qr" (the code's rows, '1' dark),
   * "expiresInMs"}, or {"error"}.
   */
  handoffStart: (name: string) => string;
  /** {"state": "waiting"}, {"state": "arrived", "link", "from"} (once), or {"state": "closed"}. */
  handoffTake: () => string;
  /** Stops listening. */
  handoffStop: () => void;
}

/** null where the module isn't there (tests, or a build without it). */
export default TurboModuleRegistry.get<RhTunnel>('RhTunnel') ?? null;
