import {ReelhouseApi} from '../src/api/reelhouse';
import {cleanCode, codeReady, Pairer, PairingError} from '../src/pairing/pairer';
import {TunnelEngine} from '../src/tunnel/tunnel';
import {fakeFetch, FakeAnswer} from './fakeFetch';
import {fakeEngine, TUNNEL} from './fakeTunnel';

const BASE = 'http://192.168.0.3:8484';
const SERVER = {id: 'srv-1', name: 'Home Reelhouse', version: '0.29.1'};
const SIGNED_IN = {token: 'tok-123', user: {id: 2, username: 'tester'}, server: {name: 'Home Reelhouse'}};

function pairerWith(answers: Record<string, FakeAnswer>, engine: TunnelEngine | null = null) {
  const {fetch, calls} = fakeFetch(answers);
  const api = new ReelhouseApi({fetch, base: () => null, token: () => null});
  return {pairer: new Pairer(api, 'Amazon AFTCA002', () => 1_700_000_000_000, engine), calls};
}

describe('cleanCode and codeReady', () => {
  it('keeps capitals, digits, dashes and spaces, 12 at most', () => {
    expect(cleanCode('ab3d-ef9h')).toBe('AB3D-EF9H');
    expect(cleanCode('ab!3d ef_9h#')).toBe('AB3D EF9H');
    expect(cleanCode('ABCD-EFGH-IJKL-MNOP')).toBe('ABCD-EFGH-IJ');
  });

  it('needs 8 letters or digits', () => {
    expect(codeReady('ABCD-EFG')).toBe(false);
    expect(codeReady('ABCD-EFGH')).toBe(true);
    expect(codeReady('abcd efgh')).toBe(true);
  });
});

describe('Pairer.pairWithCode', () => {
  it('checks the address, redeems the code with this device name, and makes the profile', async () => {
    const {pairer, calls} = pairerWith({
      [`GET ${BASE}/api/server`]: {body: SERVER},
      [`POST ${BASE}/api/auth/pair`]: {body: SIGNED_IN},
    });
    const profile = await pairer.pairWithCode('192.168.0.3', ' abcd-efgh ');
    expect(profile).toEqual({
      serverId: 'srv-1',
      serverName: 'Home Reelhouse',
      urls: [BASE],
      token: 'tok-123',
      user: {id: 2, username: 'tester'},
      deviceName: 'Amazon AFTCA002',
      pairedAt: 1_700_000_000_000,
    });
    const pair = calls.find(c => c.url.endsWith('/api/auth/pair'))!;
    // The server tidies the code itself; no tunnel key without the tunnel's native module.
    expect(pair.body).toEqual({code: 'abcd-efgh', device: 'Amazon AFTCA002'});
    expect(pair.headers['X-Requested-With']).toBe('reelhouse');
  });

  it("says so when Reelhouse doesn't answer at the address", async () => {
    const {pairer} = pairerWith({});
    await expect(pairer.pairWithCode('192.168.0.9', 'ABCD-EFGH')).rejects.toEqual(
      new PairingError(
        "Reelhouse didn't answer at http://192.168.0.9:8484. Check the address and that this TV is on the same network.",
      ),
    );
  });

  it("passes on Reelhouse's own words for a wrong code", async () => {
    const {pairer} = pairerWith({
      [`GET ${BASE}/api/server`]: {body: SERVER},
      [`POST ${BASE}/api/auth/pair`]: {
        status: 401,
        body: {error: 'That pairing code is wrong, already used or expired. Make a new one in Reelhouse.'},
      },
    });
    await expect(pairer.pairWithCode(BASE, 'ABCD-EFGH')).rejects.toEqual(
      new PairingError('That pairing code is wrong, already used or expired. Make a new one in Reelhouse.'),
    );
  });

  it('refuses an address that is not one before asking anything', async () => {
    const {pairer, calls} = pairerWith({});
    await expect(pairer.pairWithCode('my server', 'ABCD-EFGH')).rejects.toBeInstanceOf(PairingError);
    expect(calls).toHaveLength(0);
  });
});

describe('Pairer.signIn', () => {
  it('signs in with a trimmed username and the password as typed', async () => {
    const {pairer, calls} = pairerWith({
      [`GET ${BASE}/api/server`]: {body: {...SERVER, id: undefined}},
      [`POST ${BASE}/api/auth/device`]: {body: {...SIGNED_IN, server: null}},
    });
    const profile = await pairer.signIn(BASE, ' tester ', ' pass word ');
    expect(calls.find(c => c.url.endsWith('/api/auth/device'))!.body).toEqual({
      username: 'tester',
      password: ' pass word ',
      device: 'Amazon AFTCA002',
    });
    expect(profile.serverId).toBeNull();
    expect(profile.serverName).toBe('Home Reelhouse'); // from GET /api/server when the sign-in leaves it out
  });
});

describe('Pairer.pairWithCode with the app tunnel', () => {
  const {privateKey, ...settings} = TUNNEL;

  it("sends this TV's public key and keeps the tunnel with its private key", async () => {
    const {pairer, calls} = pairerWith(
      {
        [`GET ${BASE}/api/server`]: {body: SERVER},
        [`POST ${BASE}/api/auth/pair`]: {body: {...SIGNED_IN, tunnel: settings}},
      },
      fakeEngine().engine,
    );
    const profile = await pairer.pairWithCode('192.168.0.3', 'ABCD-EFGH');
    expect(profile.tunnel).toEqual({...settings, privateKey: 'tv-priv'});
    expect(privateKey).toBe('tv-priv');
    const pair = calls.find(c => c.url.endsWith('/api/auth/pair'))!;
    expect(pair.body).toEqual({code: 'ABCD-EFGH', device: 'Amazon AFTCA002', publicKey: 'tv-pub'});
  });

  it("pairs without the tunnel when Reelhouse's app tunnel is off", async () => {
    const {pairer} = pairerWith(
      {
        [`GET ${BASE}/api/server`]: {body: SERVER},
        [`POST ${BASE}/api/auth/pair`]: {body: {...SIGNED_IN, tunnel: null}},
      },
      fakeEngine().engine,
    );
    expect((await pairer.pairWithCode('192.168.0.3', 'ABCD-EFGH')).tunnel).toBeUndefined();
  });

  it('pairs without the tunnel when no key can be made, rather than not at all', async () => {
    const engine = {
      ...fakeEngine().engine,
      newKeyPair: () => {
        throw new Error('no randomness');
      },
    };
    const {pairer, calls} = pairerWith(
      {
        [`GET ${BASE}/api/server`]: {body: SERVER},
        [`POST ${BASE}/api/auth/pair`]: {body: {...SIGNED_IN, tunnel: settings}},
      },
      engine,
    );
    const profile = await pairer.pairWithCode('192.168.0.3', 'ABCD-EFGH');
    expect(profile.token).toBe('tok-123');
    expect(profile.tunnel).toBeUndefined();
    expect(calls.find(c => c.url.endsWith('/api/auth/pair'))!.body).toEqual({
      code: 'ABCD-EFGH',
      device: 'Amazon AFTCA002',
    });
  });
});
