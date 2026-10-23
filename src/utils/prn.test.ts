import { describe, expect, it } from 'vitest';
import { fullPrn, normalizePrn, prnIsExact, prnMatches } from './prn';

describe('normalizePrn', () => {
  it('strips leading zeros from numbers', () => {
    expect(normalizePrn('0001')).toBe('1');
    expect(normalizePrn('0042')).toBe('42');
  });
  it('keeps a lone zero and trims', () => {
    expect(normalizePrn('0')).toBe('0');
    expect(normalizePrn(' 0007 ')).toBe('7');
  });
  it('lower-cases non-numeric PRNs without changing them', () => {
    expect(normalizePrn('AB-01')).toBe('ab-01');
  });
  it('survives empty input', () => {
    expect(normalizePrn('')).toBe('');
    expect(normalizePrn(undefined as unknown as string)).toBe('');
  });
});

describe('prnMatches', () => {
  it('finds 0042 from 42, 042, 0042 and PEACE-0042', () => {
    for (const q of ['42', '042', '0042', 'PEACE-0042', 'peace-42']) {
      expect(prnMatches('0042', q), q).toBe(true);
    }
  });
  it('does not match a different number', () => {
    expect(prnMatches('0042', '43')).toBe(false);
    expect(prnMatches('0042', '')).toBe(false);
  });
  it('matches by prefix on numbers', () => {
    expect(prnMatches('0420', '42')).toBe(true);
  });
});

describe('prnIsExact', () => {
  it('is exact only for the same number', () => {
    expect(prnIsExact('0042', '42')).toBe(true);
    expect(prnIsExact('0042', 'PEACE-0042')).toBe(true);
    expect(prnIsExact('0420', '42')).toBe(false);
    expect(prnIsExact('0042', '')).toBe(false);
  });
});

describe('fullPrn', () => {
  it('joins the upper-cased clinic code and the PRN', () => {
    expect(fullPrn('peace', '0042')).toBe('PEACE-0042');
  });
});
