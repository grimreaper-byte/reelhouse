import {
  chooseRoute,
  firstReachable,
  HOME_TIMEOUT_MS,
  isPairedServer,
  planRoute,
  Prober,
  renamedTo,
  TUNNEL_TIMEOUT_MS,
  UNREACHABLE,
  WEB_TIMEOUT_MS,
} from '../src/connection/route';
import {fakeEngine, FakeTunnel, TUNNEL} from './fakeTunnel';

/** A prober that answers after a delay per address (true, false or a thrown error). */
function prober(answers: Record<string, {after: number; ok: boolean | 'throw'}>) {
  const asked: [string, number][] = [];
  const p: Prober = (base, timeoutMs) => {
    asked.push([base, timeoutMs]);
    const a = answers[base];
    if (!a) return Promise.resolve(false);
    return new Promise((resolve, reject) =>
      setTimeout(() => (a.ok === 'throw' ? reject(new Error('boom')) : resolve(a.ok)), a.after),
    );
  };
  return {p, asked};
}

describe('firstReachable', () => {
  it('gives the first address to answer, not the first listed', async () => {
    const {p} = prober({a: {after: 30, ok: true}, b: {after: 5, ok: true}});
    expect(await firstReachable(['a', 'b'], 1000, p)).toBe('b');
  });

  it('waits past addresses that answer no or fail', async () => {
    const {p} = prober({a: {after: 1, ok: false}, b: {after: 2, ok: 'throw'}, c: {after: 10, ok: true}});
    expect(await firstReachable(['a', 'b', 'c'], 1000, p)).toBe('c');
  });

  it('gives null when none answers, or there are none', async () => {
    const {p} = prober({a: {after: 1, ok: false}, b: {after: 2, ok: 'throw'}});
    expect(await firstReachable(['a', 'b'], 1000, p)).toBeNull();
    expect(await firstReachable([], 1000, p)).toBeNull();
  });
});

describe('chooseRoute', () => {
  const home = 'http://192.168.0.3:8484';
  const web = 'https://home.example.com';

  it('takes the home address when it answers, with the home time limit', async () => {
    const {p, asked} = prober({[home]: {after: 1, ok: true}, [web]: {after: 1, ok: true}});
    expect(await chooseRoute([web, home], p)).toEqual({kind: 'home', baseUrl: home});
    expect(asked).toEqual([[home, HOME_TIMEOUT_MS]]);
  });

  it('falls back to the web address away from home', async () => {
    const {p, asked} = prober({[home]: {after: 1, ok: false}, [web]: {after: 1, ok: true}});
    expect(await chooseRoute([home, web], p)).toEqual({kind: 'web', baseUrl: web});
    expect(asked).toContainEqual([web, WEB_TIMEOUT_MS]);
  });

  it('gives null when nothing answers, after a second, longer try at home', async () => {
    const {p, asked} = prober({});
    expect(await chooseRoute([home, web], p)).toBeNull();
    expect(asked).toEqual([
      [home, HOME_TIMEOUT_MS],
      [web, WEB_TIMEOUT_MS],
      [home, WEB_TIMEOUT_MS],
    ]);
  });

  it('takes a slow home answer when the web address fails too', async () => {
    let tries = 0;
    const p: Prober = async (base, timeoutMs) => base === home && ++tries === 2 && timeoutMs === WEB_TIMEOUT_MS;
    expect(await chooseRoute([home, web], p)).toEqual({kind: 'home', baseUrl: home});
  });
});

describe('isPairedServer', () => {
  it('needs an answer from Reelhouse (a version)', () => {
    expect(isPairedServer(null, {})).toBe(false);
    expect(isPairedServer(null, {version: '0.29.1'})).toBe(true);
  });

  it('checks the id when both know it', () => {
    expect(isPairedServer('abc', {version: '1', id: 'abc'})).toBe(true);
    expect(isPairedServer('abc', {version: '1', id: 'xyz'})).toBe(false);
    expect(isPairedServer('abc', {version: '1'})).toBe(false);
  });
});

