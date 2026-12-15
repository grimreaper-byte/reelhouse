// Works round a fault in Vega's networking (seen on a Fire TV Stick 4K Select, Vega OS 2.1, December 2026): when two
// answers arrive at the same moment, the app is handed only one of them. The other waits until something else happens
// on the network, or for Vega's own one-second timer: a film then started a second late, its answer already there.
//
// So when one answer has come and another is still out a moment later, the network is given something to do: a request
// to a closed port on this TV, refused at once. Nothing leaves the TV. An answer that really is slow (Reelhouse is
// preparing a film) costs a few of these and no more.

/** How long an answer may be out after another came, before each poke (they get further apart, then stop). */
export const NUDGE_AFTER_MS = [40, 80, 160, 320];

/** Nothing listens on port 1. */
export const NUDGE_URL = 'http://127.0.0.1:1/';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** fetch, with the poke for answers left lying. */
export function nudgedFetch(fetchIt: Fetch, nudge: () => void = () => void fetchIt(NUDGE_URL).catch(() => {})): Fetch {
  let out = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const wait = (n: number) => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (out === 0 || n >= NUDGE_AFTER_MS.length) return;
    timer = setTimeout(() => {
      timer = null;
      nudge();
      wait(n + 1);
    }, NUDGE_AFTER_MS[n]);
  };
  const finished = () => {
    out--;
    wait(0);
  };

  return (url, init) => {
    out++;
    const answer = fetchIt(url, init);
    answer.then(finished, finished);
    return answer;
  };
}
