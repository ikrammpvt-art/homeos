import crypto from 'node:crypto';
import { optionalEnv } from './env.js';

/**
 * Server auth gate. Identity comes only from a Supabase Auth session token;
 * clinic and role come only from the clinic_members table. Nothing the browser
 * says about its own role or clinic is trusted.
 */

// Routes anyone may call (Meta calls the webhook; it checks its own secret/signature).
// /api/cron/sheets-sync is called by our own scheduler and checks a shared secret itself.
// /api/sheets/google/callback is where Google sends the owner back; it trusts only its one-time state value.
const PUBLIC_ROUTES = new Set(['/api/whatsapp/webhook', '/api/health', '/api/cron/sheets-sync', '/api/sheets/google/callback']);

// Who may call what. First matching prefix wins. Anything not listed is
// owner + doctor only, so a receptionist is denied by default.
const ROLE_RULES = [
  ['/api/staff', ['owner']],
  ['/api/sheets/connect', ['owner']],
  ['/api/sheets/resync', ['owner']],
  ['/api/sheets/disconnect', ['owner']],
  ['/api/sheets/repair', ['owner']],
  ['/api/sheets/check', ['owner']],
  ['/api/sheets/name', ['owner']],
  ['/api/sheets/sync-now', ['owner', 'doctor', 'receptionist']],
  ['/api/sheets/google', ['owner']],
  ['/api/admin', []], // platform admins only, see isAllowed()
];
const DEFAULT_ROLES = ['owner', 'doctor'];

const CACHE_MS = 30 * 1000;
const cache = new Map(); // token -> { expires, identity }

function supabaseConfig() {
  const url = optionalEnv('SUPABASE_A_URL').replace(/\/+$/, '');
  const secretKey = optionalEnv('SUPABASE_A_SECRET_KEY');
  const publishableKey = optionalEnv('SUPABASE_A_PUBLISHABLE_KEY');
  if (!url || !secretKey || !publishableKey) return null;
  return { url, secretKey, publishableKey };
}

export function isPublicRoute(pathname) {
  return PUBLIC_ROUTES.has(pathname);
}

export function rolesAllowedFor(pathname) {
  for (const [prefix, roles] of ROLE_RULES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return roles;
  }
  return DEFAULT_ROLES;
}

/**
 * Platform admins (table platform_admins) are the only people who may touch the master
 * repertory, the master sheet and /api/admin/*. Being an owner of a clinic is not enough.
 */
export function isPlatformAdmin(auth) {
  return Boolean(auth && auth.isPlatformAdmin);
}

/** Is this signed-in person allowed on this route? Admins pass role checks except owner-only staff routes. */
export function isAllowed(auth, pathname) {
  const roles = rolesAllowedFor(pathname);
  if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) return isPlatformAdmin(auth);
  if (isPlatformAdmin(auth) && roles === DEFAULT_ROLES) return true;
  return roles.includes(auth.role);
}

/**
 * Picks the clinic the request is for. A header may only pick one of the user's own
 * memberships; an unknown code is refused, never silently replaced by another clinic.
 * No header means the first membership (the normal single-clinic case).
 */
export function chooseMembership(memberships, wantedCode) {
  const wanted = String(wantedCode || '').trim().toUpperCase();
  if (wanted) return memberships.find(m => m.clinicCode === wanted) || null;
  return memberships[0] || null;
}

/**
 * Checks the bearer token with Supabase Auth, then loads the user's clinic
 * memberships. Returns { ok: true, identity } or { ok: false, status, error }.
 * If the user belongs to several clinics, X-Clinic-Code may pick one of them;
 * a code the user is not a member of is refused (403), never mapped to another clinic.
 */
