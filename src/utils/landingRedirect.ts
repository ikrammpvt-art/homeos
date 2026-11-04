/**
 * Front door: decides whether a visit to "/" should show the public landing page (/home/)
 * instead of the app. The main address always opens the homepage for someone arriving there;
 * the app opens through "/?signin" (the Sign in / Open HomeOS buttons), and a tab that is already
 * in the app stays in the app when reloaded. This is only a convenience; it protects nothing
 * (the database and server do that).
 *
 * The app stays at "/" on purpose: Google and email sign-in send people back to the site
 * root, so those returns must always reach the app, never the landing page.
 */

export const LANDING_PATH = '/home/';
/** Links that should always open the app use "/?signin". */
export const SIGNIN_PARAM = 'signin';
/** sessionStorage key: this browser tab has entered the app (cleared when the tab closes). */
export const IN_APP_KEY = 'homeos_in_app';

/** Anything Supabase puts in the address when someone comes back from Google, an email link or a password reset. */
const AUTH_RETURN = /(^|[?#&])(code|error|error_code|error_description|access_token|refresh_token|token_hash|type)=/;

interface Visit {
  pathname: string;
  search: string;
  hash: string;
  /** True when this tab already opened the app earlier (sessionStorage flag). */
  inApp: boolean;
}

export function shouldShowLanding({ pathname, search, hash, inApp }: Visit): boolean {
  if (pathname !== '/') return false;
  if (inApp) return false;
  if (new URLSearchParams(search).has(SIGNIN_PARAM)) return false;
  if (AUTH_RETURN.test(search) || AUTH_RETURN.test(hash)) return false;
  return true;
}

/** True when the browser holds a saved Supabase session (key "sb-<project>-auth-token"). */
export function hasStoredSession(storage: Pick<Storage, 'length' | 'key' | 'getItem'> | null | undefined): boolean {
  if (!storage) return false;
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && /^sb-.+-auth-token$/.test(key) && storage.getItem(key)) return true;
    }
  } catch {
    // Storage blocked (private mode, strict settings): treat as signed out.
  }
  return false;
}
