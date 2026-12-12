// "Sign in with your phone" on the TV (android/.../ui/pair/PairViewModel.kt's signInWithPhone): looks for Reelhouse
// on this network, asks it for a code, shows the code until a phone (or the web app) approves it, then saves the
// sign-in. A code that runs out is replaced, for as long as the screen shows it. The screen follows `onStep`.

import {realTimers, Timers} from '../connection/connection';
import {ServerProfile} from '../store/profileStore';
import {FoundServer, LOOK_MS, Looker} from './discovery';
import {Pairer, PairingError, TvCodeExpired, TvCodeWait} from './pairer';

export type TvSignInStep =
  | {kind: 'looking'; message: string}
  | {kind: 'servers'; servers: FoundServer[]}
  | {kind: 'address'; error: string | null}
  | {kind: 'code'; wait: TvCodeWait}
  | {kind: 'signedIn'};

export const NOTHING_ANSWERED = "Reelhouse didn't answer on this network. Type its address instead.";

export class TvSignIn {
  /** Each start, address or cancel takes a new number; work for an older one stops. */
  private generation = 0;
  private sleeping: {handle: unknown; wake: () => void} | null = null;

  constructor(
    private readonly pairer: () => Pairer,
    private readonly looker: Looker | null,
    private readonly save: (profile: ServerProfile) => Promise<void>,
    private readonly onStep: (step: TvSignInStep) => void,
    private readonly timers: Timers = realTimers,
    private readonly now: () => number = Date.now,
  ) {}

  /** Looks on the network: one Reelhouse → its code; several → which one; none (or no way to look) → the address. */
  async start(): Promise<void> {
    const gen = this.next();
    if (!this.looker) {
      this.onStep({kind: 'address', error: null});
      return;
    }
    this.onStep({kind: 'looking', message: 'Looking for Reelhouse on this network…'});
    const found = await this.looker(LOOK_MS).catch(() => [] as FoundServer[]);
    if (gen !== this.generation) return;
    if (found.length === 1) await this.useAddress(found[0].base, found[0].name);
    else if (found.length > 1) this.onStep({kind: 'servers', servers: found});
    else this.onStep({kind: 'address', error: NOTHING_ANSWERED});
  }

  /** Asks Reelhouse at `address` for a code and waits for a phone to approve it. */
  async useAddress(address: string, name?: string): Promise<void> {
    const gen = this.next();
    this.onStep({kind: 'looking', message: name ? `Asking ${name} for a code…` : 'Asking Reelhouse for a code…'});
    const pairer = this.pairer();
    for (;;) {
      let wait: TvCodeWait;
      try {
        wait = await pairer.startTvCode(address);
      } catch (e) {
        if (gen === this.generation) this.onStep({kind: 'address', error: errorText(e)});
        return;
      }
      if (gen !== this.generation) return;
      this.onStep({kind: 'code', wait});
      const profile = await this.waitForApproval(gen, pairer, wait);
      if (gen !== this.generation) return;
      if (profile) {
        this.onStep({kind: 'signedIn'});
        await this.save(profile); // the app switches to Home on its own
        return;
      }
      // Ran out: a new code.
    }
  }

  /** Stops looking and waiting (the screen went, or Back). */
  cancel(): void {
    this.next();
  }

  private next(): number {
    if (this.sleeping) {
      this.timers.clearTimeout(this.sleeping.handle);
      this.sleeping.wake();
      this.sleeping = null;
    }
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

  /** The profile once approved; null when the code ran out. A look that fails is tried again. */
  private async waitForApproval(gen: number, pairer: Pairer, wait: TvCodeWait): Promise<ServerProfile | null> {
    while (gen === this.generation && this.now() < wait.expiresAt + 5000) {
      await this.sleep(wait.intervalMs);
      if (gen !== this.generation) return null;
      try {
        const profile = await pairer.checkTvCode(wait);
        if (profile) return profile;
      } catch (e) {
        if (e instanceof TvCodeExpired) return null;
        // Reelhouse didn't answer this time: ask again at the next look.
      }
    }
    return null;
  }
}

function errorText(e: unknown): string {
  if (e instanceof PairingError) return e.message;
  return `Reelhouse didn't give a code: ${e instanceof Error ? e.message : String(e)}`;
}
