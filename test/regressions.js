import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import { handleRepertoryApi } from '../server/repertoryApi.js';
import { signToken } from '../server/tokenService.js';
import { saveClinicData, loadClinicDataSync, getNextAtomicPrn } from '../server/clinicDataService.js';
import { requestOtp } from '../server/otpService.js';
import { logFollowupToCaseRecord } from '../server/whatsappCloudService.js';

let passed = 0;
const check = async (name, test) => { await test(); passed++; console.log(`  PASS: ${name}`); };
const user = { name: 'Synthetic Doctor', role: 'doctor', email: 'review@example.invalid', clinicCode: 'REVIEW', sessionVersion: 2 };
const other = { ...user, clinicCode: 'OTHER', email: 'other@example.invalid' };
const staff = { ...user, role: 'receptionist', email: 'staff@example.invalid' };
const owner = { ...user, clinicCode: 'PEACE', email: 'ekramqureshi@gmail.com' };
const consentFixture = { age: 30, consent: { version: '2026-10-12', language: 'en', items: { demographics: true, clinical_records: true } } };
const clinic = { id: 'review-clinic', email: user.email, clinicCode: 'REVIEW', doctorName: user.name,
  clinicName: 'Synthetic Clinic', doctorPassword: 'actual-password', receptionPin: '9382', receptionPassword: 'actual-staff-password', receptionLoginId: 'staff@review.invalid' };
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/clinics.json', JSON.stringify([clinic, { ...clinic, id: 'other-clinic', email: other.email, clinicCode: 'OTHER' },
  { ...clinic, id: 'owner-clinic', clinicCode: 'PEACE', email: owner.email }]));
