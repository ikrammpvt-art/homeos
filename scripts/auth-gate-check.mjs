// Auth gate test: starts the real API handler on a local port and tries to get past it.
// Every check must pass, or exit code is 1.
// Run: set -a; . ./.env; set +a; npx -p node@22 node scripts/auth-gate-check.mjs
// Needs SUPABASE_A_URL, _PUBLISHABLE_KEY, _SECRET_KEY. Creates fake users and clinics
// (emails @auth-gate.invalid) and removes them at the end. Sends no real WhatsApp or Sheets calls.
import http from 'node:http';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { totpCode, totpStep } from './totp.mjs';

const URL_ = process.env.SUPABASE_A_URL;
const PUB = process.env.SUPABASE_A_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_A_SECRET_KEY;
if (!URL_ || !PUB || !SECRET) {
  console.error('Missing SUPABASE_A_URL / SUPABASE_A_PUBLISHABLE_KEY / SUPABASE_A_SECRET_KEY');
  process.exit(1);
}

// Test-only values, set before the server code reads them.
const appSecret = crypto.randomBytes(16).toString('hex');
process.env.WHATSAPP_APP_SECRET = appSecret;
process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = '';

const { handleRepertoryApi } = await import('../server/repertoryApi.js');
const { resetRateLimits: resetLimits } = await import('../server/authGate.js');

