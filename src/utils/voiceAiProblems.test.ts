import { describe, expect, it } from 'vitest';
import { explainAiProblems, explainKeyCheck } from './voiceAiProblems';

describe('explainAiProblems', () => {
  it('names the most telling reason', () => {
    expect(explainAiProblems(['timeout', 'http-429'])).toMatch(/free limit/);
    expect(explainAiProblems(['http-403'])).toMatch(/refused the Gemini key/);
    expect(explainAiProblems(['blocked-SAFETY'])).toMatch(/safety/);
    expect(explainAiProblems(['no-time'])).toMatch(/too long/);
    expect(explainAiProblems(['bad-answer'])).toMatch(/unusable/);
  });

  it('uses Google\'s own reason to say exactly what to change', () => {
    expect(explainAiProblems(['http-403:SERVICE_DISABLED'])).toMatch(/Generative Language API/);
    expect(explainAiProblems(['http-403:API_KEY_HTTP_REFERRER_BLOCKED'])).toMatch(/Application restrictions/);
    expect(explainAiProblems(['http-400:API_KEY_INVALID'])).toMatch(/not a valid key/);
    expect(explainAiProblems(['http-403:KEY_LEAKED'])).toMatch(/leaked/);
    expect(explainAiProblems(['http-403:API_KEY_SERVICE_BLOCKED'])).toMatch(/API restrictions/);
  });

  it('says nothing when there is no reason', () => {
    expect(explainAiProblems([])).toBeNull();
    expect(explainAiProblems(undefined)).toBeNull();
    expect(explainAiProblems(['something-new'])).toBeNull();
  });

  it('turns the key test into a sentence', () => {
    expect(explainKeyCheck({ ok: true, status: 200, reason: '' })).toMatch(/accepts/);
    expect(explainKeyCheck({ ok: false, status: 403, reason: 'SERVICE_DISABLED' })).toMatch(/Generative Language API/);
    expect(explainKeyCheck({ ok: false, status: 0, reason: 'NO_KEY' })).toMatch(/not a valid key/);
    expect(explainKeyCheck(undefined)).toMatch(/redeploy/);
  });
});