const api = async (route, options = {}, auth) => {
  const req = new PassThrough();
  req.url = route;
  req.method = options.method || 'GET';
  req.headers = { host: 'localhost', 'content-type': 'application/json',
    ...(auth ? { authorization: `Bearer ${signToken(auth)}` } : {}) };
  for (const [key, value] of Object.entries(options.headers || {})) req.headers[key.toLowerCase()] = value;
  req.socket = { remoteAddress: '127.0.0.1' };
  return new Promise((resolve, reject) => {
    const res = { statusCode: 200, setHeader() {}, writeHead(status) { this.statusCode = status; },
      end(body) { try { resolve({ status: this.statusCode, data: JSON.parse(body) }); } catch (error) { reject(error); } } };
    handleRepertoryApi(req, res, () => reject(new Error('Unexpected non-API route'))).catch(reject);
    req.end(options.body || '');
  });
};
const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });
try {
  await check('Protected APIs reject requests without a session', async () => {
    for (const route of ['/api/clinic-data?clinicCode=PEACE', '/api/audit-logs', '/api/sheets/my-sheet', '/api/whatsapp/run-followups']) {
      assert.equal((await api(route)).status, 401);
    }
    assert.equal((await api('/api/clinic-data', post({ clinicCode: 'PEACE' }))).status, 401);
    assert.equal((await api('/api/auth/token', post({ role: 'doctor', email: owner.email }))).status, 401);
  });
  await check('Old and tampered tokens are rejected', async () => {
    assert.equal((await api('/api/clinic-data', {}, { ...user, sessionVersion: 1 })).status, 401);
    assert.equal((await api('/api/clinic-data', { headers: { Authorization: 'Bearer abc.def.ghi' } })).status, 401);
  });
  await check('Signed doctor cannot target another tenant', async () => {
    assert.equal((await api('/api/clinic-data?clinicCode=PEACE', {}, user)).status, 403);
    assert.equal((await api('/api/audit-logs?clinicCode=OTHER', {}, user)).status, 403);
    assert.equal((await api('/api/clinics/update-staff', post({ clinicCode: 'OTHER', pin: '0000' }), user)).status, 403);
  });
  await check('Receptionist cannot change passwords or connect sheets', async () => {
    assert.equal((await api('/api/clinics/update-staff', post({ clinicCode: 'REVIEW', doctorPassword: 'stolen' }), staff)).status, 403);
    assert.equal((await api('/api/sheets/verify', post({ spreadsheetId: 'x' }), staff)).status, 403);
  });
  await check('Public clinic lookup never returns passwords or PINs', async () => {
    const response = await api('/api/clinics?code=REVIEW');
    assert.equal(response.status, 200);
    for (const key of ['doctorPassword', 'doctorPin', 'receptionPassword', 'receptionPin']) assert.equal(response.data.clinic[key], undefined);
  });
  await check('Arbitrary passwords and old master keys cannot log in', async () => {
    for (const password of ['wrong-password', 'DR-2026', 'DOCTOR77']) {
      assert.equal((await api('/api/auth/unified-login', post({ identifier: user.email, password }))).status, 401);
    }
    assert.equal((await api('/api/auth/unified-login', post({ identifier: user.email, password: clinic.doctorPassword }))).data.user.role, 'doctor');
  });
  await check('Staff PIN checks exact registered clinic credentials', async () => {
    assert.equal((await api('/api/auth/verify-staff-pin', post({ clinicCode: 'REVIEW', pin: '1234', expectedPin: '1234' }))).status, 401);
    assert.equal((await api('/api/auth/verify-staff-pin', post({ clinicCode: 'UNKNOWN', pin: '1234', expectedPin: '1234' }))).status, 401);
    assert.equal((await api('/api/auth/verify-staff-pin', post({ clinicCode: 'REVIEW', pin: '9382' }))).data.user.role, 'receptionist');
  });
  await check('Concurrent PRN reservations are distinct', async () => {
    const prns = await Promise.all(Array.from({ length: 20 }, () => getNextAtomicPrn('REVIEW', user.email, user)));
    assert.equal(new Set(prns).size, 20);
  });
  await check('Duplicate PRN rejects new patient without overwriting the existing patient', () => {
    saveClinicData({ patients: [{ ...consentFixture, id: 'synthetic-p1', prn: '0042', firstName: 'First', surname: 'Test' }] }, 'REVIEW', user.email, user);
    assert.throws(() => saveClinicData({ patients: [{ ...consentFixture, id: 'synthetic-p2', prn: '42', firstName: 'Second', surname: 'Test' }] }, 'REVIEW', user.email, user), /PRN/);
    assert.equal(loadClinicDataSync('REVIEW', user.email, user).patients[0].firstName, 'First');
  });
  await check('Stale intake does not erase newer notes; competing edits conflict', () => {
    saveClinicData({ visits: [{ id: 'synthetic-v1', patientId: 'synthetic-p1', prn: '0042', caseHistory: { chiefComplaints: '' }, prescriptions: [], vitals: { bpSys: '' } }] }, 'REVIEW', user.email, user);
    const base = loadClinicDataSync('REVIEW', user.email, user);
    saveClinicData({ visits: [{ ...base.visits[0], caseHistory: { chiefComplaints: 'Doctor notes' } }], baseData: base }, 'REVIEW', user.email, user);
    saveClinicData({ visits: [{ ...base.visits[0], vitals: { bpSys: '120' } }], baseData: base }, 'REVIEW', user.email, user);
    const saved = loadClinicDataSync('REVIEW', user.email, user).visits[0];
    assert.equal(saved.caseHistory.chiefComplaints, 'Doctor notes');
    assert.equal(saved.vitals.bpSys, '120');
    assert.throws(() => saveClinicData({ visits: [{ ...base.visits[0], caseHistory: { chiefComplaints: 'Conflicting notes' } }], baseData: base }, 'REVIEW', user.email, user), /Another staff member/);
  });
  await check('Clearing the final prescription is saved', () => {
    let base = loadClinicDataSync('REVIEW', user.email, user);
    saveClinicData({ visits: [{ ...base.visits[0], prescriptions: [{ medicineName: 'Synthetic' }] }], baseData: base }, 'REVIEW', user.email, user);
    base = loadClinicDataSync('REVIEW', user.email, user);
    saveClinicData({ visits: [{ ...base.visits[0], prescriptions: [] }], baseData: base }, 'REVIEW', user.email, user);
    assert.deepEqual(loadClinicDataSync('REVIEW', user.email, user).visits[0].prescriptions, []);
  });
  await check('Receptionist responses hide clinical notes and cannot mutate them', async () => {
    const base = (await api('/api/clinic-data?clinicCode=REVIEW', {}, staff)).data.data;
    assert.deepEqual(base.visits[0].caseHistory, {});
    const res = await api('/api/clinic-data', post({ clinicCode: 'REVIEW', visits: [{ ...base.visits[0], caseHistory: { chiefComplaints: 'Forged' }, vitals: { bpSys: '125' } }], baseData: base }), staff);
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.data.visits[0].caseHistory, {});
    assert.equal(loadClinicDataSync('REVIEW', user.email, user).visits[0].caseHistory.chiefComplaints, 'Doctor notes');
    const current = (await api('/api/clinic-data?clinicCode=REVIEW', {}, staff)).data.data;
    const atomic = await api('/api/visits/upsert', post({ ...current.visits[0], clinicCode:'REVIEW', vitals:{bpSys:'130'}, baseData:current }), staff);
    assert.equal(atomic.status, 200);
    assert.deepEqual(atomic.data.visit.caseHistory, {});
    assert.deepEqual(atomic.data.data.visits[0].caseHistory, {});
  });
  await check('Clinic password cannot be changed using another email', async () => {
    assert.equal((await api('/api/clinics/register', post({ email: owner.email, password: 'new-password', clinicCode: 'PEACE' }), user)).status, 400);
  });
  await check('Master spreadsheet cannot be connected by an external doctor', async () => {
    const { DEFAULT_SPREADSHEET_ID } = await import('../server/googleSheetsService.js');
    const response = await api('/api/sheets/verify', post({ spreadsheetId: DEFAULT_SPREADSHEET_ID, clinicCode: 'REVIEW' }), user);
    assert.equal(response.status, 400);
    assert.equal((await api('/api/sheets/sync-event', post({ spreadsheetId: DEFAULT_SPREADSHEET_ID, eventType: 'patient', payload: {} }), user)).status, 500);
  });
  await check('OTP preview is opt-in and successful verification returns a signed session', async () => {
    process.env.ALLOW_DEV_OTP_PREVIEW = 'true';
    const email = 'otp-synthetic@example.invalid';
    const requested = await requestOtp({ email, purpose: 'login' });
    assert.ok(requested.previewCode);
    const wrongPurpose = await api('/api/auth/verify-otp', post({ email, purpose: 'signup', otp: requested.previewCode }));
    assert.equal(wrongPurpose.status, 400);
    const verified = await api('/api/auth/verify-otp', post({ email, purpose: 'login', otp: requested.previewCode }));
    assert.equal(verified.status, 200);
    assert.equal(verified.data.user.email, email);
    assert.notEqual(verified.data.user.clinicCode, 'PEACE');
    assert.ok(verified.data.token);
    assert.equal((await api('/api/auth/verify-otp', post({ email, purpose: 'login', otp: requested.previewCode }))).status, 400);
    delete process.env.ALLOW_DEV_OTP_PREVIEW;
  });
  await check('WhatsApp case updates use the original save baseline', () => {
    assert.equal(logFollowupToCaseRecord('REVIEW', '0042', 'Synthetic Patient', 'Synthetic update', 'Synthetic modalities', 'Synthetic reply'), true);
    const visit = loadClinicDataSync('REVIEW', user.email, user).visits[0];
    assert.ok(visit.doctorNotes.includes('Synthetic update'));
    assert.equal(visit.caseHistory.chiefComplaints, 'Doctor notes');
  });
  await check('Public rights requests disclose only an opaque receipt and remain clinic-scoped', async () => {
    const submitted = await api('/api/patient-rights', post({ clinicCode: 'REVIEW', contact: 'synthetic@example.invalid', type: 'withdrawal', details: 'Stop optional messaging.' }));
    assert.equal(submitted.status, 200);
    assert.ok(submitted.data.receipt);
    assert.equal(submitted.data.contact, undefined);
    assert.equal((await api('/api/privacy/requests')).status, 401);
    assert.equal((await api('/api/privacy/requests', {}, staff)).status, 403);
    assert.equal((await api('/api/privacy/requests', {}, other)).data.requests.length, 0);
    assert.equal((await api('/api/privacy/requests', {}, user)).data.requests[0].id, submitted.data.receipt);
    const closeBody = { id: submitted.data.receipt, status: 'completed', outcome: 'Synthetic permission updated.' };
    assert.equal((await api('/api/privacy/requests', post(closeBody), user)).status, 400);
    assert.equal((await api('/api/privacy/requests', post({ ...closeBody, identityChecked: true }), other)).status, 400);
    assert.equal((await api('/api/privacy/requests', post({ ...closeBody, identityChecked: true }), user)).status, 200);
    assert.equal((await api('/api/privacy/requests', post({ ...closeBody, identityChecked: true }), user)).status, 400);
  });
  await check('Voice readiness needs no approval flags and remains clinic-scoped and doctor-only', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousVendors = process.env.PRIVACY_APPROVED_VENDORS;
    const patientId = 'synthetic-p1';
    const route = `/api/ai-voice-analyze?patientId=${patientId}`;
    try {
      process.env.GEMINI_API_KEY = 'synthetic-voice-key';
      process.env.PRIVACY_APPROVED_VENDORS = 'google';
      assert.equal((await api(route)).status, 401);
      assert.equal((await api(route, {}, staff)).status, 403);
      assert.equal((await api(route, {}, other)).status, 404);
      assert.equal((await api(route, {}, user)).status, 200);
      assert.equal(loadClinicDataSync('REVIEW').patients.find(p => p.id === patientId).consent.items.ai_transcript_processing, false);
      process.env.PRIVACY_APPROVED_VENDORS = '';
      assert.equal((await api(route, {}, user)).status, 200);
      assert.equal((await api('/api/ai-voice-analyze', post({ patientId, transcript: '' }), user)).status, 422);
      const originalFetch = globalThis.fetch;
      try {
        globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ segments: [
          { speaker: 'A', role: 'Doctor', text: 'Where is the pain?' },
          { speaker: 'B', role: 'Patient', text: 'Headache. No fever.' },
        ] }) }] } }] }));
        const captured = await api('/api/ai-voice-analyze', post({ patientId, audioBase64: Buffer.from('synthetic-audio').toString('base64'), mimeType: 'audio/webm' }), user);
        assert.equal(captured.status, 200);
        assert.match(captured.data.transcript, /Doctor A: Where is the pain\?/);
        assert.match(captured.data.transcript, /Patient B: Headache\. No fever\./);
      } finally { globalThis.fetch = originalFetch; }
      delete process.env.GEMINI_API_KEY;
      assert.equal((await api(route, {}, user)).status, 503);
    } finally {
      if (previousKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = previousKey;
      if (previousVendors === undefined) delete process.env.PRIVACY_APPROVED_VENDORS; else process.env.PRIVACY_APPROVED_VENDORS = previousVendors;
    }
  });
  console.log(`Security and persistence regressions: ${passed} passed.`);
} finally {

}
