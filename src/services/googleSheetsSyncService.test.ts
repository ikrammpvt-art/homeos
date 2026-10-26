import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The service imports the API client, which needs a browser; stub it so only the return-message logic runs.
vi.mock('./apiClient', () => ({ apiFetch: vi.fn() }));

import { consumeSheetReturnFromUrl, takeSheetReturn } from './googleSheetsSyncService';

function fakeWindow(url: string) {
  const state = { href: url };
  const replaced: string[] = [];
  vi.stubGlobal('window', {
    get location() { return { href: state.href }; },
    history: {
      state: null,
      replaceState: (_s: unknown, _t: string, path: string) => { replaced.push(path); state.href = `https://homeos.test${path}`; },
    },
  });
  return { replaced };
}

describe('coming back from Google', () => {
  beforeEach(() => { takeSheetReturn(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('reads the result once and cleans the address bar', () => {
    const w = fakeWindow('https://homeos.test/?sheets=connected');
    expect(consumeSheetReturnFromUrl()).toBe(true);
    expect(w.replaced).toEqual(['/']);
    expect(takeSheetReturn()?.type).toBe('success');
    expect(takeSheetReturn()).toBeNull();
  });

  it('does nothing when the address has no result', () => {
    fakeWindow('https://homeos.test/?tab=opd');
    expect(consumeSheetReturnFromUrl()).toBe(false);
    expect(takeSheetReturn()).toBeNull();
  });

  it('names the step that failed, and removes the code from the address', () => {
    const w = fakeWindow('https://homeos.test/?sheets=failed&why=create');
    expect(consumeSheetReturnFromUrl()).toBe(true);
    expect(w.replaced).toEqual(['/']);
    const msg = takeSheetReturn();
    expect(msg?.type).toBe('error');
    expect(msg?.text).toMatch(/would not create the sheet/);
  });

  it('falls back to the general message for an unknown step', () => {
    fakeWindow('https://homeos.test/?sheets=failed&why=something-else');
    consumeSheetReturnFromUrl();
    expect(takeSheetReturn()?.text).toMatch(/did not finish the connection/);
  });

  it('a reopened Google link just opens the window, with no message', () => {
    fakeWindow('https://homeos.test/?sheets=check');
    expect(consumeSheetReturnFromUrl()).toBe(true);
    expect(takeSheetReturn()).toEqual({ code: 'check', type: 'success', text: '' });
  });

  it('tells the owner when the Google window was open too long', () => {
    fakeWindow('https://homeos.test/?sheets=expired');
    consumeSheetReturnFromUrl();
    const msg = takeSheetReturn();
    expect(msg?.code).toBe('expired');
    expect(msg?.text).toMatch(/more than 10 minutes/);
  });

  it('reports "connected" with its code so the window can finish the setup', () => {
    fakeWindow('https://homeos.test/?sheets=connected');
    consumeSheetReturnFromUrl();
    expect(takeSheetReturn()?.code).toBe('connected');
  });

  it('does not carry an old step into the next result', () => {
    fakeWindow('https://homeos.test/?sheets=failed&why=save');
    consumeSheetReturnFromUrl();
    takeSheetReturn();
    fakeWindow('https://homeos.test/?sheets=failed');
    consumeSheetReturnFromUrl();
    expect(takeSheetReturn()?.text).toMatch(/did not finish the connection/);
  });
});
