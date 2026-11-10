/**
 * Sound helpers for the voice recorder, kept free of browser APIs so they can be tested.
 * The speech engine works at 16 kHz mono, so the microphone is turned into exactly that,
 * as plain 16-bit WAV: nothing is lost to compression before Whisper hears it.
 */

export const SPEECH_SAMPLE_RATE = 16000;

/** Averages the input over each output sample's span, which also filters out sound Whisper cannot use. */
export function downsample(input: Float32Array, fromRate: number, toRate = SPEECH_SAMPLE_RATE): Float32Array {
  if (fromRate === toRate) return input.slice();
  if (fromRate < toRate) throw new Error(`Cannot raise ${fromRate} Hz to ${toRate} Hz`);
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/**
 * Feeds microphone blocks of any rate through the same averaging as `downsample`, carrying the
 * leftover input and the fractional position over, so blocks join without lost or doubled samples.
 */
export class Resampler {
  private rest = new Float32Array(0);
  private pos = 0;
  private readonly ratio: number;
  constructor(fromRate: number, toRate = SPEECH_SAMPLE_RATE) {
    if (fromRate < toRate) throw new Error(`Cannot raise ${fromRate} Hz to ${toRate} Hz`);
    this.ratio = fromRate / toRate;
  }

  push(block: Float32Array): Float32Array {
    const joined = new Float32Array(this.rest.length + block.length);
    joined.set(this.rest);
    joined.set(block, this.rest.length);
    const out = new Float32Array(Math.max(0, Math.floor((joined.length - this.pos) / this.ratio)));
    let i = this.pos;
    let n = 0;
    while (n < out.length && i + this.ratio <= joined.length) {
      const start = Math.floor(i);
      const end = Math.max(start + 1, Math.floor(i + this.ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += joined[j];
      out[n++] = sum / (end - start);
      i += this.ratio;
    }
    const consumed = Math.floor(i);
    this.rest = joined.slice(consumed);
    this.pos = i - consumed;
    return n === out.length ? out : out.slice(0, n);
  }
}

/** Root-mean-square loudness of a stretch of samples (0 = silence, about 0.05 to 0.2 = speech near the mic). */
export function rms(samples: Float32Array, start = 0, end = samples.length): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += samples[i] * samples[i];
  return end > start ? Math.sqrt(sum / (end - start)) : 0;
}

/**
 * Sets a piece's loudest sound at 90%: a quiet patient is brought up, a clipping piece is turned down.
 * The gain is capped at 8x so room noise in a nearly silent piece is not blown up.
 */
export function normalizePeak(samples: Float32Array, target = 0.9, maxGain = 8): Float32Array {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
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
