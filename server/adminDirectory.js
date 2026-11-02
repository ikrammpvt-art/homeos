import { optionalEnv } from './env.js';

const ROUTES = {
  '/api/admin/patient-doctors': 'admin_directory_doctors',
  '/api/admin/patient-search': 'admin_directory_patients',
  '/api/admin/directory-overview': 'admin_directory_overview',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAD_INPUT_CODES = new Set(['22023', '22P02', '22007', '22008']);

export async function handleAdminDirectory(req, res, pathname, sendJson, readJsonBody) {
  const rpc = ROUTES[pathname];
  if (!rpc) return false;
  res.setHeader('Cache-Control', 'no-store');
  if (!req.auth?.isPlatformAdmin) {
    sendJson(403, { success: false, error: 'FORBIDDEN_ROLE' });
    return true;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
    return true;
  }
  let input;
  try { input = await readJsonBody(req, 8 * 1024); } catch {
    sendJson(400, { success: false, error: 'BAD_REQUEST' });
    return true;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || (input.q !== undefined && (typeof input.q !== 'string' || input.q.length > 60 || /[\x00-\x1f\x7f]/.test(input.q)))
    || (input.cursor != null && (typeof input.cursor !== 'object' || Array.isArray(input.cursor)))
    || ['doctorId', 'clinicId'].some(k => input[k] != null && !UUID.test(input[k]))) {
    sendJson(400, { success: false, error: 'BAD_REQUEST' });
    return true;
  }
  const base = optionalEnv('SUPABASE_A_URL').replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_A_PUBLISHABLE_KEY');
  const bearer = req.headers.authorization;
  if (!base || !key || !bearer?.startsWith('Bearer ')) {
    sendJson(503, { success: false, error: 'AUTH_NOT_CONFIGURED' });
    return true;
  }
  const body = rpc === 'admin_directory_overview' ? {} : { p_query: (input.q || '').trim(), p_cursor: input.cursor ?? null };
  if (rpc === 'admin_directory_patients') {
    body.p_doctor_id = input.doctorId ?? null;
    body.p_clinic_id = input.clinicId ?? null;
  }
  try {
    // Forward the user's token: the database checks their current admin membership and writes the log.
    const response = await fetch(`${base}/rest/v1/rpc/${rpc}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: bearer, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok) {
      if (data?.code === 'PGRST202' || data?.code === '42883') {
        sendJson(503, { success: false, error: 'DIRECTORY_NOT_INSTALLED', message: 'The patient finder database update has not been installed yet.' });
      } else if (data?.code === '42501' || response.status === 401 || response.status === 403) {
        sendJson(403, { success: false, error: 'DIRECTORY_FORBIDDEN', message: 'Your admin access is no longer available. Sign in again.' });
      } else if (BAD_INPUT_CODES.has(data?.code)) {
        sendJson(400, { success: false, error: 'INVALID_SEARCH', message: 'Check the search, doctor and clinic selection, then try again.' });
      } else if (data?.message === 'DIRECTORY_AUDIT_UNAVAILABLE') {
        sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE', message: 'The admin log is unavailable, so no results were returned. Try again shortly.' });
      } else {
        sendJson(502, { success: false, error: 'DIRECTORY_UNAVAILABLE', message: 'Could not load the patient directory. Try again.' });
      }
    } else {
      sendJson(200, { success: true, ...data });
    }
  } catch {
    sendJson(502, { success: false, error: 'DIRECTORY_UNAVAILABLE', message: 'Could not load the patient directory. Try again.' });
  }
  return true;
}
