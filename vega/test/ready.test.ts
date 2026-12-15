import {ReadySignal, reportFullyDrawn} from '../src/ready';

describe('telling Vega the app can be used', () => {
  function signal() {
    const sent: number[] = [];
    let n = 0;
    return {sent, ready: new ReadySignal(() => sent.push(++n))};
  }

  it('waits for the boot screen to go and for something to use, in either order', () => {
    const a = signal();
    a.ready.contentShown();
    expect(a.sent).toHaveLength(0);
    a.ready.bootGone();
    expect(a.sent).toHaveLength(1);

    const b = signal();
    b.ready.bootGone();
    expect(b.sent).toHaveLength(0);
    b.ready.contentShown();
    expect(b.sent).toHaveLength(1);
  });

  it('says it once for a start, however often screens show', () => {
    const {sent, ready} = signal();
    ready.bootGone();
    ready.contentShown();
    ready.contentShown();
    ready.bootGone();
    expect(sent).toHaveLength(1);
  });

  it('says it again each time the app comes back to the front', () => {
    const {sent, ready} = signal();
    ready.bootGone();
    ready.contentShown();
    ready.backInFront();
    ready.backInFront();
    expect(sent).toHaveLength(3);
  });

  it('left before it was ready: coming back says nothing, being ready does', () => {
    const {sent, ready} = signal();
    ready.bootGone();
    ready.backInFront();
    expect(sent).toHaveLength(0);
    ready.contentShown();
    expect(sent).toHaveLength(1);
  });

  it('a failing report is kept from the app', () => {
    const ready = new ReadySignal(() => {
      throw new Error('no such root');
    });
    ready.contentShown();
    expect(() => ready.bootGone()).not.toThrow();
  });

  it("calls Vega's own function with the root's tag, and does nothing without one", () => {
    const perf = globalThis.performance as unknown as {reportFullyDrawn?: (tag: unknown) => void};
    expect(() => reportFullyDrawn(1)).not.toThrow();
    const tags: unknown[] = [];
    perf.reportFullyDrawn = tag => tags.push(tag);
    reportFullyDrawn(11);
    delete perf.reportFullyDrawn;
    expect(tags).toEqual([11]);
  });
});
