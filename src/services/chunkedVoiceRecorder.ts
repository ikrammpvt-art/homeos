/**
 * Records a consultation in pieces and has them written out after Stop.
 * Microphone (raw, no call-style filters) -> 16 kHz mono -> pieces cut at pauses -> saved on this device.
 * Nothing is sent while recording (writing out during the talk made it less accurate); on Stop the pieces
 * go to /api/ai-voice/chunk, PARALLEL_PIECES at a time, and come back in order.
 */
import { apiFetch } from './apiClient';
import { VoicePieceQueue, type QueueSummary, type SendOutcome } from './voicePieceQueue';
import { deleteSession, loadPieces, savePiece, saveSession, updatePiece, type SavedSession } from './voiceRecordingStore';
import { bytesToBase64, encodeWav, normalizePeak, Resampler, rms, SPEECH_SAMPLE_RATE } from '../utils/voiceAudio';
import { MIN_SPEECH_SECONDS, VoiceChunker, type ChunkerOptions, type VoicePiece } from '../utils/voiceChunker';
import { joinPieces, mainLanguage, unsureCount } from '../utils/voicePieces';

const WORKLET_URL = '/voice/pcm-capture-worklet.js';
// Pieces written out at the same time after Stop: a 10-minute talk is about 25 pieces, so about 5 rounds.
const PARALLEL_PIECES = 6;
// Pieces are cut at a pause between 18 and 28 s, so no word is cut in half and each request stays small.
const PIECE_LENGTHS: ChunkerOptions = { minSeconds: 18, maxSeconds: 28 };
// Half a second of silence after each piece, so a piece cut mid-word still ends cleanly.
const TAIL_SILENCE_SAMPLES = SPEECH_SAMPLE_RATE / 2;

export interface RecorderUpdate extends QueueSummary {
  /** What has been written out so far, in order. */
  text: string;
  micLost: boolean;
}

export interface RecordedPiece {
  index: number;
  wav: Blob;
}

export type FinishResult =
  | { ok: true; text: string; unsure: number; dropped: number; language: string | null }
  | { ok: false; reason: 'nothing-heard' | 'pieces-failed' | 'not-set-up' | 'held'; failed: number; total: number };

export interface RecorderOptions {
  language: string;
  visitId: string | null;
  onUpdate: (update: RecorderUpdate) => void;
  onLevel?: (rmsLevel: number) => void;
  /** Piece lengths; only tests change them. */
  chunker?: ChunkerOptions;
}

/** True when this browser can record raw audio in pieces. Otherwise the older one-file recorder is used. */
export function chunkedRecordingSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof AudioContext !== 'undefined'
    && typeof AudioWorkletNode !== 'undefined'
    && !!navigator?.mediaDevices?.getUserMedia;
}

const newId = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** One piece to the server, as the queue's send function. Pieces live in memory and, as a backup, on the device. */
async function sendPiece(wav: Blob | undefined, index: number, language: string): Promise<SendOutcome> {
  if (!wav) return { ok: false, kind: 'rejected' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, kind: 'offline' };
  let resp: Response;
  try {
    const audioBase64 = bytesToBase64(new Uint8Array(await wav.arrayBuffer()));
    resp = await apiFetch('/api/ai-voice/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType: 'audio/wav',
        index,
        language,
      }),
    });
  } catch {
    return navigator.onLine === false ? { ok: false, kind: 'offline' } : { ok: false, kind: 'retry' };
  }
  const data = await resp.json().catch(() => null);
  if (resp.ok && data?.success) {
    return { ok: true, lines: Array.isArray(data.lines) ? data.lines : [], dropped: Number(data.dropped) || 0, language: String(data.language || '') };
  }
  if (resp.status === 429) return { ok: false, kind: 'busy', retryAfterSec: Number(data?.retryAfter || resp.headers.get('Retry-After')) || 20 };
  if (resp.status === 503 && data?.notSetUp) return { ok: false, kind: 'not-set-up' };
  if ([400, 413, 422].includes(resp.status)) return { ok: false, kind: 'rejected' };
  return { ok: false, kind: 'retry' };
}