const server = http.createServer((req, res) => {
  handleRepertoryApi(req, res, () => { res.statusCode = 404; res.end('not found'); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, path, { token, headers = {}, body, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers: h,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SECRET, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';
const created = { users: [], clinics: [], emails: [] };

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

async function makeUser(label, { activate = true } = {}) {
  const email = `${label}-${tag}@auth-gate.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  created.emails.push(email.toLowerCase());
  // Fake people are let in, like real ones after they enter their PIN (migration 0010).
  if (activate) {
    const { error: eAct } = await admin.from('access_pins').upsert({ email: email.toLowerCase(), activated_user_id: data.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
    if (eAct) throw new Error(`activate ${label}: ${eAct.message}`);
  }
  const client = createClient(URL_, PUB, opts);
  const { data: s, error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  return { id: data.user.id, client, token: s.session.access_token };
}

// Gives a fake admin an authenticator app and confirms the session with a code (aal2), like a real
// admin does in the admin panel. Called again before risky actions, which need a code from the last
// few minutes. Waits for the next 30-second code if this one was just used.
const lastCodeStep = new Map();
async function confirmCode(u) {
  if (!u.factor) {
    const { data, error } = await u.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: `test-${tag}` });
    if (error) throw new Error(`mfa enroll: ${error.message}`);
    u.factor = { id: data.id, secret: data.totp.secret };
  }
  while (lastCodeStep.get(u.id) === totpStep()) await new Promise(r => setTimeout(r, 1000));
  const step = totpStep();
  const { data, error } = await u.client.auth.mfa.challengeAndVerify({ factorId: u.factor.id, code: totpCode(u.factor.secret, step) });
  if (error) throw new Error(`mfa verify: ${error.message}`);
  lastCodeStep.set(u.id, step);
  u.token = data.access_token;
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const cid of created.clinics) {
    for (const t of ['visits', 'certificates', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs', 'sheet_google_starts']) await admin.from(t).delete().eq('clinic_id', cid);
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  for (const uid of created.users) await admin.from('admin_access_log').delete().eq('admin_id', uid);
  for (const uid of created.users) await admin.from('platform_admins').delete().eq('user_id', uid);
  await admin.from('access_pins').delete().like('email', '%@auth-gate.invalid');
  if (created.emails.length) await admin.from('access_pins').delete().in('email', created.emails);
  for (const uid of created.users) await admin.auth.admin.deleteUser(uid);
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).in('id', created.clinics);
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

async function main() {
  console.log('No token, bad token');
  const protectedRoutes = [
    ['GET', '/api/stats'], ['GET', '/api/rubrics?q=fever'], ['GET', '/api/audit-logs'],
    ['POST', '/api/audit-logs'], ['GET', '/api/whatsapp/config'], ['GET', '/api/whatsapp/messages'],
    ['POST', '/api/whatsapp/send'], ['GET', '/api/sheets/status'], ['POST', '/api/sheets/connect'],
    ['POST', '/api/sheets/resync'], ['POST', '/api/sheets/disconnect'],
    ['POST', '/api/sheets/sync-now'], ['POST', '/api/sheets/repair'], ['POST', '/api/sheets/check'],
    ['GET', '/api/sheets/name'], ['POST', '/api/sheets/name'],
    ['POST', '/api/rubrics/add'], ['POST', '/api/ai-voice-analyze'],
    // the old sheet routes are gone
    ['GET', '/api/sheet-config'], ['POST', '/api/sync-to-google-sheet'], ['POST', '/api/sheets/verify'], ['POST', '/api/sheets/sync-event'],
    // routes that used to exist must not answer anything useful
    ['POST', '/api/auth/token'], ['POST', '/api/auth/unified-login'], ['GET', '/api/clinics'],
    ['POST', '/api/clinics/register'], ['GET', '/api/clinic-data'], ['POST', '/api/clinic-data'],
    ['GET', '/api/admin/clinics'], ['GET', '/api/admin/audit'], ['GET', '/api/staff'], ['POST', '/api/staff'],
  ];
  for (const [i, [m, p]] of protectedRoutes.entries()) {
    if (i && i % 20 === 0) resetLimits(); // the no-token budget per address is smaller than this list
    const r = await call(m, p, m === 'POST' ? { body: {} } : {});
    check(`${m} ${p} without token is 401`, r.status === 401, `got ${r.status}`);
  }
  resetLimits(); // the no-token checks above used up this address's bad-token budget
  const bad = await call('GET', '/api/stats', { token: 'not-a-real-token' });
  check('garbage token is 401', bad.status === 401, `got ${bad.status}`);
  const health = await call('GET', '/api/health');
  check('/api/health is public', health.status === 200);

  console.log('\nWhatsApp webhook');
  const w1 = await call('POST', '/api/whatsapp/webhook', { raw: '{"object":"x","entry":[]}', headers: { 'Content-Type': 'application/json' } });
  check('unsigned webhook POST is rejected', w1.status === 403, `got ${w1.status}`);
  const payload = '{"object":"x","entry":[]}';
  const goodSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(payload).digest('hex');
  const w2 = await call('POST', '/api/whatsapp/webhook', { raw: payload, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': goodSig } });
  check('correctly signed webhook POST is accepted', w2.status === 200, `got ${w2.status}`);
  const w3 = await call('POST', '/api/whatsapp/webhook', { raw: payload, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) } });
  check('wrongly signed webhook POST is rejected', w3.status === 403, `got ${w3.status}`);
  const w4 = await call('GET', '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=abc');
  check('webhook GET with empty verify token is rejected', w4.status === 403, `got ${w4.status}`);

  console.log('\nSetting up two fake clinics and a receptionist');
  const docA = await makeUser('docA');
  const docB = await makeUser('docB');
  const recA = await makeUser('recA');
  const noClinic = await makeUser('lonely');
  const { data: clinicA, error: eA } = await docA.client.rpc('create_clinic', { p_code: `GATEA${tag}`.toUpperCase(), p_name: 'Gate Test A' });
  const { data: clinicB, error: eB } = await docB.client.rpc('create_clinic', { p_code: `GATEB${tag}`.toUpperCase(), p_name: 'Gate Test B' });
  if (eA || eB) throw new Error(`create_clinic failed: ${eA?.message || eB?.message}`);
  created.clinics.push(clinicA, clinicB);
  await admin.from('clinic_members').insert([{ clinic_id: clinicA, user_id: recA.id, role: 'receptionist' }]);
  const codeA = `GATEA${tag}`.toUpperCase();

  console.log('\nValid users');
  const s1 = await call('GET', '/api/stats', { token: docA.token });
  check('owner of clinic A passes the gate on a repertory route', s1.status !== 401 && s1.status !== 403, `got ${s1.status}`);
  const s2 = await call('GET', '/api/stats', { token: noClinic.token });
  check('signed-in user with no clinic is 403', s2.status === 403, `got ${s2.status}`);

  console.log('\nRole and clinic cannot be faked');
  const r1 = await call('GET', '/api/rubrics?q=fever', { token: recA.token, headers: { 'X-User-Role': 'doctor', 'X-Clinic-Code': codeA } });
  check('receptionist is 403 on repertory even with X-User-Role: doctor', r1.status === 403, `got ${r1.status}`);
  const r2 = await call('GET', '/api/whatsapp/config', { token: recA.token });
  check('receptionist is 403 on WhatsApp', r2.status === 403, `got ${r2.status}`);
  const r3 = await call('POST', '/api/whatsapp/send', { token: recA.token, body: { toPhone: '9999999999', messageText: 'hi' } });
  check('receptionist cannot send WhatsApp', r3.status === 403, `got ${r3.status}`);
  const a1 = await call('GET', '/api/audit-logs', { token: docA.token, headers: { 'X-Clinic-Code': 'PEACE' } });
  check('X-Clinic-Code: PEACE does not give clinic A doctor PEACE logs',
    a1.status === 403 || (a1.status === 200 && (a1.json.logs || []).every(l => l.clinicCode === codeA)), `status ${a1.status}`);
  const a2 = await call('GET', '/api/audit-logs?clinicCode=PEACE', { token: docB.token });
  check('?clinicCode=PEACE query is ignored', a2.status === 200 && (a2.json.logs || []).every(l => l.clinicCode === `GATEB${tag}`.toUpperCase()), `status ${a2.status}`);

  console.log('\nMaster repertory and master sheet are owner-of-PEACE only');
  for (const [m, p, body] of [
    ['POST', '/api/rubrics/add', { chapter: 'x', rubricName: 'y' }],
    ['POST', '/api/rubrics/bulk-import', { items: [{ chapter: 'x', rubricName: 'y' }] }],
  ]) {
    const r = await call(m, p, { token: docA.token, body });
    check(`clinic A owner: ${m} ${p} is 403`, r.status === 403, `got ${r.status}`);
  }
  console.log('\nGoogle Sheets connection rules');
  const FAKE_MASTER = 'MasterSheetIdForTestsOnly_0123456789abcdef';
  process.env.MASTER_SPREADSHEET_ID = FAKE_MASTER;
  const m1 = await call('POST', '/api/sheets/connect', { token: docA.token, body: { spreadsheetId: FAKE_MASTER } });
  check('clinic owner cannot connect the master sheet', m1.status === 403 && m1.json?.error === 'FORBIDDEN_MASTER_SHEET', `got ${m1.status}`);
  const m2 = await call('POST', '/api/sheets/connect', { token: docA.token, body: { spreadsheetId: 'not a sheet' } });
  check('a bad sheet id is refused (400)', m2.status === 400, `got ${m2.status}`);
  const m3 = await call('POST', '/api/sheets/connect', { token: recA.token, body: { spreadsheetId: FAKE_MASTER } });
  check('front desk cannot connect a sheet', m3.status === 403, `got ${m3.status}`);
  const m4 = await call('GET', '/api/sheets/status', { token: docA.token });
  check('clinic with no sheet reports "not connected" and never the master sheet', m4.status === 200 && m4.json?.connected === false && !('sheetUrl' in m4.json), `status ${m4.status}`);
  const m5 = await call('POST', '/api/sheets/connect', { token: docA.token, body: { spreadsheetId: 'x'.repeat(30), spreadsheetIdOverride: FAKE_MASTER } });
  check('a sheet id that Google cannot open does not get saved', m5.status === 400 || m5.status === 503, `got ${m5.status}`);
  const { data: linked } = await admin.from('clinic_sheets').select('clinic_id').eq('clinic_id', clinicA);
  check('nothing was saved for the failed connects', (linked || []).length === 0);
  const m6 = await call('POST', '/api/sheets/resync', { token: recA.token });
  check('front desk cannot trigger a resync', m6.status === 403, `got ${m6.status}`);
  const sn1 = await call('POST', '/api/sheets/sync-now', { token: recA.token });
  check('front desk may ask for a sheet copy; no sheet is harmless', sn1.status === 200 && sn1.json?.connected === false, `got ${sn1.status}`);
  const rp1 = await call('POST', '/api/sheets/repair', { token: recA.token });
  check('front desk cannot repair a sheet', rp1.status === 403, `got ${rp1.status}`);
  const ck1 = await call('POST', '/api/sheets/check', { token: recA.token });
  check('front desk cannot check a sheet', ck1.status === 403, `got ${ck1.status}`);
  const nm1 = await call('POST', '/api/sheets/name', { token: recA.token, body: { title: 'Hijacked' } });
  const nm1g = await call('GET', '/api/sheets/name', { token: recA.token });
  check('front desk can neither read nor rename the sheet', nm1.status === 403 && nm1g.status === 403, `got ${nm1.status}/${nm1g.status}`);
  const rp2 = await call('POST', '/api/sheets/repair', { token: docA.token });
  check('owner with no sheet gets a clear NO_SHEET', rp2.status === 400 && rp2.json?.error === 'NO_SHEET', `got ${rp2.status}`);
  const ck2 = await call('POST', '/api/sheets/check', { token: docA.token });
  check('owner with no sheet gets a clear NO_SHEET on check', ck2.status === 400 && ck2.json?.error === 'NO_SHEET', `got ${ck2.status}`);
  const nm2 = await call('POST', '/api/sheets/name', { token: docA.token, body: { title: 'New name' } });
  check('owner with no sheet gets a clear NO_SHEET on rename', nm2.status === 400 && nm2.json?.error === 'NO_SHEET', `got ${nm2.status}`);
  const rlsLeak = await docA.client.from('clinic_sheets').select('*');
  check('browsers cannot read the sheet links table', !!rlsLeak.error || (rlsLeak.data || []).length === 0);
  const rlsWrite = await docA.client.from('clinic_sheets').insert({ clinic_id: clinicA, spreadsheet_id: 'y'.repeat(30), tab_name: 'Dr_X' });
  check('a clinic owner cannot write a sheet link straight into the database', !!rlsWrite.error);
  const settingsWrite = await docA.client.from('clinics').update({ settings: { sheet: 'evil' } }).eq('id', clinicA);
  check('a clinic owner can no longer edit clinic settings', !!settingsWrite.error);
  delete process.env.MASTER_SPREADSHEET_ID;

  console.log('\nSheets cron route');
  process.env.CRON_SECRET = 'cron-secret-for-tests-0123456789';
  const c1 = await call('POST', '/api/cron/sheets-sync');
  check('cron without the secret is 401', c1.status === 401);
  const c2 = await call('POST', '/api/cron/sheets-sync', { headers: { 'X-Cron-Secret': 'wrong-secret-wrong-secret-xx' } });
  check('cron with a wrong secret is 401', c2.status === 401);
  const c3 = await call('GET', '/api/cron/sheets-sync', { headers: { 'X-Cron-Secret': process.env.CRON_SECRET } });
  check('cron only accepts POST', c3.status === 401);
  const c4 = await call('POST', '/api/cron/sheets-sync', { token: docA.token });
  check('a signed-in user token does not open the cron route', c4.status === 401);
  delete process.env.CRON_SECRET;
  const c5 = await call('POST', '/api/cron/sheets-sync', { headers: { 'X-Cron-Secret': 'anything-at-all-anything-at-all' } });
  check('with no CRON_SECRET set the cron route refuses everyone', c5.status === 401);

  resetLimits(); // the bad-token checks above used up this address's allowance
  console.log('\nAdmin panel API is for platform admins only');
  const platformAdmin = await makeUser('admin');
  const { error: eAdm } = await admin.from('platform_admins').insert({ user_id: platformAdmin.id, email: `admin-${tag}@auth-gate.invalid` });
  if (eAdm) throw new Error(`insert platform_admins: ${eAdm.message}`);
  // Admin authenticator code (server/adminStepUp.js): a password-only admin session gets nothing but /me.
  const noCode = await call('GET', '/api/admin/clinics', { token: platformAdmin.token });
  check('an admin without an authenticator code is refused (MFA_REQUIRED)', noCode.status === 403 && noCode.json?.error === 'MFA_REQUIRED', `got ${noCode.status} ${noCode.json?.error}`);
  const noCodeMe = await call('GET', '/api/admin/me', { token: platformAdmin.token });
  check('/api/admin/me still answers and says the session needs a code', noCodeMe.status === 200 && noCodeMe.json?.aal === 'aal1', `got ${noCodeMe.status} ${noCodeMe.json?.aal}`);
  const noCodeDir = await call('POST', '/api/admin/patient-doctors', { token: platformAdmin.token, body: { q: '' } });
  check('the patient finder also refuses an admin without a code', noCodeDir.status === 403, `got ${noCodeDir.status}`);
  await confirmCode(platformAdmin);
  const withCodeMe = await call('GET', '/api/admin/me', { token: platformAdmin.token });
  check('after a correct code the session is confirmed (aal2)', withCodeMe.json?.aal === 'aal2', `got ${withCodeMe.json?.aal}`);
  for (const [label, u] of [['clinic owner', docA], ['receptionist', recA], ['user with no clinic', noClinic]]) {
    for (const p of ['/api/admin/clinics', '/api/admin/audit', '/api/admin/sheets', `/api/admin/clinics/${codeA}/members`]) {
      const r = await call('GET', p, { token: u.token });
      check(`${label} gets 403 on GET ${p.replace(codeA, '<code>')}`, r.status === 403, `got ${r.status}`);
    }
  }
  const ad1 = await call('GET', '/api/admin/clinics', { token: platformAdmin.token });
  const rowA = (ad1.json?.clinics || []).find(c => c.code === codeA);
  check('platform admin lists clinics (even with no clinic of their own)', ad1.status === 200 && Boolean(rowA), `status ${ad1.status}`);
  check('clinic list has counts and no patient data', rowA && rowA.members >= 2 && !('patients_data' in rowA) && typeof rowA.patients === 'number');
  const ad2 = await call('GET', `/api/admin/clinics/${codeA}/members`, { token: platformAdmin.token });
  check('platform admin sees a clinic\'s members', ad2.status === 200 && ad2.json.members.length >= 2, `status ${ad2.status}`);
  const ad3 = await call('GET', '/api/admin/audit', { token: platformAdmin.token });
  check('platform admin reads the audit list', ad3.status === 200 && Array.isArray(ad3.json.logs), `status ${ad3.status}`);
  const leakToken = `v1.leak-${tag}.never-shown`;
  const leakSheet = `LeakSheet_${tag}_0123456789abcdef`;
  await admin.from('clinic_sheets').upsert({ clinic_id: clinicA, spreadsheet_id: leakSheet, tab_name: 'Dr_Leak', mode: 'google', google_email: `owner-${tag}@auth-gate.invalid`, refresh_token_enc: leakToken, last_error: 'Quota exceeded' }, { onConflict: 'clinic_id' });
  const shl = await call('GET', '/api/admin/sheets', { token: platformAdmin.token });
  const shA = (shl.json?.sheets || []).find(s => s.code === codeA);
  const shText = JSON.stringify(shl.json || {});
  check('platform admin sees every clinic\'s sheet status, problems first', shl.status === 200 && shA?.state === 'error' && shA.lastError === 'Quota exceeded' && shA.mode === 'google' && shl.json.sheets[0].state !== 'none', `status ${shl.status}`);
  check('the sheet list never shows the token or the sheet address', !shText.includes(leakToken) && !shText.includes(leakSheet) && !/refresh_token|spreadsheet_id|docs\.google/.test(shText));
  await admin.from('clinic_sheets').delete().eq('clinic_id', clinicA);
  const ad4 = await call('POST', '/api/admin/clinics', { token: platformAdmin.token, body: {} });
  check('admin API is read-only (POST is 405)', ad4.status === 405, `got ${ad4.status}`);
  const ad5 = await call('GET', '/api/sheets/status', { token: platformAdmin.token });
  check('platform admin with no clinic cannot use per-clinic sheets', ad5.status === 403, `got ${ad5.status}`);
  const ad6 = await call('GET', '/api/whatsapp/config', { token: platformAdmin.token });
  check('platform admin with no clinic cannot use per-clinic WhatsApp', ad6.status === 403, `got ${ad6.status}`);

  resetLimits();
  console.log('\nAdmin patient finder');
  const { data: pAdm } = await admin.from('patients').insert({ clinic_id: clinicA, prn: '0042', data: { firstName: 'Zubin', surname: 'Findtest', phone: '9123456780' } }).select('prn').single();
  const f = async (q, extra = '') => call('GET', `/api/admin/patients?q=${encodeURIComponent(q)}${extra}`, { token: platformAdmin.token });
  const fx1 = await f(`${codeA}-0042`);
  check('finds a patient by CLINIC-PRN', fx1.status === 200 && fx1.json.patients.length === 1 && fx1.json.patients[0].fullName === 'Zubin Findtest', `status ${fx1.status}`);
  const fx2 = await f(`${codeA}-42`);
  check('CLINIC-42 finds the same patient (leading zeros do not matter)', fx2.json?.patients?.length === 1);
  const fx3 = await f('Findtest');
  check('finds a patient by part of the name', fx3.json?.patients?.some(p => p.prn === '0042' && p.clinicCode === codeA));
  const fx4 = await f('9123456780');
  check('finds a patient by phone number', fx4.json?.patients?.some(p => p.phone === '9123456780'));
  const fx5 = await f('Findtest', `&clinic=${('GATEB' + tag).toUpperCase()}`);
  check('clinic filter hides patients of other clinics', fx5.status === 200 && fx5.json.patients.length === 0);
  const fx6 = await f('Findtest');
  const first = fx6.json?.patients?.[0] || {};
  check('result has only name, PRN, phone, clinic and doctors', Object.keys(first).sort().join(',') === 'clinicCode,clinicName,doctors,fullName,phone,prn,registeredAt');
  const fx7 = await f('a');
  check('one-letter search is refused (400)', fx7.status === 400);
  const fx8 = await f("x*,or=(id.neq.0)");
  check('filter characters in the search text do not break out', fx8.status === 200 && fx8.json.patients.length === 0, `status ${fx8.status}`);
  for (const [label, u] of [['clinic owner', docA], ['receptionist', recA]]) {
    const r = await call('GET', `/api/admin/patients?q=Findtest`, { token: u.token });
    check(`${label} gets 403 on the patient finder`, r.status === 403, `got ${r.status}`);
  }
  const fx9 = await call('GET', '/api/admin/patients?q=Findtest');
  check('patient finder without a token is 401', fx9.status === 401);
  const { data: logRows } = await admin.from('admin_access_log').select('action, detail').eq('admin_id', platformAdmin.id);
  check('every admin patient search was recorded', (logRows || []).length >= 6 && logRows.every(r => r.action === 'patient_search'), `rows ${(logRows || []).length}`);
  check('the record keeps the kind of search, not the text typed', JSON.stringify(logRows || []).indexOf('Findtest') === -1 && JSON.stringify(logRows || []).indexOf('9123456780') === -1);
  void pAdm;

  console.log('\nRate limits and security headers');
  const { rateLimit, limitFor, resetRateLimits } = await import('../server/authGate.js');
  resetRateLimits(); // earlier checks already used up this address's bad-token budget
  const burst = Array.from({ length: 25 }, () => rateLimit(`test:${tag}`, 20));
  check('rate limiter lets 20 through and blocks the 21st', burst.slice(0, 20).every(r => r.ok) && !burst[20].ok && burst[20].retryAfter >= 1);
  check('AI route has a lower limit than normal routes', limitFor('/api/ai-voice-analyze', 'POST').limit < limitFor('/api/stats', 'GET').limit);
  check('sheet nudge has a lower limit than normal routes', limitFor('/api/sheets/sync-now', 'POST').limit < limitFor('/api/stats', 'GET').limit);
  check('sheet repair is stricter than sheet check', limitFor('/api/sheets/repair', 'POST').limit < limitFor('/api/sheets/check', 'POST').limit);
  // A made-up address (only honoured when TRUST_PROXY=1) so earlier bad-token checks do not count.
  process.env.TRUST_PROXY = '1';
  const flood = [];
  for (let i = 0; i < 35; i++) flood.push(await call('GET', '/api/stats', { token: 'garbage-' + i, headers: { 'X-Forwarded-For': `203.0.113.${tag.length}` } }));
  delete process.env.TRUST_PROXY;
  const { clientIp } = await import('../server/authGate.js');
  const fakeReq = { headers: { 'x-forwarded-for': '9.9.9.9, 198.51.100.7', 'cf-connecting-ip': '198.51.100.8' }, socket: { remoteAddress: '10.0.0.1' } };
  check('forged forwarding headers are ignored unless TRUST_PROXY=1', clientIp(fakeReq) === '10.0.0.1');
  process.env.TRUST_PROXY = '1';
  check('with TRUST_PROXY=1 the last (proxy-added) address is used, not a made-up first one', clientIp(fakeReq) === '198.51.100.7');
  check('a forged CF-Connecting-IP header is never used', clientIp({ headers: { 'cf-connecting-ip': '1.2.3.4' }, socket: { remoteAddress: '10.0.0.1' } }) === '10.0.0.1');
  delete process.env.TRUST_PROXY;
  check('many bad tokens from one address end in 429', flood.slice(0, 30).every(r => r.status === 401) && flood.slice(30).every(r => r.status === 429), flood.map(r => r.status).join(','));
  const { CSP, securityHeaders } = await import('../server/securityHeaders.js');
  const fs = await import('node:fs');
  const hf = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const sameAsServer = Object.entries(securityHeaders()).every(([k, v]) => hf.includes(`  ${k}: ${v}\n`));
  check('public/_headers matches the server security headers', sameAsServer);
  check('CSP forbids inline scripts, framing and plugins', /script-src 'self'(;|$)/.test(CSP) && CSP.includes("frame-ancestors 'none'") && CSP.includes("object-src 'none'") && !/script-src[^;]*unsafe/.test(CSP));
  check('CSP names only our own Supabase project, never every Supabase project', CSP.includes('https://unnoncqkjzyzkfvrwlfs.supabase.co') && !CSP.includes('*.supabase.co'));
  check('CSP allows the Google account profile photo host', CSP.includes('https://lh3.googleusercontent.com'));

  console.log('\nStaff accounts');
  const staffEmail = `staff-${tag}@auth-gate.invalid`;
  const st1 = await call('POST', '/api/staff', { token: docA.token, body: { email: staffEmail, password: password, name: 'Front Desk', role: 'receptionist', clinicId: clinicB } });
  if (st1.json?.staff?.userId) created.users.push(st1.json.staff.userId);
  check('owner A creates a receptionist', st1.status === 200, `got ${st1.status} ${JSON.stringify(st1.json)}`);
  const { data: mem } = await admin.from('clinic_members').select('clinic_id, role').eq('user_id', st1.json?.staff?.userId || '00000000-0000-0000-0000-000000000000');
  check('new staff landed in clinic A even though the body named clinic B',
    mem?.length === 1 && mem[0].clinic_id === clinicA && mem[0].role === 'receptionist');
  const stClient = createClient(URL_, PUB, opts);
  const { data: stSess, error: stErr } = await stClient.auth.signInWithPassword({ email: staffEmail, password });
  check('new receptionist can sign in', !stErr && Boolean(stSess?.session));
  const st2 = await call('GET', '/api/rubrics?q=fever', { token: stSess?.session?.access_token });
  check('new receptionist is 403 on repertory', st2.status === 403, `got ${st2.status}`);
  const st3 = await call('POST', '/api/staff', { token: stSess?.session?.access_token, body: { email: `x-${tag}@auth-gate.invalid`, password, role: 'doctor' } });
  check('receptionist cannot create staff', st3.status === 403, `got ${st3.status}`);
  const st4 = await call('POST', '/api/staff', { token: docA.token, body: { email: `y-${tag}@auth-gate.invalid`, password, role: 'owner' } });
  check('cannot create a second owner through the staff route', st4.status === 400, `got ${st4.status}`);
  const st5 = await call('POST', '/api/staff', { token: docA.token, body: { email: `z-${tag}@auth-gate.invalid`, password: 'short', role: 'doctor' } });
  check('short password is rejected', st5.status === 400, `got ${st5.status}`);
  const st6 = await call('POST', '/api/staff', { token: docA.token, body: { email: staffEmail, password, role: 'doctor' } });
  check('duplicate email is rejected', st6.status === 409, `got ${st6.status}`);
  const st7 = await call('GET', '/api/staff', { token: docA.token });
  check('owner A lists only clinic A staff (owner, receptionist, new staff)', st7.status === 200 && st7.json.staff.length === 3 && st7.json.staff.some(x => x.email === staffEmail), `status ${st7.status}`);
  const st8 = await call('POST', '/api/staff/remove', { token: docB.token, body: { userId: st1.json?.staff?.userId } });
  check('owner B cannot remove clinic A staff', st8.status === 404, `got ${st8.status}`);
  const st9 = await call('POST', '/api/staff/remove', { token: docA.token, body: { userId: docA.id } });
  check('owner cannot be removed', st9.status === 403, `got ${st9.status}`);
  const st10 = await call('POST', '/api/staff/remove', { token: docA.token, body: { userId: st1.json?.staff?.userId } });
  check('owner A removes their receptionist', st10.status === 200, `got ${st10.status}`);

  // ---------- activation PINs (migration 0010) ----------
  resetLimits();
  console.log('\nActivation PIN');
  const signIn = async email => {
    const c = createClient(URL_, PUB, opts);
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    return error ? null : data.session.access_token;
  };
  const sixDigits = v => typeof v === 'string' && /^\d{6}$/.test(v);
  const wrongOf = pin => (pin === '000000' ? '111111' : '000000');

  // Staff made by an owner cannot use anything until they enter the PIN.
  const pEmail = `pin-${tag}@auth-gate.invalid`;
  const stp = await call('POST', '/api/staff', { token: docA.token, body: { email: pEmail, password, name: 'Pin Person', role: 'doctor' } });
  if (stp.json?.staff?.userId) created.users.push(stp.json.staff.userId);
  created.emails.push(pEmail);
  check('owner creates staff and gets a 6-digit PIN back once', stp.status === 200 && sixDigits(stp.json?.pin), `status ${stp.status}`);
  const pTok = await signIn(pEmail);
  const act0 = await call('GET', '/api/stats', { token: pTok });
  check('staff without activation is refused (403 ACTIVATION_REQUIRED)', act0.status === 403 && act0.json?.error === 'ACTIVATION_REQUIRED', `got ${act0.status} ${act0.json?.error}`);
  const act1 = await call('POST', '/api/access/activate', { body: { pin: '123456' } });
  check('activation without a sign-in is 401', act1.status === 401);
  const act2 = await call('GET', '/api/access/activate', { token: pTok });
  check('activation only accepts POST', act2.status === 405, `got ${act2.status}`);
  const act3 = await call('POST', '/api/access/activate', { token: pTok, body: { pin: '12ab' } });
  check('a PIN that is not 6 digits is 400', act3.status === 400, `got ${act3.status}`);

  // An expired PIN is refused before the hash is compared, even if the digits are right.
  const expiredUser = await makeUser('expired', { activate: false });
  const expiredEmail = `expired-${tag}@auth-gate.invalid`;
  await admin.from('access_pins').upsert({
    email: expiredEmail, pin_hash: 'deadbeef', salt: '00', failed_attempts: 0, locked_at: null,
    activated_user_id: null, expires_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  }, { onConflict: 'email' });
  const expiredTry = await call('POST', '/api/access/activate', { token: expiredUser.token, body: { pin: '123456' } });
  check('an expired PIN is refused with 410 PIN_EXPIRED', expiredTry.status === 410 && expiredTry.json?.error === 'PIN_EXPIRED', `got ${expiredTry.status} ${expiredTry.json?.error}`);
  const { data: expiredRow } = await admin.from('access_pins').select('activated_user_id').eq('email', expiredEmail).single();
  check('the expired PIN did not activate anyone', expiredRow?.activated_user_id === null);

  const wrong = wrongOf(stp.json?.pin);
  const tries = [];
  for (let i = 0; i < 6; i++) tries.push(await call('POST', '/api/access/activate', { token: pTok, body: { pin: wrong } }));
  check('five wrong PINs are 401 with the tries left', tries.slice(0, 5).every((r, i) => r.status === 401 && r.json?.attemptsLeft === 4 - i), tries.map(r => `${r.status}/${r.json?.attemptsLeft}`).join(' '));
  check('the sixth try is locked (423)', tries[5].status === 423 && tries[5].json?.error === 'LOCKED', `got ${tries[5].status}`);
  const lockedOk = await call('POST', '/api/access/activate', { token: pTok, body: { pin: stp.json?.pin } });
  check('even the right PIN is refused while locked', lockedOk.status === 423, `got ${lockedOk.status}`);
  const { data: pinRow } = await admin.from('access_pins').select('*').eq('email', pEmail).single();
  check('the PIN is stored only as a hash and the row is locked',
    Boolean(pinRow?.pin_hash) && pinRow.pin_hash !== stp.json?.pin && !JSON.stringify(pinRow).includes(stp.json?.pin) && Boolean(pinRow.locked_at) && !pinRow.activated_user_id);

  // Who may issue a new PIN for staff
  resetLimits();
  const pr1 = await call('POST', '/api/staff/pin', { token: recA.token, body: { userId: stp.json?.staff?.userId } });
  check('a receptionist cannot reset PINs', pr1.status === 403, `got ${pr1.status}`);
  const pr2 = await call('POST', '/api/staff/pin', { token: docB.token, body: { userId: stp.json?.staff?.userId } });
  check('owner of another clinic cannot reset this staff PIN (404)', pr2.status === 404, `got ${pr2.status}`);
  const pr3 = await call('POST', '/api/staff/pin', { token: docA.token, body: { userId: docA.id } });
  check('an owner cannot be reset through the staff route', pr3.status === 403, `got ${pr3.status}`);
  const pr4 = await call('POST', '/api/staff/pin', { token: docA.token, body: { userId: stp.json?.staff?.userId, pin: '12' } });
  check('owner reset with a bad PIN is 400', pr4.status === 400, `got ${pr4.status}`);
  const pr5 = await call('POST', '/api/staff/pin', { token: docA.token, body: { userId: stp.json?.staff?.userId } });
  check('owner A resets the PIN of their own staff (unlocks it)', pr5.status === 200 && sixDigits(pr5.json?.pin), `got ${pr5.status}`);
  const okAct = await call('POST', '/api/access/activate', { token: pTok, body: { pin: pr5.json?.pin } });
  check('the new PIN activates the staff member', okAct.status === 200 && okAct.json?.success === true, `got ${okAct.status}`);
  const afterAct = await call('GET', '/api/stats', { token: pTok });
  check('after activation the staff member passes the gate at once', afterAct.status !== 403 && afterAct.status !== 401, `got ${afterAct.status}`);
  const { data: used } = await admin.from('access_pins').select('pin_hash, salt, activated_user_id').eq('email', pEmail).single();
  check('a used PIN is deleted (one-time)', used && used.pin_hash === null && used.salt === null && Boolean(used.activated_user_id));

  // Admin issues PINs for new owners
  resetLimits();
  const newEmail = `newowner-${tag}@auth-gate.invalid`;
  const ap0 = await call('POST', '/api/admin/pins', { token: docA.token, body: { email: newEmail } });
  const ap0b = await call('POST', '/api/admin/pins', { token: recA.token, body: { email: newEmail } });
  check('clinic owners and receptionists cannot issue admin PINs', ap0.status === 403 && ap0b.status === 403, `got ${ap0.status}/${ap0b.status}`);
  const ap1 = await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: 'not-an-email' } });
  const ap2 = await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: newEmail, pin: '12ab' } });
  check('admin PIN with a bad email or a bad PIN is 400', ap1.status === 400 && ap2.status === 400, `got ${ap1.status}/${ap2.status}`);
  const ap3 = await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: newEmail } });
  check('admin issues a PIN and gets a generated 6-digit PIN back once', ap3.status === 200 && sixDigits(ap3.json?.pin), `got ${ap3.status}`);
  created.emails.push(newEmail);
  const ap4 = await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: `typed-${tag}@auth-gate.invalid`, pin: '246810' } });
  created.emails.push(`typed-${tag}@auth-gate.invalid`);
  check('a PIN the admin typed is not echoed back', ap4.status === 200 && ap4.json?.pin === undefined);
  const ap5 = await call('GET', '/api/admin/pins', { token: platformAdmin.token });
  const listed = (ap5.json?.pins || []).find(x => x.email === newEmail);
  check('admin list shows the PIN as pending', ap5.status === 200 && listed?.status === 'pending', `got ${ap5.status}`);
  check('admin list never contains a hash, salt or PIN', !/pin_hash|salt|246810/.test(JSON.stringify(ap5.json)) && !JSON.stringify(ap5.json).includes(ap3.json?.pin));
  const ap6 = await call('GET', '/api/admin/pins', { token: docA.token });
  check('only admins can list PINs', ap6.status === 403, `got ${ap6.status}`);
  const { data: alog } = await admin.from('admin_access_log').select('action, detail').eq('admin_id', platformAdmin.id).eq('action', 'pin_set');
  check('PIN changes are logged without the PIN', (alog || []).length >= 2 && !JSON.stringify(alog).includes(ap3.json?.pin) && !JSON.stringify(alog).includes('246810'), `rows ${(alog || []).length}`);

  // A new person with no clinic: same answers whether or not a PIN exists, then in through the admin's PIN
  resetLimits();
  const fresh = await makeUser('fresh', { activate: false });
  const f0 = await call('GET', '/api/stats', { token: fresh.token });
  check('a new sign-in without a PIN is refused (403 ACTIVATION_REQUIRED)', f0.status === 403 && f0.json?.error === 'ACTIVATION_REQUIRED', `got ${f0.status}`);
  const noRow = [];
  for (let i = 0; i < 6; i++) noRow.push(await call('POST', '/api/access/activate', { token: fresh.token, body: { pin: '000000' } }));
  check('an email with no PIN gets the same answers and the same lock as a wrong PIN',
    noRow.slice(0, 5).every((r, i) => r.status === 401 && r.json?.attemptsLeft === 4 - i) && noRow[5].status === 423, noRow.map(r => `${r.status}/${r.json?.attemptsLeft}`).join(' '));
  const freshEmail = `fresh-${tag}@auth-gate.invalid`;
  resetLimits();
  const f1 = await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: freshEmail, pin: '135790' } });
  check('admin sets a PIN for that person', f1.status === 200);
  const f2 = await call('POST', '/api/access/activate', { token: fresh.token, body: { pin: '135790' } });
  check('the PIN lets them in', f2.status === 200, `got ${f2.status}`);
  const f3 = await call('GET', '/api/stats', { token: fresh.token });
  check('signed in and activated but with no clinic: NO_CLINIC_MEMBERSHIP', f3.status === 403 && f3.json?.error === 'NO_CLINIC_MEMBERSHIP', `got ${f3.status} ${f3.json?.error}`);
  const fc = await fresh.client.rpc('create_clinic', { p_code: `GATEF${tag}`.toUpperCase(), p_name: 'Fresh Clinic' });
  if (fc.data) created.clinics.push(fc.data);
  check('after activation the person can create a clinic', !fc.error && Boolean(fc.data), fc.error?.message);

  // Many guesses at once cannot beat the limit
  resetLimits();
  const brute = await makeUser('brute', { activate: false });
  await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: `brute-${tag}@auth-gate.invalid`, pin: '864209' } });
  const pinBurst = await Promise.all(Array.from({ length: 20 }, () => call('POST', '/api/access/activate', { token: brute.token, body: { pin: '000001' } })));
  const n401 = pinBurst.filter(r => r.status === 401).length;
  const nSuccess = pinBurst.filter(r => r.status === 200).length;
  check('20 guesses at once: at most 5 are counted as tries and none succeeds', n401 <= 5 && nSuccess === 0, `401:${n401} 200:${nSuccess}`);
  resetLimits();
  const bruteRight = await call('POST', '/api/access/activate', { token: brute.token, body: { pin: '864209' } });
  check('after the burst the account is locked, even for the right PIN', bruteRight.status === 423, `got ${bruteRight.status}`);

  // Admins never need a PIN
  resetLimits();
  const admin2 = await makeUser('admin2', { activate: false });
  await admin.from('platform_admins').insert({ user_id: admin2.id, email: `admin2-${tag}@auth-gate.invalid` });
  const adm2 = await call('GET', '/api/admin/me', { token: admin2.token });
  check('a platform admin passes without a PIN', adm2.status === 200, `got ${adm2.status}`);
  const adm3 = await admin2.client.rpc('is_activated');
  check('the database also treats an admin as let in', adm3.data === true, JSON.stringify(adm3.error || adm3.data));

  // ---- Admin management, PIN check / revoke, suspend ----
  {
  await confirmCode(platformAdmin); // risky actions below need a recent code
  console.log('\nAdmin management, PIN check and revoke, suspend');
  const adminEmail = `admin-${tag}@auth-gate.invalid`;
  resetLimits();
  const probes = [['GET', '/api/admin/admins'], ['POST', '/api/admin/admins'], ['POST', '/api/admin/admins/remove'], ['POST', '/api/admin/pins/check'], ['POST', '/api/admin/pins/revoke'], ['POST', '/api/admin/people/suspend']];
  const denied = [];
  for (const u of [docA, recA]) for (const [m, path] of probes) denied.push((await call(m, path, m === 'POST' ? { token: u.token, body: { email: 'x@y.invalid', pin: '123456' } } : { token: u.token })).status);
  check('clinic owners and front desk cannot use any admin-management route', denied.every(c => c === 403), denied.join(','));
  const noTok = await call('POST', '/api/admin/admins', { body: { email: 'x@y.invalid' } });
  check('admin-management routes need a login', noTok.status === 401, `got ${noTok.status}`);

  const newAdm = await makeUser('newadm', { activate: false });
  const newAdmEmail = `newadm-${tag}@auth-gate.invalid`;
  const unconf = await admin.auth.admin.createUser({ email: `unconf-${tag}@auth-gate.invalid`, password, email_confirm: false });
  if (unconf.data?.user) { created.users.push(unconf.data.user.id); created.emails.push(`unconf-${tag}@auth-gate.invalid`); }

  const ad0 = await call('POST', '/api/admin/admins', { token: platformAdmin.token, body: { email: 'not-an-email' } });
  const ad1b = await call('POST', '/api/admin/admins', { token: platformAdmin.token, body: { email: `nobody-${tag}@auth-gate.invalid` } });
  check('adding an admin: bad email is 400, an email with no account is 404', ad0.status === 400 && ad1b.status === 404 && ad1b.json?.error === 'NO_ACCOUNT', `got ${ad0.status}/${ad1b.status}`);
  const ad2b = await call('POST', '/api/admin/admins', { token: platformAdmin.token, body: { email: `unconf-${tag}@auth-gate.invalid` } });
  check('an account whose email is not confirmed cannot be made an admin', ad2b.status === 400 && ad2b.json?.error === 'EMAIL_NOT_CONFIRMED', `got ${ad2b.status}`);
  const before = await call('GET', '/api/admin/me', { token: newAdm.token });
  check('the person is not an admin before being added', before.status === 403, `got ${before.status}`);
  const ad3b = await call('POST', '/api/admin/admins', { token: platformAdmin.token, body: { email: newAdmEmail.toUpperCase() } });
  check('an admin adds another admin (email matched in lowercase)', ad3b.status === 200, `got ${ad3b.status} ${JSON.stringify(ad3b.json)}`);
  const after = await call('GET', '/api/admin/me', { token: newAdm.token });
  check('the new admin works at once', after.status === 200, `got ${after.status}`);
  resetLimits();
  const list1 = await call('GET', '/api/admin/admins', { token: platformAdmin.token });
  const rowNew = list1.json?.admins?.find(a => a.email === newAdmEmail);
  const rowMe = list1.json?.admins?.find(a => a.email === adminEmail);
  check('the admin list shows who added them and marks you', list1.status === 200 && rowNew?.addedBy === adminEmail && rowMe?.isYou === true && rowNew?.isYou === false, JSON.stringify(rowNew));
  const selfRm = await call('POST', '/api/admin/admins/remove', { token: platformAdmin.token, body: { email: adminEmail } });
  check('an admin cannot remove themselves', selfRm.status === 400 && selfRm.json?.error === 'CANNOT_REMOVE_SELF', `got ${selfRm.status}`);
  const notAdm = await call('POST', '/api/admin/admins/remove', { token: platformAdmin.token, body: { email: `unconf-${tag}@auth-gate.invalid` } });
  check('removing someone who is not an admin is 404', notAdm.status === 404, `got ${notAdm.status}`);
  const rm = await call('POST', '/api/admin/admins/remove', { token: platformAdmin.token, body: { email: newAdmEmail } });
  check('an admin removes another admin', rm.status === 200, `got ${rm.status}`);
  const gone = await call('GET', '/api/admin/me', { token: newAdm.token });
  check('the removed admin loses admin access at once', gone.status === 403, `got ${gone.status}`);
  const { data: admLog } = await admin.from('admin_access_log').select('action, detail').eq('admin_id', platformAdmin.id).in('action', ['admin_add', 'admin_remove']);
  check('adding and removing an admin were both logged', (admLog || []).filter(l => l.action === 'admin_add').length >= 1 && (admLog || []).filter(l => l.action === 'admin_remove').length >= 1, JSON.stringify(admLog));

  // PIN check and revoke
  resetLimits();
  const chkEmail = `chk-${tag}@auth-gate.invalid`;
  await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: chkEmail, pin: '580214' } });
  const c1 = await call('POST', '/api/admin/pins/check', { token: platformAdmin.token, body: { email: chkEmail, pin: '580214' } });
  const c2 = await call('POST', '/api/admin/pins/check', { token: platformAdmin.token, body: { email: chkEmail, pin: '000000' } });
  check('PIN check says match for the right PIN and no match for a wrong one', c1.json?.match === true && c2.json?.match === false, `${JSON.stringify(c1.json)} ${JSON.stringify(c2.json)}`);
  check('PIN check answers reveal no hash, salt or PIN', !/pin_hash|salt|112233/.test(JSON.stringify([c1.json, c2.json])));
  const { data: chkRow } = await admin.from('access_pins').select('failed_attempts, locked_at').eq('email', chkEmail).single();
  check('checking a PIN does not count as a try or lock it', chkRow?.failed_attempts === 0 && chkRow?.locked_at === null, JSON.stringify(chkRow));
  const c3 = await call('POST', '/api/admin/pins/check', { token: platformAdmin.token, body: { email: `no-row-${tag}@auth-gate.invalid`, pin: '580214' } });
  const c4 = await call('POST', '/api/admin/pins/check', { token: platformAdmin.token, body: { email: chkEmail, pin: '12' } });
  check('PIN check with no PIN on file is no match; a short PIN is 400', c3.json?.match === false && c3.json?.status === 'none' && c4.status === 400, `${c3.status}/${c4.status}`);
  const rv1 = await call('POST', '/api/admin/pins/revoke', { token: platformAdmin.token, body: { email: chkEmail } });
  const rv2 = await call('POST', '/api/admin/pins/revoke', { token: platformAdmin.token, body: { email: chkEmail } });
  check('an unused PIN can be revoked once; revoking again is 404', rv1.status === 200 && rv2.status === 404, `${rv1.status}/${rv2.status}`);
  const rv3 = await call('POST', '/api/admin/pins/revoke', { token: platformAdmin.token, body: { email: `doca-${tag}@auth-gate.invalid` } });
  const { data: stillThere } = await admin.from('access_pins').select('email').eq('email', `doca-${tag}@auth-gate.invalid`);
  check('a PIN that was already used cannot be revoked', rv3.status === 404 && (stillThere || []).length === 1, `got ${rv3.status}, rows ${(stillThere || []).length}`);

  // Suspend
  resetLimits();
  const susp = await makeUser('susp');
  const suspEmail = `susp-${tag}@auth-gate.invalid`;
  const okBefore = await susp.client.rpc('is_activated');
  const sSelf = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: adminEmail } });
  const sAdm = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: `admin2-${tag}@auth-gate.invalid` } });
  check('you cannot suspend yourself or another admin', sSelf.status === 400 && sAdm.status === 400 && sAdm.json?.error === 'IS_ADMIN', `${sSelf.status}/${sAdm.status}`);
  const s1 = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: suspEmail, suspend: true } });
  check('an admin suspends a person', okBefore.data === true && s1.status === 200 && s1.json?.suspended === true, `${okBefore.data} ${s1.status}`);
  const okAfter = await susp.client.rpc('is_activated');
  check('the database stops treating them as activated right away', okAfter.data === false, JSON.stringify(okAfter.data));
  const sCall = await call('GET', '/api/stats', { token: susp.token });
  check('their existing login no longer reaches the server', sCall.status === 403 || sCall.status === 401, `got ${sCall.status}`);
  const relog = await createClient(URL_, PUB, opts).auth.signInWithPassword({ email: suspEmail, password });
  check('a suspended person cannot sign in again', Boolean(relog.error) && !relog.data?.session, JSON.stringify(relog.error?.message));
  const s2 = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: suspEmail, suspend: false } });
  const relog2 = await createClient(URL_, PUB, opts).auth.signInWithPassword({ email: suspEmail, password });
  check('unsuspending lets them sign in again', s2.status === 200 && !relog2.error && Boolean(relog2.data?.session), `${s2.status} ${relog2.error?.message}`);
  const { data: sLog } = await admin.from('admin_access_log').select('action').eq('admin_id', platformAdmin.id).in('action', ['person_suspend', 'person_unsuspend']);
  check('suspending and unsuspending were logged', (sLog || []).length >= 2, JSON.stringify(sLog));
  const pl = await call('GET', '/api/admin/people', { token: platformAdmin.token });
  check('the people list flags suspended people and never offers admins as suspendable', pl.status === 200 && Array.isArray(pl.json?.people) && pl.json.people.every(x => typeof x.suspended === 'boolean' && typeof x.isAdmin === 'boolean'), `got ${pl.status}`);
  // Someone with an account but no clinic can be suspended by email too
  resetLimits();
  const loner = await makeUser('loner');
  const lonerEmail = `loner-${tag}@auth-gate.invalid`;
  const ls1 = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: lonerEmail, suspend: true } });
  const lre = await createClient(URL_, PUB, opts).auth.signInWithPassword({ email: lonerEmail, password });
  check('a person with no clinic can be suspended by email and cannot sign in', ls1.status === 200 && Boolean(lre.error) && /banned|suspend/i.test(lre.error.message), `${ls1.status} ${lre.error?.message}`);
  const ls2 = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: `nobody-${tag}@auth-gate.invalid` } });
  check('suspending an email with no account is 404', ls2.status === 404, `got ${ls2.status}`);

  // One-person lookup (the Person tab)
  resetLimits();
  const pnDoc = await call('GET', `/api/admin/person?q=${encodeURIComponent(lonerEmail)}`, { token: docA.token });
  const pnNone = await call('GET', `/api/admin/person?q=${encodeURIComponent(lonerEmail)}`, {});
  check('the person lookup refuses clinic users and anonymous callers', pnDoc.status === 403 && pnNone.status === 401, `${pnDoc.status}/${pnNone.status}`);
  const pnMail = await call('GET', `/api/admin/person?q=${encodeURIComponent(lonerEmail.toUpperCase())}`, { token: platformAdmin.token });
  const pnId = await call('GET', `/api/admin/person?q=${encodeURIComponent(loner.id)}`, { token: platformAdmin.token });
  check('a person is found by email (any letter case) or by account id, with the same answer', pnMail.status === 200 && pnId.status === 200 && pnMail.json?.person?.userId === loner.id && pnId.json?.person?.email === lonerEmail && pnMail.json.person.hasAccount === true && pnMail.json.person.suspended === true && pnMail.json.person.isAdmin === false && Array.isArray(pnMail.json.person.clinics) && pnMail.json.person.clinics.length === 0, `${pnMail.status} ${pnId.status} ${JSON.stringify(pnMail.json?.person)}`);
  const pnSelf = await call('GET', `/api/admin/person?q=${encodeURIComponent(adminEmail)}`, { token: platformAdmin.token });
  check('looking yourself up says so, and shows you as an admin', pnSelf.status === 200 && pnSelf.json?.person?.isYou === true && pnSelf.json.person.isAdmin === true, `${pnSelf.status} ${JSON.stringify(pnSelf.json?.person)}`);
  const pnOwner = await call('GET', `/api/admin/person?q=${encodeURIComponent(docA.id)}`, { token: platformAdmin.token });
  check('a clinic member comes back with the clinic and role, and no medical data', pnOwner.status === 200 && pnOwner.json.person.clinics.length >= 1 && Object.keys(pnOwner.json.person).every(k => ['userId', 'email', 'name', 'hasAccount', 'emailConfirmed', 'createdAt', 'lastSignInAt', 'suspended', 'isAdmin', 'isYou', 'pin', 'clinics'].includes(k)), `${pnOwner.status} ${JSON.stringify(pnOwner.json?.person)}`);
  const pnBad = await call('GET', '/api/admin/person?q=not-an-email', { token: platformAdmin.token });
  const pnMissing = await call('GET', `/api/admin/person?q=${encodeURIComponent(`ghost-${tag}@auth-gate.invalid`)}`, { token: platformAdmin.token });
  const pnMissingId = await call('GET', '/api/admin/person?q=00000000-0000-4000-8000-000000000000', { token: platformAdmin.token });
  check('a bad query is 400 and an unknown email or id is 404', pnBad.status === 400 && pnMissing.status === 404 && pnMissingId.status === 404, `${pnBad.status}/${pnMissing.status}/${pnMissingId.status}`);
  const pinOnlyEmail = `pinonly-${tag}@auth-gate.invalid`;
  created.emails.push(pinOnlyEmail);
  await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: pinOnlyEmail, pin: '480213' } });
  const pnPin = await call('GET', `/api/admin/person?q=${encodeURIComponent(pinOnlyEmail)}`, { token: platformAdmin.token });
  check('an email with a saved PIN but no account is still found, so the PIN can be revoked', pnPin.status === 200 && pnPin.json.person.hasAccount === false && pnPin.json.person.pin.status === 'pending' && pnPin.json.person.userId === '', `${pnPin.status} ${JSON.stringify(pnPin.json?.person)}`);
  const pnPinJson = JSON.stringify(pnPin.json);
  check('the lookup never returns a PIN or its hash', !/480213|pin_hash|salt/.test(pnPinJson), pnPinJson);
  await call('POST', '/api/admin/pins/revoke', { token: platformAdmin.token, body: { email: pinOnlyEmail } });
  const plIds = await call('GET', '/api/admin/people', { token: platformAdmin.token });
  check('the people list now carries each account id', plIds.status === 200 && plIds.json.people.length > 0 && plIds.json.people.every(x => /^[0-9a-f-]{36}$/.test(x.userId)), `${plIds.status}`);

  // Admin log (read-only tab)
  resetLimits();
  const lgDoc = await call('GET', '/api/admin/log', { token: docA.token });
  const lgNone = await call('GET', '/api/admin/log', {});
  check('the admin log refuses clinic users and anonymous callers', lgDoc.status === 403 && lgNone.status === 401, `${lgDoc.status}/${lgNone.status}`);
  const lgAll = await call('GET', '/api/admin/log', { token: platformAdmin.token });
  check('an admin reads the log newest first, with who, what and when', lgAll.status === 200 && Array.isArray(lgAll.json?.logs) && lgAll.json.logs.length > 0 && lgAll.json.logs.every((r, k, a) => r.adminEmail !== undefined && r.action && r.createdAt && (k === 0 || a[k - 1].id > r.id)), `${lgAll.status}`);
  const lgAct = await call('GET', '/api/admin/log?action=person_suspend', { token: platformAdmin.token });
  check('filtering by action returns only that action', lgAct.status === 200 && lgAct.json.logs.length > 0 && lgAct.json.logs.every(r => r.action === 'person_suspend'), `${lgAct.status} ${lgAct.json?.logs?.length}`);
  const lgQ = await call('GET', `/api/admin/log?q=${encodeURIComponent(lonerEmail)}`, { token: platformAdmin.token });
  check('searching by a person\'s email finds what was done to them', lgQ.status === 200 && lgQ.json.logs.some(r => r.action === 'person_suspend' && r.detail?.email === lonerEmail) && lgQ.json.logs.every(r => JSON.stringify(r).toLowerCase().includes(lonerEmail)), `${lgQ.status} ${lgQ.json?.logs?.length}`);
  const topId = lgAll.json.logs[0]?.id;
  const lgOld = await call('GET', `/api/admin/log?before=${topId}`, { token: platformAdmin.token });
  check('"show older" returns only rows older than the last one shown', lgOld.status === 200 && lgOld.json.logs.every(r => r.id < topId), `${lgOld.status}`);
  const lgBad = [
    (await call('GET', '/api/admin/log?action=drop_table', { token: platformAdmin.token })).status,
    (await call('GET', '/api/admin/log?before=1;select', { token: platformAdmin.token })).status,
  ];
  const lgInj = await call('GET', `/api/admin/log?q=${encodeURIComponent('x),action.neq.zzz,admin_email.neq.(')}`, { token: platformAdmin.token });
  check('unknown actions and bad page markers are refused; filter tricks in the text find nothing', lgBad.every(c => c === 400) && lgInj.status === 200 && lgInj.json.logs.length === 0, `${lgBad.join('/')} ${lgInj.status} ${lgInj.json?.logs?.length}`);
  check('the log never carries a PIN or its hash', !/pin_hash|"salt"|480213/.test(JSON.stringify(lgAll.json)), 'found');

  // ---- Findings from the independent review ----
  console.log('\nReview fixes: weak PINs, stale admin cache, suspended staff, denied attempts logged');
  resetLimits();
  const weak = [];
  for (const wp of ['000000', '123456', '999999', '654321']) weak.push((await call('POST', '/api/admin/pins', { token: platformAdmin.token, body: { email: `weak-${tag}@auth-gate.invalid`, pin: wp } })).status);
  check('an admin cannot type an easy-to-guess PIN (000000, 123456, 999999, 654321)', weak.every(c => c === 400), weak.join(','));
  const { generatePin: gen, isWeakPin: isWeak } = await import('../server/accessPins.js');
  let weakMade = 0;
  for (let i = 0; i < 3000; i++) if (isWeak(gen())) weakMade++;
  check('a made-up PIN is never an easy one (3000 tries)', weakMade === 0, `${weakMade} weak`);
  const stWeak = await call('POST', '/api/staff', { token: docA.token, body: { email: `sw-${tag}@auth-gate.invalid`, password, name: 'Weak', role: 'receptionist', pin: '111111' } });
  check('a clinic owner cannot type an easy PIN for staff either', stWeak.status === 400, `got ${stWeak.status}`);

  // A removed admin must lose the admin routes at once, even if this server copy remembered them
  const stale = await makeUser('stale', { activate: false });
  await admin.from('platform_admins').insert({ user_id: stale.id, email: `stale-${tag}@auth-gate.invalid` });
  const st1 = await call('GET', '/api/admin/me', { token: stale.token });
  await admin.from('platform_admins').delete().eq('user_id', stale.id); // directly in the database: the server is not told
  const st2 = await call('GET', '/api/admin/me', { token: stale.token });
  check('a removed admin is refused at once even without the server being told (no 30-second memory on admin routes)', st1.status === 200 && st2.status === 403, `${st1.status}/${st2.status}`);

  // An owner must not be able to hand a suspended person a way back in
  resetLimits();
  const susp2 = await makeUser('susp2');
  await admin.from('clinic_members').insert({ clinic_id: clinicA, user_id: susp2.id, role: 'doctor' });
  await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: `susp2-${tag}@auth-gate.invalid`, suspend: true } });
  const ownerPin = await call('POST', '/api/staff/pin', { token: docA.token, body: { userId: susp2.id } });
  check('a clinic owner cannot issue a PIN to a suspended staff member', ownerPin.status === 409, `got ${ownerPin.status}`);
  const { data: noPinNow } = await admin.from('access_pins').select('pin_hash').eq('email', `susp2-${tag}@auth-gate.invalid`);
  check('and no new PIN was stored for them', (noPinNow || []).every(r => r.pin_hash === null), JSON.stringify(noPinNow));

  const { data: deniedLog } = await admin.from('admin_access_log').select('action, detail').eq('admin_id', platformAdmin.id).eq('action', 'admin_manage_denied');
  check('refused admin-management attempts are written to the log with the reason', (deniedLog || []).length >= 3 && (deniedLog || []).some(l => l.detail?.reason === 'CANNOT_REMOVE_SELF'), `rows ${(deniedLog || []).length}`);

  // ---- Suspend keeps everything; Remove and Wipe ----
  {
  console.log('\nSuspend keeps all data, Remove deletes the login, Wipe deletes a clinic');
  resetLimits();
  const own = await makeUser('own');
  const ownEmail = `own-${tag}@auth-gate.invalid`;
  const ownCode = `GATEO${tag}`.toUpperCase();
  const { data: ownClinic, error: eOwn } = await own.client.rpc('create_clinic', { p_code: ownCode, p_name: 'Gate Owner Clinic' });
  if (eOwn) throw new Error(`create_clinic own: ${eOwn.message}`);
  created.clinics.push(ownClinic);
  await admin.from('patients').insert({ clinic_id: ownClinic, prn: '0001', data: { firstName: 'Keep', surname: 'Me', phone: '9000011111' } });
  await admin.storage.from('patient-photos').upload(`${ownClinic}/keep.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg', upsert: true });
  const countOwn = async () => ({
    patients: (await admin.from('patients').select('id', { count: 'exact', head: true }).eq('clinic_id', ownClinic)).count,
    members: (await admin.from('clinic_members').select('user_id', { count: 'exact', head: true }).eq('clinic_id', ownClinic)).count,
  });
  const before = await countOwn();
  const visibleBefore = (await own.client.from('patients').select('id')).data?.length;

  const kSus = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: ownEmail, suspend: true } });
  const afterSus = await countOwn();
  const { data: pinRowSus } = await admin.from('access_pins').select('activated_user_id').eq('email', ownEmail).single();
  check('suspending changes nothing in the data: same patients, same members, activation record kept', kSus.status === 200 && afterSus.patients === before.patients && afterSus.members === before.members && pinRowSus?.activated_user_id === own.id, `${kSus.status} ${JSON.stringify(afterSus)}`);
  const visibleSus = (await own.client.from('patients').select('id')).data?.length ?? 0;
  const isSus = await own.client.rpc('is_suspended');
  check('while suspended the database shows them nothing, and says they are suspended', visibleBefore === 1 && visibleSus === 0 && isSus.data === true, `${visibleBefore}/${visibleSus}/${isSus.data}`);
  const srvSus = await call('GET', '/api/stats', { token: own.token });
  check('while suspended the server answers ACCOUNT_SUSPENDED (or refuses the token)', (srvSus.status === 403 && srvSus.json?.error === 'ACCOUNT_SUSPENDED') || srvSus.status === 401, `${srvSus.status} ${JSON.stringify(srvSus.json)}`);
  const kBack = await call('POST', '/api/admin/people/suspend', { token: platformAdmin.token, body: { email: ownEmail, suspend: false } });
  const reOwn = await createClient(URL_, PUB, opts).auth.signInWithPassword({ email: ownEmail, password });
  const ownClient2 = createClient(URL_, PUB, { ...opts, global: { headers: { Authorization: `Bearer ${reOwn.data?.session?.access_token}` } } });
  const visibleBack = (await ownClient2.from('patients').select('id')).data?.length ?? 0;
  const srvBack = await call('GET', '/api/stats', { token: reOwn.data?.session?.access_token });
  check('turning back on restores everything at once, with no new PIN', kBack.status === 200 && !reOwn.error && visibleBack === 1 && (await ownClient2.rpc('is_activated')).data === true && srvBack.status === 200, `${kBack.status} ${visibleBack} ${srvBack.status}`);

  // Remove
  resetLimits();
  await confirmCode(platformAdmin); // risky actions below need a recent code
  const rmBad = await call('POST', '/api/admin/people/remove', { token: platformAdmin.token, body: { email: ownEmail, confirm: 'someone-else@x.invalid' } });
  const rmAdm = await call('POST', '/api/admin/people/remove', { token: platformAdmin.token, body: { email: `admin2-${tag}@auth-gate.invalid`, confirm: `admin2-${tag}@auth-gate.invalid` } });
  const rmSelf = await call('POST', '/api/admin/people/remove', { token: platformAdmin.token, body: { email: adminEmail, confirm: adminEmail } });
  const rmDoc = await call('POST', '/api/admin/people/remove', { token: docA.token, body: { email: ownEmail, confirm: ownEmail } });
  check('remove needs the typed email, and refuses admins, yourself and non-admins', rmBad.status === 400 && rmAdm.status === 400 && rmSelf.status === 400 && rmDoc.status === 403, `${rmBad.status}/${rmAdm.status}/${rmSelf.status}/${rmDoc.status}`);
  const rm1 = await call('POST', '/api/admin/people/remove', { token: platformAdmin.token, body: { email: ownEmail, confirm: ownEmail.toUpperCase() } });
  const gotUser = await admin.auth.admin.getUserById(own.id);
  const afterRm = await countOwn();
  const { data: pinGone } = await admin.from('access_pins').select('email').eq('email', ownEmail);
  const { data: clinicStill } = await admin.from('clinics').select('id').eq('id', ownClinic);
  check('remove deletes the login, the PIN record and the clinic link', rm1.status === 200 && !gotUser.data?.user && (pinGone || []).length === 0 && afterRm.members === 0, `${rm1.status} ${JSON.stringify(afterRm)}`);
  check('remove keeps the clinic and its patients, and says the clinic has no owner now', (clinicStill || []).length === 1 && afterRm.patients === 1 && (rm1.json?.orphanedClinics || []).includes(ownCode), JSON.stringify(rm1.json));
  const fresh2 = await admin.auth.admin.createUser({ email: ownEmail, password, email_confirm: true });
  if (fresh2.data?.user) created.users.push(fresh2.data.user.id);
  const freshSession = await createClient(URL_, PUB, opts).auth.signInWithPassword({ email: ownEmail, password });
  const freshClient = createClient(URL_, PUB, { ...opts, global: { headers: { Authorization: `Bearer ${freshSession.data?.session?.access_token}` } } });
  const freshMembers = (await freshClient.from('clinic_members').select('clinic_id')).data?.length ?? 0;
  check('signing up again with the same email is a brand-new account: new id, no clinic, not activated', fresh2.data?.user?.id && fresh2.data.user.id !== own.id && freshMembers === 0 && (await freshClient.rpc('is_activated')).data === false, `${freshMembers}`);

  // Wipe
  resetLimits();
  const otherBefore = (await admin.from('patients').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicA)).count;
  await confirmCode(platformAdmin); // risky actions below need a recent code
  const wp1 = await call('POST', '/api/admin/clinics/wipe', { token: docA.token, body: { code: ownCode, confirm: ownCode } });
  const wp2 = await call('POST', '/api/admin/clinics/wipe', { token: platformAdmin.token, body: { code: ownCode, confirm: 'WRONG' } });
  const wp3 = await call('POST', '/api/admin/clinics/wipe', { token: platformAdmin.token, body: { code: 'PEACE', confirm: 'PEACE' } });
  const wp4 = await call('POST', '/api/admin/clinics/wipe', { token: platformAdmin.token, body: { code: `NOSUCH${tag}`.toUpperCase(), confirm: `NOSUCH${tag}`.toUpperCase() } });
  check('wipe refuses non-admins, a wrong typed code, the PEACE clinic and a clinic that does not exist', wp1.status === 403 && wp2.status === 400 && wp3.status === 403 && wp3.json?.error === 'PROTECTED_CLINIC' && wp4.status === 404, `${wp1.status}/${wp2.status}/${wp3.status}/${wp4.status}`);
  const stillThere = await countOwn();
  check('after the refused attempts nothing was deleted', stillThere.patients === 1, JSON.stringify(stillThere));
  const wp5 = await call('POST', '/api/admin/clinics/wipe', { token: platformAdmin.token, body: { code: ownCode.toLowerCase(), confirm: ownCode.toLowerCase() } });
  const { data: gone } = await admin.from('clinics').select('id').eq('id', ownClinic);
  const wiped = await countOwn();
  const photosLeft = await admin.storage.from('patient-photos').list(ownClinic);
  const otherAfter = (await admin.from('patients').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicA)).count;
  check('wipe deletes the clinic, its patients, members and photos', wp5.status === 200 && (gone || []).length === 0 && wiped.patients === 0 && wiped.members === 0 && (photosLeft.data || []).length === 0, `${wp5.status} ${JSON.stringify(wp5.json)} photos ${(photosLeft.data || []).length}`);
  check('wipe touched no other clinic', otherAfter === otherBefore, `${otherBefore}/${otherAfter}`);
  const { data: wipeLog } = await admin.from('admin_access_log').select('detail').eq('admin_id', platformAdmin.id).eq('action', 'clinic_wipe');
  check('the wipe is logged with counts only (no names or patient details)', (wipeLog || []).length === 1 && wipeLog[0].detail?.patients === 1 && !JSON.stringify(wipeLog).includes('Keep') && !JSON.stringify(wipeLog).includes('9000011111'), JSON.stringify(wipeLog));

  // The guarded PIN step (migration 0011): a PIN that changed after the compare must not activate
  const { setPin: setPinDirect } = await import('../server/accessPins.js');
  const racer = await makeUser('racer', { activate: false });
  const racerEmail = `racer-${tag}@auth-gate.invalid`;
  await setPinDirect({ email: racerEmail, pin: '864213', setBy: null });
  const { data: racerRow } = await admin.from('access_pins').select('pin_hash').eq('email', racerEmail).single();
  const bad = await admin.rpc('access_pin_success', { p_email: racerEmail, p_user: racer.id, p_hash: 'not-the-stored-hash' });
  await setPinDirect({ email: racerEmail, pin: '975310', setBy: null }); // admin replaced the PIN after the compare
  const stale = await admin.rpc('access_pin_success', { p_email: racerEmail, p_user: racer.id, p_hash: racerRow.pin_hash });
  const { data: newRow } = await admin.from('access_pins').select('pin_hash').eq('email', racerEmail).single();
  const good = await admin.rpc('access_pin_success', { p_email: racerEmail, p_user: racer.id, p_hash: newRow.pin_hash });
  check('a PIN that was replaced after the compare does not activate; the current one does', bad.data === false && stale.data === false && good.data === true, `${bad.data}/${stale.data}/${good.data}`);
  const noBrowser = await racer.client.rpc('access_pin_success', { p_email: racerEmail, p_user: racer.id, p_hash: newRow.pin_hash });
  check('a browser cannot call the PIN success step', Boolean(noBrowser.error), JSON.stringify(noBrowser.data));
  }
  }
}

try {
  await main();
} catch (e) {
  failed++;
  console.error('Test run crashed:', e.message);
} finally {
  await cleanup().catch(e => console.error('Cleanup problem:', e.message));
  server.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
