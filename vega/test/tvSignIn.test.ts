// "Sign in with your phone": reading the network look's answers, the pairer's code steps, and the TV's runner.
import {ReelhouseApi} from '../src/api/reelhouse';
import {Timers} from '../src/connection/connection';
import {nativeLooker, parseAnswer, parseAnswers} from '../src/pairing/discovery';
import {Pairer, PairingError, TvCodeExpired} from '../src/pairing/pairer';
import {NOTHING_ANSWERED, TvSignIn, TvSignInStep} from '../src/pairing/tvSignIn';
import {ServerProfile} from '../src/store/profileStore';
import {fakeFetch, FakeAnswer} from './fakeFetch';
import {fakeEngine} from './fakeTunnel';

const BASE = 'http://192.168.0.3:8484';
const SERVER = {id: 'srv-1', name: 'Home Reelhouse', version: '0.30.0'};
const TUNNEL_ANSWER = {
  endpoint: 'home.example.net:51821',
  publicKey: 'spub=',
  presharedKey: 'psk=',
  address: '10.78.0.9',
  url: 'http://10.78.0.1',
};
// expiresAt is the server's clock (here far behind the TV's, 1_700_000_000_000): the TV goes by expiresIn.
const STARTED = {code: 'K7M-4QX', poll: 'secret-poll', expiresAt: 600_000, expiresIn: 600, interval: 2, server: SERVER};

describe('discovery answers', () => {
  it('reads an answer as the address that answered at its port', () => {
    expect(parseAnswer('192.168.0.3', '{"reelhouse":1,"id":"abc","name":"Home","version":"1","port":8484}')).toEqual({
      id: 'abc',
      name: 'Home',
      version: '1',
      base: 'http://192.168.0.3:8484',
    });
    expect(parseAnswer('192.168.0.3', '{"reelhouse":1,"id":"abc","port":9000}')?.name).toBe('Reelhouse');
  });

  it('ignores anything else', () => {
    expect(parseAnswer('192.168.0.3', 'hello')).toBeNull();
    expect(parseAnswer('192.168.0.3', '{"reelhouse":2,"id":"abc","port":8484}')).toBeNull();
    expect(parseAnswer('192.168.0.3', '{"reelhouse":1,"id":"","port":8484}')).toBeNull();
    expect(parseAnswer('192.168.0.3', '{"reelhouse":1,"id":"abc","port":70000}')).toBeNull();
    expect(parseAnswer('evil.example/x', '{"reelhouse":1,"id":"abc","port":8484}')).toBeNull();
  });

  it('keeps each Reelhouse once, and a failed look is nothing found', async () => {
    const one = '{"reelhouse":1,"id":"abc","port":8484}';
    const json = JSON.stringify([
      {from: '192.168.0.3', text: one},
      {from: '192.168.0.3', text: one},
      {from: '192.168.0.9', text: '{"reelhouse":1,"id":"def","name":"Other","port":8484}'},
      {from: '192.168.0.10', text: 'nope'},
    ]);
    expect(parseAnswers(json).map(s => s.id)).toEqual(['abc', 'def']);
    expect(parseAnswers('{"error":"no network"}')).toEqual([]);
    expect(parseAnswers('not json')).toEqual([]);
    const look = nativeLooker({discover: async () => json});
    expect((await look!(100)).length).toBe(2);
    expect(nativeLooker(null)).toBeNull();
  });
});

function setUp(poll: FakeAnswer | ((n: number) => FakeAnswer), engine = fakeEngine()) {
  let polls = 0;
  const {fetch, calls} = fakeFetch({
    [`GET ${BASE}/api/server`]: {body: SERVER},
    [`POST ${BASE}/api/auth/tv-code`]: {body: STARTED},
    [`POST ${BASE}/api/auth/tv-code/poll`]: () => (typeof poll === 'function' ? poll(++polls) : poll),
  });
  const api = new ReelhouseApi({fetch, base: () => null, token: () => null});
  return {pairer: new Pairer(api, 'Amazon AFTCA002', () => 1_700_000_000_000, engine.engine), calls};
}

const APPROVED = {status: 'approved', token: 'tv-tok', user: {id: 1, username: 'tester'}, tunnel: TUNNEL_ANSWER};

