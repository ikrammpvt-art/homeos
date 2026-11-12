import { describe, expect, it } from 'vitest';
import { contextBefore, joinPieces, levelFromRms, mainLanguage, unsureCount, type WrittenPiece } from './voicePieces';

const piece = (index: number, texts: string[], language = 'hindi', unsure: number[] = []): WrittenPiece => ({
  index, language, lines: texts.map((text, i) => ({ text, unsure: unsure.includes(i) })),
});

describe('voice pieces', () => {
  it('joins pieces in recording order and marks unsure lines', () => {
    const text = joinPieces([piece(1, ['raat ko neend nahi aati']), piece(0, ['Namaste', 'kya takleef hai'], 'hindi', [1])]);
    expect(text).toBe('Namaste\nkya takleef hai (?)\nraat ko neend nahi aati');
  });

  it('context for the next piece is the end of what came before it, cut at a word', () => {
    const long = Array.from({ length: 80 }, (_, i) => `shabd${i}`).join(' ');
    const ctx = contextBefore([piece(0, [long]), piece(3, ['later'])], 2);
    expect(ctx.length).toBeLessThanOrEqual(220);
    expect(ctx.endsWith('shabd79')).toBe(true);
    expect(ctx.startsWith('shabd')).toBe(true);
    expect(contextBefore([piece(0, ['pehle'])], 0)).toBe('');
  });

  it('lines Whisper was unsure about are not passed on as context', () => {
    const ctx = contextBefore([piece(0, ['mera naam Ikram hai', 'mre mra mim hr', 'neend nahi aati'], 'hindi', [1])], 1);
    expect(ctx).toBe('mera naam Ikram hai neend nahi aati');
  });

  it('main language counts Indian languages by words and ignores English', () => {
    expect(mainLanguage([piece(0, ['I have fever since two days'], 'english'), piece(1, ['mala tap aahe'], 'marathi')])).toBe('mr');
    expect(mainLanguage([piece(0, ['ek do'], 'hindi'), piece(1, ['mala tap aahe khup divas'], 'marathi')])).toBe('mr');
    expect(mainLanguage([piece(0, ['hello'], 'english')])).toBeNull();
    expect(mainLanguage([])).toBeNull();
  });

  it('counts unsure lines and maps loudness to the meter', () => {
    expect(unsureCount([piece(0, ['a', 'b'], 'hindi', [0, 1]), piece(1, ['c'])])).toBe(2);
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(0.001)).toBe(0);
    expect(levelFromRms(1)).toBe(1);
    expect(levelFromRms(0.05)).toBeGreaterThan(0.3);
  });
});
