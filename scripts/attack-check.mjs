// Attack test: tries to break HomeOS the way a bad actor would, against fake clinics only.
// PASS means the attack was blocked. Any FAIL is a hole. Exit code 1 if anything failed.
//   set -a; . ./.env; set +a; npx -p node@22.23.4 node scripts/attack-check.mjs
// Needs SUPABASE_A_URL, _PUBLISHABLE_KEY, _SECRET_KEY. Creates fake users and clinics
// (emails @attack-check.invalid, codes ATK...) and removes them at the end, even after a crash.
// Never touches PEACE or any real clinic. Sends no WhatsApp, Sheets or AI calls, and no load tests.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_A_URL;
const PUB = process.env.SUPABASE_A_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_A_SECRET_KEY;
if (!URL_ || !PUB || !SECRET) {
  console.error('Missing SUPABASE_A_URL / SUPABASE_A_PUBLISHABLE_KEY / SUPABASE_A_SECRET_KEY');
  process.exit(1);
}
// Keep the server code away from real outside services during the test.
for (const k of ['OPENAI_API_KEY', 'ASSEMBLYAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_SERVICE_ACCOUNT_JSON', 'MASTER_SPREADSHEET_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID']) delete process.env[k];

let unhandled = 0;
process.on('unhandledRejection', () => { unhandled++; });

