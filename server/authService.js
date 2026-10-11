import crypto from 'node:crypto';
import { signToken } from './tokenService.js';
import { getClinics, registerOrUpdateDoctor, isClinicOwner } from './clinicDataService.js';

export function publicClinic(clinic) {
  const { doctorPassword, doctorPin, receptionPassword, receptionPin, ...safe } = clinic;
  return safe;
}

export function sessionForClinic(clinic, role = 'doctor', profile = {}) {
  if (role === 'doctor' && clinic.clinicCode === 'PEACE' && !isClinicOwner(clinic.email)) throw new Error('Only the owner may access this clinic.');
  const name = role === 'doctor' ? clinic.doctorName : clinic.receptionStaffName || 'Front Desk Staff';
  const user = {
    id: crypto.randomUUID(), name, role, clinicId: clinic.id,
    clinicCode: clinic.clinicCode, clinicName: clinic.clinicName,
    email: role === 'doctor' ? clinic.email : clinic.receptionLoginId || '',
    registrationNo: clinic.registrationNo, phone: clinic.phone,
    avatar: profile.picture,
  };
  return { ...user, token: signToken({ ...user, sessionVersion: 2 }, role === 'doctor' ? 86400 : 43200) };
}

export function clinicForVerifiedEmail(email, profile = {}) {
  const cleanEmail = String(email).trim().toLowerCase();
  let clinic = getClinics().find(c => c.email?.toLowerCase() === cleanEmail);
  if (!clinic) {
    clinic = registerOrUpdateDoctor(cleanEmail, '', profile.name || profile.doctorName || '', profile.clinicName || '');
  }
  if (clinic.clinicCode === 'PEACE' && !isClinicOwner(cleanEmail)) {
    throw new Error('This account cannot access the owner clinic.');
  }
  return clinic;
}

let googleKeys = { expiresAt: 0, keys: [] };
export async function verifyGoogleIdentity({ credential, accessToken }) {
  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google sign-in is not configured on the server.');
  const request = async url => {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Google credential could not be verified.');
    return response.json();
  };
  if (credential) {
    const parts = String(credential).split('.');
    if (parts.length !== 3) throw new Error('Invalid Google credential.');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url'));
    if (header.alg !== 'RS256') throw new Error('Invalid Google signing algorithm.');
    if (Date.now() >= googleKeys.expiresAt || !googleKeys.keys.some(k => k.kid === header.kid)) {
      const result = await request('https://www.googleapis.com/oauth2/v3/certs');
      googleKeys = { keys: result.keys, expiresAt: Date.now() + 60 * 60 * 1000 };
    }
    const jwk = googleKeys.keys.find(k => k.kid === header.kid);
    if (!jwk || !crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`),
      crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) {
      throw new Error('Invalid Google signature.');
    }
    const profile = JSON.parse(Buffer.from(parts[1], 'base64url'));
    if (profile.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(profile.iss) ||
      !Number.isFinite(profile.exp) || profile.exp <= Date.now() / 1000 || !profile.sub || profile.email_verified !== true) {
      throw new Error('Google credential is expired or intended for a different application.');
    }
    if (!profile.email?.endsWith('@gmail.com') && !profile.hd) throw new Error('Please verify this email using an OTP.');
    return profile;
  }
  if (accessToken) {
    const info = await request(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
    if (info.aud !== clientId || Number(info.expires_in) <= 0 || !info.sub || !info.email ||
      ![true, 'true'].includes(info.email_verified)) throw new Error('Invalid Google access token.');
    if (!info.email.endsWith('@gmail.com') && !info.hd) throw new Error('Please verify this email using an OTP.');
    return info;
  }
  throw new Error('A Google credential is required.');
}
