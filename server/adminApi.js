import { sbRequest, countRows } from './supabaseAdmin.js';

/**
 * Read-only platform admin API. The caller (repertoryApi.js) has already checked
 * that the signed-in user is in platform_admins. Returns true if the route was handled.
 */
export async function handleAdminApi(req, res, pathname, sendJson) {
  if (req.method !== 'GET') {
    sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
    return true;
  }

  // Lets the app ask "am I a platform admin?". Reaching this line already means yes.
  if (pathname === '/api/admin/me') {
    sendJson(200, { success: true, admin: true });
    return true;
  }

  if (pathname === '/api/admin/clinics') {
    const c = await sbRequest('/rest/v1/clinics?select=id,code,name,created_at&order=created_at.asc&limit=200');
    if (!c.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const clinics = [];
    for (const row of c.json) {
      const [members, patients, visits] = await Promise.all([
        countRows('clinic_members', `clinic_id=eq.${row.id}`),
        countRows('patients', `clinic_id=eq.${row.id}`),
        countRows('visits', `clinic_id=eq.${row.id}`),
      ]);
      clinics.push({ code: row.code, name: row.name, createdAt: row.created_at, members, patients, visits });
    }
    sendJson(200, { success: true, clinics });
    return true;
  }

  const membersMatch = pathname.match(/^\/api\/admin\/clinics\/([A-Za-z0-9_-]{1,32})\/members$/);
  if (membersMatch) {
    const code = membersMatch[1].toUpperCase();
    const c = await sbRequest(`/rest/v1/clinics?code=eq.${encodeURIComponent(code)}&select=id`);
    if (!c.ok || !c.json.length) { sendJson(404, { success: false, error: 'CLINIC_NOT_FOUND' }); return true; }
    const m = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${c.json[0].id}&select=user_id,role,created_at`);
    const members = [];
    for (const row of m.json || []) {
      const u = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(row.user_id)}`);
      members.push({ role: row.role, email: u.ok ? u.json.email : '', createdAt: row.created_at });
    }
    sendJson(200, { success: true, code, members });
    return true;
  }

  if (pathname === '/api/admin/audit') {
    const a = await sbRequest('/rest/v1/audit_logs?select=id,clinic_id,table_name,action,changed,created_at&order=created_at.desc&limit=100');
    const c = await sbRequest('/rest/v1/clinics?select=id,code&limit=500');
    if (!a.ok || !c.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const codeById = Object.fromEntries(c.json.map(x => [x.id, x.code]));
    const logs = a.json.map(l => ({
      id: l.id,
      clinicCode: codeById[l.clinic_id] || '',
      table: l.table_name,
      action: l.action,
      changed: l.changed || [],
      createdAt: l.created_at,
    }));
    sendJson(200, { success: true, logs });
    return true;
  }

  sendJson(404, { success: false, error: 'NOT_FOUND' });
  return true;
}
