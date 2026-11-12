/**
 * Cuts a live 16 kHz recording into pieces of about 18 to 28 seconds, each ending in a pause, so no word
 * is cut in half and every piece fits in one 30 s Whisper window. Long silences are shortened to half a
 * second: Whisper invents text over silence, and the free plan counts every second sent.
 */
import { rms, SPEECH_SAMPLE_RATE } from './voiceAudio';

export interface VoicePiece {
  samples: Float32Array;
  /** Seconds that sounded like speech; a piece under 0.4 s is not worth sending. */
  speechSeconds: number;
  /** Position in the whole recording, in seconds, before silences were shortened. */
  startSecond: number;
  endSecond: number;
}

export interface ChunkerOptions {
  sampleRate?: number;
  minSeconds?: number;
  maxSeconds?: number;
  /** Once past minSeconds, a pause ends the piece after this much silence (plus 200 ms of speech tail). */
  cutPauseMs?: number;
  /** Silence kept at each side of a long pause. */
  keepSilenceMs?: number;
}

const FRAME_MS = 20;
const HANGOVER_MS = 200;
const MIN_SPEECH_LEVEL = 0.0025;
// The room's quietest level over the last 2 seconds (speech always has small gaps, so this finds the fan or
// hiss under it). A frame 1.6x above that is someone talking quietly, even when it is below the speech
// threshold: it is kept, never shortened away. Without this a patient sitting back from the laptop in a room
// with a fan was cut out completely before Whisper heard them.
const FLOOR_WINDOW_FRAMES = 100;
const FAINT_SPEECH_RATIO = 1.6;
const FAINT_SPEECH_MIN = 0.0003;
export const MIN_SPEECH_SECONDS = 0.4;

export class VoiceChunker {
  private readonly frameSize: number;
  private readonly minFrames: number;
  private readonly maxFrames: number;
  private readonly cutPauseFrames: number;
  private readonly keepFrames: number;
  private readonly hangoverFrames: number;

  private partial: Float32Array;
  private partialLength = 0;
  private frames: Float32Array[] = [];
  private energies: number[] = [];
  private speechFlags: boolean[] = [];
  private tail: Float32Array[] = [];
  private noise: number | null = null;
  private recent: number[] = [];
  private silenceRun = 0;
  private hangover = 0;
  private framesSeen = 0;
  private pieceStartFrame = 0;

  constructor(opts: ChunkerOptions = {}) {
    const rate = opts.sampleRate ?? SPEECH_SAMPLE_RATE;
    this.frameSize = Math.round((rate * FRAME_MS) / 1000);
    const perSecond = 1000 / FRAME_MS;
    this.minFrames = Math.round((opts.minSeconds ?? 18) * perSecond);
    this.maxFrames = Math.round((opts.maxSeconds ?? 28) * perSecond);
    this.cutPauseFrames = Math.round((opts.cutPauseMs ?? 250) / FRAME_MS);
    this.keepFrames = Math.round((opts.keepSilenceMs ?? 250) / FRAME_MS);
    this.hangoverFrames = Math.round(HANGOVER_MS / FRAME_MS);
    this.partial = new Float32Array(this.frameSize);
  }

  /** Adds samples; returns the pieces that are now complete. */
  push(samples: Float32Array): VoicePiece[] {
    const done: VoicePiece[] = [];
    let offset = 0;
    while (offset < samples.length) {
      const take = Math.min(this.frameSize - this.partialLength, samples.length - offset);
      this.partial.set(samples.subarray(offset, offset + take), this.partialLength);
      this.partialLength += take;
      offset += take;
      if (this.partialLength === this.frameSize) {
        const piece = this.addFrame(this.partial.slice());
        this.partialLength = 0;
        if (piece) done.push(piece);
      }
    }
    return done;
  }

