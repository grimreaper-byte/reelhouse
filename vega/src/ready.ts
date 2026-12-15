// Tells Vega when the app can be used ("fully drawn"), which Amazon's start-up figures count to: after a start, once
// the boot screen has gone and the first screen shows something to use (Home's rows or a message, or the sign-in
// screen); and again each time the app comes back to the front, as Vega asks for a warm start.

export class ReadySignal {
  private booted = false;
  private shown = false;

  /** @param report Vega's performance.reportFullyDrawn for this app's root (not there on an older Vega). */
  constructor(private readonly report: () => void) {}

  /** The boot screen has gone. */
  bootGone(): void {
    if (this.booted) return;
    this.booted = true;
    if (this.shown) this.send();
  }

  /** A screen shows its content: the first time counts. */
  contentShown(): void {
    if (this.shown) return;
    this.shown = true;
    if (this.booted) this.send();
  }

  /** Back at the front, as it was left: nothing to wait for, unless it left before it was ready. */
  backInFront(): void {
    if (this.booted && this.shown) this.send();
  }

  private send(): void {
    try {
      this.report();
    } catch {
      // Only a measurement: never in the app's way.
    }
  }
}

/** Vega's call, by the root view's tag. */
export function reportFullyDrawn(rootTag: unknown): void {
  (globalThis as {performance?: {reportFullyDrawn?: (tag: unknown) => void}}).performance?.reportFullyDrawn?.(rootTag);
}
