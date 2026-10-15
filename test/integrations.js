import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { verifyGoogleIdentity } from '../server/authService.js';
import { fetchClinicDataFromSupabase, saveClinicDataToSupabase } from '../server/supabaseClient.js';
import { sendRegistrationWelcomeTemplate, buildRegistrationWelcome } from '../server/whatsappCloudService.js';

const originalFetch = globalThis.fetch;
let passed = 0;
const check = async (name, test) => { await test(); passed++; console.log(`  PASS: ${name}`); };
const response = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
try {
  await check('Registration greeting uses its own clinic and actual scheduled dates', async () => {
    const result = buildRegistrationWelcome({ patient: { prn: '001' }, visit: { date: '2026-02-16', followUpDate: '2026-03-02' }, clinic: { clinicName: 'Synthetic Clinic', doctorName: 'Dr. Synthetic', website: 'https://example.invalid', phone: '1234567890', email: 'reception@example.invalid' } });
    assert.equal(result.parameters.length, 9);
    assert.match(result.text, /Thank you for contacting Synthetic Clinic/);
    assert.match(result.text, /YOUR REGISTRATION NUMBER: 001/);
    assert.match(result.text, /reception@example.invalid/);
    assert.ok(!result.text.includes('{{'));
    const unset = buildRegistrationWelcome({ patient: { prn: '002' }, clinic: { clinicName: 'Other Clinic' } });
    assert.match(unset.text, /Not scheduled/);
    assert.match(unset.text, /As advised by your doctor/);
    assert.ok(!unset.text.includes('Peace') && !unset.text.includes('Patode'));
  });
  await check('Registration welcomes use a Meta template with clinic details and report rejection', async () => {
    const keys = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_WELCOME_TEMPLATE', 'WHATSAPP_WELCOME_TEMPLATE_LANGUAGE'];
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    try {
      process.env.WHATSAPP_ACCESS_TOKEN = 'synthetic-token';
      delete process.env.WHATSAPP_WELCOME_TEMPLATE;
      globalThis.fetch = async () => { throw new Error('Unconfigured template must not send'); };
      assert.equal((await sendRegistrationWelcomeTemplate('9876543210', [])).success, false);
      process.env.WHATSAPP_WELCOME_TEMPLATE = 'registration_confirmation';
      process.env.WHATSAPP_WELCOME_TEMPLATE_LANGUAGE = 'en';
      globalThis.fetch = async (url, init) => {
        const payload = JSON.parse(init.body);
        assert.equal(payload.type, 'template');
        assert.equal(payload.to, '919876543210');
        assert.equal(payload.template.name, 'registration_confirmation');
        assert.equal(payload.template.language.code, 'en');
        assert.deepEqual(payload.template.components[0].parameters.map(p => p.text), ['Synthetic Clinic', '001', '16 February 2026', '2 March 2026', 'https://example.invalid', '1234567890', 'reception@example.invalid', 'Synthetic Clinic', 'Dr. Synthetic']);
        return response({ messages: [{ id: 'synthetic-meta-id' }] });
      };
      assert.equal((await sendRegistrationWelcomeTemplate('9876543210', ['Synthetic Clinic', '001', '16 February 2026', '2 March 2026', 'https://example.invalid', '1234567890', 'reception@example.invalid', 'Synthetic Clinic', 'Dr. Synthetic'])).success, true);
      globalThis.fetch = async () => response({ error: { message: 'Template is not approved' } }, 400);
      const rejected = await sendRegistrationWelcomeTemplate('9876543210', []);
      assert.equal(rejected.success, false);
      assert.equal(rejected.error, 'Template is not approved');
      globalThis.fetch = async () => { throw new Error('Invalid phone must not send'); };
      assert.equal((await sendRegistrationWelcomeTemplate('123', [])).success, false);
    } finally {
      for (const key of keys) if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });
  await check('Google login validates signature, audience, expiry and verified email', async () => {
    process.env.GOOGLE_CLIENT_ID = 'synthetic-google-client';
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'synthetic-key', alg: 'RS256', use: 'sig' };
    globalThis.fetch = async () => response({ keys: [jwk] });
    const credential = overrides => {
      const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'synthetic-key' })).toString('base64url');
      const body = Buffer.from(JSON.stringify({ sub: 'synthetic-sub', aud: process.env.GOOGLE_CLIENT_ID, iss: 'https://accounts.google.com',
        exp: Math.floor(Date.now() / 1000) + 300, email: 'synthetic@gmail.com', email_verified: true, ...overrides })).toString('base64url');
      return `${head}.${body}.${crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url')}`;
    };
    assert.equal((await verifyGoogleIdentity({ credential: credential({}) })).email, 'synthetic@gmail.com');
    for (const invalid of [{ aud: 'other-app' }, { exp: 1 }, { email_verified: false }, { iss: 'forged' }]) {
      await assert.rejects(verifyGoogleIdentity({ credential: credential(invalid) }));
    }
    await assert.rejects(verifyGoogleIdentity({ credential: credential({}) + 'tampered' }));
  });

  await check('Supabase restores visitNo and persists complete certificates', async () => {
    process.env.SUPABASE_URL = 'https://synthetic.invalid';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-role-key';
    const writes = [];
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url);
      const table = url.pathname.split('/').at(-1);
      const method = init.method || 'GET';
      if (method === 'HEAD') return new Response(null, { status:200, headers: { 'content-range':'0-0/1' } });
      if (method === 'POST') {
        writes.push({ table, body: JSON.parse(init.body) });
        return response(null, 201);
      }
      assert.equal(url.searchParams.get('clinic_code'), 'eq.SYNTHETIC');
      const data = {
        patients: [{ id:'synthetic-p', prn:'0001', clinic_code:'SYNTHETIC', first_name:'Synthetic', surname:'Patient' }],
        visits: [{ id:'synthetic-v', patient_id:'synthetic-p', prn:'0001', clinic_code:'SYNTHETIC', visit_no:3, date:'2026-10-12', prescriptions:[] }],
        certificates: [{ id:'synthetic-c', patient_id:'synthetic-p', prn:'0001', clinic_code:'SYNTHETIC', certificate_type:'Fitness Certificate', issued_date:'2026-10-12', content:'Synthetic certificate', raw_data:{ patientName:'Synthetic Patient', diagnosis:'Synthetic', age:30, gender:'Male' } }]
      };
      return response(data[table]);
    };
    const loaded = await fetchClinicDataFromSupabase('SYNTHETIC');
    assert.equal(loaded.visits[0].visitNo, 3);
    assert.equal(loaded.visits[0].clinicCode, 'SYNTHETIC');
    assert.equal(loaded.certificates[0].patientId, 'synthetic-p');
    assert.equal(loaded.certificates[0].patientName, 'Synthetic Patient');
    const saved = await saveClinicDataToSupabase(loaded, 'SYNTHETIC');
    assert.equal(saved.success, true);
    const certificateWrite = writes.find(w => w.table === 'certificates');
    assert.equal(certificateWrite.body[0].clinic_code, 'SYNTHETIC');
    assert.equal(certificateWrite.body[0].raw_data.patientName, 'Synthetic Patient');
    assert.equal(writes.find(w => w.table === 'visits').body[0].visit_no, 3);
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  await check('Frontend rebasing preserves typing during an in-flight save', async () => {
    let source = readFileSync(new URL('../src/services/clinicDataClient.ts', import.meta.url), 'utf8');
    source = source.replace("import { apiFetch } from './apiClient';", 'const apiFetch = globalThis.fetch;')
      .replace("import { Patient, OpdVisit, CertificateRecord } from '../types';", "import type { Patient, OpdVisit, CertificateRecord } from '../types';");
    const code = stripTypeScriptTypes(source);
    const { rebaseRecords, changedRecords } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    const sent = { patients: [{ id:'p', firstName:'Old', city:'Old city' }], visits:[], certificates:[] };
    const current = { ...sent, patients:[{ ...sent.patients[0], firstName:'Typed while saving' }] };
    const saved = { ...sent, patients:[{ ...sent.patients[0], city:'Updated by another staff member' }] };
    const rebased = rebaseRecords(current, sent, saved);
    assert.equal(rebased.patients[0].firstName, 'Typed while saving');
    assert.equal(rebased.patients[0].city, 'Updated by another staff member');
    assert.equal(changedRecords(rebased, saved).patients.length, 1);
    assert.equal(changedRecords(saved, saved).patients.length, 0);
  });

  await check('Sheets preserves separate patients sharing a phone and aborts on read failures', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength:2048 });
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY = JSON.stringify({ private_key:privateKey.export({ type:'pkcs8', format:'pem' }), client_email:'synthetic@example.invalid' });
    const sheets = await import(`../server/googleSheetsService.js?integration=${Date.now()}`);
    const existing = ['2026-10-12','New Client','0001','First Patient','30','Male','9999999999'];
    existing[13] = '1';
    const writes = [];
    let readFailed = false;
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') return response({ access_token:'synthetic', expires_in:3600 });
      if (url.includes('/values/') && (!init.method || init.method === 'GET')) {
        if (url.includes('!A1:')) return response({ values:[Array(35).fill('Header')] });
        return response(readFailed ? { error:{ message:'Unavailable' } } : { values:[existing] }, readFailed ? 503 : 200);
      }
      if (url.includes('/values/')) { writes.push({ url, init }); return response({ updates:{ updatedRows:1 } }); }
      if (url.includes(':batchUpdate')) { writes.push({ url, init }); return response({ replies:[] }); }
      return response({ sheets:[{ properties:{ title:'Dr_Synthetic_Doctor', sheetId:1 } }, { properties:{ title:'Doctor_Logins', sheetId:2 } }] });
    };
    const result = await sheets.syncClinicEvent('synthetic-sheet', 'patient', {
      doctorName:'Synthetic Doctor', prn:'0002', fullName:'Second Patient', phone:'9999999999', visitNo:1
    }, { async:false });
    assert.ok(writes.some(w => w.url.includes(':append')));
    assert.ok(!writes.some(w => w.init.method === 'PUT' && /!A2:AI2/.test(decodeURIComponent(w.url))));
    writes.length = 0;
    await sheets.syncClinicEvent('synthetic-sheet', 'consultation', {
      doctorName:'Synthetic Doctor', prn:'0001', fullName:'First Patient', phone:'9999999999', visitNo:1, chiefComplaints:'Synthetic notes', afterCaseTaking:'Synthetic review', instructionsToFollow:'Synthetic instructions'
    }, { async:false });
    const update = writes.find(w => w.init.method === 'PUT' && /!A2:AI2/.test(decodeURIComponent(w.url)));
    assert.ok(update);
    const row = JSON.parse(update.init.body).values[0];
    assert.equal(row.length,35);
    assert.equal(row[15],'Synthetic notes');
    assert.equal(row[33],'Synthetic review');
    assert.equal(row[34],'Synthetic instructions');
    assert.ok(!writes.some(w=>w.url.includes(':append')));
    writes.length = 0;
    readFailed = true;
    await assert.rejects(sheets.syncClinicEvent('synthetic-sheet', 'patient', {
      doctorName:'Synthetic Doctor', prn:'0003', fullName:'Third Patient', visitNo:1
    }, { async:false }));
    assert.equal(writes.filter(w => w.url.includes(':append') || /!A[2-9]/.test(decodeURIComponent(w.url))).length, 0);
    delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  });
  await check('Offline voice fallback retains transcript without invented clinical findings', async () => {
    let source = readFileSync(new URL('../src/services/hindiCaseSynthesizer.ts', import.meta.url), 'utf8');
    source = source.replace("import { apiFetch } from './apiClient';", 'const apiFetch = globalThis.fetch;');
    const code = stripTypeScriptTypes(source);
    const { analyzeHindiConsultation } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    const result = analyzeHindiConsultation('Synthetic transcript: headache only.');
    assert.equal(result.rawTranscript, 'Synthetic transcript: headache only.');
    assert.deepEqual(result.topRemedies, []);
    assert.ok(Object.values(result.caseHistory).every(value => value === ''));
    assert.ok(Object.values(result.physicalGenerals).every(value => value === ''));
  });
  await check('Patient photos refuse external trackers and preserve local photo sources', async () => {
    const source = stripTypeScriptTypes(readFileSync(new URL('../src/services/photoStorageService.ts', import.meta.url), 'utf8'));
    const { getPatientPhotoSrc } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    assert.equal(getPatientPhotoSrc('https://images.example.invalid/patient.jpg'), null);
    assert.equal(getPatientPhotoSrc('//images.example.invalid/patient.jpg'), null);
    assert.equal(getPatientPhotoSrc('data:image/svg+xml;base64,PHN2Zz4='), null);
    assert.equal(getPatientPhotoSrc('data:image/jpeg;base64,AAAA'), 'data:image/jpeg;base64,AAAA');
  });
  await check('Clinic dates use India calendar dates rather than UTC dates', async () => {
    const source = stripTypeScriptTypes(readFileSync(new URL('../src/services/clinicDate.ts', import.meta.url), 'utf8'));
    const { clinicDate } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    assert.equal(clinicDate(new Date('2026-10-11T22:15:00Z')), '2026-10-12');
    assert.equal(clinicDate(new Date('2026-10-12T18:29:00Z')), '2026-10-12');
    assert.equal(clinicDate(new Date('2026-10-12T18:30:00Z')), '2026-10-13');
  });
  console.log(`Mocked integrations: ${passed} passed.`);
} finally { globalThis.fetch = originalFetch; }
