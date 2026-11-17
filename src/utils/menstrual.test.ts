import { describe, expect, it } from 'vitest';
import { cleanCount, formatLmp, gpalWarning, lmpMessage, lmpProblem, localToday, menstrualSummary, resolveChoice } from './menstrual';

describe('menstrual: GPAL numbers', () => {
  it('keeps only whole, non-negative numbers', () => {
    expect(cleanCount('3')).toBe('3');
    expect(cleanCount('-2')).toBe('2');
    expect(cleanCount('1.5')).toBe('15');
    expect(cleanCount('abc')).toBe('');
    expect(cleanCount('')).toBe('');
  });
  it('keeps a real zero, drops leading zeros, caps at 2 digits', () => {
    expect(cleanCount('0')).toBe('0');
    expect(cleanCount('007')).toBe('0');
    expect(cleanCount('012')).toBe('1');
    expect(cleanCount('123')).toBe('12');
  });
  it('warns only when para plus abortions is more than gravida', () => {
    expect(gpalWarning(undefined)).toBe('');
    expect(gpalWarning({})).toBe('');
    expect(gpalWarning({ gravida: '3', para: '1', abortions: '1' })).toBe('');
    expect(gpalWarning({ gravida: '2', para: '2', abortions: '1' })).toMatch(/more than gravida/);
    expect(gpalWarning({ gravida: '', para: '2' })).toBe('');
    expect(gpalWarning({ gravida: '2', para: '0', abortions: '0' })).toBe('');
  });
});

describe('menstrual: LMP date', () => {
  it('uses the local calendar day, not UTC', () => {
    expect(localToday(new Date(2026, 10, 11, 0, 30))).toBe('2026-11-11');
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('accepts empty, today and past dates', () => {
    expect(lmpProblem('', '2026-11-11')).toBe('');
    expect(lmpProblem('2026-11-11', '2026-11-11')).toBe('');
    expect(lmpProblem('2026-10-20', '2026-11-11')).toBe('');
  });
  it('rejects future, impossible and very old dates', () => {
    expect(lmpProblem('2026-11-12', '2026-11-11')).toBe('future');
    expect(lmpProblem('2026-02-30', '2026-11-11')).toBe('invalid');
    expect(lmpProblem('11-11-2026', '2026-11-11')).toBe('invalid');
    expect(lmpProblem('0002-01-01', '2026-11-11')).toBe('too-old');
    expect(lmpMessage('future')).toMatch(/future/);
    expect(lmpMessage('')).toBe('');
  });
  it('shows stored dates day first', () => {
    expect(formatLmp('2026-10-05')).toBe('05-10-2026');
    expect(formatLmp(undefined)).toBe('');
  });
});

describe('menstrual: summary for case paper and past visits', () => {
  it('is null when nothing was recorded', () => {
    expect(menstrualSummary(undefined)).toBeNull();
    expect(menstrualSummary({})).toBeNull();
    expect(menstrualSummary({ cycleLength: '', flow: ' ' })).toBeNull();
  });
  it('says not applicable and ignores kept values', () => {
    expect(menstrualSummary({ notApplicable: true, flow: 'Heavy' })).toEqual({ notApplicable: true, items: [] });
  });
  it('lists only what was entered', () => {
    const s = menstrualSummary({ lmp: '2026-10-05', cycleLength: 'Irregular', flow: 'Scanty', gravida: '2', para: '1', abortions: '', living: '1' });
    expect(s?.items).toEqual([
      { label: 'LMP', value: '05-10-2026' },
      { label: 'Cycle length', value: 'Irregular' },
      { label: 'Flow', value: 'Scanty' },
      { label: 'GPAL', value: 'G2 P1 L1' },
    ]);
  });
  it('shows typed text for Other, or Other when nothing was typed', () => {
    expect(resolveChoice('Other', ' 45 days ')).toBe('45 days');
    expect(resolveChoice('Other', '')).toBe('Other');
    expect(resolveChoice('28 days', 'leftover')).toBe('28 days');
    expect(menstrualSummary({ bleedingDuration: 'Other', bleedingDurationOther: '10 days' })?.items).toEqual([{ label: 'Bleeding duration', value: '10 days' }]);
  });
  it('shows the optional notes right after LMP and flow', () => {
    expect(menstrualSummary({ lmp: '2026-10-05', lmpNotes: ' spotting after ', flow: 'Heavy', flowNotes: 'clots' })?.items).toEqual([
      { label: 'LMP', value: '05-10-2026' },
      { label: 'LMP details', value: 'spotting after' },
      { label: 'Flow', value: 'Heavy' },
      { label: 'Flow details', value: 'clots' },
    ]);
    expect(menstrualSummary({ lmpNotes: '  ', flowNotes: '' })).toBeNull();
  });
  it('keeps a zero count', () => {
    expect(menstrualSummary({ gravida: '0', para: '0' })?.items).toEqual([{ label: 'GPAL', value: 'G0 P0' }]);
  });
});
