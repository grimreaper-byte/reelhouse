// Waiting for a route to Reelhouse (the players, after a lost connection).

/** Waits for the connection to find a route (asking it to look again), up to a time. */
export function awaitRoute(
  connection: {
    baseUrl: string | null;
    reconnect(): Promise<void>;
    subscribe(l: (s: {phase: string}) => void): () => void;
  },
  timeoutMs: number,
): Promise<boolean> {
  if (connection.baseUrl) return Promise.resolve(true);
  connection.reconnect().catch(() => {});
  return new Promise(resolve => {
    let unsubscribe: () => void = () => {};
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(!!connection.baseUrl);
    }, timeoutMs);
    unsubscribe = connection.subscribe(state => {
      if (state.phase === 'connected' && connection.baseUrl) {
        clearTimeout(timer);
        unsubscribe();
        resolve(true);
      }
    });
  });
}
