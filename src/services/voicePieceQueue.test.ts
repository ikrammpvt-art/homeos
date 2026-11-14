import { describe, expect, it } from 'vitest';
import { VoicePieceQueue, type SendOutcome } from './voicePieceQueue';

const ok = (text: string): SendOutcome => ({ ok: true, lines: [{ text, unsure: false }], dropped: 0, language: 'hindi' });

function makeQueue(answers: Record<number, SendOutcome[]>, concurrency = 1) {
  const calls: { index: number; before: string[] }[] = [];
  const sleeps: number[] = [];
  const tries: Record<number, number> = {};
  const q = new VoicePieceQueue(
    async (index, written) => {
      calls.push({ index, before: written.map(w => w.lines[0]?.text || '') });
      const list = answers[index] || [ok(`piece ${index}`)];
      const n = tries[index] = (tries[index] || 0) + 1;
      return list[Math.min(n - 1, list.length - 1)];
    },
    () => {},
    async ms => { sleeps.push(ms); },
    concurrency,
  );
  return { q, calls, sleeps };
}

describe('VoicePieceQueue', () => {
  it('sends pieces one at a time, in order, each seeing the text written before it', async () => {
    const { q, calls } = makeQueue({});
    q.add(0); q.add(1); q.add(2);
    await q.whenIdle();
    expect(calls.map(c => c.index)).toEqual([0, 1, 2]);
    expect(calls[2].before).toEqual(['piece 0', 'piece 1']);
    expect(q.summary()).toMatchObject({ total: 3, done: 3, failed: 0, waiting: 0 });
  });

  it('a busy service waits as long as it asks and does not use up the tries', async () => {
    const busy: SendOutcome = { ok: false, kind: 'busy', retryAfterSec: 30 };
    const { q, sleeps } = makeQueue({ 0: [busy, busy, busy, busy, busy, busy, busy, ok('late')] });
    q.add(0);
    await q.whenIdle();
    expect(sleeps).toEqual(Array(7).fill(30000));
    expect(q.summary().done).toBe(1);
  });

  it('a piece that keeps failing is marked failed after its tries; the next piece still goes', async () => {
    const { q, sleeps } = makeQueue({ 0: [{ ok: false, kind: 'retry' }] });
    q.add(0); q.add(1);
    await q.whenIdle();
    expect(sleeps).toEqual([2000, 5000, 10000, 20000, 30000]);
    expect(q.summary()).toMatchObject({ done: 1, failed: 1 });
    expect(q.written().map(w => w.index)).toEqual([1]);
  });

  it('failed pieces can be sent again; a rejected piece is not retried by itself', async () => {
    const { q, calls } = makeQueue({ 0: [{ ok: false, kind: 'rejected' }, ok('second time')] });
    q.add(0);
    await q.whenIdle();
    expect(calls).toHaveLength(1);
    expect(q.summary().failed).toBe(1);
    q.retryFailed();
    await q.whenIdle();
    expect(q.summary()).toMatchObject({ done: 1, failed: 0 });
    expect(q.written()[0].lines[0].text).toBe('second time');
  });

  it('no speech service on the server stops everything and says so', async () => {
    const { q, calls } = makeQueue({ 0: [{ ok: false, kind: 'not-set-up' }] });
    q.add(0); q.add(1);
    await q.whenIdle();
    expect(calls).toHaveLength(1);
    expect(q.summary()).toMatchObject({ failed: 2, notSetUp: true });
  });

  it('offline does not count as a try, and hold stops sending with pieces kept', async () => {
    const { q, sleeps } = makeQueue({ 0: [{ ok: false, kind: 'offline' }, { ok: false, kind: 'offline' }, ok('back')] });
    q.add(0);
    await q.whenIdle();
    expect(sleeps).toEqual([5000, 5000]);
    expect(q.summary().done).toBe(1);

    const held = makeQueue({ 0: [{ ok: false, kind: 'offline' }] });
    held.q.add(0);
    held.q.hold();
    await held.q.whenIdle();
    expect(held.q.summary()).toMatchObject({ waiting: 1, failed: 0, done: 0 });
  });

  it('a resumed recording keeps the text of pieces already written', async () => {
    const { q, calls } = makeQueue({});
    q.add(0, { lines: [{ text: 'saved earlier', unsure: false }], dropped: 1, language: 'marathi' });
    q.add(1);
    await q.whenIdle();
    expect(calls.map(c => c.index)).toEqual([1]);
    expect(calls[0].before).toEqual(['saved earlier']);
  });

  it('held while recording: nothing is sent until release, then everything goes', async () => {
    const { q, calls } = makeQueue({});
    q.hold();
    q.add(0); q.add(1); q.add(2);
    await q.whenIdle();
    expect(calls).toHaveLength(0);
    expect(q.summary()).toMatchObject({ total: 3, waiting: 3 });
    q.release();
    await q.whenIdle();
    expect(calls.map(c => c.index)).toEqual([0, 1, 2]);
    expect(q.summary()).toMatchObject({ done: 3, waiting: 0 });
  });

  it('with concurrency 3, three pieces are in flight at once and the text stays in order', async () => {
    let inFlight = 0;
    let most = 0;
    const q = new VoicePieceQueue(async index => {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise(r => setTimeout(r, 5 * (5 - index)));
      inFlight--;
      return ok(`piece ${index}`);
    }, () => {}, async () => {}, 3);
    q.hold();
    for (let i = 0; i < 5; i++) q.add(i);
    q.release();
    await q.whenIdle();
    expect(most).toBe(3);
    expect(q.written().map(w => w.lines[0].text)).toEqual(['piece 0', 'piece 1', 'piece 2', 'piece 3', 'piece 4']);
  });
});