export class ChunkedVoiceRecorder {
  private readonly sessionId: string;
  private readonly wavs = new Map<number, Blob>();
  private readonly persisted = new Map<number, string>();
  private readonly saving = new Map<number, Promise<void>>();
  private readonly queue: VoicePieceQueue;
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private chunker: VoiceChunker;
  private resampler: Resampler | null = null;
  private nextIndex = 0;
  private paused = false;
  private micLost = false;
  private session: SavedSession;

  constructor(private readonly opts: RecorderOptions, existing?: SavedSession) {
    this.chunker = new VoiceChunker(opts.chunker ?? PIECE_LENGTHS);
    this.sessionId = existing?.id || newId();
    this.session = existing || { id: this.sessionId, visitId: opts.visitId, language: opts.language, startedAt: Date.now(), updatedAt: Date.now(), seconds: 0 };
    this.queue = new VoicePieceQueue(
      index => sendPiece(this.wavs.get(index), index, this.session.language),
      summary => {
        this.saveResults();
        this.opts.onUpdate({ ...summary, text: joinPieces(this.queue.written()), micLost: this.micLost });
      },
      undefined,
      PARALLEL_PIECES,
    );
    // Held until stop() or retryFailed(): pieces are only saved while the consultation goes on.
    this.queue.hold();
  }

  get id() { return this.sessionId; }