describe('renamedTo', () => {
  it('gives the new name only when it changed', () => {
    expect(renamedTo('my-server', {name: 'My-Server'})).toBe('My-Server');
    expect(renamedTo('my-server', {name: ' my-server '})).toBeNull();
    expect(renamedTo('my-server', {name: ''})).toBeNull();
    expect(renamedTo('my-server', {})).toBeNull();
  });
});

describe('planRoute (with the app tunnel)', () => {
  const HOME = 'http://192.168.0.3:8484';
  const WEB = 'https://home.example.com';
  const profile = {urls: [HOME, WEB], tunnel: TUNNEL};

  it('takes home first, stopping a tunnel left running', async () => {
    const {engine, started} = fakeEngine();
    const running = await engine.start(TUNNEL);
    const {p} = prober({[HOME]: {after: 1, ok: true}});
    const choice = await planRoute(profile, running, engine, p);
    expect(choice).toEqual({route: {kind: 'home', baseUrl: HOME}, tunnel: null, problem: null});
    expect(started[0].stopped).toBe(true);
  });

  it('starts the tunnel when home is out of reach, before the web address', async () => {
    const {engine, started} = fakeEngine();
    const {p, asked} = prober({'http://127.0.0.1:40001/secret1': {after: 1, ok: true}, [WEB]: {after: 1, ok: true}});
    const choice = await planRoute(profile, null, engine, p);
    expect(choice.route).toEqual({kind: 'tunnel', baseUrl: 'http://127.0.0.1:40001/secret1'});
    expect(choice.tunnel).toBe(started[0]);
    expect(started[0].settings).toBe(TUNNEL);
    expect(asked).toEqual([
      [HOME, HOME_TIMEOUT_MS],
      ['http://127.0.0.1:40001/secret1', TUNNEL_TIMEOUT_MS],
    ]);
  });

  it('reuses a running tunnel with a fresh socket, looking its endpoint up again', async () => {
    const {engine, started} = fakeEngine();
    const running = (await engine.start(TUNNEL)) as FakeTunnel;
    running.endpoint = 'stale';
    const {p} = prober({[running.baseUrl]: {after: 1, ok: true}});
    const choice = await planRoute(profile, running, engine, p);
    expect(choice.tunnel).toBe(running);
    expect(started).toHaveLength(1);
    expect(running.rebinds).toBe(1);
    expect(running.endpoint).toBe(TUNNEL.endpoint);
  });

  it("stops a tunnel Reelhouse doesn't answer through, and takes the web address", async () => {
    const {engine, started} = fakeEngine();
    const {p} = prober({[WEB]: {after: 1, ok: true}});
    const choice = await planRoute(profile, null, engine, p);
    expect(choice).toEqual({route: {kind: 'web', baseUrl: WEB}, tunnel: null, problem: null});
    expect(started[0].stopped).toBe(true);
  });

  it('says why when nothing works', async () => {
    const {p} = prober({});
    expect((await planRoute(profile, null, fakeEngine().engine, p)).problem).toBe(
      "Reelhouse didn't answer through the app tunnel",
    );
    expect((await planRoute(profile, null, fakeEngine({failStart: 'bad key'}).engine, p)).problem).toBe(
      "The app tunnel couldn't start: bad key",
    );
    expect((await planRoute({urls: [HOME]}, null, fakeEngine().engine, p)).problem).toBe(UNREACHABLE);
  });

  it('goes without the tunnel when not set up or with no engine, stopping one left over', async () => {
    const {engine, started} = fakeEngine();
    const running = await engine.start(TUNNEL);
    const {p} = prober({[WEB]: {after: 1, ok: true}});
    expect((await planRoute({urls: [HOME, WEB]}, running, engine, p)).route?.kind).toBe('web');
    expect(started[0].stopped).toBe(true);
    expect((await planRoute(profile, null, null, p)).route?.kind).toBe('web');
  });
});