describe('Pairer TV codes', () => {
  it("asks for a code with this TV's public key only, and signs in once approved, with its own tunnel key", async () => {
    const {pairer, calls} = setUp(n => (n === 1 ? {body: {status: 'waiting'}} : {body: APPROVED}));
    const wait = await pairer.startTvCode('192.168.0.3');
    expect(wait).toMatchObject({
      base: BASE,
      code: 'K7M-4QX',
      poll: 'secret-poll',
      expiresAt: 1_700_000_600_000,
      intervalMs: 2000,
      serverName: 'Home Reelhouse',
    });
    const asked = calls.find(c => c.url.endsWith('/api/auth/tv-code'))!;
    expect(asked.body).toEqual({device: 'Amazon AFTCA002', publicKey: expect.any(String)});
    expect(JSON.stringify(asked.body)).not.toContain(wait.privateKey!);
    expect(await pairer.checkTvCode(wait)).toBeNull();
    const profile = (await pairer.checkTvCode(wait))!;
    expect(profile.token).toBe('tv-tok');
    expect(profile.user.username).toBe('tester');
    expect(profile.serverId).toBe('srv-1');
    expect(profile.urls).toEqual([BASE]);
    expect(profile.tunnel).toMatchObject({address: '10.78.0.9', privateKey: wait.privateKey});
    expect(
      calls.filter(c => c.url.endsWith('/poll')).every(c => (c.body as {poll: string}).poll === 'secret-poll'),
    ).toBe(true);
  });

  it('says when the code ran out, and refuses an approval without a sign-in', async () => {
    const {pairer} = setUp(n => (n === 1 ? {body: {status: 'expired'}} : {body: {status: 'approved'}}));
    const wait = await pairer.startTvCode(BASE);
    await expect(pairer.checkTvCode(wait)).rejects.toBeInstanceOf(TvCodeExpired);
    await expect(pairer.checkTvCode(wait)).rejects.toBeInstanceOf(PairingError);
  });

  it('without the tunnel module, asks without a key and keeps no tunnel', async () => {
    const {fetch, calls} = fakeFetch({
      [`GET ${BASE}/api/server`]: {body: SERVER},
      [`POST ${BASE}/api/auth/tv-code`]: {body: STARTED},
      [`POST ${BASE}/api/auth/tv-code/poll`]: {body: APPROVED},
    });
    const pairer = new Pairer(new ReelhouseApi({fetch, base: () => null, token: () => null}), 'TV', Date.now, null);
    const wait = await pairer.startTvCode(BASE);
    expect(calls[1].body).toEqual({device: 'TV'});
    expect((await pairer.checkTvCode(wait))!.tunnel).toBeUndefined();
  });
});

/** Timers that run only when told to. */
function manualTimers() {
  let queue: Array<{fn: () => void; handle: number}> = [];
  let n = 0;
  const timers: Timers = {
    setTimeout: fn => {
      queue.push({fn, handle: ++n});
      return n;
    },
    clearTimeout: h => {
      queue = queue.filter(q => q.handle !== h);
    },
  };
  const tick = async () => {
    const due = queue;
    queue = [];
    due.forEach(q => q.fn());
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {timers, tick, pending: () => queue.length};
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('TvSignIn', () => {
  function runner(pairer: Pairer, found: Array<{id: string; name: string; version: string; base: string}> | null) {
    const steps: TvSignInStep[] = [];
    const saved: ServerProfile[] = [];
    const t = manualTimers();
    const looker = found ? async () => found : null;
    const sign = new TvSignIn(
      () => pairer,
      looker,
      async p => void saved.push(p),
      s => steps.push(s),
      t.timers,
      () => 1_700_000_000_000,
    );
    return {sign, steps, saved, ...t};
  }
  const HOME = {id: 'srv-1', name: 'Home Reelhouse', version: '1', base: BASE};

  it('one Reelhouse found: shows its code, waits, and saves the sign-in once approved', async () => {
    const {pairer} = setUp(n => (n < 3 ? {body: {status: 'waiting'}} : {body: APPROVED}));
    const r = runner(pairer, [HOME]);
    void r.sign.start(); // runs until approved
    await flush();
    expect(r.steps.map(s => s.kind)).toEqual(['looking', 'looking', 'code']);
    expect((r.steps[2] as {wait: {code: string}}).wait.code).toBe('K7M-4QX');
    await r.tick();
    await r.tick();
    expect(r.saved.length).toBe(0);
    await r.tick();
    expect(r.saved.length).toBe(1);
    expect(r.saved[0].token).toBe('tv-tok');
    expect(r.steps[r.steps.length - 1].kind).toBe('signedIn');
  });

  it('nothing found: asks for the address; several: which one', async () => {
    const {pairer} = setUp({body: {status: 'waiting'}});
    const none = runner(pairer, []);
    await none.sign.start();
    expect(none.steps[none.steps.length - 1]).toEqual({kind: 'address', error: NOTHING_ANSWERED});
    const several = runner(pairer, [HOME, {...HOME, id: 'other', base: 'http://192.168.0.9:8484'}]);
    await several.sign.start();
    expect(several.steps[several.steps.length - 1]).toMatchObject({kind: 'servers'});
    const noLook = runner(pairer, null);
    await noLook.sign.start();
    expect(noLook.steps).toEqual([{kind: 'address', error: null}]);
  });

  it('a code that ran out is replaced by a new one', async () => {
    const {pairer, calls} = setUp(n => (n === 1 ? {body: {status: 'expired'}} : {body: {status: 'waiting'}}));
    const r = runner(pairer, [HOME]);
    void r.sign.start();
    await flush();
    await r.tick();
    await flush();
    expect(calls.filter(c => c.url.endsWith('/api/auth/tv-code')).length).toBe(2);
    expect(r.steps.filter(s => s.kind === 'code').length).toBe(2);
  });

  it('an address where nothing answers says so', async () => {
    const {pairer} = setUp({body: {status: 'waiting'}});
    const r = runner(pairer, null);
    await r.sign.useAddress('192.168.0.77');
    expect(r.steps[r.steps.length - 1]).toMatchObject({
      kind: 'address',
      error: expect.stringContaining("didn't answer"),
    });
  });

  it('stops when cancelled: no more looks, nothing saved', async () => {
    const {pairer, calls} = setUp({body: APPROVED});
    const r = runner(pairer, [HOME]);
    void r.sign.start();
    await flush();
    expect(r.pending()).toBe(1);
    r.sign.cancel();
    await r.tick();
    await flush();
    expect(r.saved.length).toBe(0);
    expect(calls.filter(c => c.url.endsWith('/poll')).length).toBe(0);
    expect(r.pending()).toBe(0);
  });
});
