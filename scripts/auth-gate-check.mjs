// Auth gate test: starts the real API handler on a local port and tries to get past it.
// Every check must pass, or exit code is 1.
// Run: set -a; . ./.env; set +a; npx -p node@22 node scripts/auth-gate-check.mjs
// Needs SUPABASE_A_URL, _PUBLISHABLE_KEY, _SECRET_KEY. Creates fake users and clinics
// (emails @auth-gate.invalid) and removes them at the end. Sends no real WhatsApp or Sheets calls.
import http from 'node:http';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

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
const created = { users: [], clinics: [] };

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

async function makeUser(label) {
  const email = `${label}-${tag}@auth-gate.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  const client = createClient(URL_, PUB, opts);
  const { data: s, error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  return { id: data.user.id, client, token: s.session.access_token };
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const cid of created.clinics) {
    for (const t of ['visits', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs']) await admin.from(t).delete().eq('clinic_id', cid);
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  for (const uid of created.users) await admin.from('admin_access_log').delete().eq('admin_id', uid);
  for (const uid of created.users) await admin.from('platform_admins').delete().eq('user_id', uid);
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
    ['POST', '/api/rubrics/add'], ['POST', '/api/ai-voice-analyze'],
    // the old sheet routes are gone
    ['GET', '/api/sheet-config'], ['POST', '/api/sync-to-google-sheet'], ['POST', '/api/sheets/verify'], ['POST', '/api/sheets/sync-event'],
    // routes that used to exist must not answer anything useful
    ['POST', '/api/auth/token'], ['POST', '/api/auth/unified-login'], ['GET', '/api/clinics'],
    ['POST', '/api/clinics/register'], ['GET', '/api/clinic-data'], ['POST', '/api/clinic-data'],
    ['GET', '/api/admin/clinics'], ['GET', '/api/admin/audit'], ['GET', '/api/staff'], ['POST', '/api/staff'],
  ];
  for (const [m, p] of protectedRoutes) {
    const r = await call(m, p, m === 'POST' ? { body: {} } : {});
    check(`${m} ${p} without token is 401`, r.status === 401, `got ${r.status}`);
  }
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
    a1.status === 200 && (a1.json.logs || []).every(l => l.clinicCode === codeA), `status ${a1.status}`);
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
  for (const [label, u] of [['clinic owner', docA], ['receptionist', recA], ['user with no clinic', noClinic]]) {
    for (const p of ['/api/admin/clinics', '/api/admin/audit', `/api/admin/clinics/${codeA}/members`]) {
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
  // A made-up address (only honoured when TRUST_PROXY=1) so earlier bad-token checks do not count.
  process.env.TRUST_PROXY = '1';
  const flood = [];
  for (let i = 0; i < 35; i++) flood.push(await call('GET', '/api/stats', { token: 'garbage-' + i, headers: { 'X-Forwarded-For': `203.0.113.${tag.length}` } }));
  delete process.env.TRUST_PROXY;
  const { clientIp } = await import('../server/authGate.js');
  const fakeReq = { headers: { 'x-forwarded-for': '198.51.100.7', 'cf-connecting-ip': '198.51.100.8' }, socket: { remoteAddress: '10.0.0.1' } };
  check('forged forwarding headers are ignored unless TRUST_PROXY=1', clientIp(fakeReq) === '10.0.0.1');
  process.env.TRUST_PROXY = '1';
  check('with TRUST_PROXY=1 the Cloudflare address is used', clientIp(fakeReq) === '198.51.100.8');
  delete process.env.TRUST_PROXY;
  check('many bad tokens from one address end in 429', flood.slice(0, 30).every(r => r.status === 401) && flood.slice(30).every(r => r.status === 429), flood.map(r => r.status).join(','));
  const { CSP, securityHeaders } = await import('../server/securityHeaders.js');
  const fs = await import('node:fs');
  const hf = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const sameAsServer = Object.entries(securityHeaders()).every(([k, v]) => hf.includes(`  ${k}: ${v}\n`));
  check('public/_headers matches the server security headers', sameAsServer);
  check('CSP forbids inline scripts, framing and plugins', /script-src 'self'(;|$)/.test(CSP) && CSP.includes("frame-ancestors 'none'") && CSP.includes("object-src 'none'") && !/script-src[^;]*unsafe/.test(CSP));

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