const { handleRepertoryApi } = await import('../server/repertoryApi.js');
const { resetRateLimits } = await import('../server/authGate.js');
const server = http.createServer((req, res) => {
  handleRepertoryApi(req, res, () => { res.statusCode = 404; res.end('not found'); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, path, { token, headers = {}, body, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && raw === undefined) h['Content-Type'] = 'application/json';
  try {
    const res = await fetch(base + path, { method, headers: h, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  } catch (err) {
    return { status: 0, json: null, text: String(err?.message || err), headers: new Headers() };
  }
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SECRET, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';
const created = { users: [], clinics: [], emails: [], storage: [] };

let passed = 0;
let failed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL  ${name} ${detail}`); }
}
const short = v => JSON.stringify(v)?.slice(0, 160);

async function makeUser(label, { activate = true } = {}) {
  const email = `${label}-${tag}@attack-check.invalid`.toLowerCase();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  created.emails.push(email);
  if (activate) {
    const { error: eAct } = await admin.from('access_pins').upsert({ email, activated_user_id: data.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
    if (eAct) throw new Error(`activate ${label}: ${eAct.message}`);
  }
  const client = createClient(URL_, PUB, opts);
  const { data: s, error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  return { id: data.user.id, email, client, token: s.session.access_token };
}

async function roleOf(cid, uid) {
  const { data } = await admin.from('clinic_members').select('role').eq('clinic_id', cid).eq('user_id', uid).maybeSingle();
  return data?.role || null;
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const p of created.storage) await admin.storage.from('patient-photos').remove([p]);
  for (const cid of created.clinics) {
    const { data: files } = await admin.storage.from('patient-photos').list(cid, { limit: 100 });
    if (files?.length) await admin.storage.from('patient-photos').remove(files.map(f => `${cid}/${f.name}`));
    for (const t of ['sheet_google_starts', 'helpdesk_messages', 'helpdesk_reads', 'helpdesk_attachments', 'helpdesk_tickets', 'sheet_row_deletions', 'whatsapp_messages', 'certificates', 'visits', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  await admin.from('clinics').delete().like('code', `ATK%${tag.toUpperCase()}%`);
  for (const uid of created.users) {
    await admin.from('suspended_users').delete().eq('user_id', uid);
    await admin.from('platform_admins').delete().eq('user_id', uid);
  }
  await admin.from('access_pins').delete().like('email', '%@attack-check.invalid');
  for (const uid of created.users) await admin.auth.admin.deleteUser(uid);
  // Accounts made by the sign-up attack are found by email, since their ids come from the attack.
  for (let page = 1; page < 50; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    for (const u of data?.users || []) if ((u.email || '').endsWith(`-${tag}@attack-check.invalid`)) await admin.auth.admin.deleteUser(u.id);
    if (!data || data.users.length < 200) break;
  }
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).in('id', created.clinics.length ? created.clinics : ['00000000-0000-0000-0000-000000000000']);
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

async function main() {
  console.log('Setting up two fake clinics (A and B)...');
  const ownA = await makeUser('ownA');
  const docA = await makeUser('docA');
  const recA = await makeUser('recA');
  const ownB = await makeUser('ownB');
  const clubCodeA = `ATKA${tag}`.toUpperCase();
  const clubCodeB = `ATKB${tag}`.toUpperCase();
  const { data: clinicA, error: eA } = await ownA.client.rpc('create_clinic', { p_code: clubCodeA, p_name: 'Attack Test A' });
  const { data: clinicB, error: eB } = await ownB.client.rpc('create_clinic', { p_code: clubCodeB, p_name: 'Attack Test B' });
  if (eA || eB) throw new Error(`create_clinic failed: ${eA?.message || eB?.message}`);
  created.clinics.push(clinicA, clinicB);
  await admin.from('clinic_members').insert([
    { clinic_id: clinicA, user_id: docA.id, role: 'doctor' },
    { clinic_id: clinicA, user_id: recA.id, role: 'receptionist' },
  ]);
  const mk = (cid, name) => ({ clinic_id: cid, data: { title: 'Mr.', firstName: name, surname: 'Test', phone: '9876543210', age: 30, gender: 'Male' } });
  const { data: pA } = await ownA.client.from('patients').insert(mk(clinicA, 'Alice')).select().single();
  const { data: pB } = await ownB.client.from('patients').insert(mk(clinicB, 'Bob')).select().single();
  const { data: vA } = await ownA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id }).select().single();
  const { data: vB } = await ownB.client.from('visits').insert({ clinic_id: clinicB, patient_id: pB.id }).select().single();
  if (!pA || !pB || !vA || !vB) throw new Error('could not create fake patients/visits');
  const { error: eSecondClinic } = await ownA.client.rpc('create_clinic', {
    p_code: `ATKSECOND${tag}`.toUpperCase(), p_name: 'Second self-service clinic',
  });
  check('an owner cannot farm a second self-service clinic',
    eSecondClinic?.code === '55000' || /ALREADY_OWNS_CLINIC/.test(eSecondClinic?.message || ''),
    short(eSecondClinic));

  // ---------------------------------------------------------------- 1. Taking over roles
  console.log('\n1. Taking over roles and clinics (database)');
  await recA.client.from('clinic_members').update({ role: 'owner' }).eq('user_id', recA.id);
  check('front desk cannot promote itself to owner', (await roleOf(clinicA, recA.id)) === 'receptionist');
  await recA.client.from('clinic_members').update({ role: 'doctor' }).eq('user_id', recA.id);
  check('front desk cannot promote itself to doctor', (await roleOf(clinicA, recA.id)) === 'receptionist');
  await docA.client.from('clinic_members').update({ role: 'owner' }).eq('user_id', docA.id);
  check('doctor cannot promote itself to owner', (await roleOf(clinicA, docA.id)) === 'doctor');
  await docA.client.from('clinic_members').delete().eq('user_id', ownA.id);
  check('doctor cannot remove the owner', (await roleOf(clinicA, ownA.id)) === 'owner');
  await recA.client.from('clinic_members').delete().eq('user_id', docA.id);
  check('front desk cannot remove a doctor', (await roleOf(clinicA, docA.id)) === 'doctor');
  await docA.client.from('clinic_members').insert({ clinic_id: clinicA, user_id: ownB.id, role: 'owner' });
  check('doctor cannot add an outsider as owner', (await roleOf(clinicA, ownB.id)) === null);
  await ownA.client.from('clinic_members').update({ clinic_id: clinicB }).eq('user_id', ownA.id);
  check('owner cannot move its membership into clinic B', (await roleOf(clinicB, ownA.id)) === null && (await roleOf(clinicA, ownA.id)) === 'owner');
  const selfJoin = await ownA.client.from('clinic_members').insert({ clinic_id: clinicB, user_id: ownA.id, role: 'owner' });
  check('a browser cannot insert a membership row directly', !!selfJoin.error);
  const movePatient = await ownA.client.from('patients').update({ clinic_id: clinicB }).eq('id', pA.id);
  check('a patient cannot be moved to another clinic', !!movePatient.error);
  const foreignTickets = await ownA.client.rpc('helpdesk_my_tickets', { p_clinic_id: clinicB });
  check('clinic A cannot list clinic B helpdesk tickets', !!foreignTickets.error);
  const { data: peace } = await admin.from('clinics').select('id').eq('code', 'PEACE').maybeSingle();
  if (peace) {
    await ownA.client.from('clinic_members').insert({ clinic_id: peace.id, user_id: ownA.id, role: 'owner' });
    check('nobody can add themselves to PEACE', (await roleOf(peace.id, ownA.id)) === null);
    const { data: peek } = await ownA.client.from('patients').select('id').eq('clinic_id', peace.id).limit(1);
    check('a clinic owner reads 0 PEACE patients', (peek || []).length === 0);
  }
  for (const code of ['PEACE', `ATKB${tag}`.toUpperCase()]) {
    await ownA.client.from('clinics').update({ code }).eq('id', clinicA);
    const { data: c } = await admin.from('clinics').select('code').eq('id', clinicA).single();
    check(`owner cannot rename its clinic code to ${code === 'PEACE' ? 'PEACE' : "clinic B's code"}`, c.code === `ATKA${tag}`.toUpperCase(), short(c));
  }
  const { error: ePeace } = await recA.client.rpc('create_clinic', { p_code: 'PEACE', p_name: 'Fake Peace' });
  check('create_clinic refuses the code PEACE', !!ePeace);
  await ownA.client.from('platform_admins').insert({ user_id: ownA.id });
  const { data: pa } = await admin.from('platform_admins').select('user_id').eq('user_id', ownA.id);
  check('nobody can make themselves platform admin', (pa || []).length === 0);
  const { data: paRead } = await ownA.client.from('platform_admins').select('*');
  check('platform admin list is not readable', (paRead || []).length === 0);
  await ownA.client.from('access_pins').update({ activated_user_id: recA.id }).eq('email', recA.email);
  await ownA.client.from('suspended_users').insert({ user_id: ownB.id });
  const { data: sus } = await admin.from('suspended_users').select('user_id').eq('user_id', ownB.id);
  check('a clinic owner cannot suspend people of another clinic', (sus || []).length === 0);
  const { data: hc } = await ownA.client.from('hosted_clinics').select('*');
  await ownA.client.from('hosted_clinics').delete().eq('clinic_id', clinicA);
  const { data: hcAfter } = await admin.from('hosted_clinics').select('clinic_id').eq('clinic_id', clinicA);
  check('owner cannot take its clinic off hosting', (hcAfter || []).length === 1, short(hc));

  // ---------------------------------------------------------------- 2. Numbers and the Sheet mirror
  console.log('\n2. Numbers, counters and the Google Sheet mirror');
  const { data: ctr } = await admin.from('clinic_counters').select('*').eq('clinic_id', clinicA);
  await ownA.client.from('clinic_counters').update({ value: 0 }).eq('clinic_id', clinicA);
  await ownA.client.from('clinic_counters').delete().eq('clinic_id', clinicA);
  const { data: ctr2 } = await admin.from('clinic_counters').select('*').eq('clinic_id', clinicA);
  check('counters cannot be reset or deleted by a member', JSON.stringify(ctr) === JSON.stringify(ctr2), short({ ctr, ctr2 }));
  const { error: eDupPrn } = await ownA.client.from('patients').insert({ ...mk(clinicA, 'Dup'), prn: pA.prn });
  check('a second patient with the same PRN is rejected', !!eDupPrn);
  const { error: eDupVisit } = await ownA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, visit_no: vA.visit_no, opd_no: vA.opd_no });
  const { count: vCount } = await admin.from('visits').select('id', { count: 'exact', head: true }).eq('clinic_id', clinicA).eq('opd_no', vA.opd_no);
  check('a forged duplicate OPD number is rejected or renumbered', !!eDupVisit || vCount === 1, `count=${vCount}`);
  await ownA.client.from('visits').update({ sheet_synced_at: '2099-01-01T00:00:00Z', sheet_claimed_until: '2099-01-01T00:00:00Z' }).eq('id', vA.id);
  const { data: vSync } = await admin.from('visits').select('sheet_synced_at,sheet_claimed_until').eq('id', vA.id).single();
  check('a member cannot block the Sheet copy of a visit (sheet_* columns)', !String(vSync.sheet_synced_at || '').startsWith('2099') && !String(vSync.sheet_claimed_until || '').startsWith('2099'), short(vSync));
  const { error: eClaim } = await ownA.client.rpc('claim_sheet_visits', { p_limit: 500 });
  check('browsers cannot run the Sheet worker claim', !!eClaim);
  const { error: eCounter } = await ownA.client.rpc('next_counter', { cid: clinicB, k: 'prn' });
  check("browsers cannot bump clinic B's counter", !!eCounter);

  // ---------------------------------------------------------------- 3. Bad data
  console.log('\n3. Bad and oversized data');
  const { error: eStatus } = await ownA.client.from('visits').update({ status: 'HACKED' }).eq('id', vA.id);
  const { data: vSt } = await admin.from('visits').select('status').eq('id', vA.id).single();
  check('a visit status outside the list is rejected', !!eStatus || vSt.status !== 'HACKED', short(vSt));
  const huge = 'x'.repeat(3 * 1024 * 1024);
  const { error: eHuge } = await ownA.client.from('patients').insert({ clinic_id: clinicA, data: { firstName: 'Huge', surname: 'Row', notes: huge } });
  check('a 3 MB patient record is refused (storage abuse)', !!eHuge);
  const { error: eHugeV } = await ownA.client.from('visits').update({ notes: { doctorNotes: huge } }).eq('id', vA.id);
  check('a 3 MB visit note is refused (storage abuse)', !!eHugeV);
  const { error: eCross } = await ownA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pB.id });
  check("[known Step 102] a visit cannot point at clinic B's patient", !!eCross);
  const { error: eHp } = await ownA.client.from('patients').update({ hp_id: 'HP-AAAAA-AAAAA-A' }).eq('id', pA.id);
  const { data: hpNow } = await admin.from('patients').select('hp_id').eq('id', pA.id).single();
  check('the Patient ID cannot be changed', !!eHp || hpNow.hp_id === pA.hp_id);
  const { error: eFutureCreated } = await ownA.client.from('patients').update({ created_at: '1990-01-01T00:00:00Z', clinic_id: clinicA }).eq('id', pA.id);
  const { data: ca } = await admin.from('patients').select('created_at').eq('id', pA.id).single();
  check('created_at cannot be back-dated by a member', !!eFutureCreated || !String(ca.created_at).startsWith('1990'), short(ca));

  // ---------------------------------------------------------------- 4. Functions with other clinics' ids
  console.log("\n4. Database functions called with another clinic's ids");
  const { error: eDel } = await ownA.client.rpc('delete_visit', { p_visit_id: vB.id });
  const { data: vBstill } = await admin.from('visits').select('id').eq('id', vB.id);
  check("owner A cannot delete clinic B's visit", !!eDel || (vBstill || []).length === 1);
  const { error: eDelRec } = await recA.client.rpc('delete_visit', { p_visit_id: vA.id });
  const { data: vAstill } = await admin.from('visits').select('id').eq('id', vA.id);
  check('front desk cannot delete a visit', !!eDelRec || (vAstill || []).length === 1);
  for (const fn of ['admin_directory_overview', 'admin_directory_doctors']) {
    const { data, error } = await ownA.client.rpc(fn, {});
    check(`a clinic owner cannot run ${fn}`, !!error || data == null || (Array.isArray(data) && data.length === 0), short(data));
  }
  const { data: dp, error: eDp } = await ownA.client.rpc('admin_directory_patients', { p_query: '', p_clinic: clinicB, p_doctor: ownB.id, p_cursor: null });
  check('a clinic owner cannot list patients through the admin directory', !!eDp || !dp || (Array.isArray(dp) && dp.length === 0), short(dp));
  const { data: ticketsB, error: eT } = await ownA.client.rpc('helpdesk_my_tickets', { p_clinic_id: clinicB });
  check("owner A cannot read clinic B's help desk tickets", !!eT || !ticketsB || (Array.isArray(ticketsB) && ticketsB.length === 0), short(ticketsB));
  const { data: unread, error: eU } = await ownA.client.rpc('helpdesk_unread_count', { p_clinic_id: clinicB });
  check("owner A gets nothing from clinic B's unread count", !!eU || !unread || unread === 0, short(unread));
  const { error: eInbox } = await ownA.client.rpc('admin_helpdesk_inbox', {});
  check('a clinic owner cannot open the admin help desk inbox', !!eInbox);
  for (const fn of ['access_pin_attempt', 'access_pin_success']) {
    const { error } = await ownA.client.rpc(fn, { p_email: recA.email, p_user: ownA.id });
    check(`browsers cannot call ${fn}`, !!error);
  }

  // ---------------------------------------------------------------- 5. Removed, suspended, not activated, open sign-up
  console.log('\n5. Removed, suspended and brand-new accounts');
  const exDoc = await makeUser('exDoc');
  await admin.from('clinic_members').insert({ clinic_id: clinicA, user_id: exDoc.id, role: 'doctor' });
  const warmEx = await call('GET', '/api/stats', { token: exDoc.token });
  check('an active doctor can load repertory stats (warms the identity memory)', warmEx.status === 200, `status=${warmEx.status}`);
  const { data: before } = await exDoc.client.from('patients').select('id').eq('clinic_id', clinicA);
  await admin.from('clinic_members').delete().eq('clinic_id', clinicA).eq('user_id', exDoc.id);
  const { data: after } = await exDoc.client.from('patients').select('id').eq('clinic_id', clinicA);
  check('a removed doctor loses access at once (same login token)', (before || []).length > 0 && (after || []).length === 0, `before=${before?.length} after=${after?.length}`);
  const { error: eExIns } = await exDoc.client.from('patients').insert(mk(clinicA, 'Ghost'));
  check('a removed doctor cannot add patients', !!eExIns);
  const r1 = await call('GET', '/api/staff', { token: exDoc.token });
  check('a removed doctor is refused by the server', r1.status === 401 || r1.status === 403, `status=${r1.status}`);
  const rExSensitive = await call('GET', '/api/ai-voice/status', { token: exDoc.token });
  check('a removed doctor is refused on sensitive routes even after a cached repertory call', rExSensitive.status === 401 || rExSensitive.status === 403, `status=${rExSensitive.status}`);

  const susDoc = await makeUser('susDoc');
  await admin.from('clinic_members').insert({ clinic_id: clinicA, user_id: susDoc.id, role: 'doctor' });
  const warmSus = await call('GET', '/api/stats', { token: susDoc.token });
  check('an active doctor can load repertory stats before suspension (warms the identity memory)', warmSus.status === 200, `status=${warmSus.status}`);
  await admin.from('suspended_users').insert({ user_id: susDoc.id });
  const { data: susRead } = await susDoc.client.from('patients').select('id').eq('clinic_id', clinicA);
  check('a suspended doctor reads 0 patients', (susRead || []).length === 0);
  const { error: eSusIns } = await susDoc.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id });
  check('a suspended doctor cannot add a visit', !!eSusIns);
  await susDoc.client.from('suspended_users').delete().eq('user_id', susDoc.id);
  const { data: stillSus } = await admin.from('suspended_users').select('user_id').eq('user_id', susDoc.id);
  check('a suspended person cannot lift their own suspension', (stillSus || []).length === 1);
  const r2 = await call('GET', '/api/sheets/status', { token: susDoc.token });
  check('a suspended doctor is refused by the server even after a cached repertory call', r2.status === 401 || r2.status === 403, `status=${r2.status}`);

  const anon = createClient(URL_, PUB, opts);
  const signEmail = `signup-${tag}@attack-check.invalid`;
  const { data: su, error: eSu } = await anon.auth.signUp({ email: signEmail, password });
  if (su?.user?.id) created.users.push(su.user.id);
  if (!eSu && su?.session) {
    const stranger = createClient(URL_, PUB, { ...opts, global: { headers: { Authorization: `Bearer ${su.session.access_token}` } } });
    const { data: sp } = await stranger.from('patients').select('id').limit(1);
    const { data: sc } = await stranger.from('clinics').select('id').limit(1);
    const { error: sCreate } = await stranger.rpc('create_clinic', { p_code: `ATKS${tag}`.toUpperCase(), p_name: 'Stranger' });
    check('a stranger who signs up reads 0 patients and 0 clinics', (sp || []).length === 0 && (sc || []).length === 0);
    check('a stranger who signs up cannot create a clinic without a PIN', !!sCreate);
  } else {
    check('open sign-up gives no session without email confirmation', true, eSu?.message || 'no session');
  }
  const { data: anonP } = await anon.from('patients').select('id').limit(1);
  const { data: anonV } = await anon.from('visits').select('id').limit(1);
  const { data: anonC } = await anon.from('clinics').select('id').limit(1);
  check('a signed-out visitor reads nothing (patients, visits, clinics)', !(anonP || []).length && !(anonV || []).length && !(anonC || []).length);

  // ---------------------------------------------------------------- 6. Photos
  console.log('\n6. Photo storage tricks');
  const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], { type: 'image/jpeg' });
  const upB = await ownB.client.storage.from('patient-photos').upload(`${clinicB}/${pB.id}.jpg`, jpg);
  if (!upB.error) created.storage.push(`${clinicB}/${pB.id}.jpg`);
  const trav = await ownA.client.storage.from('patient-photos').upload(`${clinicA}/../${clinicB}/evil.jpg`, jpg);
  check('a ../ path cannot reach clinic B\'s folder', !!trav.error || !(trav.data?.path || '').includes(clinicB), short(trav.data));
  if (!trav.error && trav.data?.path) created.storage.push(trav.data.path);
  const over = await ownA.client.storage.from('patient-photos').upload(`${clinicB}/${pB.id}.jpg`, jpg, { upsert: true });
  check("owner A cannot overwrite clinic B's photo", !!over.error);
  const rm = await ownA.client.storage.from('patient-photos').remove([`${clinicB}/${pB.id}.jpg`]);
  const { data: bFiles } = await admin.storage.from('patient-photos').list(clinicB);
  check("owner A cannot delete clinic B's photo", (bFiles || []).some(f => f.name === `${pB.id}.jpg`), short(rm));
  const { data: rootList } = await ownA.client.storage.from('patient-photos').list('', { limit: 100 });
  check('owner A cannot list other clinics\' photo folders', !(rootList || []).some(f => f.name === clinicB), `saw ${(rootList || []).length} entries`);
  const { data: buckets } = await ownA.client.storage.listBuckets();
  check('buckets are not listable or none is public', !(buckets || []).some(b => b.public), short(buckets?.map(b => b.name)));

  // ---------------------------------------------------------------- 7. Server: path and method tricks
  console.log('\n7. Server: path, method and header tricks');
  resetRateLimits?.();
  for (const p of ['/api/staff/', '/api//staff', '/API/staff', '/api/staff%2F', '/api/./staff', '/api/staff?x=/api/health', '/api/%73taff', '/api/staff#']) {
    const r = await call('GET', p, { token: recA.token });
    check(`front desk gets no staff list via ${p}`, !(r.json?.staff), `status=${r.status}`);
  }
  for (const p of ['/api/admin/me', '/api/admin/clinics', '/api/admin/people', '/api/admin/pins', '/api/admin/audit', '/api/admin/patients', '/api/admin/sheets']) {
    const r = await call('GET', p, { token: ownA.token });
    check(`a clinic owner is refused ${p}`, r.status === 401 || r.status === 403, `status=${r.status}`);
  }
  for (const m of ['HEAD', 'OPTIONS', 'PUT', 'DELETE', 'PATCH']) {
    const r = await call(m, '/api/staff', { token: recA.token });
    check(`${m} /api/staff gives front desk nothing`, !(r.json?.staff), `status=${r.status}`);
  }
  const evil = await call('GET', '/api/health', { headers: { Origin: 'https://evil.example' } });
  check('the server does not allow a stranger website (CORS)', (evil.headers.get('access-control-allow-origin') || '') !== 'https://evil.example' && evil.headers.get('access-control-allow-origin') !== '*');
  const fakeJwt = ['eyJhbGciOiJub25lIn0', Buffer.from(JSON.stringify({ sub: ownA.id, role: 'authenticated', exp: 9999999999 })).toString('base64url'), ''].join('.');
  const rNone = await call('GET', '/api/sheets/status', { token: fakeJwt });
  check('an unsigned (alg none) token is refused', rNone.status === 401, `status=${rNone.status}`);
  const tampered = ownA.token.slice(0, -4) + (ownA.token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  const rTamp = await call('GET', '/api/sheets/status', { token: tampered });
  check('a tampered token is refused', rTamp.status === 401, `status=${rTamp.status}`);
  const rXff = await call('GET', '/api/admin/me', { token: ownA.token, headers: { 'X-Clinic-Code': 'PEACE', 'X-Role': 'owner', 'X-User-Id': 'x' } });
  check('headers cannot pick another clinic or role', rXff.status === 403);
  const rOwnCode = await call('GET', '/api/audit-logs', { token: ownA.token, headers: { 'X-Clinic-Code': clubCodeA } });
  check('the owner\'s own X-Clinic-Code is accepted', rOwnCode.status === 200, `status=${rOwnCode.status}`);
  const rNoHeader = await call('GET', '/api/audit-logs', { token: ownA.token });
  check('with no clinic header the server derives the clinic itself', rNoHeader.status === 200, `status=${rNoHeader.status}`);
  const rForeignCode = await call('GET', '/api/audit-logs', { token: ownA.token, headers: { 'X-Clinic-Code': clubCodeB } });
  check('a foreign X-Clinic-Code is refused, not silently mapped',
    rForeignCode.status === 403 && rForeignCode.json?.error === 'CLINIC_NOT_MEMBER',
    `status=${rForeignCode.status} body=${short(rForeignCode.json)}`);

  // ---------------------------------------------------------------- 8. Server: staff, PIN, audit, AI abuse
  console.log('\n8. Server: staff accounts, PINs, audit log, AI');
  resetRateLimits?.();
  const sDoc = await call('POST', '/api/staff', { token: docA.token, body: { email: `x1-${tag}@attack-check.invalid`, password, role: 'doctor', name: 'X' } });
  check('a doctor (not owner) cannot add staff', sDoc.status === 403, `status=${sDoc.status}`);
  const sRec = await call('POST', '/api/staff', { token: recA.token, body: { email: `x2-${tag}@attack-check.invalid`, password, role: 'doctor', name: 'X' } });
  check('front desk cannot add staff', sRec.status === 403, `status=${sRec.status}`);
  const sOwnerRole = await call('POST', '/api/staff', { token: ownA.token, body: { email: `x3-${tag}@attack-check.invalid`, password, role: 'owner', name: 'X' } });
  check('owner cannot create a second owner through staff', sOwnerRole.status === 400, `status=${sOwnerRole.status}`);
  const sTake = await call('POST', '/api/staff', { token: ownA.token, body: { email: ownB.email, password, role: 'doctor', name: 'Takeover' } });
  check("owner A cannot pull clinic B's owner into clinic A by email", sTake.status === 409 && (await roleOf(clinicA, ownB.id)) === null, `status=${sTake.status}`);
  const sPinB = await call('POST', '/api/staff/pin', { token: ownA.token, body: { userId: ownB.id } });
  check('owner A cannot reset the PIN of a clinic B person', sPinB.status === 404 || sPinB.status === 403 || sPinB.status === 400, `status=${sPinB.status}`);
  const sRmB = await call('POST', '/api/staff/remove', { token: ownA.token, body: { userId: ownB.id } });
  check('owner A cannot remove a clinic B person', sRmB.status === 404 && (await roleOf(clinicB, ownB.id)) === 'owner', `status=${sRmB.status}`);
  const sRmSelf = await call('POST', '/api/staff/remove', { token: ownA.token, body: { userId: ownA.id } });
  check('the owner cannot remove itself', sRmSelf.status === 403 && (await roleOf(clinicA, ownA.id)) === 'owner', `status=${sRmSelf.status}`);
  for (const b of [{ userId: { $ne: null } }, { userId: "' or 1=1 --" }, { userId: ['a', 'b'] }, { userId: `${docA.id}&role=eq.owner` }]) {
    const r = await call('POST', '/api/staff/remove', { token: ownA.token, body: b });
    check(`odd user ids cannot remove anyone (${short(b.userId).slice(0, 30)})`, r.status !== 200 && (await roleOf(clinicA, docA.id)) === 'doctor', `status=${r.status}`);
  }

  const newbie = await makeUser('newbie', { activate: false });
  await admin.from('access_pins').upsert({ email: newbie.email, pin_hash: null }, { onConflict: 'email' }).then(() => {}, () => {});
  let sawLimit = false; let wrongOk = false;
  for (let i = 0; i < 40; i++) {
    const r = await call('POST', '/api/access/activate', { token: newbie.token, body: { pin: String(100000 + i) } });
    if (r.status === 429 || /lock/i.test(r.text)) { sawLimit = true; break; }
    if (r.status === 200) { wrongOk = true; break; }
  }
  check('guessing PINs is stopped (lock or rate limit within 40 tries)', sawLimit && !wrongOk);
  resetRateLimits?.();

  const auditPath = new URL('../data/audit_logs.json', import.meta.url);
  const auditBackup = fs.existsSync(auditPath) ? fs.readFileSync(auditPath) : null;
  try {
    const aud = await call('POST', '/api/audit-logs', { token: ownA.token, body: { action: 'ADMIN_WIPE', details: 'x'.repeat(5000), severity: 'security' } });
    check('an owner can post an audit log', aud.status === 200, `status=${aud.status}`);
    const audRead = await call('GET', '/api/audit-logs?limit=100000', { token: ownA.token });
    check('audit log details are cut to a safe length', !audRead.text.includes('x'.repeat(1001)));
    check('the audit list size is capped', (audRead.json?.logs?.length ?? 0) <= 500, `got ${audRead.json?.logs?.length}`);
    const audRec = await call('POST', '/api/audit-logs', { token: recA.token, body: { action: 'ADMIN_WIPE', details: 'x' } });
    check('front desk cannot post to the audit log', audRec.status === 403, `status=${audRec.status}`);
    const audBad = await call('POST', '/api/audit-logs', { token: ownA.token, body: { action: '<img src=x onerror=alert(1)>', details: 'x' } });
    check('an audit action must be a short machine token', audBad.status === 400 && audBad.json?.error === 'BAD_ACTION', `status=${audBad.status}`);
    check('front desk cannot read the audit log', [401, 403].includes((await call('GET', '/api/audit-logs', { token: recA.token })).status));
  } finally {
    if (auditBackup) fs.writeFileSync(auditPath, auditBackup);
    else if (fs.existsSync(auditPath)) fs.unlinkSync(auditPath);
  }

  const aiAnon = await call('POST', '/api/ai-voice-analyze', { body: { audioBase64: 'AAAA' } });
  check('AI voice needs a sign-in', aiAnon.status === 401);
  const aiRec = await call('POST', '/api/ai-voice-analyze', { token: recA.token, body: { audioBase64: 'AAAA', mimeType: 'audio/webm' } });
  check('front desk cannot use the paid AI voice analysis', aiRec.status === 403, `status=${aiRec.status}`);
  const rub = await call('POST', '/api/rubrics/add', { token: ownA.token, body: { chapter: 'Mind', rubric_name: 'x' } });
  check('a clinic owner cannot change the master repertory', rub.status === 403);

  // ---------------------------------------------------------------- 9. Server: junk input must never crash it
  console.log('\n9. Server: junk input (it must stay up and never leak internals)');
  resetRateLimits?.();
  const routes = ['/api/staff', '/api/staff/pin', '/api/staff/remove', '/api/audit-logs', '/api/access/activate', '/api/ai-voice-analyze', '/api/ai-voice/assembly/start', '/api/ai-voice/assembly/status', '/api/rubrics', '/api/rubric-details', '/api/tree-topics', '/api/tree-subrubrics', '/api/remedies/search', '/api/sheets/status', '/api/sheets/connect', '/api/sheets/disconnect', '/api/sheets/check', '/api/sheets/repair', '/api/sheets/resync', '/api/sheets/sync-now', '/api/sheets/name', '/api/sheets/google/start', '/api/sheets/google/callback', '/api/admin/pins', '/api/admin/person', '/api/admin/clinics/wipe', '/api/chapters', '/api/stats', '/api/cron/sheets-sync', '/api/materia-medica/x'];
  const deep = '['.repeat(20000) + ']'.repeat(20000);
  const junk = ['{', 'null', '[]', '"x"', '1e309', deep, JSON.stringify({ __proto__: { isAdmin: true }, constructor: { prototype: { role: 'owner' } } }), JSON.stringify({ pin: { $gt: '' }, userId: [1, 2], email: { a: 1 }, spreadsheetUrl: 'http://169.254.169.254/latest/meta-data/' }), '\u0000￿\ud800'];
  let fivehundreds = 0; let leaks = 0; let down = 0; let cleanServiceGap = 0; const bad = new Set();
  for (const p of routes) {
    for (const tok of [undefined, recA.token, ownA.token]) {
      for (const body of junk) {
        const r = await call('POST', p, { token: tok, raw: body, headers: { 'Content-Type': 'application/json' } });
        // /api/sheets/google/start answers 503 when Google Drive is not configured on this test
        // server. That is the honest service answer, not a crash: the JSON says so and no internals leak.
        const serviceGap = (p === '/api/sheets/google/start' && r.status === 503
            && /GOOGLE_NOT_CONFIGURED|SHEETS_NOT_CONFIGURED/.test(r.text))
          || (r.status === 503 && /AUTH_LOOKUP_FAILED|AUTH_NOT_CONFIGURED/.test(r.text));
        if (serviceGap) cleanServiceGap++;
        if (r.status === 0) down++;
        if (r.status >= 500 && !serviceGap) { fivehundreds++; bad.add(`${p} ${r.status} ${r.text.slice(0, 80)}`); }
        if (/at [A-Za-z].*\(.*\.js:\d+|\/home\/|node_modules|SUPABASE_|sb_secret|service_role/.test(r.text)) { leaks++; bad.add(`${p} leak`); }
      }
    }
    resetRateLimits?.();
  }
  check('no junk request took the server down', down === 0, `down=${down}`);
  check('no junk request leaked a file path, stack or key', leaks === 0, [...bad].join('; '));
  check('junk requests get a clean 4xx, not an unhandled 500', fivehundreds === 0, [...bad].slice(0, 8).join('; '));
  const bigBody = await call('POST', '/api/staff', { token: ownA.token, raw: 'x'.repeat(5 * 1024 * 1024), headers: { 'Content-Type': 'application/json' } });
  check('a 5 MB body to a small route is refused', bigBody.status === 413 || bigBody.status === 400, `status=${bigBody.status}`);
  const qs = ['"', 'NEAR(a b', '*', 'a OR b', ')(', "' OR 1=1 --", '%_%', 'x'.repeat(5000), 'mind AND', '^a', 'col:x'];
  let rubBad = 0;
  for (const q of qs) {
    for (const extra of ['', '&chapter=' + encodeURIComponent("Mind' OR '1'='1"), '&limit=-1', '&limit=100000000', '&limit=abc']) {
      const r = await call('GET', `/api/rubrics?q=${encodeURIComponent(q)}${extra}`, { token: ownA.token });
      if (r.status >= 500 || r.status === 0 || (r.json?.rubrics?.length || 0) > 500) { rubBad++; bad.add(`rubrics q=${q.slice(0, 12)}${extra} ${r.status} n=${r.json?.rubrics?.length}`); }
    }
    resetRateLimits?.();
  }
  check('repertory search survives search-syntax and SQL tricks, results capped', rubBad === 0, [...bad].filter(b => b.startsWith('rubrics')).slice(0, 6).join('; '));
  const ids = Array.from({ length: 5000 }, (_, i) => i + 1).join(',');
  const det = await call('GET', `/api/rubric-details?ids=${ids}`, { token: ownA.token });
  check('asking for 5000 rubric details at once is capped or refused', det.status < 500 && (det.json?.rubrics?.length ?? det.json?.details?.length ?? 0) <= 500, `status=${det.status}`);
  check('the API is still healthy after all attacks', (await call('GET', '/api/health')).status === 200);
  check('no unhandled promise rejections during the attacks', unhandled === 0, `count=${unhandled}`);

  // ---------------------------------------------------------------- 10. Production server: reading files it should not
  console.log('\n10. Production server: reading server files through the website');
  const port = 39000 + Math.floor(Math.random() * 500);
  const prod = spawn(process.execPath, ['server/prodServer.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 2500));
  const raw = (path) => new Promise(resolve => {
    const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let buf = ''; s.on('data', d => { buf += d; }); s.on('end', () => resolve(buf)); s.on('error', () => resolve(''));
    setTimeout(() => { s.destroy(); resolve(buf); }, 4000);
  });
  const secretsLeak = /SUPABASE_A_SECRET|sb_secret_|PRIVATE KEY|\[core\]|SQLite format|import .* from|handleRepertoryApi/;
  for (const p of ['/../.env', '/..%2f.env', '/%2e%2e/%2e%2e/.env', '/..\\..\\.env', '/....//....//.env', '/.env', '/server/env.js', '/data/homeopathy_master.db', '/.git/config', '//etc/passwd', '/assets/../../.env', '/index.html%00.js', '/%2e%2e%5c%2e%2e%5c.env']) {
    const out = await raw(p);
    check(`no server file comes back for ${p}`, out && !secretsLeak.test(out), out ? out.split('\r\n')[0] : 'no answer');
  }
  const home = await raw('/');
  for (const h of ['content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy']) {
    check(`the site sends the ${h} header`, new RegExp(`^${h}:`, 'im').test(home), home.split('\r\n')[0]);
  }
  const gv = await raw('/google<script>alert(1)</script>.html');
  check('the Google-verification route does not echo HTML', !gv.includes('<script>'));
  prod.kill();
}

try {
  await main();
} catch (err) {
  failed++;
  console.log(`  FAIL  the test itself stopped: ${err.message}`);
} finally {
  await cleanup().catch(e => console.log('cleanup error:', e.message));
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failures.length) console.log('Holes:\n - ' + failures.join('\n - '));
  process.exit(failed ? 1 : 0);
}
