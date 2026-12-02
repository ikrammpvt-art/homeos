import { describe, expect, it } from 'vitest';
import { allowNumberKey, calcBmi, caseBeforeTakingProblem, isCleanNumber, liveVitalsErrors, missingFields, validateVitals, vitalsSummary } from './vitals';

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
  it('flags every required empty field when nothing is filled (Blood Sugar is optional)', () => {
    const e = validateVitals({ heightCm: '', weightKg: '', bmi: '', pulseBpm: '', bpSys: '', bpDia: '', rrBpm: '', spo2Pct: '', bslR: '', caseBeforeTaking: '' });
    expect(missingFields(e)).toEqual(['heightCm', 'weightKg', 'bmi', 'pulseBpm', 'bpSys', 'bpDia', 'rrBpm', 'spo2Pct', 'caseBeforeTaking']);
    expect(validateVitals(null).heightCm).toMatch(/Enter the height/);
    expect(validateVitals(null).spo2Pct).toBe('Enter the SpO2 oxygen level.');
    expect(validateVitals(null).bpSys).toBe('Enter the upper blood pressure.');
    expect(validateVitals(null).bslR).toBeUndefined();
  });
  it('validates Blood Sugar only when a value is entered', () => {
    expect(validateVitals({ ...good, bslR: 999 }).bslR).toMatch(/between 10 and 800/);
    expect(validateVitals({ ...good, bslR: 5 }).bslR).toMatch(/between 10 and 800/);
    expect(validateVitals({ ...good, bslR: '' }).bslR).toBeUndefined();
    expect(validateVitals({ ...good }).bslR).toBeUndefined();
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

describe('vitals: Before Case Taking note', () => {
  it('asks for a note when nothing usable was written', () => {
    expect(caseBeforeTakingProblem('')).toMatch(/Write what you observed/);
    expect(caseBeforeTakingProblem('   ')).toMatch(/Write what you observed/);
    expect(caseBeforeTakingProblem(undefined)).toMatch(/Write what you observed/);
    expect(caseBeforeTakingProblem(null)).toMatch(/Write what you observed/);
  });
  it('insists on words, not just numbers or two letters', () => {
    expect(caseBeforeTakingProblem('12')).toMatch(/in words/);
    expect(caseBeforeTakingProblem('ok')).toMatch(/in words/);
    expect(caseBeforeTakingProblem('  a  ')).toMatch(/in words/);
  });
  it('accepts a short real observation', () => {
    expect(caseBeforeTakingProblem('Calm')).toBe('');
    expect(caseBeforeTakingProblem('  Calm, no distress  ')).toBe('');
    expect(caseBeforeTakingProblem('Looks tired and anxious')).toBe('');
  });
  it('is the same rule the OPD form uses', () => {
    expect(validateVitals({ ...good, caseBeforeTaking: '' }).caseBeforeTaking).toBe(caseBeforeTakingProblem(''));
    expect(validateVitals({ ...good, caseBeforeTaking: 'ok' }).caseBeforeTaking).toBe(caseBeforeTakingProblem('ok'));
    expect(validateVitals({ ...good }).caseBeforeTaking).toBeUndefined();
  });
});

describe('vitals: number boxes', () => {
  it('accepts digits and editing keys, and rejects letters', () => {
    expect(allowNumberKey('7', false)).toBe(true);
    expect(allowNumberKey('Backspace', false)).toBe(true);
    expect(allowNumberKey('w', false)).toBe(false);
    expect(allowNumberKey('e', true)).toBe(false);
    expect(allowNumberKey('-', true)).toBe(false);
    expect(allowNumberKey('a', false, true)).toBe(true);
  });
  it('allows a decimal point only where the field takes one', () => {
    expect(allowNumberKey('.', true)).toBe(true);
    expect(allowNumberKey('.', false)).toBe(false);
  });
  it('only lets clean numbers be pasted', () => {
    expect(isCleanNumber(' 72.5 ', true)).toBe(true);
    expect(isCleanNumber('72.5', false)).toBe(false);
    expect(isCleanNumber('ddd3333', true)).toBe(false);
    expect(isCleanNumber('1e3', true)).toBe(false);
  });
});

describe('vitals: while typing', () => {
  it('gives no BMI for an impossible height or weight', () => {
    expect(calcBmi(1800, 70)).toBe('');
    expect(calcBmi(170, 65333)).toBe('');
  });
  it('flags only boxes that already hold a wrong number', () => {
    const live = liveVitalsErrors({ heightCm: 1800, weightKg: '', pulseBpm: 72 });
    expect(Object.keys(live)).toEqual(['heightCm']);
    expect(live.heightCm).toContain('between 30 and 250');
  });
});
