import { describe, expect, it } from 'vitest';
import { formatTicketNo, formatWhen, helpdeskErrorMessage, validateDraft, BODY_MAX, SUBJECT_MAX } from './helpdesk';

describe('formatTicketNo', () => {
  it('pads to six digits', () => {
    expect(formatTicketNo(7)).toBe('HD-000007');
    expect(formatTicketNo(123456)).toBe('HD-123456');
    expect(formatTicketNo(1234567)).toBe('HD-1234567');
  });
});

describe('validateDraft', () => {
  it('accepts a normal ticket and a normal reply', () => {
    expect(validateDraft('Print is cut off', 'The right edge is missing.')).toBe('');
    expect(validateDraft(null, 'Thanks, that fixed it.')).toBe('');
  });
  it('asks for a title of 3 to 120 letters, ignoring spaces around it', () => {
    expect(validateDraft('  a ', 'body')).toMatch(/title/);
    expect(validateDraft('x'.repeat(SUBJECT_MAX + 1), 'body')).toMatch(/title/);
    expect(validateDraft('x'.repeat(SUBJECT_MAX), 'body')).toBe('');
  });
  it('asks for a message and limits its length', () => {
    expect(validateDraft('Good title', '   ')).toMatch(/message/);
    expect(validateDraft(null, 'x'.repeat(BODY_MAX + 1))).toMatch(/message/);
    expect(validateDraft(null, 'x'.repeat(BODY_MAX))).toBe('');
  });
});

describe('helpdeskErrorMessage', () => {
  it('explains each known database answer in plain words', () => {
    expect(helpdeskErrorMessage(new Error('HELPDESK_RATE_LIMIT'))).toMatch(/last hour/);
    expect(helpdeskErrorMessage(new Error('HELPDESK_CLOSED'))).toMatch(/closed/);
    expect(helpdeskErrorMessage(new Error('HELPDESK_NOT_FOUND'))).toMatch(/could not be found/);
    expect(helpdeskErrorMessage(new Error('HELPDESK_SUBJECT'))).toMatch(/title/);
    expect(helpdeskErrorMessage(new Error('Could not find the function public.helpdesk_my_tickets (PGRST202)'))).toMatch(/not switched on/);
  });
  it('never shows raw technical text for unknown errors', () => {
    expect(helpdeskErrorMessage(new Error('TypeError: x is undefined at line 4'))).toBe('Something went wrong. Check your connection and try again.');
    expect(helpdeskErrorMessage(undefined)).toBe('Something went wrong. Check your connection and try again.');
  });
});

describe('formatWhen', () => {
  const now = Date.parse('2026-11-03T12:00:00Z');
  it('uses short relative words for recent times', () => {
    expect(formatWhen('2026-11-03T11:59:40Z', now)).toBe('just now');
    expect(formatWhen('2026-11-03T11:55:00Z', now)).toBe('5 min ago');
    expect(formatWhen('2026-11-03T09:00:00Z', now)).toBe('3 h ago');
    expect(formatWhen('2026-11-02T09:00:00Z', now)).toBe('yesterday');
  });
  it('falls back to a date, and to nothing for a bad value', () => {
    expect(formatWhen('2026-10-01T09:00:00Z', now)).toMatch(/Oct/);
    expect(formatWhen('not a date', now)).toBe('');
  });
});

import { screenshotFileProblem, SCREENSHOTS_PER_MESSAGE, helpdeskErrorMessage as hdMessage } from './helpdesk';
describe('help desk screenshots', () => {
  it('accepts common picture types and refuses other files', () => {
    expect(screenshotFileProblem({ type: 'image/png', size: 300_000 })).toBe('');
    expect(screenshotFileProblem({ type: 'image/jpeg', size: 5_000_000 })).toBe('');
    expect(screenshotFileProblem({ type: 'image/webp', size: 1 })).toBe('');
    expect(screenshotFileProblem({ type: 'application/pdf', size: 1 })).toMatch(/Only pictures/);
    expect(screenshotFileProblem({ type: 'image/svg+xml', size: 1 })).toMatch(/Only pictures/);
    expect(screenshotFileProblem({ type: 'text/html', size: 1 })).toMatch(/Only pictures/);
    expect(screenshotFileProblem({ type: 'image/png', size: 26 * 1024 * 1024 })).toMatch(/too large/);
  });
  it('explains screenshot errors in plain words', () => {
    expect(hdMessage(new Error('HELPDESK_TOO_MANY_SCREENSHOTS 22023'))).toContain(String(SCREENSHOTS_PER_MESSAGE));
    expect(hdMessage(new Error('HELPDESK_BAD_SCREENSHOT x'))).toMatch(/message was sent/);
  });
});
