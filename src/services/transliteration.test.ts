import { describe, expect, it } from 'vitest';
import { devanagariToEnglishAlphabet } from './transliteration';
import { hasArabicScript, MAX_UPLOAD_AUDIO_BYTES } from '../utils/voiceScript';

describe('devanagariToEnglishAlphabet', () => {
  it('leaves no Devanagari and no stray dot marks behind', () => {
    // ज़ written the way speech recognition writes it: ज + nukta
    const out = devanagariToEnglishAlphabet('भाई मेरा सर ज़िद दे रहा है');
    expect(out).not.toMatch(/[ऀ-ॿ]/);
    expect(out).not.toMatch(/़/);
    expect(out).toContain('zid');
  });

  it('reads the one-character form of the dotted letters too', () => {
    expect((devanagariToEnglishAlphabet('ज़िद')).toLowerCase()).toContain('zid');
    expect(devanagariToEnglishAlphabet('फ़ायदा')).toMatch(/^F/);
  });

  it('writes normal sentence case, not a capital on every Hindi word', () => {
    const out = devanagariToEnglishAlphabet('मुझे घबराहट और पसीना आता है, ठंडा पानी चाहिए');
    expect(out).toMatch(/^M/);
    expect(out.slice(1)).not.toMatch(/\s[A-Z]/);
  });

  it('puts a capital at the start of each sentence and line, keeps English words as they were', () => {
    const out = devanagariToEnglishAlphabet('दो हफ्ते से सर में दर्द है। रात को नींद नहीं आती, office का tension है।');
    expect(out).toMatch(/^D/);
    expect(out).toMatch(/\.\s+R/);
    expect(out).toContain('office');
    expect(out).toContain('tension');
  });

  it('keeps Dr. and text without Devanagari unchanged', () => {
    expect(devanagariToEnglishAlphabet('already roman text')).toBe('already roman text');
    expect(devanagariToEnglishAlphabet('डॉ सहाब')).toMatch(/^Dr\./);
  });
});

describe('voice script helpers', () => {
  it('notices Urdu / Arabic script but not Devanagari or English', () => {
    expect(hasArabicScript('بھائی میرا سر')).toBe(true);
    expect(hasArabicScript('Patient: सर दर्द')).toBe(false);
    expect(hasArabicScript('Doctor: kya hua?')).toBe(false);
  });

  it('upload limit stays under what Cloud Run accepts after base64 growth', () => {
    const base64Bytes = Math.ceil((MAX_UPLOAD_AUDIO_BYTES * 4) / 3);
    expect(base64Bytes).toBeLessThan(32 * 1024 * 1024);
  });
});
