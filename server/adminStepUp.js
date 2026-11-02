// Authenticator-app codes for platform admins (Supabase MFA, TOTP; free and built in).
//
// Two levels:
//  - Every admin route except /api/admin/me needs a session that was confirmed with a code at sign-in
//    (Supabase marks it "aal2"). A new admin therefore has no admin power until they set up the app.
//  - Risky actions (adding or removing admins, suspending or removing people, wiping a clinic, backups)
//    need a code entered in the last few minutes, so a stolen, already-open session is not enough.
//
// The token was already accepted by Supabase for this same request (authGate.authenticateRequest calls
// /auth/v1/user), so its payload can be read here without checking the signature a second time.

export const FRESH_CODE_SECONDS = 5 * 60;

// Routes where a recent code is required, not just a code at sign-in.
export const RISKY_ADMIN_ROUTES = new Set([
  '/api/admin/admins',
  '/api/admin/admins/remove',
  '/api/admin/people/suspend',
  '/api/admin/people/remove',
  '/api/admin/clinics/wipe',
]);

export function tokenClaims(req) {
  const header = String(req.headers?.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const part = token.split('.')[1];
  if (!part) return {};
  try {
    const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' ? claims : {};
  } catch {
    return {};
  }
}

// { aal: 'aal1' | 'aal2', codeAt: unix seconds of the last authenticator code, or 0 }
export function stepUpState(req) {
  const claims = tokenClaims(req);
  const aal = claims.aal === 'aal2' ? 'aal2' : 'aal1';
  const codeAt = (Array.isArray(claims.amr) ? claims.amr : [])
    .filter(m => m && m.method === 'totp' && Number.isFinite(Number(m.timestamp)))
    .reduce((max, m) => Math.max(max, Number(m.timestamp)), 0);
  return { aal, codeAt };
}

// Returns true when the request may continue; otherwise it has already answered 403.
export function checkAdminStepUp(req, pathname, sendJson, now = Date.now()) {
  if (pathname === '/api/admin/me') return true;
  const { aal, codeAt } = stepUpState(req);
  if (aal !== 'aal2') {
    sendJson(403, { success: false, error: 'MFA_REQUIRED', message: 'Enter the code from your authenticator app to use the admin panel.' });
    return false;
  }
  if (req.method === 'POST' && RISKY_ADMIN_ROUTES.has(pathname) && now / 1000 - codeAt > FRESH_CODE_SECONDS) {
    sendJson(403, { success: false, error: 'STEP_UP_REQUIRED', message: 'Enter a fresh code from your authenticator app to confirm this action.' });
    return false;
  }
  return true;
}
