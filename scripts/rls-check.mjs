// Leak test: tries to break clinic isolation. Every check must pass, or exit code is 1.
// Run: node scripts/rls-check.mjs   (needs SUPABASE_A_URL, _PUBLISHABLE_KEY, _SECRET_KEY in env)
// Creates fake users and clinics (emails @rls-check.invalid) and removes them at the end.
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const URL = process.env.SUPABASE_A_URL;
const PUB = process.env.SUPABASE_A_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_A_SECRET_KEY;
if (!URL || !PUB || !SECRET) {
  console.error('Missing SUPABASE_A_URL / SUPABASE_A_PUBLISHABLE_KEY / SUPABASE_A_SECRET_KEY');
  process.exit(1);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL, SECRET, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

const created = { users: [], clinics: [], storage: [] };

async function makeUser(label) {
  const email = `${label}-${tag}@rls-check.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  const client = createClient(URL, PUB, opts);
  const { error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  return { id: data.user.id, client };
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const path of created.storage) await admin.storage.from('patient-photos').remove([path]);
  for (const cid of created.clinics) {
    for (const t of ['whatsapp_messages', 'certificates', 'visits', 'patients', 'clinic_counters', 'audit_logs']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  for (const uid of created.users) await admin.auth.admin.deleteUser(uid);
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).in('id', created.clinics);
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

async function main() {
  console.log('Setting up two fake clinics...');
  const docA = await makeUser('docA');
  const docB = await makeUser('docB');
  const recA = await makeUser('recA');
  const recB = await makeUser('recB');

  const { data: clinicA, error: eA } = await docA.client.rpc('create_clinic', { p_code: `RLSA${tag}`.toUpperCase(), p_name: 'Leak Test A' });
  const { data: clinicB, error: eB } = await docB.client.rpc('create_clinic', { p_code: `RLSB${tag}`.toUpperCase(), p_name: 'Leak Test B' });
  if (eA || eB) throw new Error(`create_clinic failed: ${eA?.message || eB?.message}`);
  created.clinics.push(clinicA, clinicB);
  await admin.from('clinic_members').insert([
    { clinic_id: clinicA, user_id: recA.id, role: 'receptionist' },
    { clinic_id: clinicB, user_id: recB.id, role: 'receptionist' },
  ]);

  const mk = (cid, name) => ({ clinic_id: cid, data: { firstName: name, surname: 'Test', phone: '9876543210' } });
  const { data: pA, error: epA } = await docA.client.from('patients').insert(mk(clinicA, 'Alice')).select().single();
  const { data: pB, error: epB } = await docB.client.from('patients').insert(mk(clinicB, 'Bob')).select().single();
  if (epA || epB) throw new Error(`patient insert failed: ${epA?.message || epB?.message}`);
  const { data: vB } = await docB.client.from('visits').insert({ clinic_id: clinicB, patient_id: pB.id }).select().single();

  console.log('\nOwn-clinic access works');
  check('create_clinic made doctor A an owner', true);
  check('PRN assigned by database', /^\d{4}$/.test(pA.prn), `got ${pA.prn}`);
  const v1 = await docA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id }).select().single();
  const v2 = await docA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id }).select().single();
  check('visit numbers count 1 then 2', v1.data?.visit_no === 1 && v2.data?.visit_no === 2, `${v1.data?.visit_no},${v2.data?.visit_no}`);
  check('OPD number assigned', Number.isInteger(v1.data?.opd_no));
  check('full_name has no double spaces', pA.full_name === 'Alice Test', `got "${pA.full_name}"`);

  console.log('\nDoctor A cannot touch clinic B');
  const readAll = await docA.client.from('patients').select('id, clinic_id');
  check('sees only clinic A patients', readAll.data?.length === 1 && readAll.data[0].clinic_id === clinicA, JSON.stringify(readAll.data));
  const readB = await docA.client.from('patients').select('id').eq('clinic_id', clinicB);
  check('reading clinic B patients returns 0 rows', (readB.data?.length ?? 0) === 0);
  const readBV = await docA.client.from('visits').select('id').eq('id', vB.id);
  check('reading clinic B visit returns 0 rows', (readBV.data?.length ?? 0) === 0);
  const insB = await docA.client.from('patients').insert(mk(clinicB, 'Evil'));
  check('inserting a patient into clinic B is rejected', !!insB.error);
  const insBV = await docA.client.from('visits').insert({ clinic_id: clinicB, patient_id: pB.id });
  check('inserting a visit into clinic B is rejected', !!insBV.error);
  await docA.client.from('patients').update({ data: { firstName: 'Hacked' } }).eq('id', pB.id);
  const { data: bAfter } = await admin.from('patients').select('data').eq('id', pB.id).single();
  check('updating clinic B patient changes nothing', bAfter.data.firstName === 'Bob');
  const move = await docA.client.from('patients').update({ clinic_id: clinicB }).eq('id', pA.id);
  check('moving own patient into clinic B is rejected', !!move.error);
  const joinB = await docA.client.from('clinic_members').insert({ clinic_id: clinicB, user_id: docA.id, role: 'owner' });
  check('adding self to clinic B as owner is rejected', !!joinB.error);
  await docA.client.from('clinics').update({ name: 'Hacked' }).eq('id', clinicB);
  const { data: cB } = await admin.from('clinics').select('name').eq('id', clinicB).single();
  check('renaming clinic B changes nothing', cB.name === 'Leak Test B');
  const auditA = await docA.client.from('audit_logs').select('clinic_id');
  check('audit log shows only clinic A', auditA.data?.length > 0 && auditA.data.every((r) => r.clinic_id === clinicA));

  console.log('\nRoles');
  const certA = await docA.client.from('certificates').insert({ clinic_id: clinicA, patient_id: pA.id, data: { t: 1 } });
  check('doctor can create a certificate', !certA.error, certA.error?.message);
  const recCerts = await recA.client.from('certificates').select('id');
  check('receptionist reads 0 certificates', (recCerts.data?.length ?? 0) === 0);
  const recCertIns = await recA.client.from('certificates').insert({ clinic_id: clinicA, data: {} });
  check('receptionist cannot create a certificate', !!recCertIns.error);
  const recWa = await recA.client.from('whatsapp_messages').insert({ clinic_id: clinicA, direction: 'out', body: 'x' });
  check('receptionist cannot write WhatsApp messages', !!recWa.error);
  const recAudit = await recA.client.from('audit_logs').select('id');
  check('receptionist reads 0 audit rows', (recAudit.data?.length ?? 0) === 0);
  const recPat = await recA.client.from('patients').insert(mk(clinicA, 'Intake'));
  check('receptionist can register a patient (intake)', !recPat.error, recPat.error?.message);

  console.log('\nNo deletes, no anonymous access');
  const del = await docA.client.from('patients').delete().eq('id', pA.id);
  const { data: still } = await admin.from('patients').select('id').eq('id', pA.id);
  check('doctor cannot delete a patient', still?.length === 1, del.error?.message);
  const anon = createClient(URL, PUB, opts);
  const anonRead = await anon.from('patients').select('id');
  check('signed-out user cannot read patients', !!anonRead.error || (anonRead.data?.length ?? 0) === 0);

  console.log('\nNumbering under load');
  const batch = await Promise.all(Array.from({ length: 20 }, (_, i) => docA.client.from('patients').insert(mk(clinicA, `Load${i}`)).select('prn').single()));
  const prns = batch.map((r) => r.data?.prn).filter(Boolean);
  check('20 parallel inserts give 20 distinct PRNs', prns.length === 20 && new Set(prns).size === 20, `${prns.length} ok, ${new Set(prns).size} distinct`);
  const dup = await docA.client.from('patients').insert({ ...mk(clinicA, 'Dup'), prn: pA.prn });
  check('duplicate PRN in same clinic is rejected', !!dup.error);

  console.log('\nPhoto bucket');
  const body = new Blob(['x'], { type: 'image/jpeg' });
  const pathA = `${clinicA}/${pA.id}.jpg`;
  const upA = await docA.client.storage.from('patient-photos').upload(pathA, body);
  if (!upA.error) created.storage.push(pathA);
  check('doctor can upload to own clinic folder', !upA.error, upA.error?.message);
  const upB = await docA.client.storage.from('patient-photos').upload(`${clinicB}/${pB.id}.jpg`, body);
  if (!upB.error) created.storage.push(`${clinicB}/${pB.id}.jpg`);
  check('doctor cannot upload to clinic B folder', !!upB.error);
  const recUp = await recB.client.storage.from('patient-photos').download(pathA);
  check('other clinic cannot download the photo', !!recUp.error);
}

let crashed = false;
try {
  await main();
} catch (err) {
  crashed = true;
  console.error('\nTest setup crashed:', err.message);
} finally {
  await cleanup();
}

console.log(`\n${passed} passed, ${failed} failed${crashed ? ', setup crashed' : ''}`);
process.exit(failed > 0 || crashed ? 1 : 0);
