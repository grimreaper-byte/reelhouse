// "Pair with your phone (away from home)": reading a pairing link, pairing with it at home and through the tunnel,
// the native listener's answers, the TV's runner, and drawing the QR code.
import {ReelhouseApi} from '../src/api/reelhouse';
import {Timers} from '../src/connection/connection';
import {Handoff, HandoffStarted, HandoffTaken, nativeHandoff} from '../src/pairing/handoff';
import {Pairer, PairingError} from '../src/pairing/pairer';
import {base64UrlBytes, isPairingLink, parsePairingLink, PairingPayload} from '../src/pairing/pairingLink';
import {NO_HOME_ADDRESS, NO_LISTENER, QrPairing, QrPairingStep} from '../src/pairing/qrPairing';
import {ServerProfile} from '../src/store/profileStore';
import {modulePixels, qrRuns} from '../src/ui/qrRuns';
import {fakeFetch, FakeAnswer} from './fakeFetch';
import {fakeEngine} from './fakeTunnel';

const BASE = 'http://192.168.0.3:8484';
const WEB = 'https://reelhouse.example.net';
const SERVER = {id: 'srv-1', name: 'Home Reelhouse', version: '0.30.0'};
const LINK_TUNNEL = {
  endpoint: 'home.example.net:51821',
  publicKey: 'spub=',
  privateKey: 'made-for-the-phone=',
  presharedKey: 'psk=',
  address: '10.78.0.7',
  url: 'http://10.78.0.1',
};
const SIGNED_IN = {token: 'tv-tok', user: {id: 2, username: 'tester'}, server: {name: 'Home Reelhouse'}};

/** A pairing link as the server makes one (server/pairing.js). */
function linkFor(payload: Record<string, unknown>): string {
  return 'reelhouse://pair?d=' + Buffer.from(JSON.stringify(payload)).toString('base64url');
}

const PAYLOAD = {
  v: 1,
  server: 'Dave’s Reelhouse ✓',
  id: 'srv-1',
  code: 'ABCD-EFGH',
  expiresAt: 600_000, // the server's clock, far behind the TV's
  urls: [BASE, WEB],
  tunnel: LINK_TUNNEL,
};

describe('pairing links', () => {
  it("reads the server's link, names in UTF-8 included", () => {
    const link = parsePairingLink(linkFor(PAYLOAD));
    expect(link).toEqual({...PAYLOAD, server: 'Dave’s Reelhouse ✓', tunnel: LINK_TUNNEL});
    expect(isPairingLink(`  ${linkFor(PAYLOAD)}\n`)).toBe(true);
    // Padded or plain base64 reads too, and a link from an older server without id or tunnel.
    const padded = 'reelhouse://pair?d=' + Buffer.from(JSON.stringify({code: 'X', urls: [BASE]})).toString('base64');
    expect(parsePairingLink(padded)).toMatchObject({v: 1, server: 'Reelhouse', id: null, code: 'X', tunnel: null});
  });

  it('refuses anything else in words for the person', () => {
    for (const bad of [
      'https://example.com/?d=abc',
      'reelhouse://pair-tv?a=1.2.3.4:5&k=x',
      'reelhouse://pair?x=1',
      'reelhouse://pair?d=!!!',
      'reelhouse://pair?d=' + Buffer.from('not json').toString('base64url'),
      linkFor({v: 1, urls: [BASE]}),
    ]) {
      expect(() => parsePairingLink(bad)).toThrow(PairingError);
    }
    expect(() => parsePairingLink(linkFor({...PAYLOAD, v: 2}))).toThrow(/newer Reelhouse/);
  });

  it('decodes base64url as Node does', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 62, 63]);
    expect(base64UrlBytes(bytes.toString('base64url'))).toEqual([...bytes]);
    expect(base64UrlBytes(bytes.toString('base64'))).toEqual([...bytes]);
    expect(base64UrlBytes('a')).toBeNull();
  });
});

function pairerWith(answers: Record<string, FakeAnswer>, engine = fakeEngine()) {
  const {fetch, calls} = fakeFetch(answers);
  const api = new ReelhouseApi({fetch, base: () => null, token: () => null});
  return {pairer: new Pairer(api, 'Amazon AFTCA002', () => 1_700_000_000_000, engine.engine), calls, engine};
}

const link = (over: Partial<PairingPayload> = {}): PairingPayload => ({...parsePairingLink(linkFor(PAYLOAD)), ...over});
const THROUGH = 'http://127.0.0.1:40001/secret1'; // the fake tunnel's first address

