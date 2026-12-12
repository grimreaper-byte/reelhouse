import {ReelhouseApi} from '../src/api/reelhouse';
import {
  ConnectionManager,
  ConnectionState,
  OFFLINE_RETRY_FIRST_MS,
  PAUSE_AFTER_MS,
  Timers,
} from '../src/connection/connection';
import {ProfileStore} from '../src/store/profileStore';
import {fakeFetch, FakeAnswer} from './fakeFetch';
import {fakeEngine, TUNNEL} from './fakeTunnel';
import {memoryStore, PROFILE} from './profileStore.test';

const HOME = 'http://192.168.0.3:8484';
const WEB = 'https://home.example.com';

/** Timers run by hand: the tests see what was scheduled and when. */
function manualTimers() {
  const pending: {fn: () => void; ms: number; id: number}[] = [];
  let next = 1;
  const timers: Timers = {
    setTimeout: (fn, ms) => {
      const id = next++;
      pending.push({fn, ms, id});
      return id;
    },
    clearTimeout: id => {
      const i = pending.findIndex(p => p.id === id);
      if (i >= 0) pending.splice(i, 1);
    },
  };
  return {timers, pending};
}

async function setup(answers: Record<string, FakeAnswer>, urls = [HOME, WEB]) {
  const {fetch, calls} = fakeFetch(answers);
  const store = new ProfileStore(memoryStore());
  let conn: ConnectionManager | null = null;
  const api = new ReelhouseApi({fetch, base: () => conn?.baseUrl ?? null, token: () => store.profile?.token ?? null});
  const {timers, pending} = manualTimers();
  conn = new ConnectionManager(store, api, timers);
  const states: ConnectionState[] = [];
  conn.subscribe(s => states.push(s));
  await store.save({...PROFILE, urls});
  await conn.reconnect(); // the save started a check; this waits for it
  return {conn, store, calls, pending, states};
}

const ok: FakeAnswer = {body: {id: 'srv-1', name: 'Home Reelhouse', version: '0.29.1'}};

