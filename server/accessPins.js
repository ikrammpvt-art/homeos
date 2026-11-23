import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { sbRequest } from './supabaseAdmin.js';

/**
 * Activation PINs (migration 0010). A person who is not a platform admin must enter the one-time
 * 6-digit PIN that an admin (or their clinic owner, for staff) set for their email before the
 * database lets them see any clinic data.
 *
 * Rules: the PIN is stored only as a salted scrypt hash and is deleted once used; the server counts
 * every try before comparing (5 tries, then locked until a new PIN is set); the email being
 * activated comes from the verified sign-in token, never from the request.
 */

const scrypt = promisify(crypto.scrypt);
const PIN_RE = /^\d{6}$/;
const MAX_TRIES = 5;
/** How long a newly issued activation PIN stays valid. */
export const PIN_TTL_MS = 24 * 60 * 60 * 1000;

export const isValidPin = pin => typeof pin === 'string' && PIN_RE.test(pin);
// PINs anyone would try first. Refused when an admin or owner TYPES one; a made-up PIN never lands on these.
const WEAK_PINS = new Set(['123456', '654321', '012345', '234567', '345678', '456789', '567890', '987654', '123123', '121212', '112233', '000123', '696969']);
export const isWeakPin = pin => /^(\d)\1{5}$/.test(pin) || WEAK_PINS.has(pin);
export const WEAK_PIN_MESSAGE = 'That PIN is too easy to guess (like 000000 or 123456). Pick another, or leave it empty to have one made.';
export const generatePin = () => {
  for (;;) {
    const pin = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    if (!isWeakPin(pin)) return pin;
  }
};

const hashPin = async (pin, saltHex) => (await scrypt(pin, Buffer.from(saltHex, 'hex'), 32)).toString('hex');

/**
 * Creates or replaces the PIN for an email. Replacing also unlocks it. A person who is already
 * activated stays activated. Returns { ok } only; the PIN is never stored or logged in plain text.
 */
export async function setPin({ email, pin, setBy = null, clinicId = null }) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !isValidPin(pin)) return { ok: false };
  const salt = crypto.randomBytes(16).toString('hex');
  const r = await sbRequest('/rest/v1/access_pins?on_conflict=email', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: {
      email: clean,
      pin_hash: await hashPin(pin, salt),
      salt,
      set_by: setBy,
      set_by_clinic: clinicId,
      failed_attempts: 0,
      locked_at: null,
      expires_at: new Date(Date.now() + PIN_TTL_MS).toISOString(),
      updated_at: new Date().toISOString(),
    },
  });
  return { ok: r.ok };
}

// People whose email has no PIN row get the same answers as a wrong PIN (including the lock after
// 5 tries), so the screen never tells anyone whether an email has a PIN. Kept in memory per account.
const noRowTries = new Map();
const noteNoRow = userId => {
  if (noRowTries.size > 2000) noRowTries.clear();
  const n = (noRowTries.get(userId) || 0) + 1;
  noRowTries.set(userId, n);
  return n;
};

const DUMMY_SALT = crypto.randomBytes(16).toString('hex');

/** Checks the PIN for the signed-in person. Returns { status, body }. */
export async function activateWithPin({ userId, email, pin, isPlatformAdmin }) {
  if (isPlatformAdmin) return { status: 200, body: { success: true, alreadyActivated: true } };
  if (!isValidPin(pin)) return { status: 400, body: { success: false, error: 'PIN_FORMAT', message: 'Enter the 6-digit PIN.' } };

  const done = await sbRequest(`/rest/v1/access_pins?activated_user_id=eq.${encodeURIComponent(userId)}&select=email&limit=1`);
  if (!done.ok) return { status: 503, body: { success: false, error: 'LOOKUP_FAILED' } };
  if (done.json.length) return { status: 200, body: { success: true, alreadyActivated: true } };

  const attempt = await sbRequest('/rest/v1/rpc/access_pin_attempt', { method: 'POST', body: { p_email: email } });
  if (!attempt.ok || !attempt.json) return { status: 503, body: { success: false, error: 'LOOKUP_FAILED' } };
  const a = attempt.json;

  const wrong = left => ({
    status: 401,
    body: { success: false, error: 'WRONG_PIN', attemptsLeft: Math.max(0, left), message: 'That PIN is not correct.' },
  });
  const locked = () => ({
    status: 423,
    body: { success: false, error: 'LOCKED', message: 'Too many wrong tries. Ask your administrator for a new PIN.' },
  });

  if (a.expired) {
    return {
      status: 410,
      body: { success: false, error: 'PIN_EXPIRED', message: 'That PIN has expired. Ask your administrator for a new one.' },
    };
  }

  if (!a.found) {
    await hashPin(pin, DUMMY_SALT); // same work as a real check
    const n = noteNoRow(userId);
    return n > MAX_TRIES ? locked() : wrong(MAX_TRIES - n);
  }
  if (a.locked) return locked();

  const given = Buffer.from(await hashPin(pin, a.salt), 'hex');
  const stored = Buffer.from(a.pin_hash, 'hex');
  const match = given.length === stored.length && crypto.timingSafeEqual(given, stored);
  if (!match) return wrong(MAX_TRIES - a.attempts);

  // Only activates if the PIN row is still exactly the one just compared (migration 0011).
  const ok = await sbRequest('/rest/v1/rpc/access_pin_success', { method: 'POST', body: { p_email: email, p_user: userId, p_hash: a.pin_hash } });
  if (!ok.ok) return { status: 503, body: { success: false, error: 'LOOKUP_FAILED' } };
  if (ok.json !== true) return { status: 409, body: { success: false, error: 'PIN_CHANGED', message: 'This PIN was just changed. Ask your administrator.' } };
  noRowTries.delete(userId);
  return { status: 200, body: { success: true } };
}

