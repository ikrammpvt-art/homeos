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
    for (const t of ['clinic_counters', 'audit_logs']) await admin.from(t).delete().eq('clinic_id', cid);
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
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
    ['POST', '/api/whatsapp/send'], ['GET', '/api/sheet-config'], ['POST', '/api/sheet-config'],
    ['POST', '/api/rubrics/add'], ['POST', '/api/sheets/verify'], ['POST', '/api/ai-voice-analyze'],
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
    ['GET', '/api/sheet-config', undefined],
    ['POST', '/api/sheet-config', {}],
    ['POST', '/api/sync-to-google-sheet', {}],
  ]) {
    const r = await call(m, p, { token: docA.token, body });
    check(`clinic A owner: ${m} ${p} is 403`, r.status === 403, `got ${r.status}`);
  }
  const { DEFAULT_SPREADSHEET_ID } = await import('../server/googleSheetsService.js');
  const m1 = await call('POST', '/api/sheets/verify', { token: docA.token, body: { spreadsheetId: DEFAULT_SPREADSHEET_ID } });
  check('clinic A owner cannot verify the master sheet', m1.status === 403, `got ${m1.status}`);
  const m2 = await call('POST', '/api/sheets/sync-event', { token: docA.token, body: { spreadsheetId: DEFAULT_SPREADSHEET_ID, eventType: 'x', payload: {} } });
  check('clinic A owner cannot write to the master sheet', m2.status === 403, `got ${m2.status}`);
  const m3 = await call('GET', `/api/sheets/my-sheet?spreadsheetId=${DEFAULT_SPREADSHEET_ID}`, { token: docA.token });
  check('clinic A owner cannot get the master sheet link', m3.status === 403, `got ${m3.status}`);
  const m4 = await call('GET', '/api/sheets/my-sheet', { token: docA.token });
  check('clinic A owner with no sheet gets "not connected", not the master sheet',
    m4.status === 200 && m4.json?.hasConnectedSheet === false, `status ${m4.status}`);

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
  const ad5 = await call('GET', '/api/sheet-config', { token: platformAdmin.token });
  check('platform admin may open the master sheet config', ad5.status === 200, `got ${ad5.status}`);
  const ad6 = await call('GET', '/api/whatsapp/config', { token: platformAdmin.token });
  check('platform admin with no clinic cannot use per-clinic WhatsApp', ad6.status === 403, `got ${ad6.status}`);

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
