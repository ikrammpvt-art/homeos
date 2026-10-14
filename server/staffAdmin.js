import { sbRequest } from './supabaseAdmin.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STAFF_ROLES = ['doctor', 'receptionist'];

/**
 * Staff accounts for ONE clinic, always the caller's own (clinicId comes from the
 * verified session, never from the request body). Only owners reach this code.
 */
export async function listStaff(clinicId) {
  const m = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${encodeURIComponent(clinicId)}&select=user_id,role,created_at`);
  if (!m.ok) throw new Error('Could not load staff');
  const out = [];
  for (const row of m.json) {
    const u = await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(row.user_id)}`);
    out.push({
      userId: row.user_id,
      role: row.role,
      email: u.ok ? u.json.email : '',
      name: u.ok ? (u.json.user_metadata?.full_name || '') : '',
      createdAt: row.created_at,
    });
  }
  return out;
}

export async function createStaff(clinicId, { email, password, name, role }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().slice(0, 100);
  if (!EMAIL_RE.test(cleanEmail)) return { status: 400, error: 'Enter a valid email address.' };
  if (!STAFF_ROLES.includes(role)) return { status: 400, error: 'Role must be doctor or receptionist.' };
  if (typeof password !== 'string' || password.length < 8) {
    return { status: 400, error: 'Password must be at least 8 characters.' };
  }

  const created = await sbRequest('/auth/v1/admin/users', {
    method: 'POST',
    body: { email: cleanEmail, password, email_confirm: true, user_metadata: { full_name: cleanName } },
  });
  if (!created.ok) {
    const taken = created.status === 422 || /already|registered|exists/i.test(JSON.stringify(created.json));
    return { status: taken ? 409 : 502, error: taken ? 'This email already has an account.' : 'Could not create the account.' };
  }

  const userId = created.json.id;
  const member = await sbRequest('/rest/v1/clinic_members', {
    method: 'POST',
    body: { clinic_id: clinicId, user_id: userId, role },
  });
  if (!member.ok) {
    await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    return { status: 502, error: 'Could not add the account to the clinic.' };
  }
  return { status: 200, staff: { userId, email: cleanEmail, name: cleanName, role } };
}

/** Removes staff access to this clinic. The login itself is kept; owners cannot be removed here. */
export async function removeStaff(clinicId, userId) {
  const id = encodeURIComponent(String(userId || ''));
  const found = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${encodeURIComponent(clinicId)}&user_id=eq.${id}&select=role`);
  if (!found.ok || !found.json.length) return { status: 404, error: 'Staff member not found in your clinic.' };
  if (found.json[0].role === 'owner') return { status: 403, error: 'The clinic owner cannot be removed.' };
  const del = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${encodeURIComponent(clinicId)}&user_id=eq.${id}`, { method: 'DELETE' });
  if (!del.ok) return { status: 502, error: 'Could not remove the staff member.' };
  return { status: 200 };
}
