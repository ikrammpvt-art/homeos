import { describe, expect, it } from 'vitest';
import { HP_ALPHABET, compactHpId, formatHpId, hpCheckChar, isValidHpId, looksLikeHpId } from './patientId';

// The SAME vectors are asserted in scripts/patient-id-db-check.mjs against the SQL function.
export const VECTORS: [string, string][] = [
  ['2222222222', ''], ['ABCDEFGHJK', ''], ['7K4M9QXRT2', ''], ['ZZZZZZZZZZ', ''], ['23456789AB', ''],
];

describe('HomeOS Patient ID', () => {
  it('has no look-alike characters', () => {
    expect(HP_ALPHABET).toHaveLength(30);
    for (const bad of '01OILU') expect(HP_ALPHABET).not.toContain(bad);
  });

  it('check characters are stable (shared with the database test)', () => {
    const out = VECTORS.map(([body]) => hpCheckChar(body));
    expect(out.every(c => c && HP_ALPHABET.includes(c))).toBe(true);
    expect(out).toMatchInlineSnapshot(`
      [
        "3",
        "3",
        "M",
        "3",
        "6",
      ]
    `);
  });

  it('formats and validates a good ID, however it was typed', () => {
    const body = '7K4M9QXRT2';
    const id = `HP-${body.slice(0, 5)}-${body.slice(5)}-${hpCheckChar(body)}`;
    expect(isValidHpId(id)).toBe(true);
    expect(isValidHpId(id.toLowerCase())).toBe(true);
    expect(isValidHpId(id.replace(/-/g, ' '))).toBe(true);
    expect(formatHpId(id.replace(/-/g, ''))).toBe(id);
    expect(compactHpId(` hp ${body.slice(0, 5)} ${body.slice(5)} ${hpCheckChar(body)} `)).toBe(`HP${body}${hpCheckChar(body)}`);
  });

  it('refuses wrong shapes and look-alike letters', () => {
    expect(isValidHpId('')).toBe(false);
    expect(isValidHpId('KAJU-0001')).toBe(false);
    expect(isValidHpId('HP-7K4M9-QXRT2')).toBe(false);
    expect(isValidHpId('HP-0K4M9-QXRT2-3')).toBe(false); // zero is not in the alphabet
    expect(looksLikeHpId('KAJU-0001')).toBe(false);
    expect(formatHpId('nonsense')).toBe('');
  });

  it('catches EVERY single mistyped character and EVERY swapped pair, on 300 random IDs', () => {
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    let tested = 0;
    for (let k = 0; k < 300; k++) {
      let body = '';
      for (let i = 0; i < 10; i++) body += HP_ALPHABET[rnd(30)];
      const id = `HP${body}${hpCheckChar(body)}`;
      expect(isValidHpId(id)).toBe(true);
      for (let pos = 2; pos < id.length; pos++) {
        for (const ch of HP_ALPHABET) {
          if (ch === id[pos]) continue;
          expect(isValidHpId(id.slice(0, pos) + ch + id.slice(pos + 1))).toBe(false);
          tested++;
        }
        if (pos < id.length - 1 && id[pos] !== id[pos + 1]) {
          const swapped = id.slice(0, pos) + id[pos + 1] + id[pos] + id.slice(pos + 2);
          expect(isValidHpId(swapped)).toBe(false);
          tested++;
        }
      }
    }
    expect(tested).toBeGreaterThan(90000);
  });
});
