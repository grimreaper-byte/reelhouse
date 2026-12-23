// A typed pairing code or password: Reelhouse is looked for first, so its address needn't be typed.
import {FoundServer} from '../src/pairing/discovery';
import {NOTHING_FOUND, SearchStep, ServerSearch} from '../src/pairing/serverSearch';

const HOME: FoundServer = {id: 'srv-1', name: 'Home Reelhouse', version: '1', base: 'http://192.168.0.3:8484'};
const OTHER: FoundServer = {...HOME, id: 'srv-2', name: 'Other', base: 'http://192.168.0.9:8484'};

function runner(look: (() => Promise<FoundServer[]>) | null) {
  const steps: SearchStep[] = [];
  return {steps, sign: new ServerSearch(look, s => steps.push(s))};
}

describe('ServerSearch', () => {
  it('one Reelhouse found: the form needs no address', async () => {
    const r = runner(async () => [HOME]);
    await r.sign.start();
    expect(r.steps).toEqual([{kind: 'looking'}, {kind: 'form', server: HOME, error: null}]);
  });

  it('several: which one, then its form', async () => {
    const r = runner(async () => [HOME, OTHER]);
    await r.sign.start();
    expect(r.steps[1]).toEqual({kind: 'servers', servers: [HOME, OTHER]});
    r.sign.pick(OTHER);
    expect(r.steps[2]).toEqual({kind: 'form', server: OTHER, error: null});
  });

  it('none, or a look that fails: the form asks for the address too, and says why', async () => {
    for (const look of [async () => [], async () => Promise.reject(new Error('no network'))]) {
      const r = runner(look);
      await r.sign.start();
      expect(r.steps[1]).toEqual({kind: 'form', server: null, error: NOTHING_FOUND});
    }
  });

  it('no way to look: straight to the form with the address', async () => {
    const r = runner(null);
    await r.sign.start();
    expect(r.steps).toEqual([{kind: 'form', server: null, error: null}]);
  });

  it('typing the address instead of the one found', async () => {
    const r = runner(async () => [HOME]);
    await r.sign.start();
    r.sign.typeAddress();
    expect(r.steps[2]).toEqual({kind: 'form', server: null, error: null});
  });

  it('Back while it looks: the answer is dropped', async () => {
    let answer: (s: FoundServer[]) => void = () => {};
    const r = runner(() => new Promise(resolve => (answer = resolve)));
    const going = r.sign.start();
    r.sign.cancel();
    answer([HOME]);
    await going;
    expect(r.steps).toEqual([{kind: 'looking'}]);
  });
});
