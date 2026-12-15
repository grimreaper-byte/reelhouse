import {NUDGE_AFTER_MS, nudgedFetch} from '../src/api/networkNudge';

/** A fetch answered by hand, and the pokes. */
function setup() {
  const answers: Record<string, {ok: () => void; fail: () => void}> = {};
  const nudge = jest.fn();
  const fetchIt = nudgedFetch(
    url =>
      new Promise((resolve, reject) => {
        answers[url] = {ok: () => resolve({url} as Response), fail: () => reject(new Error('gone'))};
      }),
    nudge,
  );
  return {answers, nudge, fetchIt};
}
const settle = () => Promise.resolve().then(() => Promise.resolve());

describe("Vega keeping an answer back (networkNudge)", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('pokes the network when one answer came and another is still out', async () => {
    const {answers, nudge, fetchIt} = setup();
    void fetchIt('a');
    void fetchIt('b');
    answers.a.ok();
    await settle();
    expect(nudge).not.toHaveBeenCalled();
    jest.advanceTimersByTime(NUDGE_AFTER_MS[0]);
    expect(nudge).toHaveBeenCalledTimes(1);
    answers.b.ok();
    await settle();
    jest.advanceTimersByTime(5_000);
    expect(nudge).toHaveBeenCalledTimes(1);
  });

  it('leaves a request on its own alone, however long it takes', async () => {
    const {answers, nudge, fetchIt} = setup();
    void fetchIt('slow');
    jest.advanceTimersByTime(10_000);
    answers.slow.ok();
    await settle();
    jest.advanceTimersByTime(10_000);
    expect(nudge).not.toHaveBeenCalled();
  });

  it('gives up after a few for an answer that really is slow', async () => {
    const {answers, nudge, fetchIt} = setup();
    void fetchIt('quick');
    void fetchIt('slow');
    answers.quick.ok();
    await settle();
    jest.advanceTimersByTime(60_000);
    expect(nudge).toHaveBeenCalledTimes(NUDGE_AFTER_MS.length);
  });

  it('a failed request counts as an answer, and the caller gets what fetch gave', async () => {
    const {answers, nudge, fetchIt} = setup();
    const a = fetchIt('a');
    const b = fetchIt('b');
    answers.a.fail();
    await expect(a).rejects.toThrow('gone');
    jest.advanceTimersByTime(NUDGE_AFTER_MS[0]);
    expect(nudge).toHaveBeenCalledTimes(1);
    answers.b.ok();
    await expect(b).resolves.toEqual({url: 'b'});
  });

  it('starts counting again with each answer', async () => {
    const {answers, nudge, fetchIt} = setup();
    void fetchIt('a');
    void fetchIt('b');
    void fetchIt('c');
    answers.a.ok();
    await settle();
    jest.advanceTimersByTime(NUDGE_AFTER_MS[0] - 1);
    answers.b.ok();
    await settle();
    jest.advanceTimersByTime(NUDGE_AFTER_MS[0] - 1);
    expect(nudge).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(nudge).toHaveBeenCalledTimes(1);
  });
});
