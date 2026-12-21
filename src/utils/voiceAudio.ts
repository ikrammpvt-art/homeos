/**
 * Sound helpers for the voice recorder, kept free of browser APIs so they can be tested.
 * The speech engine works at 16 kHz mono, so the microphone is turned into exactly that,
 * as plain 16-bit WAV: nothing is lost to compression before the speech service hears it.
 */

export const SPEECH_SAMPLE_RATE = 16000;

// The low-pass filter in front of the rate change. Speech models hear up to 8 kHz (half of 16 kHz); anything above
// that must be removed first or it folds back into the speech band (an "s" at 12 kHz would land at 4 kHz).
// Cut-off 7.6 kHz, 24 output samples (1.5 ms) of filter on each side, Blackman window: about -70 dB above 8.5 kHz.
const CUTOFF_SHARE = 0.95;
const HALF_WIDTH_OUT = 24;

/** One whole block at once: same filter as `Resampler`, used by tests and one-off conversions. */
export function downsample(input: Float32Array, fromRate: number, toRate = SPEECH_SAMPLE_RATE): Float32Array {
  const r = new Resampler(fromRate, toRate);
  const head = r.push(input);
  const tail = r.flush();
  const out = new Float32Array(head.length + tail.length);
  out.set(head);
  out.set(tail, head.length);
  return out;
}

/**
 * Microphone rate (44.1 / 48 kHz) to 16 kHz with a proper low-pass filter (windowed sinc), block by block.
 * Each output sample is a weighted sum of the input around its exact position, so blocks join without lost
 * or doubled samples and the result does not depend on how the browser sized the blocks. Positions are kept
 * as whole numbers (output n sits at n * fromRate / toRate input samples), so the weights repeat in a fixed
 * pattern (1 set for 48 kHz, 160 for 44.1 kHz) and are worked out once.
 * Output trails the input by 1.5 ms; `flush()` gives that last bit at the end.
 */
export class Resampler {
  private readonly fromRate: number;
  private readonly toRate: number;
  private readonly half: number;
  private readonly cutoff: number;
  private readonly weights = new Map<number, Float32Array>();
  private buf: Float32Array;
  /** Input index of buf[0]; starts before 0 so the first outputs see silence on their left. */
  private bufStart: number;
  private outIndex = 0;
  private seen = 0;

  constructor(fromRate: number, toRate = SPEECH_SAMPLE_RATE) {
    if (fromRate < toRate) throw new Error(`Cannot raise ${fromRate} Hz to ${toRate} Hz`);
    this.fromRate = Math.round(fromRate);
    this.toRate = Math.round(toRate);
    this.half = Math.ceil((HALF_WIDTH_OUT * this.fromRate) / this.toRate);
    this.cutoff = (CUTOFF_SHARE * this.toRate) / 2 / this.fromRate;
    this.buf = new Float32Array(this.half + 1);
    this.bufStart = -(this.half + 1);
  }

  push(block: Float32Array): Float32Array {
    if (this.fromRate === this.toRate) return block.slice();
    this.seen += block.length;
    this.append(block);
    const bufEnd = this.bufStart + this.buf.length;
    return this.produce(base => base + this.half < bufEnd);
  }

  /** The outputs still held back at the end of the recording (input after the end counts as silence). */
  flush(): Float32Array {
    if (this.fromRate === this.toRate) return new Float32Array(0);
    this.append(new Float32Array(this.half + 2));
    return this.produce((_base, num) => num < this.seen * this.toRate);
  }

  private append(block: Float32Array) {
    const joined = new Float32Array(this.buf.length + block.length);
    joined.set(this.buf);
    joined.set(block, this.buf.length);
    this.buf = joined;
  }