const statusOf = r => {
  if (r.activated_user_id) return 'activated';
  if (r.expires_at && new Date(r.expires_at) <= new Date()) return 'expired';
  if (r.locked_at) return 'locked';
  if (r.pin_hash) return 'pending';
  return 'none';
};

/** Every email with a PIN row and where it stands. Never returns hashes. */
export async function listPins() {
  const r = await sbRequest('/rest/v1/access_pins?select=email,pin_hash,failed_attempts,locked_at,activated_user_id,activated_at,created_at,expires_at,set_by,set_by_clinic&order=created_at.desc&limit=500');
  if (!r.ok) return null;
  // Who set each PIN: platform admins by email; a clinic owner shows as "clinic owner".
  const adm = await sbRequest('/rest/v1/platform_admins?select=user_id,email&limit=200');
  const adminById = new Map((adm.ok ? adm.json : []).map(a => [a.user_id, a.email]));
  return r.json.map(x => ({
    setBy: x.set_by_clinic ? 'clinic owner' : (adminById.get(x.set_by) || (x.set_by ? 'an admin' : 'script')),
    email: x.email,
    status: statusOf(x),
    failedAttempts: x.failed_attempts,
    createdAt: x.created_at,
    expiresAt: x.expires_at,
    activatedAt: x.activated_at,
    issuedByOwner: Boolean(x.set_by_clinic),
  }));
}

/** Status of a few specific people (for the owner's staff list): user id -> status. */
export async function statusByUserAndEmail(userIds, emails) {
  const out = new Map();
  if (!userIds.length) return out;
  const ids = userIds.map(encodeURIComponent).join(',');
  const quoted = emails.map(e => `"${String(e).toLowerCase().replace(/["\\,()]/g, '')}"`).join(',');
  const [byId, byMail] = await Promise.all([
    sbRequest(`/rest/v1/access_pins?activated_user_id=in.(${ids})&select=email,pin_hash,locked_at,expires_at,activated_user_id&limit=500`),
    sbRequest(`/rest/v1/access_pins?email=in.(${encodeURIComponent(quoted)})&select=email,pin_hash,locked_at,expires_at,activated_user_id&limit=500`),
  ]);
  const activated = new Map((byId.ok ? byId.json : []).map(x => [x.activated_user_id, x]));
  const mail = new Map((byMail.ok ? byMail.json : []).map(x => [x.email, x]));
  userIds.forEach((id, i) => {
    const row = activated.get(id) || mail.get(String(emails[i]).toLowerCase());
    out.set(id, row ? statusOf(row) : 'none');
  });
  return out;
}

/**
 * Lets an admin test a PIN they wrote down WITHOUT revealing anything: the answer is only
 * match / no match. It does not count as a try for the person and never returns the hash.
 */
export async function checkPin({ email, pin }) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !isValidPin(pin)) return { ok: false, error: 'BAD_INPUT' };
  const r = await sbRequest(`/rest/v1/access_pins?email=eq.${encodeURIComponent(clean)}&select=pin_hash,salt,locked_at,expires_at,activated_user_id&limit=1`);
  if (!r.ok) return { ok: false, error: 'LOOKUP_FAILED' };
  const row = r.json[0];
  if (!row) return { ok: true, status: 'none', match: false };
  const status = statusOf(row);
  if (!row.pin_hash || !row.salt) return { ok: true, status, match: false }; // already used, nothing left to compare
  const given = Buffer.from(await hashPin(pin, row.salt), 'hex');
  const stored = Buffer.from(row.pin_hash, 'hex');
  return { ok: true, status, match: given.length === stored.length && crypto.timingSafeEqual(given, stored) };
}

/**
 * Deletes the PIN row for an email. By default only a PIN nobody has used yet ("revoke").
 * With includeActivated it also removes the activation, which cuts the person off from clinic data at
 * once (the database refuses people who are not activated); they need a new PIN to come back.
 * Returns { ok, removed }.
 */
export async function deletePin(email, { includeActivated = false } = {}) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return { ok: false, removed: 0 };
  const guard = includeActivated ? '' : '&activated_user_id=is.null';
  const r = await sbRequest(`/rest/v1/access_pins?email=eq.${encodeURIComponent(clean)}${guard}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' },
  });
  return { ok: r.ok, removed: r.ok && Array.isArray(r.json) ? r.json.length : 0 };
}
