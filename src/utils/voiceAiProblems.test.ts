import { describe, expect, it } from 'vitest';
import { explainAiProblems } from './voiceAiProblems';

describe('explainAiProblems', () => {
  it('names the most telling reason', () => {
    expect(explainAiProblems(['timeout', 'http-429'])).toMatch(/free limit/);
    expect(explainAiProblems(['http-403'])).toMatch(/refused the Gemini key/);
    expect(explainAiProblems(['blocked-SAFETY'])).toMatch(/safety/);
    expect(explainAiProblems(['no-time'])).toMatch(/too long/);
    expect(explainAiProblems(['bad-answer'])).toMatch(/unusable/);
  });

  it('says nothing when there is no reason', () => {
    expect(explainAiProblems([])).toBeNull();
    expect(explainAiProblems(undefined)).toBeNull();
    expect(explainAiProblems(['something-new'])).toBeNull();
  });
});