  /** Ends the current piece now (Stop or Pause). Returns null when nothing was recorded since the last piece. */
  flush(): VoicePiece | null {
    if (this.partialLength > 0) {
      this.frames.push(this.partial.slice(0, this.partialLength));
      this.energies.push(rms(this.partial, 0, this.partialLength));
      this.speechFlags.push(false);
      this.partialLength = 0;
    }
    this.tail = [];
    const piece = this.frames.length ? this.cut(this.frames.length) : null;
    this.silenceRun = 0;
    this.hangover = 0;
    return piece;
  }

  private addFrame(frame: Float32Array): VoicePiece | null {
    this.framesSeen++;
    const energy = rms(frame);
    // The background level drops quickly in quiet moments and rises very slowly while someone talks,
    // so long speech never turns into "background" but a steady fan does after a while.
    const noise = this.noise ?? MIN_SPEECH_LEVEL / 2;
    const loud = energy > Math.max(noise * 2.5, MIN_SPEECH_LEVEL);
    if (loud) this.noise = noise * 0.9999 + energy * 0.0001;
    else this.noise = energy < noise ? noise * 0.7 + energy * 0.3 : noise * 0.995 + energy * 0.005;
    if (loud) this.hangover = this.hangoverFrames;
    else if (this.hangover > 0) this.hangover--;
    this.recent.push(energy);
    if (this.recent.length > FLOOR_WINDOW_FRAMES) this.recent.shift();
    const floor = Math.min(...this.recent);
    const faint = energy > FAINT_SPEECH_MIN && energy > floor * FAINT_SPEECH_RATIO;
    const speech = loud || this.hangover > 0 || faint;

    if (speech) {
      if (this.tail.length) {
        for (const t of this.tail) this.keep(t, 0, false);
        this.tail = [];
      }
      this.silenceRun = 0;
      this.keep(frame, energy, true);
    } else {
      this.silenceRun++;
      if (this.silenceRun <= this.keepFrames) this.keep(frame, energy, false);
      else {
        this.tail.push(frame);
        if (this.tail.length > this.keepFrames) this.tail.shift();
      }
    }

    if (this.frames.length >= this.minFrames && this.silenceRun === this.cutPauseFrames) {
      return this.cut(this.frames.length);
    }
    if (this.frames.length >= this.maxFrames) return this.cut(this.quietestCut());
    return null;
  }

  private keep(frame: Float32Array, energy: number, speech: boolean) {
    if (this.frames.length === 0) this.pieceStartFrame = this.framesSeen - 1;
    this.frames.push(frame);
    this.energies.push(energy || rms(frame));
    this.speechFlags.push(speech);
  }

  /** Where to cut a piece that reached the longest length: the quietest frame of its last 3 seconds. */
  private quietestCut(): number {
    const from = Math.max(1, this.frames.length - Math.round(3000 / FRAME_MS));
    let best = this.frames.length;
    let bestEnergy = Infinity;
    for (let i = from; i < this.frames.length; i++) {
      if (this.energies[i] < bestEnergy) { bestEnergy = this.energies[i]; best = i; }
    }
    return best;
  }

  private cut(at: number): VoicePiece {
    const taken = this.frames.splice(0, at);
    this.energies.splice(0, at);
    const flags = this.speechFlags.splice(0, at);
    let length = 0;
    for (const f of taken) length += f.length;
    const samples = new Float32Array(length);
    let pos = 0;
    for (const f of taken) { samples.set(f, pos); pos += f.length; }
    const speechFrames = flags.filter(Boolean).length;
    const startSecond = (this.pieceStartFrame * FRAME_MS) / 1000;
    const endSecond = (this.framesSeen * FRAME_MS) / 1000 - (this.frames.length * FRAME_MS) / 1000;
    this.pieceStartFrame = this.framesSeen - this.frames.length;
    return { samples, speechSeconds: (speechFrames * FRAME_MS) / 1000, startSecond, endSecond: Math.max(startSecond, endSecond) };
  }
}
