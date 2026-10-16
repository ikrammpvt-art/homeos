import { sbRequest, countRows } from './supabaseAdmin.js';

// Characters that would change the meaning of a PostgREST filter are removed from search text.
const cleanSearch = (v) => String(v || '').replace(/[*%,()\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * Finds patients across clinics for a platform admin. Returns only name, PRN, phone and clinic
 * (plus the clinic's doctors), never the medical record. Ways to search:
 *   CODE-0042 or CODE-42  one patient by clinic code and PRN
 *   a number up to 6 digits  that PRN in every clinic
 *   7 or more digits  a phone number (or the end of one)
 *   anything else  part of the patient's name
 * An optional clinic code narrows the search to one clinic.
 */
async function searchPatients(rawQuery, rawClinic) {
  const q = cleanSearch(rawQuery);
  if (q.length < 2) return { status: 400, body: { success: false, error: 'QUERY_TOO_SHORT' } };

  const cl = await sbRequest('/rest/v1/clinics?select=id,code,name&limit=1000');
  if (!cl.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
  const byCode = new Map(cl.json.map(c => [String(c.code).toUpperCase(), c]));
  const byId = new Map(cl.json.map(c => [c.id, c]));

  let clinicFilter = '';
  const only = String(rawClinic || '').trim().toUpperCase();
  if (only) {
    const c = byCode.get(only);
    if (!c) return { status: 404, body: { success: false, error: 'CLINIC_NOT_FOUND' } };
    clinicFilter = `&clinic_id=eq.${c.id}`;
  }

  let filter;
  let kind;
  const pair = q.match(/^(.+)-0*(\d+)$/);
  const pairClinic = pair && byCode.get(pair[1].trim().toUpperCase());
  if (pairClinic) {
    clinicFilter = `&clinic_id=eq.${pairClinic.id}`;
    kind = 'clinic-prn';
    filter = `&or=(prn.eq.${pair[2]},prn.eq.${pair[2].padStart(4, '0')})`;
  } else if (/^\d{1,6}$/.test(q)) {
    const n = q.replace(/^0+(?=\d)/, '');
    kind = 'prn';
    filter = `&or=(prn.eq.${n},prn.eq.${n.padStart(4, '0')})`;
  } else if (/^\d{7,}$/.test(q)) {
    kind = 'phone';
    filter = `&phone_digits=like.*${encodeURIComponent(q.slice(-10))}`;
  } else {
    kind = 'name';
    filter = `&full_name=ilike.*${encodeURIComponent(q)}*`;
  }

  const r = await sbRequest(`/rest/v1/patients?select=prn,full_name,phone_digits,clinic_id,created_at${filter}${clinicFilter}&order=created_at.desc&limit=30`);
  if (!r.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };

  // Who the doctors of each clinic in the result are (owners and doctors), looked up once per clinic.
  const doctorsOf = new Map();
  for (const clinicId of new Set(r.json.map(x => x.clinic_id))) {
    const m = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${clinicId}&role=in.(owner,doctor)&select=user_id,role`);
    const names = [];
    for (const row of m.json || []) {
      const u = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(row.user_id)}`);
      if (u.ok) names.push(u.json.user_metadata?.full_name || u.json.user_metadata?.name || u.json.email || '');
    }
    doctorsOf.set(clinicId, names.filter(Boolean));
  }

  const patients = r.json.map(x => {
    const c = byId.get(x.clinic_id);
    return {
      clinicCode: c?.code || '',
      clinicName: c?.name || '',
      prn: x.prn,
      fullName: x.full_name,
      phone: x.phone_digits || '',
      doctors: doctorsOf.get(x.clinic_id) || [],
      registeredAt: x.created_at,
    };
  });
  return { status: 200, body: { success: true, patients }, kind, clinic: only || pairClinic?.code || '', count: patients.length };
}

/**
 * Read-only platform admin API. The caller (repertoryApi.js) has already checked
 * that the signed-in user is in platform_admins. Returns true if the route was handled.
 */
export async function handleAdminApi(req, res, pathname, sendJson, query) {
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

  if (pathname === '/api/admin/patients') {
    const out = await searchPatients(query?.get('q'), query?.get('clinic'));
    if (out.status === 200) {
      // Keep a record of the lookup (what kind, which clinic, how many results; never the text typed).
      // If the record cannot be written, the results are not returned.
      const logged = await sbRequest('/rest/v1/admin_access_log', {
        method: 'POST',
        body: {
          admin_id: req.auth.userId,
          admin_email: req.auth.email,
          action: 'patient_search',
          detail: { kind: out.kind, clinic: out.clinic, results: out.count },
        },
      });
      if (!logged.ok) { sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE' }); return true; }
    }
    sendJson(out.status, out.body);
    return true;
  }

  sendJson(404, { success: false, error: 'NOT_FOUND' });
  return true;
}