export async function authenticateRequest(req, { allowUnactivated = false, fresh = false } = {}) {
  const cfg = supabaseConfig();
  if (!cfg) {
    return { ok: false, status: 503, error: 'AUTH_NOT_CONFIGURED' };
  }

  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'AUTH_REQUIRED' };
  }

  // fresh = skip the 30-second memory of who this is. Used for admin and staff routes, so a removed admin
  // or a suspended person is refused at once even on a server copy that remembered them.
  let entry = fresh ? undefined : cache.get(token);
  if (!entry || entry.expires < Date.now()) {
    try {
      const userRes = await fetch(`${cfg.url}/auth/v1/user`, {
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!userRes.ok) {
        return { ok: false, status: 401, error: 'INVALID_TOKEN' };
      }
      const user = await userRes.json();
      if (!user?.id) {
        return { ok: false, status: 401, error: 'INVALID_TOKEN' };
      }
      if (user.banned_until && new Date(user.banned_until) > new Date()) {
        return { ok: false, status: 403, error: 'ACCOUNT_SUSPENDED' };
      }

      const memRes = await fetch(
        `${cfg.url}/rest/v1/clinic_members?user_id=eq.${encodeURIComponent(user.id)}&select=role,clinic_id,clinics(code,name)`,
        {
          headers: { apikey: cfg.secretKey, Authorization: `Bearer ${cfg.secretKey}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!memRes.ok) {
        return { ok: false, status: 503, error: 'AUTH_LOOKUP_FAILED' };
      }
      const rows = await memRes.json();
      const memberships = (Array.isArray(rows) ? rows : [])
        .filter(r => r.clinics?.code)
        .map(r => ({
          clinicId: r.clinic_id,
          clinicCode: String(r.clinics.code).toUpperCase(),
          clinicName: r.clinics.name || '',
          role: r.role,
        }));

      const adminRes = await fetch(
        `${cfg.url}/rest/v1/platform_admins?user_id=eq.${encodeURIComponent(user.id)}&select=user_id`,
        {
          headers: { apikey: cfg.secretKey, Authorization: `Bearer ${cfg.secretKey}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!adminRes.ok) {
        return { ok: false, status: 503, error: 'AUTH_LOOKUP_FAILED' };
      }
      const adminRows = await adminRes.json();

      const isAdmin = Array.isArray(adminRows) && adminRows.length > 0;
      let activated = isAdmin;
      if (!activated) {
        const actRes = await fetch(
          `${cfg.url}/rest/v1/access_pins?activated_user_id=eq.${encodeURIComponent(user.id)}&select=email&limit=1`,
          {
            headers: { apikey: cfg.secretKey, Authorization: `Bearer ${cfg.secretKey}` },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (!actRes.ok) {
          return { ok: false, status: 503, error: 'AUTH_LOOKUP_FAILED' };
        }
        const actRows = await actRes.json();
        activated = Array.isArray(actRows) && actRows.length > 0;
      }

      // Suspended by an admin (table suspended_users, migration 0011): refused on every route.
      const susRes = await fetch(
        `${cfg.url}/rest/v1/suspended_users?user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`,
        {
          headers: { apikey: cfg.secretKey, Authorization: `Bearer ${cfg.secretKey}` },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!susRes.ok) {
        return { ok: false, status: 503, error: 'AUTH_LOOKUP_FAILED' };
      }
      const susRows = await susRes.json();

      entry = {
        isPlatformAdmin: isAdmin,
        suspended: Array.isArray(susRows) && susRows.length > 0,
        activated,
        expires: Date.now() + CACHE_MS,
        user: {
          userId: user.id,
          email: String(user.email || '').toLowerCase(),
          name: user.user_metadata?.full_name || user.user_metadata?.name || '',
        },
        memberships,
      };
      cache.set(token, entry);
      if (cache.size > 500) {
        const now = Date.now();
        for (const [k, v] of cache) if (v.expires < now) cache.delete(k);
      }
    } catch {
      return { ok: false, status: 503, error: 'AUTH_LOOKUP_FAILED' };
    }
  }

  if (entry.suspended) {
    return { ok: false, status: 403, error: 'ACCOUNT_SUSPENDED' };
  }

  // Not let in yet (no activation PIN entered): nothing works except the activation route itself.
  if (!entry.activated && !allowUnactivated) {
    return { ok: false, status: 403, error: 'ACTIVATION_REQUIRED' };
  }
  if (entry.memberships.length === 0 && !entry.isPlatformAdmin && !allowUnactivated) {
    return { ok: false, status: 403, error: 'NO_CLINIC_MEMBERSHIP' };
  }

  const wanted = String(req.headers['x-clinic-code'] || '').trim().toUpperCase();
  const picked = chooseMembership(entry.memberships, wanted);
  // A platform admin without a clinic may still use admin routes, and a person entering their
  // first activation PIN may have no clinic yet. Every other route needs a real membership.
  // An admin's stale clinic header must not lock them out of the admin panel; clinic features
  // still refuse when no clinic was picked.
  if (!picked && !allowUnactivated && !entry.isPlatformAdmin && (wanted || entry.memberships.length === 0)) {
    return { ok: false, status: 403, error: wanted ? 'CLINIC_NOT_MEMBER' : 'NO_CLINIC_MEMBERSHIP' };
  }
  const membership = picked || {
    clinicId: '', clinicCode: '', clinicName: '',
    role: entry.isPlatformAdmin ? 'platform_admin' : 'none',
  };
  return { ok: true, identity: { ...entry.user, ...membership, isPlatformAdmin: entry.isPlatformAdmin, activated: entry.activated } };
}

/** Forget cached sign-in lookups for one person (after they enter their PIN, so it takes effect at once). */
export function forgetUser(userId) {
  for (const [k, v] of cache) if (v.user?.userId === userId) cache.delete(k);
}

/** HMAC check for Meta webhook bodies (X-Hub-Signature-256). Fails closed if the secret is not set. */
export function verifyMetaSignature(rawBody, signatureHeader) {
  const secret = optionalEnv('WHATSAPP_APP_SECRET');
  if (!secret || !signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const given = signatureHeader.slice('sha256='.length);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(given, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Origins allowed to call the API from a browser. Same-origin requests need no CORS header. */
const SITE_ORIGINS = ['https://homeos.tanush-medical.workers.dev', 'https://homeos.in', 'https://www.homeos.in'];

export function allowedOrigin(origin) {
  if (!origin) return '';
  const configured = optionalEnv('ALLOWED_ORIGINS')
    .split(',')
    // A browser's Origin never ends in "/" and has no quotes; tolerate both in the setting.
    .map(s => s.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, ''))
    .filter(Boolean);
  // Our own website addresses are always allowed; ALLOWED_ORIGINS can only add more. A missing or mistyped
  // setting must not be able to cut the website off from its own server.
  const list = [...SITE_ORIGINS, ...configured];
  if (process.env.NODE_ENV !== 'production') {
    list.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return list.includes(origin) ? origin : '';
}

// ---------- rate limiting ----------
// Fixed one-minute counters kept in memory. They stop one account (or one address) from
// hammering expensive or sensitive routes: AI calls cost money, staff creation and the admin
// patient finder are sensitive, and bad tokens would otherwise make us ask Supabase every time.
// With several server copies each keeps its own counters, which is fine as a safety net.
const counters = new Map(); // key -> { resetAt, count }

/** For tests only: forget all counters. */
export function resetRateLimits() {
  counters.clear();
}

export function rateLimit(key, limit, windowMs = 60 * 1000) {
  const now = Date.now();
  let c = counters.get(key);
  if (!c || c.resetAt <= now) {
    c = { resetAt: now + windowMs, count: 0 };
    counters.set(key, c);
    if (counters.size > 5000) for (const [k, v] of counters) if (v.resetAt <= now) counters.delete(k);
  }
  c.count++;
  return { ok: c.count <= limit, retryAfter: Math.max(1, Math.ceil((c.resetAt - now) / 1000)) };
}

/** Requests per minute for one signed-in user on a route. Costly or sensitive routes get less. */
export function limitFor(pathname, method) {
  if (pathname === '/api/ai-voice-analyze') return { name: 'ai', limit: 20 };
  if (pathname === '/api/ai-voice/correct') return { name: 'ai-correct', limit: 20 };
  if (pathname === '/api/ai-voice/refine') return { name: 'ai-refine', limit: 12 };
  // One piece about every 25 s while recording, plus a burst when saved pieces are sent after a lost connection.
  if (pathname === '/api/ai-voice/chunk') return { name: 'ai-chunk', limit: 90 };
  if (pathname === '/api/ai-voice/assembly/start') return { name: 'ai-assembly-start', limit: 20 };
  if (pathname === '/api/ai-voice/assembly/status') return { name: 'ai-assembly-status', limit: 240 };
  if (pathname === '/api/ai-voice/analyze-case') return { name: 'ai-case-analyze', limit: 12 };
  if (pathname === '/api/ai-voice/compare-remedies') return { name: 'ai-case-compare', limit: 60 };
  if (pathname === '/api/access/activate') return { name: 'activate', limit: 10 };
  if (pathname.startsWith('/api/admin/pins') && method !== 'GET') return { name: 'admin-pins', limit: 20 };
  if ((pathname === '/api/admin/people/remove' || pathname === '/api/admin/clinics/wipe') && method !== 'GET') return { name: 'admin-destroy', limit: 5 };
  if ((pathname === '/api/admin/admins' || pathname === '/api/admin/admins/remove' || pathname === '/api/admin/people/suspend') && method !== 'GET') return { name: 'admin-people', limit: 10 };
  if (['/api/admin/patients', '/api/admin/patient-search', '/api/admin/patient-doctors', '/api/admin/directory-overview'].includes(pathname)) return { name: 'admin-find', limit: 60 };
  if (pathname.startsWith('/api/staff') && method !== 'GET') return { name: 'staff-write', limit: 20 };
  if (pathname === '/api/whatsapp/send') return { name: 'wa-send', limit: 30 };
  if (pathname === '/api/sheets/sync-now') return { name: 'sheets-nudge', limit: 30 };
  if (pathname === '/api/sheets/repair') return { name: 'sheets-repair', limit: 3 };
  if (pathname === '/api/sheets/check') return { name: 'sheets-check', limit: 10 };
  if (pathname === '/api/sheets/name') return { name: 'sheets-name', limit: 10 };
  return { name: 'general', limit: 600 };
}

/**
 * The caller's address. Forwarding headers can be forged by anyone who reaches the server
 * directly, so they are only read when TRUST_PROXY=1 (set on Cloud Run).
 * Cloud Run's front end adds the real caller's address at the END of X-Forwarded-For; anything
 * before it was typed by the caller and can be made up. So we take the last entry, and we do not
 * read CF-Connecting-IP at all (our Cloud Run address is reachable without going through Cloudflare).
 */
export function clientIp(req) {
  if (optionalEnv('TRUST_PROXY') === '1') {
    const parts = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}
