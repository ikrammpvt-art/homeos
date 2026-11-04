import { describe, expect, it } from 'vitest';
import { hasStoredSession, shouldShowLanding } from './landingRedirect';

const visit = (over: Partial<Parameters<typeof shouldShowLanding>[0]> = {}) =>
  shouldShowLanding({ pathname: '/', search: '', hash: '', inApp: false, ...over });

describe('shouldShowLanding', () => {
  it('sends anyone arriving at the root to the landing page', () => {
    expect(visit()).toBe(true);
  });

  it('keeps a tab that already entered the app in the app on reload', () => {
    expect(visit({ inApp: true })).toBe(false);
  });

  it('opens the sign-in screen when asked with ?signin', () => {
    expect(visit({ search: '?signin' })).toBe(false);
    expect(visit({ search: '?signin=1' })).toBe(false);
  });

  it('never redirects a return from Google or an email link', () => {
    expect(visit({ search: '?code=abc123' })).toBe(false);
    expect(visit({ search: '?error=access_denied&error_description=x' })).toBe(false);
    expect(visit({ hash: '#access_token=a&refresh_token=b&type=magiclink' })).toBe(false);
    expect(visit({ search: '?token_hash=x&type=recovery' })).toBe(false);
  });

  it('only acts on the root address', () => {
    expect(visit({ pathname: '/home/' })).toBe(false);
    expect(visit({ pathname: '/about/' })).toBe(false);
  });
});

const fakeStorage = (entries: Record<string, string>) => {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
};

describe('hasStoredSession', () => {
  it('finds a saved Supabase session', () => {
    expect(hasStoredSession(fakeStorage({ 'sb-abcdef-auth-token': '{"access_token":"x"}' }))).toBe(true);
  });

  it('ignores other keys and empty values', () => {
    expect(hasStoredSession(fakeStorage({ homeos_theme: 'dark', 'sb-abcdef-auth-token': '' }))).toBe(false);
  });

  it('treats missing or blocked storage as signed out', () => {
    expect(hasStoredSession(null)).toBe(false);
    const blocked = { length: 1, key: () => { throw new Error('blocked'); }, getItem: () => null };
    expect(hasStoredSession(blocked)).toBe(false);
  });
});