describe('Pairer.pairWithLink', () => {
  it("at home: pairs directly with this TV's own tunnel key, and keeps the link's addresses", async () => {
    const {pairer, calls, engine} = pairerWith({
      [`GET ${BASE}/api/server`]: {body: SERVER},
      [`POST ${BASE}/api/auth/pair`]: {body: {...SIGNED_IN, tunnel: {...LINK_TUNNEL, privateKey: undefined}}},
    });
    const profile = await pairer.pairWithLink(link());
    expect(engine.started).toHaveLength(0);
    expect(calls.find(c => c.url.endsWith('/api/auth/pair'))!.body).toEqual({
      code: 'ABCD-EFGH',
      device: 'Amazon AFTCA002',
      publicKey: 'tv-pub',
    });
    expect(profile).toMatchObject({serverId: 'srv-1', token: 'tv-tok', urls: [BASE, WEB]});
    // The TV's own private key, never the one Reelhouse made for the phone's pairing.
    expect(profile.tunnel).toMatchObject({privateKey: 'tv-priv', endpoint: 'home.example.net:51821'});
  });

  it('away: pairs through the tunnel with the key in the link, and stops the tunnel after', async () => {
    const {pairer, calls, engine} = pairerWith({
      [`GET ${BASE}/api/server`]: {body: {...SERVER, id: 'someone-else'}}, // another Reelhouse at that address
      [`GET ${THROUGH}/api/server`]: {body: SERVER},
      [`POST ${THROUGH}/api/auth/pair`]: {
        body: {...SIGNED_IN, tunnel: {...LINK_TUNNEL, privateKey: undefined, endpoint: 'new.example.net:51821'}},
      },
    });
    const profile = await pairer.pairWithLink(link());
    expect(engine.started).toHaveLength(1);
    expect(engine.started[0].settings).toMatchObject({privateKey: 'made-for-the-phone=', address: '10.78.0.7'});
    expect(engine.started[0].stopped).toBe(true);
    expect(calls.find(c => c.url.endsWith('/api/auth/pair'))!.body).toEqual({
      code: 'ABCD-EFGH',
      device: 'Amazon AFTCA002',
    });
    // The tunnel's address inside the app is never kept; the link's are.
    expect(profile.urls).toEqual([BASE, WEB]);
    expect(profile.tunnel).toMatchObject({privateKey: 'made-for-the-phone=', endpoint: 'new.example.net:51821'});
    expect(profile.serverName).toBe('Home Reelhouse');
  });

  it("away without the tunnel, or without its key, says what to do", async () => {
    const {pairer} = pairerWith({});
    await expect(pairer.pairWithLink(link({tunnel: null}))).rejects.toThrow(/its app tunnel is off/);
    await expect(pairer.pairWithLink(link({tunnel: {...LINK_TUNNEL, privateKey: null}}))).rejects.toThrow(
      /no tunnel key/,
    );
  });

  it("says so when Reelhouse doesn't answer through the tunnel, and stops it", async () => {
    const {pairer, engine} = pairerWith({});
    await expect(pairer.pairWithLink(link())).rejects.toThrow(/didn't answer through the tunnel/);
    expect(engine.started[0].stopped).toBe(true);
  });

  it("passes on Reelhouse's words for a used code", async () => {
    const {pairer, engine} = pairerWith({
      [`GET ${THROUGH}/api/server`]: {body: SERVER},
      [`POST ${THROUGH}/api/auth/pair`]: {status: 401, body: {error: 'That pairing code is wrong, already used or expired.'}},
    });
    await expect(pairer.pairWithLink(link())).rejects.toEqual(
      new PairingError('That pairing code is wrong, already used or expired.'),
    );
    expect(engine.started[0].stopped).toBe(true);
  });

  it("can't go through a tunnel without the tunnel's native module", async () => {
    const {fetch} = fakeFetch({});
    const pairer = new Pairer(new ReelhouseApi({fetch, base: () => null, token: () => null}), 'TV', Date.now, null);
    await expect(pairer.pairWithLink(link())).rejects.toThrow(/can only pair at home/);
  });
});

describe('the native listener', () => {
  it("reads the Go library's answers", () => {
    let answer = '{"address":"192.168.0.27:40123","qr":["101","010","101"],"expiresInMs":600000}';
    let stopped = 0;
    const h = nativeHandoff({handoffStart: () => answer, handoffTake: () => answer, handoffStop: () => stopped++})!;
    expect(h.start('TV')).toEqual({address: '192.168.0.27:40123', qr: ['101', '010', '101'], expiresInMs: 600000});
    answer = '{"error":"this TV has no address on a home network"}';
    expect(() => h.start('TV')).toThrow('this TV has no address on a home network');
    answer = '{"state":"arrived","link":"reelhouse://pair?d=x","from":"Pixel 10"}';
    expect(h.take()).toEqual({state: 'arrived', link: 'reelhouse://pair?d=x', from: 'Pixel 10'});
    answer = '{"state":"waiting"}';
    expect(h.take()).toEqual({state: 'waiting'});
    for (answer of ['{"state":"closed"}', 'nonsense', '{"state":"arrived"}']) expect(h.take()).toEqual({state: 'closed'});
    h.stop();
    expect(stopped).toBe(1);
    expect(nativeHandoff(null)).toBeNull();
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
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  return {timers, tick, pending: () => queue.length};
}

function fakeHandoff(opts: {failStart?: string} = {}) {
  const taken: HandoffTaken[] = [];
  const log: string[] = [];
  const handoff: Handoff = {
    start: name => {
      log.push(`start ${name}`);
      if (opts.failStart) throw new Error(opts.failStart);
      return {address: '192.168.0.27:40123', qr: ['111', '101', '111'], expiresInMs: 600_000} as HandoffStarted;
    },
    take: () => taken.shift() ?? {state: 'waiting'},
    stop: () => log.push('stop'),
  };
  return {handoff, taken, log};
}

function runner(handoff: Handoff | null, pairWithLink: (l: PairingPayload) => Promise<ServerProfile>) {
  const steps: QrPairingStep[] = [];
  const saved: ServerProfile[] = [];
  const clock = {now: 1_700_000_000_000};
  const t = manualTimers();
  const pairer = {pairWithLink} as unknown as Pairer;
  const qr = new QrPairing(
    handoff,
    () => pairer,
    async p => {
      saved.push(p);
    },
    s => steps.push(s),
    'Amazon AFTCA002',
    t.timers,
    () => clock.now,
  );
  return {qr, steps, saved, clock, ...t};
}

const PROFILE = {token: 'tv-tok'} as ServerProfile;

describe('QrPairing', () => {
  it("shows the code, waits, then pairs with the phone's link and saves it", async () => {
    const f = fakeHandoff();
    const got: PairingPayload[] = [];
    const r = runner(f.handoff, async l => {
      got.push(l);
      return PROFILE;
    });
    r.qr.start();
    expect(f.log).toEqual(['stop', 'start Amazon AFTCA002']);
    expect(r.steps).toEqual([
      {kind: 'showing', qr: ['111', '101', '111'], address: '192.168.0.27:40123', expiresAt: 1_700_000_600_000},
    ]);
    await r.tick(); // still waiting
    expect(r.steps).toHaveLength(1);
    f.taken.push({state: 'arrived', link: linkFor(PAYLOAD), from: 'Pixel 10'});
    await r.tick();
    expect(r.steps.slice(1)).toEqual([{kind: 'pairing', from: 'Pixel 10'}, {kind: 'paired'}]);
    expect(got[0].code).toBe('ABCD-EFGH');
    expect(r.saved).toEqual([PROFILE]);
    expect(r.pending()).toBe(0);
  });

  it("shows why pairing failed, and a link that isn't one", async () => {
    const f = fakeHandoff();
    const r = runner(f.handoff, async () => {
      throw new PairingError("Reelhouse didn't answer through the tunnel.");
    });
    r.qr.start();
    f.taken.push({state: 'arrived', link: linkFor(PAYLOAD), from: ''});
    await r.tick();
    expect(r.steps.at(-1)).toEqual({kind: 'failed', error: "Reelhouse didn't answer through the tunnel."});
    r.qr.start();
    f.taken.push({state: 'arrived', link: 'reelhouse://pair?d=!!', from: ''});
    await r.tick();
    expect(r.steps.at(-1)).toEqual({kind: 'failed', error: "That pairing link couldn't be read."});
    expect(r.saved).toHaveLength(0);
  });

  it('says when the code ran out (by the Go side, or by this clock)', async () => {
    const f = fakeHandoff();
    const r = runner(f.handoff, async () => PROFILE);
    r.qr.start();
    f.taken.push({state: 'closed'});
    await r.tick();
    expect(r.steps.at(-1)).toEqual({kind: 'expired'});
    r.qr.start();
    r.clock.now += 11 * 60_000;
    await r.tick();
    expect(r.steps.at(-1)).toEqual({kind: 'expired'});
    expect(f.log.at(-1)).toBe('stop');
    expect(r.pending()).toBe(0);
  });

  it('Back stops listening and drops a pairing that comes late', async () => {
    const f = fakeHandoff();
    let finish: (p: ServerProfile) => void = () => {};
    const r = runner(f.handoff, () => new Promise(res => (finish = res)));
    r.qr.start();
    f.taken.push({state: 'arrived', link: linkFor(PAYLOAD), from: 'Pixel 10'});
    await r.tick();
    r.qr.cancel();
    expect(f.log.at(-1)).toBe('stop');
    finish(PROFILE);
    await r.tick();
    expect(r.steps.at(-1)).toEqual({kind: 'pairing', from: 'Pixel 10'});
    expect(r.saved).toHaveLength(0);
  });

  it('without the listener, or a home address, says so', () => {
    const none = runner(null, async () => PROFILE);
    none.qr.start();
    expect(none.steps).toEqual([{kind: 'failed', error: NO_LISTENER}]);
    const r = runner(fakeHandoff({failStart: 'this TV has no address on a home network'}).handoff, async () => PROFILE);
    r.qr.start();
    expect(r.steps).toEqual([{kind: 'failed', error: NO_HOME_ADDRESS}]);
    expect(r.pending()).toBe(0);
  });
});

describe('drawing the QR code', () => {
  it('draws each row as runs of one colour', () => {
    expect(qrRuns('1110010')).toEqual([
      {dark: true, length: 3},
      {dark: false, length: 2},
      {dark: true, length: 1},
      {dark: false, length: 1},
    ]);
    expect(qrRuns('')).toEqual([]);
  });

  it('gives each module whole pixels, the quiet zone included', () => {
    expect(modulePixels(41, 400)).toBe(8); // 41 + 8 = 49 modules across 400 px
    expect(modulePixels(41, 50)).toBe(2); // never under 2
  });
});
