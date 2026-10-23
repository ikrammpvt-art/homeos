import { describe, expect, it } from 'vitest';
import { ageFromDob, ageInYears, formatAge, formatAgeShort, patientAge } from './age';

const today = new Date(2026, 9, 23); // 23 Oct 2026 (local time)

describe('ageFromDob', () => {
  it('counts whole years and not a year more before the birthday', () => {
    expect(ageFromDob('2001-10-23', today)).toEqual({ age: 25, unit: 'Years' });
    expect(ageFromDob('2001-10-24', today)).toEqual({ age: 24, unit: 'Years' });
    expect(ageFromDob('2001-12-30', today)).toEqual({ age: 24, unit: 'Years' });
  });
  it('uses months under a year and days under a month', () => {
    expect(ageFromDob('2026-03-23', today)).toEqual({ age: 7, unit: 'Months' });
    expect(ageFromDob('2025-10-24', today)).toEqual({ age: 11, unit: 'Months' });
    expect(ageFromDob('2026-10-01', today)).toEqual({ age: 22, unit: 'Days' });
    expect(ageFromDob('2026-10-23', today)).toEqual({ age: 0, unit: 'Days' });
  });
  it('handles 29 February births', () => {
    expect(ageFromDob('2000-02-29', new Date(2026, 1, 28))).toEqual({ age: 25, unit: 'Years' });
    expect(ageFromDob('2000-02-29', new Date(2026, 2, 1))).toEqual({ age: 26, unit: 'Years' });
  });
  it('rejects empty, malformed, impossible and future dates', () => {
    for (const bad of ['', undefined, null, 'x', '2001-13-01', '2001-02-30', '30-12-2001', '2026-10-24', '2030-01-01']) {
      expect(ageFromDob(bad as string, today), String(bad)).toBeNull();
    }
  });
});

describe('patientAge', () => {
  it('prefers the date of birth over a stale saved age', () => {
    expect(patientAge({ age: 25, ageUnit: 'Years', dob: '1990-01-01' }, today)).toEqual({ age: 36, unit: 'Years' });
  });
  it('falls back to the saved age when there is no date of birth', () => {
    expect(patientAge({ age: 40, ageUnit: 'Years', dob: '' }, today)).toEqual({ age: 40, unit: 'Years' });
    expect(patientAge({ age: 6, ageUnit: 'Months' }, today)).toEqual({ age: 6, unit: 'Months' });
  });
  it('is null when nothing is known (a saved 0 means "not entered")', () => {
    expect(patientAge({ age: 0, ageUnit: 'Years', dob: '' }, today)).toBeNull();
    expect(patientAge({}, today)).toBeNull();
  });
});

describe('formatters', () => {
  it('formats long and short', () => {
    expect(formatAge({ dob: '2001-10-23' }, today)).toBe('25 Years');
    expect(formatAge({ dob: '2025-10-23' }, today)).toBe('1 Year');
    expect(formatAge({ dob: '2026-03-23' }, today)).toBe('7 Months');
    expect(formatAgeShort({ dob: '2001-10-23' }, today)).toBe('25y');
    expect(formatAgeShort({ dob: '2026-03-23' }, today)).toBe('7m');
    expect(formatAgeShort({ dob: '2026-10-01' }, today)).toBe('22d');
  });
  it('gives an empty string when unknown', () => {
    expect(formatAge({ age: 0 }, today)).toBe('');
    expect(formatAgeShort({}, today)).toBe('');
  });
  it('ageInYears gives 0 for babies and null when unknown', () => {
    expect(ageInYears({ dob: '2026-03-23' }, today)).toBe(0);
    expect(ageInYears({ age: 33 }, today)).toBe(33);
    expect(ageInYears({}, today)).toBeNull();
  });
});