describe('ConnectionManager', () => {
  it('connects at home once paired', async () => {
    const {conn, states} = await setup({[`GET ${HOME}/api/server`]: ok});
    expect(conn.current).toEqual({phase: 'connected', route: {kind: 'home', baseUrl: HOME}, problem: null});
    expect(conn.baseUrl).toBe(HOME);
    expect(states[0].phase).toBe('connecting');
  });

  it('uses the web address away from home', async () => {
    const {conn} = await setup({[`GET ${WEB}/api/server`]: ok});
    expect(conn.current.route).toEqual({kind: 'web', baseUrl: WEB});
  });

  it("won't take another Reelhouse at the home address", async () => {
    const {conn} = await setup({[`GET ${HOME}/api/server`]: {body: {id: 'someone-else', version: '0.29.1'}}});
    expect(conn.current.phase).toBe('offline');
  });

  it('looks again after 30 s while offline, doubling, and stops once connected', async () => {
    const answers: Record<string, FakeAnswer> = {};
    const {fetch} = fakeFetch(answers);
    const store = new ProfileStore(memoryStore());
    let conn: ConnectionManager | null = null;
    const api = new ReelhouseApi({fetch, base: () => conn?.baseUrl ?? null, token: () => null});
    const {timers, pending} = manualTimers();
    conn = new ConnectionManager(store, api, timers);
    await store.save(PROFILE);
    await conn.reconnect();
    expect(conn.current.phase).toBe('offline');
    expect(pending.map(p => p.ms)).toEqual([OFFLINE_RETRY_FIRST_MS]);

    pending.shift()!.fn();
    await conn.reconnect();
    expect(pending.map(p => p.ms)).toEqual([OFFLINE_RETRY_FIRST_MS * 2]);

    answers[`GET ${HOME}/api/server`] = ok;
    pending.shift()!.fn();
    await conn.reconnect();
    expect(conn.current.phase).toBe('connected');
    expect(pending).toHaveLength(0);
  });

  it('follows a renamed Reelhouse', async () => {
    const {store} = await setup({[`GET ${HOME}/api/server`]: {body: {id: 'srv-1', name: 'My-Server', version: '1'}}});
    expect(store.profile?.serverName).toBe('My-Server');
  });

  it('signs out at Reelhouse and forgets the profile', async () => {
    const {conn, store, calls} = await setup({
      [`GET ${HOME}/api/server`]: ok,
      [`POST ${HOME}/api/auth/logout`]: {body: {ok: true}},
    });
    await conn.signOut();
    const logout = calls.find(c => c.url.endsWith('/api/auth/logout'))!;
    expect(logout.headers.Authorization).toBe(`Bearer ${PROFILE.token}`);
    expect(store.profile).toBeNull();
    expect(conn.current.phase).toBe('signedOut');
  });

  it("forgets the profile even when Reelhouse can't be told", async () => {
    const {conn, store} = await setup({[`GET ${HOME}/api/server`]: ok});
    await conn.signOut();
    expect(store.profile).toBeNull();
  });

  it("a call that can't reach Reelhouse looks for the route again: the web address, then offline", async () => {
    const answers: Record<string, FakeAnswer> = {
      [`GET ${HOME}/api/server`]: ok,
      [`GET ${WEB}/api/server`]: ok,
      [`GET ${HOME}/api/me`]: {status: 500, body: {error: 'Broken'}},
    };
    const {fetch, calls} = fakeFetch(answers);
    const store = new ProfileStore(memoryStore());
    let conn: ConnectionManager | null = null;
    const api = new ReelhouseApi({
      fetch,
      base: () => conn?.baseUrl ?? null,
      token: () => store.profile?.token ?? null,
      onUnreachable: () => conn?.recheck(),
    });
    const {timers, pending} = manualTimers();
    conn = new ConnectionManager(store, api, timers);
    const states: ConnectionState[] = [];
    conn.subscribe(s => states.push(s));
    await store.save({...PROFILE, urls: [HOME, WEB]});
    await conn.reconnect();
    expect(conn.baseUrl).toBe(HOME);
    const probes = () => calls.filter(c => c.url.endsWith('/api/server')).length;

    // Reelhouse answered with an error: it's there, so no new look.
    const before = probes();
    await expect(api.me()).rejects.toThrow('Broken');
    expect(probes()).toBe(before);

    // The home address stopped answering (the TV went elsewhere, or Reelhouse moved): the web address takes over,
    // without "connecting" on screen meanwhile.
    delete answers[`GET ${HOME}/api/server`];
    delete answers[`GET ${HOME}/api/me`];
    states.length = 0;
    let n = probes();
    await expect(api.me()).rejects.toThrow('Network request failed');
    expect(probes()).toBeGreaterThan(n); // the failed call started a look of its own
    await conn.reconnect(); // (joins it)
    expect(conn.current.route).toEqual({kind: 'web', baseUrl: WEB});
    expect(states.map(s => s.phase)).toEqual(['connected']);

    // Then that stops too: offline, looking again in 30 s.
    delete answers[`GET ${WEB}/api/server`];
    n = probes();
    await expect(api.me()).rejects.toThrow('Network request failed');
    expect(probes()).toBeGreaterThan(n);
    await conn.reconnect();
    expect(conn.current.phase).toBe('offline');
    expect(pending.map(p => p.ms)).toEqual([OFFLINE_RETRY_FIRST_MS]);

    // Offline, calls fail at once without another look.
    n = probes();
    await expect(api.me()).rejects.toThrow("can't be reached right now");
    expect(probes()).toBe(n);
  });

  it('stops quietly when signed out during a check, and checks the new profile when paired again', async () => {
    const answers: Record<string, FakeAnswer> = {[`GET ${HOME}/api/server`]: {hang: true}};
    const {fetch} = fakeFetch(answers);
    const store = new ProfileStore(memoryStore());
    let conn: ConnectionManager | null = null;
    const api = new ReelhouseApi({fetch, base: () => conn?.baseUrl ?? null, token: () => null});
    const {timers, pending} = manualTimers();
    conn = new ConnectionManager(store, api, timers);
    await store.save({...PROFILE, urls: [HOME]}); // a check starts, and hangs until its 2 s limit
    const check = conn.reconnect();
    await store.clear();
    expect(conn.current.phase).toBe('signedOut');
    answers[`GET ${HOME}/api/server`] = ok;
    await store.save({...PROFILE, urls: [HOME], token: 'tok-new'});
    await check;
    expect(conn.current).toEqual({phase: 'connected', route: {kind: 'home', baseUrl: HOME}, problem: null});
    expect(pending).toHaveLength(0);
  });
});

