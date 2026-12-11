import {
  chooseRoute,
  firstReachable,
  HOME_TIMEOUT_MS,
  isPairedServer,
  Prober,
  renamedTo,
  WEB_TIMEOUT_MS,
} from '../src/connection/route';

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
