import {ReelhouseApi} from '../src/api/reelhouse';
import {ConnectionManager, ConnectionState, OFFLINE_RETRY_FIRST_MS, Timers} from '../src/connection/connection';
import {ProfileStore} from '../src/store/profileStore';
import {fakeFetch, FakeAnswer} from './fakeFetch';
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
