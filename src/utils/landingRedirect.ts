/**
 * Front door: decides whether a visitor at "/" should see the public landing page (/home/)
 * instead of the app's sign-in screen. This is only a convenience for people who are not
 * signed in; it does not protect anything (the database and server do that).
 *
 * The app stays at "/" on purpose: Google and email sign-in send people back to the site
 * root, so those returns must always reach the app, never the landing page.
 */

export const LANDING_PATH = '/home/';
/** Links that should always open the sign-in screen use "/?signin". */
export const SIGNIN_PARAM = 'signin';

/** Anything Supabase puts in the address when someone comes back from Google, an email link or a password reset. */
const AUTH_RETURN = /(^|[?#&])(code|error|error_code|error_description|access_token|refresh_token|token_hash|type)=/;

interface Visit {
  pathname: string;
  search: string;
  hash: string;
  hasSession: boolean;
}

export function shouldShowLanding({ pathname, search, hash, hasSession }: Visit): boolean {
  if (pathname !== '/') return false;
  if (hasSession) return false;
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
