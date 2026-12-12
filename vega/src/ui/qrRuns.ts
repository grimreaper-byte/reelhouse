// A QR code's rows ('1' dark, '0' light) as runs of one colour, so each row is drawn with a few views rather than one
// per module (src/ui/components/QrCode.tsx).

export interface QrRun {
  dark: boolean;
  length: number;
}

export function qrRuns(row: string): QrRun[] {
  const out: QrRun[] = [];
  for (const ch of row) {
    const dark = ch === '1';
    const last = out[out.length - 1];
    if (last && last.dark === dark) last.length++;
    else out.push({dark, length: 1});
  }
  return out;
}

/** The light border a QR code needs around it, in modules (the standard's quiet zone). */
export const QUIET_ZONE = 4;

/** Whole screen pixels per module, so its edges stay sharp: as big as fits in `maxPx`, at least 2. */
export function modulePixels(modules: number, maxPx: number): number {
  return Math.max(2, Math.floor(maxPx / (modules + 2 * QUIET_ZONE)));
}
