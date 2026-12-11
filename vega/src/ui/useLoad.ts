// Loading a screen's data: once there's a route to Reelhouse, again when the route changes (home ↔ web address), and
// quietly again when the screen comes back on top (Back from a film's page: what was watched there shows), as the
// Android app's screens follow Reelhouse's change events. The data stays while it reloads.

import {useCallback, useEffect, useRef, useState} from 'react';
import {errorText} from '../api/http';
import {useScreen} from '../focus/screenFocus';
import {useConnection} from '../services';

export {errorText};

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Loads again (Try again); quiet keeps what's showing until the answer is there. */
  reload: (quiet?: boolean) => void;
}

/** What to say for a failed call. */

export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]): Loaded<T> {
  const conn = useConnection();
  const screen = useScreen();
  const base = conn.route?.baseUrl ?? null;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(load);
  latest.current = load;
  const generation = useRef(0);

  const run = useCallback((quiet: boolean) => {
    const mine = ++generation.current;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    latest
      .current()
      .then(d => {
        if (mine !== generation.current) return;
        setData(d);
        setError(null);
        setLoading(false);
      })
      .catch(e => {
        if (mine !== generation.current) return;
        // A quiet reload that fails keeps what's showing.
        if (!quiet) setError(errorText(e));
        setLoading(false);
      });
  }, []);

  // First load, and again for a new route or new inputs.
  useEffect(() => {
    if (!base) return;
    run(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, run, ...deps]);

  // Quietly again when the screen comes back on top.
  const wasActive = useRef(screen?.active ?? true);
  useEffect(() => {
    const active = screen?.active ?? true;
    if (active && !wasActive.current && base) run(true);
    wasActive.current = active;
  }, [screen?.active, base, run]);

  // Bumping the generation drops answers that arrive after the screen has gone.
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  return {data, error, loading: loading || (!base && data === null), reload: (quiet = false) => run(quiet)};
}
