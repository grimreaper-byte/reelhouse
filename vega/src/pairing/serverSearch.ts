// A pairing code or a password typed on the TV (android/.../ui/pair/PairViewModel.kt's findFor): looks for Reelhouse on
// this network first, so its address needn't be typed. With several, asks which; with none (or no way to look), the
// form asks for the address too. The screen follows `onStep`; signing in itself is Pairer.pairWithCode or signIn.

import {FoundServer, LOOK_MS, Looker} from './discovery';

export type SearchStep =
  | {kind: 'looking'}
  | {kind: 'servers'; servers: FoundServer[]}
  /** What's typed goes to `server`; null: its address is typed too. */
  | {kind: 'form'; server: FoundServer | null; error: string | null};

export const NOTHING_FOUND = "Reelhouse didn't answer on this network. Type its address too.";

export class ServerSearch {
  /** Each start, pick, typed address or cancel takes a new number; a look for an older one is dropped. */
  private generation = 0;

  constructor(
    private readonly looker: Looker | null,
    private readonly onStep: (step: SearchStep) => void,
  ) {}

  async start(): Promise<void> {
    const gen = ++this.generation;
    if (!this.looker) {
      this.onStep({kind: 'form', server: null, error: null});
      return;
    }
    this.onStep({kind: 'looking'});
    const found = await this.looker(LOOK_MS).catch(() => [] as FoundServer[]);
    if (gen !== this.generation) return;
    if (found.length > 1) this.onStep({kind: 'servers', servers: found});
    else this.onStep({kind: 'form', server: found[0] ?? null, error: found.length ? null : NOTHING_FOUND});
  }

  /** One of several, picked. */
  pick(server: FoundServer): void {
    this.generation++;
    this.onStep({kind: 'form', server, error: null});
  }

  /** The form is for another Reelhouse than the one found: its address is typed too. */
  typeAddress(): void {
    this.generation++;
    this.onStep({kind: 'form', server: null, error: null});
  }

  /** Back, or the screen went: a look still going is dropped. */
  cancel(): void {
    this.generation++;
  }
}
