/**
 * Sends the pieces of a recording to be written out, in order, `concurrency` at a time (1 by default).
 * A piece that fails is tried again; nothing is thrown away.
 */
import type { PieceLine, WrittenPiece } from '../utils/voicePieces';

export type PieceStatus = 'waiting' | 'sending' | 'done' | 'failed';

export interface QueuedPiece extends WrittenPiece {
  status: PieceStatus;
  attempts: number;
  dropped: number;
}

export type SendOutcome =
  | { ok: true; lines: PieceLine[]; dropped: number; language: string }
  | { ok: false; kind: 'busy'; retryAfterSec: number }
  | { ok: false; kind: 'offline' }
  | { ok: false; kind: 'retry' }
  | { ok: false; kind: 'rejected' }
  | { ok: false; kind: 'not-set-up' };

export type SendPiece = (index: number, sent: WrittenPiece[]) => Promise<SendOutcome>;

export interface QueueSummary {
  total: number;
  done: number;
  failed: number;
  waiting: number;
  notSetUp: boolean;
  /** Why sending is held up right now, if it is. */
  heldBy: 'network' | 'busy' | null;
}

// Waits between tries of a piece that failed for a temporary reason. After the last one it is marked failed.
const RETRY_WAITS_MS = [2000, 5000, 10000, 20000, 30000];
const OFFLINE_WAIT_MS = 5000;
const MAX_BUSY_WAIT_MS = 120000;

export class VoicePieceQueue {
  private readonly items = new Map<number, QueuedPiece>();
  private running: Promise<void> | null = null;
  private held = false;
  private notSetUp = false;
  private heldBy: QueueSummary['heldBy'] = null;

  constructor(
    private readonly send: SendPiece,
    private readonly onChange: (summary: QueueSummary) => void = () => {},
    private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
    private readonly concurrency = 1,
  ) {}

  /** Adds a piece that is saved and ready to send. Already written pieces (a resumed recording) are passed as done. */
  add(index: number, done?: { lines: PieceLine[]; dropped: number; language: string }) {
    this.items.set(index, done
      ? { index, status: 'done', attempts: 0, dropped: done.dropped, lines: done.lines, language: done.language }
      : { index, status: 'waiting', attempts: 0, dropped: 0, lines: [] });
    this.changed();
    if (!done) this.kick();
  }

  /** Sends failed pieces again, from the start of the wait list. Also ends a hold. */
  retryFailed() {
    this.notSetUp = false;
    this.held = false;
    for (const item of this.items.values()) if (item.status === 'failed') { item.status = 'waiting'; item.attempts = 0; }
    this.changed();
    this.kick();
  }

  /** Resolves when nothing is waiting or being sent (failed pieces stay failed). */
  async whenIdle(): Promise<void> {
    while (this.running) await this.running;
  }

  /** Stops sending after the piece in flight; whenIdle() then resolves. Pieces stay as they are. */
  hold() { this.held = true; }

  /** Ends a hold and sends what is waiting (failed pieces stay failed; see retryFailed). */
  release() {
    this.held = false;
    this.kick();
  }

  pieces(): QueuedPiece[] {
    return [...this.items.values()].sort((a, b) => a.index - b.index);
  }

  written(): WrittenPiece[] {
    return this.pieces().filter(p => p.status === 'done');
  }

  summary(): QueueSummary {
    const all = this.pieces();
    return {
      total: all.length,
      done: all.filter(p => p.status === 'done').length,
      failed: all.filter(p => p.status === 'failed').length,
      waiting: all.filter(p => p.status === 'waiting' || p.status === 'sending').length,
      notSetUp: this.notSetUp,
      heldBy: this.heldBy,
    };
  }

  private changed() { this.onChange(this.summary()); }

  private kick() {
    if (this.running || this.held) return;
    const workers = Array.from({ length: Math.max(1, this.concurrency) }, () => this.loop());
    this.running = Promise.all(workers).then(() => {}).finally(() => { this.running = null; });
  }

  private nextWaiting(): QueuedPiece | undefined {
    return this.pieces().find(p => p.status === 'waiting');
  }

  private async loop() {
    for (let item = this.nextWaiting(); item && !this.held; item = this.nextWaiting()) {
      item.status = 'sending';
      this.changed();
      let outcome: SendOutcome;
      try {
        outcome = await this.send(item.index, this.written());
      } catch {
        outcome = { ok: false, kind: 'retry' };
      }
      this.heldBy = !outcome.ok && outcome.kind === 'busy' ? 'busy' : !outcome.ok && outcome.kind === 'offline' ? 'network' : null;
      if (outcome.ok) {
        Object.assign(item, { status: 'done', lines: outcome.lines, dropped: outcome.dropped, language: outcome.language });
        this.changed();
        continue;
      }
      if (outcome.kind === 'not-set-up') {
        this.notSetUp = true;
        for (const p of this.items.values()) if (p.status !== 'done') p.status = 'failed';
        this.changed();
        return;
      }
      if (outcome.kind === 'rejected') {
        item.status = 'failed';
        this.changed();
        continue;
      }
      // Busy and offline do not count as tries: the piece is fine, the service or the network is not.
      if (outcome.kind === 'busy') {
        item.status = 'waiting';
        this.changed();
        await this.sleep(Math.min(MAX_BUSY_WAIT_MS, Math.max(1000, outcome.retryAfterSec * 1000)));
        continue;
      }
      if (outcome.kind === 'offline') {
        item.status = 'waiting';
        this.changed();
        await this.sleep(OFFLINE_WAIT_MS);
        continue;
      }
      item.attempts++;
      if (item.attempts > RETRY_WAITS_MS.length) {
        item.status = 'failed';
        this.changed();
        continue;
      }
      item.status = 'waiting';
      this.changed();
      await this.sleep(RETRY_WAITS_MS[item.attempts - 1]);
    }
  }
}