  /** Filter weights for an output that sits `phase / toRate` of a sample after a whole input sample. */
  private weightsFor(phase: number): Float32Array {
    const cached = this.weights.get(phase);
    if (cached) return cached;
    const frac = phase / this.toRate;
    const first = -this.half + (phase > 0 ? 1 : 0);
    const w = new Float32Array(this.half - first + 1);
    let sum = 0;
    for (let j = 0; j < w.length; j++) {
      const x = Math.abs(first + j - frac);
      const a = 2 * Math.PI * this.cutoff * x;
      const sinc = x === 0 ? 1 : Math.sin(a) / a;
      const win = 0.42 + 0.5 * Math.cos((Math.PI * x) / this.half) + 0.08 * Math.cos((2 * Math.PI * x) / this.half);
      w[j] = sinc * Math.max(0, win);
      sum += w[j];
    }
    for (let j = 0; j < w.length; j++) w[j] /= sum;
    // Odd rates could need thousands of sets; past 1000 they are worked out each time instead of kept.
    if (this.weights.size < 1000) this.weights.set(phase, w);
    return w;
  }

  /** Outputs samples while `more(base, position * toRate)` says the input for them is there. */
  private produce(more: (base: number, num: number) => boolean): Float32Array {
    const out: number[] = [];
    for (;;) {
      const num = this.outIndex * this.fromRate;
      const base = Math.floor(num / this.toRate);
      if (!more(base, num)) break;
      const phase = num - base * this.toRate;
      const w = this.weightsFor(phase);
      const from = base - this.half + (phase > 0 ? 1 : 0) - this.bufStart;
      let sum = 0;
      for (let j = 0; j < w.length; j++) sum += this.buf[from + j] * w[j];
      out.push(sum);
      this.outIndex++;
    }
    const nextBase = Math.floor((this.outIndex * this.fromRate) / this.toRate);
    const keepFrom = nextBase - this.half;
    if (keepFrom > this.bufStart) {
      this.buf = this.buf.slice(keepFrom - this.bufStart);
      this.bufStart = keepFrom;
    }
    return Float32Array.from(out);
  }
}

/** Root-mean-square loudness of a stretch of samples (0 = silence, about 0.05 to 0.2 = speech near the mic). */
export function rms(samples: Float32Array, start = 0, end = samples.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i] * samples[i];
  return end > start ? Math.sqrt(sum / (end - start)) : 0;
}

// A knock on the table or a cough is a few milliseconds louder than any speech. The loudest 0.05% of
// samples are left out when the gain is worked out (they are clipped instead), so one click cannot keep
// the whole piece quiet.
const PEAK_IGNORE_SHARE = 0.0005;
const PEAK_BINS = 2048;

/** The level only PEAK_IGNORE_SHARE of the samples go above (the plain peak for short pieces). */
function robustPeak(samples: Float32Array): number {
  const counts = new Uint32Array(PEAK_BINS);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.min(1, Math.abs(samples[i]));
    if (a > peak) peak = a;
    counts[Math.min(PEAK_BINS - 1, Math.floor(a * PEAK_BINS))]++;
  }
  let allowed = Math.floor(samples.length * PEAK_IGNORE_SHARE);
  if (allowed === 0) return peak;
  for (let b = PEAK_BINS - 1; b > 0; b--) {
    if (counts[b] > allowed) return Math.min(peak, (b + 1) / PEAK_BINS);
    allowed -= counts[b];
  }
  return peak;
}

/**
 * Sets a piece's loud speech at 90%: a quiet patient is brought up, a clipping piece is turned down.
 * The gain is capped at 8x so room noise in a nearly silent piece is not blown up.
 */
export function normalizePeak(samples: Float32Array, target = 0.9, maxGain = 8): Float32Array {
  const peak = robustPeak(samples);
  if (peak === 0) return samples.slice();
  const gain = Math.min(maxGain, target / peak);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  return out;
}

/** 16-bit mono PCM WAV file bytes. */
export function encodeWav(samples: Float32Array, sampleRate = SPEECH_SAMPLE_RATE): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[offset + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

/** Base64 of bytes, in slices so a 1 MB piece does not overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