describe('ConnectionManager with the app tunnel', () => {
  const T1 = 'http://127.0.0.1:40001/secret1';
  const T2 = 'http://127.0.0.1:40002/secret2';
  const FRESH = {
    endpoint: 'new.example.com:51822',
    publicKey: 'server-pub',
    presharedKey: 'psk',
    address: '10.78.0.5',
    url: 'http://10.78.0.1',
  };

  async function setupTunnel(answers: Record<string, FakeAnswer>) {
    const {fetch, calls} = fakeFetch(answers);
    const store = new ProfileStore(memoryStore());
    let conn: ConnectionManager | null = null;
    const api = new ReelhouseApi({fetch, base: () => conn?.baseUrl ?? null, token: () => store.profile?.token ?? null});
    const {timers, pending} = manualTimers();
    const {engine, started} = fakeEngine();
    conn = new ConnectionManager(store, api, timers, engine);
    await store.save({...PROFILE, urls: [HOME, WEB], tunnel: TUNNEL});
    await conn.reconnect();
    return {conn, store, calls, pending, started, answers};
  }

  it("goes through the tunnel away from home, and takes Reelhouse's newer endpoint", async () => {
    const {conn, store, started} = await setupTunnel({
      [`GET ${T1}/api/server`]: ok,
      [`GET ${WEB}/api/server`]: ok,
      [`GET ${T1}/api/me/tunnel`]: {body: {tunnel: FRESH}},
    });
    expect(conn.current.route).toEqual({kind: 'tunnel', baseUrl: T1});
    expect(conn.baseUrl).toBe(T1);
    expect(store.profile?.tunnel).toEqual({...TUNNEL, endpoint: FRESH.endpoint});
    expect(started[0].endpoint).toBe(FRESH.endpoint);
    expect(conn.tunnelStatus()?.rxBytes).toBe(2_000_000);
  });

  it("keeps the stored settings when Reelhouse has none to give (an older Reelhouse, or the tunnel's off)", async () => {
    const {conn, store} = await setupTunnel({
      [`GET ${T1}/api/server`]: ok,
      [`GET ${T1}/api/me/tunnel`]: {status: 404, body: {error: 'Not found'}},
    });
    expect(conn.current.route?.kind).toBe('tunnel');
    expect(store.profile?.tunnel).toEqual(TUNNEL);
  });

  it('stops the tunnel on sign-out', async () => {
    const {conn, store, started} = await setupTunnel({[`GET ${T1}/api/server`]: ok});
    await store.clear();
    expect(started[0].stopped).toBe(true);
    expect(conn.tunnelStatus()).toBeNull();
    expect(conn.current.phase).toBe('signedOut');
  });

  it('has the tunnel stop itself a minute after the app leaves the screen, and looks again when back after that', async () => {
    const {conn, pending, started} = await setupTunnel({
      [`GET ${T1}/api/server`]: ok,
      [`GET ${T2}/api/server`]: ok,
    });
    conn.setForeground(false);
    expect(started[0].stopAfterMs).toBe(PAUSE_AFTER_MS);
    expect(pending).toEqual([]); // timed by the tunnel: Vega pauses JavaScript's timers in the background
    started[0].stopped = true; // the minute ran out
    conn.setForeground(true);
    expect(started[0].stopAfterMs).toBeNull();
    expect(conn.current.phase).toBe('connecting');
    await conn.reconnect();
    expect(conn.current.route).toEqual({kind: 'tunnel', baseUrl: T2});
  });

  it('keeps the tunnel when the app is back within the minute', async () => {
    const {conn, started} = await setupTunnel({[`GET ${T1}/api/server`]: ok});
    conn.setForeground(false);
    conn.setForeground(true);
    expect(started[0].stopAfterMs).toBeNull();
    expect(started[0].stopped).toBe(false);
    expect(started).toHaveLength(1);
    expect(conn.current.route).toEqual({kind: 'tunnel', baseUrl: T1});
  });

  it('leaves the tunnel for home once home answers', async () => {
    const {conn, started, answers} = await setupTunnel({[`GET ${T1}/api/server`]: ok});
    answers[`GET ${HOME}/api/server`] = ok;
    conn.recheck();
    await conn.reconnect();
    expect(conn.current.route).toEqual({kind: 'home', baseUrl: HOME});
    expect(started[0].stopped).toBe(true);
    expect(conn.tunnelStatus()).toBeNull();
  });

  it('a screen change at home leaves the connection alone', async () => {
    const {conn, pending, started} = await setupTunnel({[`GET ${HOME}/api/server`]: ok});
    expect(started).toHaveLength(0);
    conn.setForeground(false);
    conn.setForeground(true);
    expect(pending).toEqual([]);
    expect(conn.current.route?.kind).toBe('home');
  });
});
