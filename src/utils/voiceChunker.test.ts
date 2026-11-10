import { describe, expect, it } from 'vitest';
import { VoiceChunker, MIN_SPEECH_SECONDS } from './voiceChunker';
import { SPEECH_SAMPLE_RATE } from './voiceAudio';

const rate = SPEECH_SAMPLE_RATE;
// "Speech" = a 220 Hz tone at a talking level; "silence" = faint room noise.
const tone = (seconds: number, level = 0.1) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => level * Math.sin((2 * Math.PI * 220 * i) / rate));
const hush = (seconds: number) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => 0.0005 * Math.sin(i * 1.7));
const concat = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
};
const seconds = (samples: Float32Array) => samples.length / rate;

describe('VoiceChunker', () => {
  it('cuts at the first pause after the minimum length, not in the middle of speech', () => {
    const c = new VoiceChunker();
    const pieces = c.push(concat(hush(0.5), tone(10), hush(0.6), tone(10), hush(0.6), tone(4)));
    expect(pieces).toHaveLength(1);
    // lead-in + 10 s talk + pause + 10 s talk + the pause kept at the end (under half a second each)
    expect(seconds(pieces[0].samples)).toBeGreaterThan(20);
    expect(seconds(pieces[0].samples)).toBeLessThan(22);
    const rest = c.flush();
    expect(rest).not.toBeNull();
    expect(rest!.speechSeconds).toBeGreaterThan(3.5);
  });

  it('never makes a piece longer than the maximum, even without a pause', () => {
    const c = new VoiceChunker();
    const pieces = c.push(tone(70));
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    for (const p of pieces) expect(seconds(p.samples)).toBeLessThanOrEqual(28.01);
    const all = pieces.reduce((n, p) => n + p.samples.length, 0) + (c.flush()?.samples.length || 0);
    expect(all).toBe(70 * rate);
  });

  it('shortens a long silence to half a second and keeps every second of speech', () => {
    const c = new VoiceChunker();
    c.push(concat(tone(3), hush(8), tone(3)));
    const piece = c.flush()!;
    expect(seconds(piece.samples)).toBeGreaterThan(6.3);
    expect(seconds(piece.samples)).toBeLessThan(7.1);
    expect(piece.speechSeconds).toBeGreaterThan(5.9);
  });

  it('a stretch of silence becomes a piece too short to send', () => {
    const c = new VoiceChunker();
    c.push(hush(30));
    const piece = c.flush();
    expect(!piece || piece.speechSeconds < MIN_SPEECH_SECONDS).toBe(true);
  });

  it('hears a quiet patient after a loud doctor', () => {
    const c = new VoiceChunker();
    c.push(concat(tone(5, 0.3), hush(1), tone(5, 0.01)));
    const piece = c.flush()!;
    expect(piece.speechSeconds).toBeGreaterThan(9.5);
  });

  it('accepts samples in odd-sized blocks without losing any', () => {
    const c = new VoiceChunker();
    const signal = concat(tone(4), hush(0.5), tone(4));
    let got = 0;
    for (let i = 0; i < signal.length; i += 333) for (const p of c.push(signal.subarray(i, i + 333))) got += p.samples.length;
    got += c.flush()?.samples.length || 0;
    expect(got).toBe(signal.length);
  });
});
