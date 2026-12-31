// Asking about a file without holding everyone up. A network drive that has gone away can take minutes to say so
// (Windows gave up after 147 seconds), and the plain fs.existsSync stops the whole server for that long. Asking in the
// background isn't enough by itself: Node has only four threads for files (and for checking passwords), so four people
// asking about a lost drive would stop those too. So each drive is asked one thing at a time while it hasn't answered,
// and nobody waits longer than they said they would.
import fs from 'node:fs';
import path from 'node:path';

// Long enough for a sleeping disk to wake up, shorter than the apps wait for an answer.
export const DRIVE_WAIT_MS = 20 * 1000;

let mounts = { at: 0, points: [] };

/** Where drives and shares are mounted, on Linux (read from memory: a lost share doesn't hold this up). */
function mountPoints() {
  if (Date.now() - mounts.at > 10000) {
    let points = [];
    try {
      points = fs.readFileSync('/proc/self/mounts', 'utf8').split('\n').map((line) => line.split(' ')[1]).filter(Boolean)
        .map((p) => p.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)))); // "\040" is a space
    } catch {
      // not Linux
    }
    mounts = { at: Date.now(), points };
  }
  return mounts.points;
}

/** The drive or share a file is on: "c:\", "\\nas\films\", or where it's mounted ("/media/films"). */
export function driveOf(file) {
  const full = path.resolve(file);
  if (process.platform === 'win32') return path.parse(full).root.toLowerCase();
  const points = mountPoints();
  if (!points.length) return /^\/Volumes\/[^/]+/.exec(full)?.[0] ?? '/'; // macOS
  let drive = '/';
  for (const p of points) if (p.length > drive.length && (full === p || full.startsWith(`${p}/`))) drive = p;
  return drive;
}

/** What [promise] gives, or null when that takes longer than [ms]. */
function within(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

const unanswered = new Map(); // drive → { since, answered: a promise of true }

/**
 * A file's or folder's fs.Stats, or null: it isn't there, or its drive didn't answer within [waitMs]. While a drive
 * hasn't answered an earlier question for that long, the answer is null straight away. ([stat]: for tests.)
 */
export async function statSoon(file, { waitMs = DRIVE_WAIT_MS, stat = fs.promises.stat } = {}) {
  if (!file) return null;
  const drive = driveOf(file);
  const earlier = unanswered.get(drive);
  if (earlier) {
    const left = earlier.since + waitMs - Date.now();
    if (left <= 0 || !(await within(earlier.answered, left))) return null;
  }
  const answer = stat(file).catch(() => null);
  if (!unanswered.has(drive)) {
    unanswered.set(drive, { since: Date.now(), answered: answer.then(() => true) });
    void answer.then(() => unanswered.delete(drive));
  }
  return within(answer, waitMs);
}