  /** Opens the microphone and starts recording. Throws the browser's error (for example NotAllowedError). */
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      // Call-style filters are tuned for one voice close to a headset; in a consulting room they cut the quieter speaker.
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    try {
      this.context = new AudioContext();
      if (this.context.state === 'suspended') await this.context.resume().catch(() => {});
      await this.context.audioWorklet.addModule(WORKLET_URL);
      this.resampler = new Resampler(this.context.sampleRate, SPEECH_SAMPLE_RATE);
      const source = this.context.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.context, 'pcm-capture');
      this.node.port.onmessage = (e: MessageEvent<Float32Array>) => this.onBlock(e.data);
      // Chrome only runs a node that leads to the speakers; a muted gain keeps it running without sound.
      this.sink = this.context.createGain();
      this.sink.gain.value = 0;
      source.connect(this.node);
      this.node.connect(this.sink);
      this.sink.connect(this.context.destination);
    } catch (err) {
      this.release();
      throw err;
    }
    for (const track of this.stream.getAudioTracks()) {
      track.onended = () => {
        this.micLost = true;
        this.pause();
        this.opts.onUpdate({ ...this.queue.summary(), text: joinPieces(this.queue.written()), micLost: true });
      };
    }
    await this.keepScreenOn();
    await saveSession(this.session);
  }

  pause() {
    this.paused = true;
    this.takePiece(this.chunker.flush());
  }

  /** Carries on after Pause. After a lost microphone it opens the microphone again; false if that fails. */
  async resume(): Promise<boolean> {
    if (this.micLost) {
      this.release();
      try {
        await this.start();
      } catch {
        return false;
      }
      this.micLost = false;
    }
    this.paused = false;
    void this.keepScreenOn();
    return true;
  }

  setSeconds(seconds: number) {
    this.session.seconds = seconds;
  }

  /**
   * Ends the recording, sends the pieces, and waits until every piece is written out (or has failed after
   * its tries). Pieces stay saved on the device until `discard()`, so a failure can be tried again later.
   */
  async stop(): Promise<FinishResult> {
    this.takePiece(this.chunker.flush());
    this.release();
    this.queue.release();
    await this.queue.whenIdle();
    return this.result();
  }

  /**
   * Ends the recording and returns the saved WAV pieces without sending them to /api/ai-voice/chunk.
   * The queue stays held from the constructor; saved pieces remain on the device until `discard()`.
   */
  async stopRecording(): Promise<{ ok: true; pieces: RecordedPiece[] } | { ok: false; reason: 'nothing-heard' }> {
    this.takePiece(this.chunker.flush());
    this.release();
    await Promise.allSettled([...this.saving.values()]);
    const pieces = [...this.wavs.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, wav]) => ({ index, wav }));
    if (pieces.length === 0) return { ok: false, reason: 'nothing-heard' };
    return { ok: true, pieces };
  }

  /** Stops sending for now (the doctor chose "Finish later"); the saved pieces are sent when this recording is resumed. */
  hold() {
    this.takePiece(this.chunker.flush());
    this.queue.hold();
    this.release();
  }

  async retryFailed(): Promise<FinishResult> {
    this.queue.retryFailed();
    await this.queue.whenIdle();
    return this.result();
  }

  /** Deletes the saved pieces. Call after the consultation has been analysed and saved. */
  async discard() {
    this.queue.hold();
    this.release();
    this.wavs.clear();
    await deleteSession(this.sessionId);
  }

  /** Picks up a recording saved on this device: done pieces keep their text, the rest are sent now. */
  static async resume(session: SavedSession, opts: RecorderOptions): Promise<ChunkedVoiceRecorder> {
    const recorder = new ChunkedVoiceRecorder({ ...opts, language: session.language }, session);
    const pieces = await loadPieces(session.id);
    for (const p of pieces) {
      recorder.wavs.set(p.index, p.wav);
      if (p.status === 'done') recorder.persisted.set(p.index, 'done');
      recorder.nextIndex = Math.max(recorder.nextIndex, p.index + 1);
    }
    for (const p of pieces) {
      recorder.queue.add(p.index, p.status === 'done'
        ? { lines: p.lines || [], dropped: p.dropped || 0, language: p.language || '' }
        : undefined);
    }
    return recorder;
  }

  private onBlock(block: Float32Array) {
    if (!this.resampler) return;
    const samples = this.resampler.push(block);
    this.opts.onLevel?.(this.paused ? 0 : rms(block));
    if (this.paused || samples.length === 0) return;
    for (const piece of this.chunker.push(samples)) this.takePiece(piece);
  }

  private takePiece(piece: VoicePiece | null) {
    if (!piece || piece.speechSeconds < MIN_SPEECH_SECONDS) return;
    const index = this.nextIndex++;
    const padded = new Float32Array(piece.samples.length + TAIL_SILENCE_SAMPLES);
    padded.set(normalizePeak(piece.samples));
    const wav = new Blob([encodeWav(padded)], { type: 'audio/wav' });
    this.wavs.set(index, wav);
    this.session.updatedAt = Date.now();
    void saveSession(this.session);
    this.saving.set(index, savePiece({ sessionId: this.sessionId, index, wav, speechSeconds: piece.speechSeconds, status: 'waiting' }));
    this.queue.add(index);
  }

  private saveResults() {
    for (const p of this.queue.pieces()) {
      if ((p.status === 'done' || p.status === 'failed') && this.persisted.get(p.index) !== p.status) {
        this.persisted.set(p.index, p.status);
        const change = { status: p.status as 'done' | 'failed', lines: p.lines, dropped: p.dropped, language: p.language };
        // The piece's own first save may still be running; the result is written after it.
        void (this.saving.get(p.index) || Promise.resolve()).then(() => updatePiece(this.sessionId, p.index, change));
      }
    }
  }

  private result(): FinishResult {
    const summary = this.queue.summary();
    const written = this.queue.written();
    if (summary.notSetUp) return { ok: false, reason: 'not-set-up', failed: summary.failed, total: summary.total };
    if (summary.failed > 0) return { ok: false, reason: 'pieces-failed', failed: summary.failed, total: summary.total };
    if (summary.waiting > 0) return { ok: false, reason: 'held', failed: 0, total: summary.total };
    const text = joinPieces(written);
    if (!text.trim()) return { ok: false, reason: 'nothing-heard', failed: 0, total: summary.total };
    const dropped = this.queue.pieces().reduce((n, p) => n + p.dropped, 0);
    return { ok: true, text, unsure: unsureCount(written), dropped, language: mainLanguage(written) };
  }

  private async keepScreenOn() {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl && !this.wakeLock) this.wakeLock = await wl.request('screen');
    } catch {
      // Not allowed (battery saver, hidden tab): recording still works, the screen may just dim.
    }
  }

  private release() {
    if (this.node) { this.node.port.onmessage = null; try { this.node.disconnect(); } catch { /* already gone */ } }
    if (this.sink) { try { this.sink.disconnect(); } catch { /* already gone */ } }
    if (this.context) this.context.close().catch(() => {});
    if (this.stream) for (const t of this.stream.getTracks()) { t.onended = null; t.stop(); }
    if (this.wakeLock) this.wakeLock.release().catch(() => {});
    this.node = null;
    this.sink = null;
    this.context = null;
    this.stream = null;
    this.wakeLock = null;
  }
}
