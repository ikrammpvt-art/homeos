import { sbRequest, countRows } from './supabaseAdmin.js';
import { listPins, setPin, generatePin, isValidPin, isWeakPin, WEAK_PIN_MESSAGE, checkPin, deletePin } from './accessPins.js';
import { forgetUser } from './authGate.js';
import { handleAdminDirectory } from './adminDirectory.js';
import { checkAdminStepUp, stepUpState } from './adminStepUp.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

/** One line in the admin access log. Returns false if it could not be written (callers then fail closed). */
async function logAdmin(req, action, detail) {
  const r = await sbRequest('/rest/v1/admin_access_log', {
    method: 'POST',
    body: { admin_id: req.auth.userId, admin_email: req.auth.email, action, detail },
  });
  return r.ok;
}

/**
 * Doctors and staff across all clinics: name, email, role, clinic and whether they have entered
 * their activation PIN. Nothing medical. Optional text narrows by name, email, role or clinic.
 */
async function listPeople(rawQuery) {
  const q = cleanSearch(rawQuery).toLowerCase();
  const [cl, mem, pins, adm, sus] = await Promise.all([
    sbRequest('/rest/v1/clinics?select=id,code,name&limit=1000'),
    sbRequest('/rest/v1/clinic_members?select=clinic_id,user_id,role,created_at&limit=3000'),
    sbRequest('/rest/v1/access_pins?select=email,pin_hash,locked_at,activated_user_id&limit=5000'),
    sbRequest('/rest/v1/platform_admins?select=user_id&limit=200'),
    sbRequest('/rest/v1/suspended_users?select=user_id&limit=5000'),
  ]);
  if (!cl.ok || !mem.ok || !pins.ok || !adm.ok || !sus.ok) return null;
  const adminIds = new Set(adm.json.map(a => a.user_id));
  const suspendedIds = new Set(sus.json.map(a => a.user_id));
  const clinics = new Map(cl.json.map(c => [c.id, c]));
  const users = new Map();
  for (let page = 1; page <= 15; page++) {
    const u = await sbRequest(`/auth/v1/admin/users?page=${page}&per_page=200`);
    if (!u.ok) return null;
    const list = Array.isArray(u.json) ? u.json : (u.json?.users || []);
    for (const x of list) users.set(x.id, x);
    if (list.length < 200) break;
  }
  const activated = new Set(pins.json.filter(p => p.activated_user_id).map(p => p.activated_user_id));
  const pendingByEmail = new Map(pins.json.filter(p => !p.activated_user_id).map(p => [p.email, p]));
  const people = mem.json.map(m => {
    const u = users.get(m.user_id) || {};
    const email = String(u.email || '').toLowerCase();
    const c = clinics.get(m.clinic_id) || {};
    const pend = pendingByEmail.get(email);
    const activation = activated.has(m.user_id) ? 'activated' : pend ? (pend.locked_at ? 'locked' : 'pending') : 'none';
    return {
      userId: m.user_id,
      clinicCode: c.code || '',
      clinicName: c.name || '',
      role: m.role,
      email,
      name: u.user_metadata?.full_name || u.user_metadata?.name || '',
      activation,
      joinedAt: m.created_at,
      lastSignInAt: u.last_sign_in_at || null,
      suspended: suspendedIds.has(m.user_id) || Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
      isAdmin: adminIds.has(m.user_id),
    };
  });
  const hit = p => !q || [p.email, p.name, p.clinicCode, p.clinicName, p.role].some(v => String(v || '').toLowerCase().includes(q));
  return people.filter(hit).sort((a, b) => a.clinicCode.localeCompare(b.clinicCode) || a.role.localeCompare(b.role)).slice(0, 300);
}


