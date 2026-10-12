import assert from 'node:assert/strict';
import { normalizeConsent, allowExternalProcessing, hasConsent, scrubForAI } from '../server/privacyService.js';
import { saveClinicData, loadClinicDataSync } from '../server/clinicDataService.js';
import { findPatientByPhoneAcrossClinics, processIncomingPatientMessage } from '../server/whatsappCloudService.js';

let passed = 0;
const check = async (name, test) => { await test(); passed++; console.log(`  PASS: ${name}`); };
const adult = { age: 30, clinicCode: 'REVIEW', firstName: 'Example', surname: 'Person', phone: '9999999999', prn: 'ABC.123' };
const input = { version: '2026-10-12', language: 'en', items: { demographics: true, clinical_records: true, whatsapp_communication: true } };
const actor = { role: 'doctor', clinicCode: 'REVIEW', email: 'review@example.invalid', userId: 'verified-actor' };
await check('Consent stores the server actor and does not trust client timestamps', () => {
  const consent = normalizeConsent({ ...input, recordedBy: 'spoofed', recordedAt: '1900-01-01' }, adult, actor);
  assert.equal(consent.recordedBy, 'verified-actor');
  assert.notEqual(consent.recordedAt, '1900-01-01');
  assert.equal(consent.items.ai_transcript_processing, false);
});
await check('Missing or outdated permission and withdrawn permission deny processing', () => {
  assert.equal(hasConsent(adult, 'whatsapp_communication'), false);
  assert.equal(hasConsent({ ...adult, consent: { ...input, version: 'old' } }, 'whatsapp_communication'), false);
  assert.equal(hasConsent({ ...adult, consent: { ...input, withdrawnAt: '2026-10-12' } }, 'whatsapp_communication'), false);
});
await check('Patient permission does not replace vendor approval', () => {
  const patient = { ...adult, consent: input };
  assert.equal(allowExternalProcessing(patient, 'whatsapp_communication', 'meta'), false);
  process.env.PRIVACY_APPROVED_VENDORS = 'meta';
  try { assert.equal(allowExternalProcessing(patient, 'whatsapp_communication', 'meta'), true); }
  finally { delete process.env.PRIVACY_APPROVED_VENDORS; }
});
await check('Minor consent requires an identified guardian and clinic attestation', () => {
  assert.throws(() => normalizeConsent(input, { ...adult, age: 12 }, actor), /guardian/);
  assert.throws(() => normalizeConsent(input, { ...adult, age: 24, ageUnit: 'Months' }, actor), /guardian/);
  const consent = normalizeConsent({ ...input, guardian: { name: 'Guardian', relation: 'parent', identityChecked: true } }, { ...adult, age: 12 }, actor);
  assert.equal(consent.guardian.verificationMethod, 'clinic-witness-attestation');
});
await check('Registration without a declaration does not grant optional processing permission', () => {
  const patient = { ...adult, id: 'privacy-no-consent', prn: '999' };
  assert.doesNotThrow(() => saveClinicData({ patients: [patient] }, 'REVIEW', actor.email, actor));
  const saved = loadClinicDataSync('REVIEW', actor.email, actor).patients.find(p => p.id === patient.id);
  assert.ok(saved);
  assert.equal(hasConsent(saved, 'whatsapp_communication'), false);
  assert.equal(hasConsent(saved, 'ai_transcript_processing'), false);
});
await check('AI redaction handles names, email, phone and regex characters in identifiers', () => {
  const redacted = scrubForAI('Example Person ABC.123 has fever. Contact 9999999999 or patient@example.invalid.', adult);
  assert.ok(redacted.includes('has fever'));
  for (const value of ['Example', 'Person', 'ABC.123', '9999999999', 'patient@example.invalid']) assert.equal(redacted.includes(value), false);
});
await check('Ambiguous shared phone numbers never choose a patient or owner clinic', async () => {
  const baseline = loadClinicDataSync('REVIEW', actor.email, actor);
  const patient = baseline.patients[0];
  saveClinicData({ patients: [{ ...patient, phone: adult.phone }], baseData: baseline }, 'REVIEW', actor.email, actor);
  const otherActor = { ...actor, clinicCode: 'OTHER', email: 'other@example.invalid' };
  saveClinicData({ patients: [{ ...adult, id: 'privacy-other', prn: '900', clinicCode: 'OTHER', consent: input }] }, 'OTHER', otherActor.email, otherActor);
  assert.equal(findPatientByPhoneAcrossClinics(adult.phone), null);
  const result = await processIncomingPatientMessage({ fromPhone: adult.phone, incomingText: 'Synthetic inquiry', senderName: 'Example' });
  assert.equal(result.skipped, true);
});
console.log(`Privacy regressions: ${passed} passed.`);
