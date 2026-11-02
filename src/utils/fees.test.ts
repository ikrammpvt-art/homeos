import { describe, expect, it } from 'vitest';
import { consultationFeeProblem } from './fees';

describe('consultation fee check', () => {
  it('refuses an empty fee, so the doctor cannot save without filling it', () => {
    expect(consultationFeeProblem('')).toMatch(/Enter the consultation fee/);
    expect(consultationFeeProblem('   ')).toMatch(/Enter the consultation fee/);
  });
  it('accepts 0 for a free visit and normal amounts', () => {
    expect(consultationFeeProblem('0')).toBe('');
    expect(consultationFeeProblem('500')).toBe('');
    expect(consultationFeeProblem(' 750 ')).toBe('');
  });
  it('refuses odd values', () => {
    expect(consultationFeeProblem('5.5')).toMatch(/whole number/);
    expect(consultationFeeProblem('-1')).toMatch(/whole number/);
    expect(consultationFeeProblem('abc')).toMatch(/whole number/);
    expect(consultationFeeProblem('100001')).toMatch(/too high/);
  });
});