/** Finds one sign-in account by email (lowercase). Returns { user } (null if none) or { error: true }. */
async function findUserByEmail(email) {
  for (let page = 1; page <= 50; page++) {
    const u = await sbRequest(`/auth/v1/admin/users?page=${page}&per_page=200`);
    if (!u.ok) return { error: true };
    const list = Array.isArray(u.json) ? u.json : (u.json?.users || []);
    const hit = list.find(x => String(x.email || '').toLowerCase() === email);
    if (hit) return { user: hit };
    if (list.length < 200) return { user: null };
  }
  // 10,000 accounts all checked without a hit or a short page: do not claim "no account" when we only gave up.
  return { error: true };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Everything the panel needs to act on ONE person, looked up by email or by account id: the account,
 * PIN state, suspension, admin flag and every clinic they belong to. Names, emails and roles only.
 * An email with a saved PIN but no account yet still comes back (account: null) so its PIN can be revoked.
 */
async function lookupPerson(rawQuery, selfId) {
  const q = String(rawQuery || '').trim().toLowerCase().slice(0, 120);
  const byId = UUID_RE.test(q);
  if (!byId && !EMAIL_RE.test(q)) return { status: 400, body: { success: false, error: 'QUERY_INVALID', message: 'Enter an email address or an account ID.' } };

  let user = null;
  if (byId) {
    const u = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(q)}`);
    if (u.ok) user = u.json;
    else if (u.status !== 404) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
  } else {
    const found = await findUserByEmail(q);
    if (found.error) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
    user = found.user;
  }
  const email = String(user?.email || (byId ? '' : q)).toLowerCase();

  const [pinRes, memRes, admRes, susRes] = await Promise.all([
    sbRequest(`/rest/v1/access_pins?email=eq.${encodeURIComponent(email)}&select=email,pin_hash,failed_attempts,locked_at,activated_user_id,created_at&limit=1`),
    user ? sbRequest(`/rest/v1/clinic_members?user_id=eq.${encodeURIComponent(user.id)}&select=role,created_at,clinics(code,name)`) : { ok: true, json: [] },
    user ? sbRequest(`/rest/v1/platform_admins?user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`) : { ok: true, json: [] },
    user ? sbRequest(`/rest/v1/suspended_users?user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`) : { ok: true, json: [] },
  ]);
  if (!pinRes.ok || !memRes.ok || !admRes.ok || !susRes.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };

  let pin = pinRes.json[0];
  if (user && !pin?.activated_user_id) {
    const act = await sbRequest(`/rest/v1/access_pins?activated_user_id=eq.${encodeURIComponent(user.id)}&select=email,pin_hash,failed_attempts,locked_at,activated_user_id,created_at&limit=1`);
    if (!act.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
    if (act.json.length) pin = act.json[0];
  }
  if (!user && !pin) return { status: 404, body: { success: false, error: 'NOT_FOUND', message: 'No account and no saved PIN for that.' } };
  const pinStatus = !pin ? 'none' : pin.activated_user_id ? 'activated' : pin.locked_at ? 'locked' : pin.pin_hash ? 'pending' : 'none';
  return {
    status: 200,
    body: {
      success: true,
      person: {
        userId: user?.id || '',
        email,
        name: user?.user_metadata?.full_name || user?.user_metadata?.name || '',
        hasAccount: Boolean(user),
        emailConfirmed: Boolean(user?.email_confirmed_at || user?.confirmed_at),
        createdAt: user?.created_at || null,
        lastSignInAt: user?.last_sign_in_at || null,
        suspended: Boolean(user && (susRes.json.length || (user.banned_until && new Date(user.banned_until) > new Date()))),
        isAdmin: admRes.json.length > 0,
        isYou: Boolean(user && user.id === selfId),
        pin: { status: pinStatus, failedAttempts: pin?.failed_attempts || 0, setAt: pin?.created_at || null },
        clinics: memRes.json.map(m => ({ code: m.clinics?.code || '', name: m.clinics?.name || '', role: m.role, joinedAt: m.created_at })),
      },
    },
  };
}

// Everything an admin can do that is written to admin_access_log (see logAdmin calls below).
const ADMIN_LOG_ACTIONS = ['pin_set', 'pin_check', 'pin_revoke', 'admin_add', 'admin_remove', 'person_suspend', 'person_unsuspend', 'person_remove', 'clinic_wipe', 'patient_search', 'doctor_directory', 'directory_overview', 'helpdesk_inbox', 'helpdesk_view', 'helpdesk_reply', 'helpdesk_status', 'admin_manage_denied'];

/**
 * The admin log, newest first, 100 rows a page. Optional: one action, text matched against the admin's email or
 * the email/clinic the action was about, and `before` (a row id) for the next page. The log holds no medical data:
 * patient searches record only the kind of search, the clinic and the result count, never the text typed.
 */
async function readAdminLog(rawAction, rawQuery, rawBefore) {
  let filter = '';
  const action = String(rawAction || '').trim();
  if (action) {
    if (!ADMIN_LOG_ACTIONS.includes(action)) return { status: 400, body: { success: false, error: 'ACTION_INVALID' } };
    filter += `&action=eq.${action}`;
  }
  const q = cleanSearch(rawQuery);
  if (q) {
    const like = encodeURIComponent(`*${q}*`);
    filter += `&or=(admin_email.ilike.${like},detail->>email.ilike.${like},detail->>code.ilike.${like},detail->>clinic.ilike.${like})`;
  }
  const before = String(rawBefore || '').trim();
  if (before) {
    if (!/^\d{1,18}$/.test(before)) return { status: 400, body: { success: false, error: 'BEFORE_INVALID' } };
    filter += `&id=lt.${before}`;
  }
  const r = await sbRequest(`/rest/v1/admin_access_log?select=id,admin_email,action,detail,created_at${filter}&order=id.desc&limit=101`);
  if (!r.ok) return { status: 502, body: { success: false, error: 'LOOKUP_FAILED' } };
  const rows = r.json.slice(0, 100).map(l => ({ id: l.id, adminEmail: l.admin_email || '', action: l.action, detail: l.detail || {}, createdAt: l.created_at }));
  return { status: 200, body: { success: true, logs: rows, more: r.json.length > 100 } };
}

/** Platform admins with when and by whom they were added (the "by whom" comes from the admin log). */
async function listAdmins(selfEmail) {
  const [rows, log] = await Promise.all([
    sbRequest('/rest/v1/platform_admins?select=user_id,email,created_at&order=created_at.asc&limit=200'),
    sbRequest('/rest/v1/admin_access_log?action=eq.admin_add&select=admin_email,detail,created_at&order=created_at.desc&limit=500'),
  ]);
  if (!rows.ok) return null;
  const addedBy = new Map();
  for (const l of (log.ok ? log.json : [])) {
    const who = String(l.detail?.email || '').toLowerCase();
    if (who) addedBy.set(who, l.admin_email || ''); // newest first, so the last write is the first time they were added
  }
  return rows.json.map(a => ({
    email: a.email,
    addedAt: a.created_at,
    addedBy: addedBy.get(String(a.email).toLowerCase()) || 'script',
    isYou: String(a.email).toLowerCase() === selfEmail,
  }));
}


/** Deletes every photo of one clinic from the private bucket (they live under "<clinicId>/"). */
async function deleteClinicPhotos(clinicId) {
  let removed = 0;
  for (let round = 0; round < 200; round++) {
    const l = await sbRequest('/storage/v1/object/list/patient-photos', { method: 'POST', body: { prefix: `${clinicId}/`, limit: 1000, offset: 0 } });
    if (!l.ok) return { ok: false, removed };
    const names = (Array.isArray(l.json) ? l.json : []).filter(o => o?.name).map(o => `${clinicId}/${o.name}`);
    if (!names.length) return { ok: true, removed };
    const d = await sbRequest('/storage/v1/object/patient-photos', { method: 'DELETE', body: { prefixes: names } });
    if (!d.ok) return { ok: false, removed };
    removed += names.length;
  }
  return { ok: false, removed };
}

// Tables that hold a clinic's data, in the order they can be emptied (children before parents; the audit
// trail goes last because deleting patients and visits writes new audit rows).
const CLINIC_DATA_TABLES = ['whatsapp_messages', 'certificates', 'visit_voice_analyses', 'visit_voice_transcripts', 'voice_diarization_jobs', 'visits', 'patients', 'clinic_sheets', 'clinic_profiles', 'clinic_counters', 'audit_logs', 'hosted_clinics', 'clinic_members'];
// Tables from later migrations. A project without that migration yet answers 404: nothing to delete there.
const OPTIONAL_CLINIC_TABLES = new Set(['clinic_profiles', 'visit_voice_analyses', 'visit_voice_transcripts', 'voice_diarization_jobs']);

/**
 * Platform admin API (reads, plus setting activation PINs). The caller (repertoryApi.js) has already checked
 * that the signed-in user is in platform_admins. Returns true if the route was handled.
 */
export async function handleAdminApi(req, res, pathname, sendJson, query, readJsonBody) {
  if (!checkAdminStepUp(req, pathname, sendJson)) return true;
  if (await handleAdminDirectory(req, res, pathname, sendJson, readJsonBody)) return true;
  // Set or replace the activation PIN for an email. The attempt is logged first; if the log cannot
  // be written, nothing is changed. The PIN is returned only when the server made it up, once.
  if (pathname === '/api/admin/pins' && req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req, 4 * 1024); } catch { sendJson(400, { success: false, error: 'BAD_REQUEST' }); return true; }
    const email = String(body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { sendJson(400, { success: false, error: 'EMAIL_INVALID', message: 'Enter a valid email address.' }); return true; }
    const given = body?.pin;
    if (given !== undefined && given !== null && given !== '' && !isValidPin(given)) {
      sendJson(400, { success: false, error: 'PIN_FORMAT', message: 'The PIN must be exactly 6 digits.' });
      return true;
    }
    const generated = given === undefined || given === null || given === '';
    if (!generated && isWeakPin(given)) { sendJson(400, { success: false, error: 'PIN_TOO_WEAK', message: WEAK_PIN_MESSAGE }); return true; }
    const pin = generated ? generatePin() : given;
    if (!(await logAdmin(req, 'pin_set', { email }))) { sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE' }); return true; }
    const saved = await setPin({ email, pin, setBy: req.auth.userId, clinicId: null });
    if (!saved.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
    sendJson(200, { success: true, email, pin: generated ? pin : undefined });
    return true;
  }


  // ---- Permanently delete one clinic and everything in it. Typed confirmation of the clinic code is checked
  // here, not only on the screen. The owner's master clinic (PEACE) can never be wiped from the panel.
  if (pathname === '/api/admin/clinics/wipe' && req.method === 'POST') {
    let body;
    try { body = await readJsonBody(req, 4 * 1024); } catch { sendJson(400, { success: false, error: 'BAD_REQUEST' }); return true; }
    const code = String(body?.code || '').trim().toUpperCase();
    const confirm = String(body?.confirm || '').trim().toUpperCase();
    const refuse = (status, payload) => {
      void logAdmin(req, 'admin_manage_denied', { route: pathname, code, reason: payload.error }).catch(() => {});
      sendJson(status, payload);
      return true;
    };
    if (!/^[A-Z0-9_-]{1,32}$/.test(code)) return refuse(400, { success: false, error: 'CODE_INVALID', message: 'Enter a valid clinic code.' });
    if (code === 'PEACE') return refuse(403, { success: false, error: 'PROTECTED_CLINIC', message: 'The PEACE clinic cannot be wiped from the panel.' });
    if (confirm !== code) return refuse(400, { success: false, error: 'CONFIRM_MISMATCH', message: 'Type the clinic code exactly to confirm.' });
    const c = await sbRequest(`/rest/v1/clinics?code=eq.${encodeURIComponent(code)}&select=id&limit=1`);
    if (!c.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    if (!c.json.length) return refuse(404, { success: false, error: 'CLINIC_NOT_FOUND', message: 'No clinic with that code.' });
    const id = c.json[0].id;
    const [members, patients, visits] = await Promise.all([countRows('clinic_members', `clinic_id=eq.${id}`), countRows('patients', `clinic_id=eq.${id}`), countRows('visits', `clinic_id=eq.${id}`)]);
    // Counts only; never names or any patient detail.
    if (!(await logAdmin(req, 'clinic_wipe', { code, members, patients, visits }))) { sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE', message: 'Could not write the admin log, so nothing was deleted.' }); return true; }
    for (const table of CLINIC_DATA_TABLES) {
      const d = await sbRequest(`/rest/v1/${table}?clinic_id=eq.${id}`, { method: 'DELETE' });
      if (!d.ok && !(d.status === 404 && OPTIONAL_CLINIC_TABLES.has(table))) { sendJson(502, { success: false, error: 'WIPE_INCOMPLETE', message: `Stopped while deleting ${table}. Some data may already be gone; run it again to finish.` }); return true; }
    }
    const photos = await deleteClinicPhotos(id);
    if (!photos.ok) { sendJson(502, { success: false, error: 'WIPE_INCOMPLETE', message: 'Stopped while deleting photos. You can run it again.' }); return true; }
    const gone = await sbRequest(`/rest/v1/clinics?id=eq.${id}`, { method: 'DELETE' });
    if (!gone.ok) { sendJson(502, { success: false, error: 'WIPE_INCOMPLETE', message: 'Deleted the data but not the clinic itself. You can run it again.' }); return true; }
    sendJson(200, { success: true, deleted: { members, patients, visits, photos: photos.removed } });
    return true;
  }

  // ---- admin management, PIN check/revoke, suspend. Every change is logged FIRST; if the log cannot be
  // written, nothing is changed. Emails come from the request body and are matched exactly (lowercase).
  if (req.method === 'POST' && ['/api/admin/admins', '/api/admin/admins/remove', '/api/admin/pins/check', '/api/admin/pins/revoke', '/api/admin/people/suspend', '/api/admin/people/remove'].includes(pathname)) {
    let body;
    try { body = await readJsonBody(req, 4 * 1024); } catch { sendJson(400, { success: false, error: 'BAD_REQUEST' }); return true; }
    const email = String(body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { sendJson(400, { success: false, error: 'EMAIL_INVALID', message: 'Enter a valid email address.' }); return true; }
    const self = String(req.auth.email || '').toLowerCase();
    // A refused attempt (4xx) is also written to the log, best effort, so probing leaves a trace.
    const realSend = sendJson;
    sendJson = (status, payload) => {
      if (status >= 400 && status < 500) void logAdmin(req, 'admin_manage_denied', { route: pathname, email, reason: payload?.error }).catch(() => {});
      realSend(status, payload);
    };
    const unavailable = () => sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE', message: 'Could not write the admin log, so nothing was changed.' });

    if (pathname === '/api/admin/pins/check') {
      if (!isValidPin(body?.pin)) { sendJson(400, { success: false, error: 'PIN_FORMAT', message: 'The PIN must be exactly 6 digits.' }); return true; }
      if (!(await logAdmin(req, 'pin_check', { email }))) { unavailable(); return true; }
      const out = await checkPin({ email, pin: body.pin });
      if (!out.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      sendJson(200, { success: true, match: out.match, status: out.status });
      return true;
    }

    if (pathname === '/api/admin/pins/revoke') {
      if (!(await logAdmin(req, 'pin_revoke', { email }))) { unavailable(); return true; }
      const out = await deletePin(email);
      if (!out.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      if (!out.removed) { sendJson(404, { success: false, error: 'NOTHING_TO_REVOKE', message: 'No unused PIN for that email (it may already be used).' }); return true; }
      sendJson(200, { success: true });
      return true;
    }

    if (pathname === '/api/admin/admins') {
      const found = await findUserByEmail(email);
      if (found.error) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      if (!found.user) { sendJson(404, { success: false, error: 'NO_ACCOUNT', message: 'This person has no account yet. Ask them to sign in once, then add them.' }); return true; }
      if (!found.user.email_confirmed_at && !found.user.confirmed_at) { sendJson(400, { success: false, error: 'EMAIL_NOT_CONFIRMED', message: 'This account has not confirmed its email, so it cannot be made an admin.' }); return true; }
      if (!(await logAdmin(req, 'admin_add', { email }))) { unavailable(); return true; }
      const up = await sbRequest('/rest/v1/platform_admins?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { user_id: found.user.id, email },
      });
      if (!up.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      forgetUser(found.user.id);
      sendJson(200, { success: true });
      return true;
    }

    if (pathname === '/api/admin/admins/remove') {
      const row = await sbRequest(`/rest/v1/platform_admins?email=eq.${encodeURIComponent(email)}&select=user_id&limit=1`);
      if (!row.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      if (!row.json.length) { sendJson(404, { success: false, error: 'NOT_AN_ADMIN', message: 'That email is not an admin.' }); return true; }
      // Compared by account id, not by the email text stored when they were added.
      if (email === self || row.json[0].user_id === req.auth.userId) { sendJson(400, { success: false, error: 'CANNOT_REMOVE_SELF', message: 'You cannot remove yourself. Ask another admin to do it.' }); return true; }
      // You cannot remove yourself, so someone is always left; this is a second guard against ever having none.
      if ((await countRows('platform_admins', '')) <= 1) { sendJson(400, { success: false, error: 'LAST_ADMIN', message: 'This is the last admin and cannot be removed.' }); return true; }
      if (!(await logAdmin(req, 'admin_remove', { email }))) { unavailable(); return true; }
      const del = await sbRequest(`/rest/v1/platform_admins?user_id=eq.${encodeURIComponent(row.json[0].user_id)}`, { method: 'DELETE' });
      if (!del.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      // Two admins removing each other at the same moment could both pass the check above. If that left
      // nobody, put this person back.
      if ((await countRows('platform_admins', '')) < 1) {
        await sbRequest('/rest/v1/platform_admins?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { user_id: row.json[0].user_id, email } });
        sendJson(409, { success: false, error: 'LAST_ADMIN', message: 'Another admin was removed at the same time, so this one was kept. Try again.' });
        return true;
      }
      forgetUser(row.json[0].user_id);
      sendJson(200, { success: true });
      return true;
    }

    if (pathname === '/api/admin/people/remove') {
      if (String(body?.confirm || '').trim().toLowerCase() !== email) { sendJson(400, { success: false, error: 'CONFIRM_MISMATCH', message: 'Type the email exactly to confirm.' }); return true; }
      const found = await findUserByEmail(email);
      if (found.error) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      if (!found.user) { sendJson(404, { success: false, error: 'NO_ACCOUNT', message: 'No account with that email.' }); return true; }
      if (email === self || found.user.id === req.auth.userId) { sendJson(400, { success: false, error: 'CANNOT_REMOVE_SELF', message: 'You cannot remove yourself.' }); return true; }
      const isAdm = await sbRequest(`/rest/v1/platform_admins?user_id=eq.${encodeURIComponent(found.user.id)}&select=user_id&limit=1`);
      if (!isAdm.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      if (isAdm.json.length) { sendJson(400, { success: false, error: 'IS_ADMIN', message: 'Remove their admin access first, then remove the account.' }); return true; }
      const uid = encodeURIComponent(found.user.id);
      // Clinics this person owned that nobody else owns: reported back, never deleted here.
      const mine = await sbRequest(`/rest/v1/clinic_members?user_id=eq.${uid}&select=clinic_id,role,clinics(code)`);
      if (!mine.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
      const orphaned = [];
      for (const m of mine.json.filter(x => x.role === 'owner')) {
        if ((await countRows('clinic_members', `clinic_id=eq.${m.clinic_id}&role=eq.owner&user_id=neq.${uid}`)) === 0 && m.clinics?.code) orphaned.push(m.clinics.code);
      }
      if (!(await logAdmin(req, 'person_remove', { email, memberships: mine.json.length, orphanedClinics: orphaned }))) { unavailable(); return true; }
      // Login, PIN and clinic links go; the clinics and their patients stay. Signing up again later with
      // this email makes a brand-new account (no clinic, and it needs a new PIN).
      const d1 = await sbRequest(`/rest/v1/clinic_members?user_id=eq.${uid}`, { method: 'DELETE' });
      const d2 = await deletePin(email, { includeActivated: true });
      if (!d1.ok || !d2.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      const d3 = await sbRequest(`/auth/v1/admin/users/${uid}`, { method: 'DELETE' });
      if (!d3.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED', message: 'Their clinic links were removed but the login was not. Run it again.' }); return true; }
      forgetUser(found.user.id);
      sendJson(200, { success: true, orphanedClinics: orphaned });
      return true;
    }

    // /api/admin/people/suspend
    const suspend = body?.suspend !== false;
    const found = await findUserByEmail(email);
    if (found.error) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    if (!found.user) { sendJson(404, { success: false, error: 'NO_ACCOUNT', message: 'No account with that email.' }); return true; }
    if (email === self || found.user.id === req.auth.userId) { sendJson(400, { success: false, error: 'CANNOT_SUSPEND_SELF', message: 'You cannot suspend yourself.' }); return true; }
    const isAdmin = await sbRequest(`/rest/v1/platform_admins?user_id=eq.${encodeURIComponent(found.user.id)}&select=user_id&limit=1`);
    if (!isAdmin.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    if (isAdmin.json.length) { sendJson(400, { success: false, error: 'IS_ADMIN', message: 'Remove their admin access first, then suspend them.' }); return true; }
    if (!(await logAdmin(req, suspend ? 'person_suspend' : 'person_unsuspend', { email }))) { unavailable(); return true; }
    // Nothing is deleted. Suspending adds the person to suspended_users (the database then refuses all their
    // clinic data at once) and bans the login (no new sign-ins). Turning back on undoes both exactly.
    if (suspend) {
      const sus = await sbRequest('/rest/v1/suspended_users?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: { user_id: found.user.id, email, suspended_by: req.auth.userId },
      });
      if (!sus.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      forgetUser(found.user.id);
      const ban = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(found.user.id)}`, { method: 'PUT', body: { ban_duration: '876000h' } });
      if (!ban.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED', message: 'They are blocked from their data, but the sign-in block did not save. Try again.' }); return true; }
    } else {
      const ban = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(found.user.id)}`, { method: 'PUT', body: { ban_duration: 'none' } });
      if (!ban.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED' }); return true; }
      const del = await sbRequest(`/rest/v1/suspended_users?user_id=eq.${encodeURIComponent(found.user.id)}`, { method: 'DELETE' });
      if (!del.ok) { sendJson(502, { success: false, error: 'SAVE_FAILED', message: 'The sign-in block is off but the data block did not clear. Try again.' }); return true; }
      forgetUser(found.user.id);
    }
    sendJson(200, { success: true, suspended: suspend });
    return true;
  }

  if (req.method !== 'GET') {
    sendJson(405, { success: false, error: 'METHOD_NOT_ALLOWED' });
    return true;
  }

  // Lets the app ask "am I a platform admin?". Reaching this line already means yes.
  if (pathname === '/api/admin/me') {
    // aal2 = this session was confirmed with an authenticator code; the app asks for one if not.
    sendJson(200, { success: true, admin: true, aal: stepUpState(req).aal });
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

  // Every clinic's Google Sheet copy in one list, to spot clinics that are stuck. Status only: no sheet link,
  // no token and no patient data (the sheet holds medical records; admins do not open it).
  if (pathname === '/api/admin/sheets') {
    const [c, s] = await Promise.all([
      sbRequest('/rest/v1/clinics?select=id,code,name&order=code.asc&limit=500'),
      sbRequest('/rest/v1/clinic_sheets?select=clinic_id,mode,google_email,tab_name,is_master,needs_reconnect,last_error,next_try_at,last_sync_at,created_at&limit=1000'),
    ]);
    if (!c.ok || !s.ok) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    const byClinic = new Map((s.json || []).map(r => [r.clinic_id, r]));
    const rank = { reconnect: 0, error: 1, waiting: 2, ok: 3, none: 4 };
    const sheets = (c.json || []).map(cl => {
      const r = byClinic.get(cl.id);
      if (!r) return { code: cl.code, name: cl.name, state: 'none' };
      const state = r.needs_reconnect ? 'reconnect' : r.last_error ? 'error' : !r.last_sync_at ? 'waiting' : 'ok';
      return {
        code: cl.code,
        name: cl.name,
        state,
        mode: r.mode || 'robot',
        googleEmail: r.mode === 'google' ? r.google_email || '' : '',
        tab: r.tab_name,
        master: Boolean(r.is_master),
        lastSyncAt: r.last_sync_at,
        lastError: r.last_error ? String(r.last_error).slice(0, 200) : '',
        retryAt: r.last_error && r.next_try_at && new Date(r.next_try_at) > new Date() ? r.next_try_at : null,
        connectedAt: r.created_at,
      };
    }).sort((a, b) => rank[a.state] - rank[b.state] || a.code.localeCompare(b.code));
    sendJson(200, { success: true, sheets });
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

  if (pathname === '/api/admin/pins') {
    const pins = await listPins();
    if (!pins) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    sendJson(200, { success: true, pins });
    return true;
  }

  if (pathname === '/api/admin/admins') {
    const admins = await listAdmins(String(req.auth.email || '').toLowerCase());
    if (!admins) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    sendJson(200, { success: true, admins });
    return true;
  }

  if (pathname === '/api/admin/people') {
    const people = await listPeople(query?.get('q'));
    if (!people) { sendJson(502, { success: false, error: 'LOOKUP_FAILED' }); return true; }
    sendJson(200, { success: true, people });
    return true;
  }

  if (pathname === '/api/admin/person') {
    const out = await lookupPerson(query?.get('q'), req.auth.userId);
    sendJson(out.status, out.body);
    return true;
  }

  if (pathname === '/api/admin/log') {
    const out = await readAdminLog(query?.get('action'), query?.get('q'), query?.get('before'));
    sendJson(out.status, out.body);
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
      const logged = { ok: await logAdmin(req, 'patient_search', { kind: out.kind, clinic: out.clinic, results: out.count }) };
      if (!logged.ok) { sendJson(503, { success: false, error: 'AUDIT_UNAVAILABLE' }); return true; }
    }
    sendJson(out.status, out.body);
    return true;
  }

  sendJson(404, { success: false, error: 'NOT_FOUND' });
  return true;
}
