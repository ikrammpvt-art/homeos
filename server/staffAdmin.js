import { sbRequest } from './supabaseAdmin.js';
import { setPin, generatePin, isValidPin, isWeakPin, WEAK_PIN_MESSAGE, statusByUserAndEmail } from './accessPins.js';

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
  const status = await statusByUserAndEmail(out.map(x => x.userId), out.map(x => x.email));
  return out.map(x => ({ ...x, activation: status.get(x.userId) || 'none' }));
}

export async function createStaff(clinicId, { email, password, name, role, pin }, ownerUserId = null) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().slice(0, 100);
  if (!EMAIL_RE.test(cleanEmail)) return { status: 400, error: 'Enter a valid email address.' };
  if (!STAFF_ROLES.includes(role)) return { status: 400, error: 'Role must be doctor or receptionist.' };
  if (typeof password !== 'string' || password.length < 8) {
    return { status: 400, error: 'Password must be at least 8 characters.' };
  }
  if (pin !== undefined && pin !== null && pin !== '' && !isValidPin(pin)) {
    return { status: 400, error: 'The PIN must be exactly 6 digits.' };
  }
  const generated = pin === undefined || pin === null || pin === '';
  if (!generated && isWeakPin(pin)) return { status: 400, error: WEAK_PIN_MESSAGE };
  const staffPin = generated ? generatePin() : pin;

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
  // The new person must enter this PIN once before they can use the clinic.
  const saved = await setPin({ email: cleanEmail, pin: staffPin, setBy: ownerUserId, clinicId });
  if (!saved.ok) {
    await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${encodeURIComponent(clinicId)}&user_id=eq.${encodeURIComponent(userId)}`, { method: 'DELETE' });
    await sbRequest(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    return { status: 502, error: 'Could not set the PIN.' };
  }
  // The PIN is returned only when the server made it up, once, so the owner can pass it on.
  return { status: 200, staff: { userId, email: cleanEmail, name: cleanName, role }, pin: generated ? staffPin : undefined };
}

/**
 * New PIN for a doctor or receptionist of THIS clinic (the clinic comes from the verified session).
 * Owners cannot be reset here, and anyone outside the clinic is "not found".
 */
export async function resetStaffPin(clinicId, userId, pin, ownerUserId = null) {
  const id = encodeURIComponent(String(userId || ''));
  const found = await sbRequest(`/rest/v1/clinic_members?clinic_id=eq.${encodeURIComponent(clinicId)}&user_id=eq.${id}&select=role`);
  if (!found.ok || !found.json.length) return { status: 404, error: 'Staff member not found in your clinic.' };
  if (found.json[0].role === 'owner') return { status: 403, error: 'Ask a platform administrator to reset an owner.' };
  if (pin !== undefined && pin !== null && pin !== '' && !isValidPin(pin)) return { status: 400, error: 'The PIN must be exactly 6 digits.' };
  const u = await sbRequest(`/auth/v1/admin/users/${id}`);
  if (!u.ok || !u.json?.email) return { status: 502, error: 'Could not find this account.' };
  // A platform admin suspended this person; an owner must not be able to quietly give them a way back in.
  if (u.json.banned_until && new Date(u.json.banned_until) > new Date()) return { status: 409, error: 'This person is suspended. Ask a platform administrator.' };
  const generated = pin === undefined || pin === null || pin === '';
  if (!generated && isWeakPin(pin)) return { status: 400, error: WEAK_PIN_MESSAGE };
  const next = generated ? generatePin() : pin;
  const saved = await setPin({ email: u.json.email, pin: next, setBy: ownerUserId, clinicId });
  if (!saved.ok) return { status: 502, error: 'Could not set the PIN.' };
  return { status: 200, pin: generated ? next : undefined };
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
