import { describe, expect, it } from 'vitest';
import { bytesToBase64, downsample, encodeWav, normalizePeak, Resampler, rms } from './voiceAudio';

describe('voice audio helpers', () => {
  it('turns 48 kHz into 16 kHz and keeps the level of a low tone', () => {
    const input = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 200 * i) / 48000));
    const out = downsample(input, 48000);
    expect(out.length).toBe(16000);
    expect(rms(out)).toBeGreaterThan(0.34);
    expect(rms(out)).toBeLessThan(0.36);
  });

  it('works for 44.1 kHz in blocks, without losing samples at block edges', () => {
    const r = new Resampler(44100);
    let total = 0;
    for (let i = 0; i < 100; i++) total += r.push(new Float32Array(4096).fill(0.2)).length;
    total += r.flush().length;
    expect(Math.abs(total - (4096 * 100 * 16000) / 44100)).toBeLessThanOrEqual(1);
  });

  it('gives the same samples whatever the block sizes', () => {
    const input = Float32Array.from({ length: 30000 }, (_, i) => Math.sin(i * 0.37) * 0.3 + Math.sin(i * 0.051) * 0.2);
    const whole = downsample(input, 44100);
    const r = new Resampler(44100);
    const parts: number[] = [];
    for (let at = 0; at < input.length;) {
      const size = 128 + ((at * 7) % 3000);
      parts.push(...r.push(input.subarray(at, at + size)));
      at += size;
    }
    parts.push(...r.flush());
    expect(parts.length).toBe(whole.length);
    for (let i = 0; i < whole.length; i++) expect(Math.abs(parts[i] - whole[i])).toBeLessThan(1e-5);
  });

  // An "s" or "sh" has most of its sound between 8 and 14 kHz. Left in, it lands inside the speech band at 16 kHz.
  it('removes sound above 8 kHz instead of folding it into the speech band', () => {
    for (const [rate, hz] of [[48000, 12000], [44100, 11025], [48000, 9000]]) {
      const tone = Float32Array.from({ length: rate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
      const out = downsample(tone, rate).subarray(100, 15900);
      expect(rms(out)).toBeLessThan(0.5 * Math.SQRT1_2 * 0.01);
    }
  });

  it('keeps speech sounds up to 6 kHz at their level', () => {
    for (const hz of [300, 2000, 4000, 6000]) {
      const tone = Float32Array.from({ length: 44100 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / 44100));
      const out = downsample(tone, 44100).subarray(100, 15900);
      expect(rms(out) / (0.5 * Math.SQRT1_2)).toBeGreaterThan(0.95);
      expect(rms(out) / (0.5 * Math.SQRT1_2)).toBeLessThan(1.05);
    }
  });

  it('brings a quiet piece up, caps the gain, and turns a clipping piece down', () => {
    const quiet = new Float32Array([0.05, -0.1, 0.02]);
    expect(Math.max(...normalizePeak(quiet).map(Math.abs))).toBeCloseTo(0.8, 5);
    const faint = new Float32Array([0.01, -0.01]);
    expect(Math.max(...normalizePeak(faint).map(Math.abs))).toBeCloseTo(0.08, 5);
    const loud = new Float32Array([1, -1, 0.5]);
    expect(Math.max(...normalizePeak(loud).map(Math.abs))).toBeCloseTo(0.9, 5);
    expect(normalizePeak(new Float32Array(3))).toEqual(new Float32Array(3));
  });

  it('a short knock does not keep the whole piece quiet', () => {
    const speech = Float32Array.from({ length: 160000 }, (_, i) => 0.1 * Math.sin(i * 0.2));
    speech.fill(0.95, 5000, 5040);
    const out = normalizePeak(speech);
    const speechPeak = Math.max(...out.subarray(20000, 40000).map(Math.abs));
    expect(speechPeak).toBeGreaterThan(0.8);
    expect(out.every(v => Math.abs(v) <= 1)).toBe(true);
  });

  it('writes a valid 16-bit mono WAV header', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1]), 16000);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(6);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
  });

  it('base64 of a large piece decodes back to the same bytes', () => {
    const bytes = Uint8Array.from({ length: 100000 }, (_, i) => (i * 7) % 256);
    const decoded = Uint8Array.from(atob(bytesToBase64(bytes)), c => c.charCodeAt(0));
    expect(decoded).toEqual(bytes);
  });
});
