import { describe, expect, it } from 'vitest';
import { calcBmi, missingFields, validateVitals, vitalsSummary } from './vitals';

const good = { heightCm: 170, weightKg: 70, bmi: 24.2, pulseBpm: 78, bpSys: 120, bpDia: 80, rrBpm: 16, spo2Pct: 98, bslR: 110, caseBeforeTaking: 'Calm, no distress' } as const;

describe('vitals: BMI', () => {
  it('works out BMI from height and weight', () => {
    expect(calcBmi(170, 70)).toBe(24.2);
    expect(calcBmi('170', '70')).toBe(24.2);
    expect(calcBmi(100, 20)).toBe(20);
  });
  it('stays empty until both are real', () => {
    expect(calcBmi('', 70)).toBe('');
    expect(calcBmi(170, '')).toBe('');
    expect(calcBmi(0, 70)).toBe('');
    expect(calcBmi(170, -5)).toBe('');
  });
});

describe('vitals: validation', () => {
  it('accepts a complete, believable set', () => {
    expect(validateVitals({ ...good })).toEqual({});
  });
  it('flags every empty field when nothing is filled', () => {
    const e = validateVitals({ heightCm: '', weightKg: '', bmi: '', pulseBpm: '', bpSys: '', bpDia: '', rrBpm: '', spo2Pct: '', bslR: '', caseBeforeTaking: '' });
    expect(missingFields(e)).toEqual(['heightCm', 'weightKg', 'bmi', 'pulseBpm', 'bpSys', 'bpDia', 'rrBpm', 'spo2Pct', 'bslR', 'caseBeforeTaking']);
    expect(validateVitals(null).heightCm).toMatch(/Enter the height/);
    expect(validateVitals(null).spo2Pct).toBe('Enter the SpO2 oxygen level.');
    expect(validateVitals(null).bpSys).toBe('Enter the upper blood pressure.');
  });
  it('treats 0 as not filled in properly', () => {
    expect(validateVitals({ ...good, pulseBpm: 0 }).pulseBpm).toMatch(/between 20 and 250/);
  });
  it('catches typing slips', () => {
    expect(validateVitals({ ...good, heightCm: 1700 }).heightCm).toMatch(/between 30 and 250 cm/);
    expect(validateVitals({ ...good, spo2Pct: 108 }).spo2Pct).toMatch(/between 50 and 100/);
    expect(validateVitals({ ...good, weightKg: 7000 }).weightKg).toMatch(/weight/i);
  });
  it('needs the upper blood pressure above the lower', () => {
    expect(validateVitals({ ...good, bpSys: 80, bpDia: 120 }).bpSys).toMatch(/higher than the lower/);
    expect(validateVitals({ ...good, bpSys: 80, bpDia: 80 }).bpSys).toMatch(/higher than the lower/);
  });
  it('BMI is flagged only when height or weight is missing', () => {
    expect(validateVitals({ ...good, weightKg: '' }).bmi).toMatch(/Enter both first/);
    expect(validateVitals({ ...good }).bmi).toBeUndefined();
  });
  it('needs a real written observation', () => {
    expect(validateVitals({ ...good, caseBeforeTaking: '   ' }).caseBeforeTaking).toMatch(/Write what you observed/);
    expect(validateVitals({ ...good, caseBeforeTaking: '12' }).caseBeforeTaking).toMatch(/in words/);
    expect(validateVitals({ ...good, caseBeforeTaking: 'ok' }).caseBeforeTaking).toMatch(/in words/);
    expect(validateVitals({ ...good, caseBeforeTaking: 'Calm' })).toEqual({});
  });
  it('summarises what needs attention, in screen order', () => {
    expect(vitalsSummary(validateVitals({ ...good, pulseBpm: '', caseBeforeTaking: '' }))).toBe('Complete all vitals before continuing. Needs attention: Pulse Rate, Before Case Taking.');
    expect(vitalsSummary({})).toBe('');
  });
});
