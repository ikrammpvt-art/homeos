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

describe('devanagariToEnglishAlphabet: how people really spell Hindi', () => {
  it('drops the silent "a" Hindi does not say', () => {
    expect(devanagariToEnglishAlphabet('करते')).toBe('Karte');
    expect(devanagariToEnglishAlphabet('लड़का')).toBe('Ladka');
    expect(devanagariToEnglishAlphabet('समझना')).toBe('Samajhna');
    expect(devanagariToEnglishAlphabet('कमरा')).toBe('Kamra');
    expect(devanagariToEnglishAlphabet('कमर')).toBe('Kamar');
    expect(devanagariToEnglishAlphabet('प्रकार')).toBe('Prakar');
  });

  it('reads the screenshot sentences naturally, with English words in English', () => {
    expect(devanagariToEnglishAlphabet('मेरे पीरियड्स जितने पेन हो रहे हैं')).toBe('Mere periods jitne pain ho rahe hain');
    expect(devanagariToEnglishAlphabet('दो हफ्ते से सिर में दर्द है')).toBe('Do hafte se sir mein dard hai');
    expect(devanagariToEnglishAlphabet('बीपी बढ़ा हुआ है')).toMatch(/^BP /);
    expect(devanagariToEnglishAlphabet('गलती')).toBe('Galti');
  });

  it('changes whole words only', () => {
    expect(devanagariToEnglishAlphabet('कमर में दर्द')).toBe('Kamar mein dard');
  });
});

describe('Lemonfox word-for-word output into English letters (Step 186)', () => {
  it('keeps the "a" before a nasal dot: ghanta, not ghnta', () => {
    expect(devanagariToEnglishAlphabet('दो घंटा लगता है')).toBe('Do ghanta lagta hai');
    expect(devanagariToEnglishAlphabet('डोकं')).toBe('Dokan');
  });

  it('English words Whisper wrote in Devanagari come back as English words', () => {
    expect(devanagariToEnglishAlphabet('मेरा एक पर्सनल प्रॉब्लम है जो मैं किसी से शेयर नहीं कर सकता'))
      .toBe('Mera ek personal problem hai jo main kisi se share nahi kar sakta');
    expect(devanagariToEnglishAlphabet('काफी स्ट्रेस भी रहता है, पॉटी करते टाइम ब्लड भी निकलता है'))
      .toBe('Kafi stress bhi rahta hai, potty karte time blood bhi nikalta hai');
  });

  it('a whole Hinglish answer reads like it was spoken; English words already in English letters stay', () => {
    expect(devanagariToEnglishAlphabet('हेलो, मेरा नाम इक्राम है। Doctor, but मेरे को नहीं समझ में आ रहा है।'))
      .toBe('Hello, mera naam ikram hai. Doctor, but mere ko nahi samajh mein aa raha hai.');
    expect(devanagariToEnglishAlphabet('पता नहीं यार, figure out नहीं कर पा रहा।')).toBe('Pata nahi yaar, figure out nahi kar pa raha.');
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
