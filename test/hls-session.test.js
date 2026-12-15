// Which piece of a converted stream the encoder is asked to make, and when it's started again. A pretend encoder (no
// ffmpeg): it has made whatever files the test writes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-hls-'));
process.env.REELHOUSE_DATA = dataDir;
const { openDb, closeDb } = await import('../server/db.js');
const { createSession } = await import('../server/transcode/hls.js');
openDb();
after(() => {
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const until = async (what, ok) => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`never happened: ${what}`);
};

/** A session with 100 pieces whose encoder only notes where it was started. */
function pretend(copy) {
  const starts = Array.from({ length: 100 }, (_, i) => i * 6);
  const session = createSession({
    item: { id: copy ? 'p-copy' : 'p-conv', title: 'Pretend', file_path: 'none.mkv', duration: 600 },
    media: { duration: 600 },
    decision: { videoCopy: copy, segmentStarts: copy ? starts : null, quality: { id: 'original' }, reasons: [] },
    userId: 1,
  });
  const started = [];
  session.start = function start(n) {
    this.stopProc();
    this.run++;
    started.push(n);
    this.passed?.clear();
    this.proc = { kill() {} };
    this.procStart = n;
    this.procEnd = 100;
    this.procError = null;
  };
  /** The encoder has made these pieces (and, copying, begun the next). */
  const make = (from, to) => {
    for (let n = from; n <= to + (copy ? 1 : 0); n++) {
      fs.writeFileSync(copy ? session.runPath(session.run, n) : path.join(session.dir, `${n}.ts`), 'x');
    }
  };
  return { session, started, make };
}

for (const copy of [true, false]) {
  const kind = copy ? 'copied' : 'converted';
  const far = copy ? 12 : 40; // past what's kept behind the playhead

  test(`${kind}: back to where the encoder started, its first pieces tidied away, starts it there again`, async () => {
    const { session, started, make } = pretend(copy);
    try {
      const first = session.getSegment(20);
      make(20, 20 + far);
      const made = await first;
      for (let n = 21; n <= 20 + far; n++) await session.getSegment(n);
      await until('the first piece tidied away', () => !fs.existsSync(made));
      assert.deepEqual(started, [20]);
      // It used to wait for the encoder, which had already been past it and never came back.
      const back = session.getSegment(21);
      assert.deepEqual(started, [20, 21]);
      make(21, 22);
      assert.ok((await back).endsWith('21.ts'));
    } finally {
      session.destroy();
    }
  });

  test(`${kind}: the next piece, not made yet after minutes of playing, is waited for (the encoder isn't started again)`, async () => {
    const { session, started, make } = pretend(copy);
    try {
      const first = session.getSegment(20);
      make(20, 20 + far);
      const made = await first;
      for (let n = 21; n <= 20 + far; n++) await session.getSegment(n);
      await until('the first piece tidied away', () => !fs.existsSync(made));
      const next = session.getSegment(21 + far);
      assert.deepEqual(started, [20]);
      make(21 + far, 21 + far);
      await next;
      assert.deepEqual(started, [20]);
    } finally {
      session.destroy();
    }
  });

  test(`${kind}: a piece the player no longer waits for doesn't start the encoder`, async () => {
    const { session, started, make } = pretend(copy);
    try {
      let gone = false;
      const dropped = session.getSegment(1, { gone: () => gone });
      gone = true; // the player jumped: it cancelled this one and asks from 50
      const wanted = session.getSegment(50);
      await assert.rejects(dropped, /no longer wanted/i);
      make(50, 99 - (copy ? 1 : 0));
      await wanted;
      session.proc = null; // it got to the end
      await new Promise((r) => setTimeout(r, 300));
      assert.deepEqual(started, [1, 50]);
    } finally {
      session.destroy();
    }
  });
}
