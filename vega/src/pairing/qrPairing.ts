// "Pair with your phone (away from home)" on the TV (android/.../ui/pair/PairViewModel.kt's FromPhone): shows a QR code
// with this TV's address on the network and a one-time key; a phone signed in to Reelhouse scans it (Settings → Sign
// in a TV → Away from home? Scan the TV's QR code), makes a pairing for its own account and sends it here, sealed
// with the key (src/pairing/handoff.ts). The TV then pairs with it: through the app tunnel when Reelhouse isn't on
// this network, which is what makes it work away from home. The phone has to be on the same Wi-Fi as the TV. The
// screen follows `onStep`.

import {realTimers, Timers} from '../connection/connection';
import {ServerProfile} from '../store/profileStore';
import {Handoff} from './handoff';
import {Pairer, PairingError} from './pairer';
import {parsePairingLink} from './pairingLink';

export type QrPairingStep =
  | {kind: 'showing'; qr: string[]; address: string; expiresAt: number}
  | {kind: 'pairing'; from: string}
  | {kind: 'failed'; error: string}
  | {kind: 'expired'}
  | {kind: 'paired'};

/** How often the TV looks whether the phone's pairing has come (the Go library holds it meanwhile). */
export const LOOK_EVERY_MS = 1000;

export const NO_LISTENER = "This TV can't listen for a phone in this version of the app. Use another way to pair.";
export const NO_HOME_ADDRESS =
  "This TV has no address on a home network, so a phone can't reach it. Check that it's connected to Wi-Fi or a " +
  'network cable.';

export class QrPairing {
  /** Each start or cancel takes a new number; work for an older one stops. */
  private generation = 0;
  private sleeping: {handle: unknown; wake: () => void} | null = null;

  constructor(
    private readonly handoff: Handoff | null,
    private readonly pairer: () => Pairer,
    private readonly save: (profile: ServerProfile) => Promise<void>,
    private readonly onStep: (step: QrPairingStep) => void,
    /** This TV's name, as the phone shows it ("Pair “…”?"). */
    private readonly name: string,
    private readonly timers: Timers = realTimers,
    private readonly now: () => number = Date.now,
  ) {}

  /** Shows a new code and waits for a phone (a code already showing stops working). */
  start(): void {
    const gen = this.next();
    if (!this.handoff) {
      this.onStep({kind: 'failed', error: NO_LISTENER});
      return;
    }
    let started;
    try {
      started = this.handoff.start(this.name);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      this.onStep({
        kind: 'failed',
        error: /home network/.test(why) ? NO_HOME_ADDRESS : `This TV couldn't show a code: ${why}`,
      });
      return;
    }
    const expiresAt = this.now() + started.expiresInMs;
    this.onStep({kind: 'showing', qr: started.qr, address: started.address, expiresAt});
    void this.watch(gen, expiresAt);
  }

  /** Stops listening (the screen went, or Back). */
  cancel(): void {
    this.next();
  }

  private async watch(gen: number, expiresAt: number): Promise<void> {
    const handoff = this.handoff!;
    while (gen === this.generation) {
      await this.sleep(LOOK_EVERY_MS);
      if (gen !== this.generation) return;
      const taken = handoff.take();
      if (taken.state === 'arrived') {
        await this.pair(gen, taken.link, taken.from);
        return;
      }
      // The Go side stops by itself after its time; this TV's clock is the back-up.
      if (taken.state === 'closed' || this.now() > expiresAt + 5000) {
        handoff.stop();
        this.onStep({kind: 'expired'});
        return;
      }
    }
  }

  private async pair(gen: number, link: string, from: string): Promise<void> {
    this.onStep({kind: 'pairing', from});
    try {
      const profile = await this.pairer().pairWithLink(parsePairingLink(link));
      if (gen !== this.generation) return;
      this.onStep({kind: 'paired'});
      await this.save(profile); // the app switches to Home on its own
    } catch (e) {
      if (gen !== this.generation) return;
      this.onStep({
        kind: 'failed',
        error:
          e instanceof PairingError ? e.message : `Pairing failed: ${e instanceof Error ? e.message : String(e)}`,
      });
    }
  }

  private next(): number {
    if (this.sleeping) {
      this.timers.clearTimeout(this.sleeping.handle);
      this.sleeping.wake();
      this.sleeping = null;
    }
    this.handoff?.stop();
    return ++this.generation;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      const wake = () => resolve();
      const handle = this.timers.setTimeout(() => {
        this.sleeping = null;
        resolve();
      }, ms);
      this.sleeping = {handle, wake};
    });
  }
}
