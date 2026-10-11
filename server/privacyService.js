export const CONSENT_VERSION = '2026-10-12';
export const CONSENT_PURPOSES = ['demographics', 'clinical_records', 'whatsapp_communication', 'ai_transcript_processing', 'google_sheet_sync'];

export function isMinor(patient) {
  if (patient.ageUnit && patient.ageUnit !== 'Years') return true;
  return !Number.isFinite(Number(patient.age)) || Number(patient.age) < 18;
}

export function normalizeConsent(input, patient, actor) {
  if (!input || input.version !== CONSENT_VERSION || !['en', 'hi', 'mr'].includes(input.language)) {
    throw new Error('Record consent using the current patient notice.');
  }
  const items = Object.fromEntries(CONSENT_PURPOSES.map(purpose => [purpose, input.items?.[purpose] === true]));
  const guardian = isMinor(patient) ? {
    name: String(input.guardian?.name || '').trim(),
    relation: String(input.guardian?.relation || '').trim(),
    identityChecked: input.guardian?.identityChecked === true,
    verificationMethod: 'clinic-witness-attestation',
  } : null;
  if (guardian && (!guardian.name || !guardian.relation || !guardian.identityChecked)) {
    throw new Error('Record the guardian and the clinic identity-check attestation for a minor.');
  }
  return { version: CONSENT_VERSION, language: input.language, items, guardian,
    recordedAt: new Date().toISOString(), recordedBy: actor?.userId || actor?.id || actor?.name || 'clinic',
    clinicCode: patient.clinicCode, withdrawnAt: input.withdrawnAt ? new Date().toISOString() : null };
}

export function hasConsent(patient, purpose) {
  const consent = patient?.consent;
  return Boolean(consent?.version === CONSENT_VERSION && !consent.withdrawnAt && consent.items?.[purpose] === true &&
    (!isMinor(patient) || consent.guardian?.identityChecked === true && consent.guardian?.name && consent.guardian?.relation));
}

export function vendorApproved(vendor) {
  return String(process.env.PRIVACY_APPROVED_VENDORS || '').split(',').map(v => v.trim().toLowerCase()).includes(vendor);
}

export function allowExternalProcessing(patient, purpose, vendor) {
  return hasConsent(patient, purpose) && vendorApproved(vendor);
}

export function scrubForAI(text, patient = {}) {
  let result = String(text || '');
  const values = [patient.phone, patient.email, patient.prn,
    [patient.firstName, patient.middleName, patient.surname].filter(Boolean).join(' '), patient.firstName, patient.surname]
    .filter(value => value && String(value).trim().length >= 3).sort((a, b) => String(b).length - String(a).length);
  for (const value of values) {
    const pattern = String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu'), '[redacted]');
  }
  return result.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email removed]')
    .replace(/(?:\+91[\s-]?)?(?:\d[\s-]?){10,12}/g, '[number removed]');
}
