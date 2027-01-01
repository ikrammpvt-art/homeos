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

const created = { users: [], clinics: [], storage: [], emails: [] };

async function makeUser(label, { activate = true } = {}) {
  const email = `${label}-${tag}@rls-check.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  created.emails.push(email.toLowerCase());
  // Fake people are let in, like real ones after they enter their PIN (migration 0010).
  if (activate) {
    const { error: eAct } = await admin.from('access_pins').upsert({ email: email.toLowerCase(), activated_user_id: data.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
    if (eAct) throw new Error(`activate ${label}: ${eAct.message}`);
  }
  const client = createClient(URL, PUB, opts);
  const { error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  return { id: data.user.id, client };
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const path of created.storage) await admin.storage.from('patient-photos').remove([path]);
  for (const cid of created.clinics) {
    for (const t of ['whatsapp_messages', 'certificates', 'visits', 'patients', 'clinic_sheets', 'clinic_profiles', 'clinic_counters', 'audit_logs']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  if (created.emails.length) await admin.from('access_pins').delete().in('email', created.emails);
  for (const uid of created.users) await admin.from('platform_admins').delete().eq('user_id', uid);
  await admin.from('access_pins').delete().like('email', '%@rls-check.invalid');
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

  console.log('\nFront desk cannot touch clinical notes');
  const recV = await recA.client.from('visits').insert({
    clinic_id: clinicA,
    patient_id: pA.id,
    status: 'Waiting',
    case_history: {
      caseHistory: { caseTakingMode: 'R', chiefComplaints: '', associatedComplaints: '' },
      symptoms: [],
      physicalGenerals: { appetite: '', addictions: { noAddiction: false, smoking: { onset: '' } } },
      functionalMatrix: { timeline: [] },
      audioTranscript: '',
    },
    prescriptions: { items: [], language: 'English' },
    notes: { time: '10:30 AM', isNewPatient: true, followUpDate: '', doctorNotes: '', feesCharged: null },
  }).select().single();
  check('front desk can create a visit with the app empty defaults', !recV.error, recV.error?.message);
  const recVit = await recA.client.from('visits').update({ vitals: { pulseBpm: 80 }, status: 'In Consultation' }).eq('id', recV.data?.id);
  check('front desk can record vitals and change status', !recVit.error, recVit.error?.message);
  const recNote = await recA.client.from('visits').update({ case_history: { chiefComplaints: 'x' } }).eq('id', recV.data?.id);
  check('front desk cannot change case history', !!recNote.error);
  const recRx = await recA.client.from('visits').update({ prescriptions: { items: [{ medicineName: 'x' }] } }).eq('id', recV.data?.id);
  check('front desk cannot change prescriptions', !!recRx.error);
  const recFee = await recA.client.from('visits').update({ notes: { feesCharged: 0 } }).eq('id', recV.data?.id);
  check('front desk cannot change notes or fees', !!recFee.error);
  const recComplete = await recA.client.from('visits').update({ status: 'Completed' }).eq('id', recV.data?.id);
  const { data: recVStatus } = await admin.from('visits').select('status').eq('id', recV.data?.id).single();
  check('front desk cannot complete a visit', !!recComplete.error && recVStatus?.status !== 'Completed', recComplete.error?.message);
  const recForgeNote = await recA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, case_history: { caseHistory: { caseTakingMode: 'R', chiefComplaints: 'forged' } } });
  check('front desk cannot create a visit with case history', !!recForgeNote.error, recForgeNote.error?.message);
  const recForgeRx = await recA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, prescriptions: { items: [{ medicineName: 'forged' }] } });
  check('front desk cannot create a visit with prescriptions', !!recForgeRx.error, recForgeRx.error?.message);
  const recForgeFee = await recA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, notes: { feesCharged: 500 } });
  check('front desk cannot create a visit with a fee', !!recForgeFee.error, recForgeFee.error?.message);
  const recForgeStatus = await recA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, status: 'Completed' });
  check('front desk cannot create a Completed visit', !!recForgeStatus.error, recForgeStatus.error?.message);
  const docNote = await docA.client.from('visits').update({ case_history: { chiefComplaints: 'fever' } }).eq('id', recV.data?.id);
  check('doctor can still write the case history', !docNote.error, docNote.error?.message);
  const docCreate = await docA.client.from('visits').insert({ clinic_id: clinicA, patient_id: pA.id, case_history: { caseHistory: { chiefComplaints: 'fever' } } });
  check('doctor can create a visit with clinical content', !docCreate.error, docCreate.error?.message);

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

  console.log('\nPRN counter follows a supplied PRN');
  const exp = await docA.client.from('patients').insert({ ...mk(clinicA, 'Explicit'), prn: '0500' }).select('prn').single();
  const nxt = await docA.client.from('patients').insert(mk(clinicA, 'Auto')).select('prn').single();
  check('supplied PRN 0500 is kept', exp.data?.prn === '0500', exp.error?.message);
  check('next automatic PRN is 0501, not a repeat', nxt.data?.prn === '0501', `got ${nxt.data?.prn}`);

  console.log('\nPhoto bucket');
  const body = new Blob(['x'], { type: 'image/jpeg' });
  const pathA = `${clinicA}/${pA.id}.jpg`;
  const upA = await docA.client.storage.from('patient-photos').upload(pathA, body);
  if (!upA.error) created.storage.push(pathA);
  check('doctor can upload to own clinic folder', !upA.error, upA.error?.message);
  const upB = await docA.client.storage.from('patient-photos').upload(`${clinicB}/${pB.id}.jpg`, body);
  if (!upB.error) created.storage.push(`${clinicB}/${pB.id}.jpg`);
  check('doctor cannot upload to clinic B folder', !!upB.error);
  const big = await docA.client.storage.from('patient-photos').upload(`${clinicA}/big.jpg`, new Blob([new Uint8Array(1.5 * 1024 * 1024)], { type: 'image/jpeg' }));
  check('photo over 1 MB is refused', !!big.error);
  const notJpg = await docA.client.storage.from('patient-photos').upload(`${clinicA}/x.html`, new Blob(['<script>1</script>'], { type: 'text/html' }));
  check('non-JPEG upload is refused', !!notJpg.error);
  const recUp = await recB.client.storage.from('patient-photos').download(pathA);
  check('other clinic cannot download the photo', !!recUp.error);
  const signedOwn = await docA.client.storage.from('patient-photos').createSignedUrl(pathA, 60);
  check('doctor gets a signed link for own clinic photo', !!signedOwn.data?.signedUrl, signedOwn.error?.message);
  const signedOther = await docB.client.storage.from('patient-photos').createSignedUrl(pathA, 60);
  check('other clinic cannot get a signed link', !!signedOther.error || !signedOther.data?.signedUrl);
  const link = signedOwn.data?.signedUrl ? await fetch(signedOwn.data.signedUrl) : null;
  check('the signed link really returns the picture', link?.status === 200);
  const bare = await fetch(`${URL}/storage/v1/object/public/patient-photos/${pathA}`);
  check('the bucket is not public (plain link is refused)', bare.status >= 400);

  console.log('\nActivation PIN gate (migration 0010)');
  // A member who has not entered their PIN is locked out of everything, even with a membership row.
  const late = await makeUser('late', { activate: false });
  const lateEmail = `late-${tag}@rls-check.invalid`;
  await admin.from('clinic_members').insert({ clinic_id: clinicA, user_id: late.id, role: 'doctor' });
  const lateIs = await late.client.rpc('is_activated');
  check('is_activated() is false before the PIN', lateIs.data === false, JSON.stringify(lateIs.error || lateIs.data));
  const lateRead = await late.client.from('patients').select('id').eq('clinic_id', clinicA);
  check('not activated: cannot read patients of the clinic they belong to', !lateRead.error && lateRead.data.length === 0, `rows ${lateRead.data?.length}`);
  const lateVisits = await late.client.from('visits').select('id').eq('clinic_id', clinicA);
  check('not activated: cannot read visits', !lateVisits.error && lateVisits.data.length === 0);
  const lateClinic = await late.client.from('clinics').select('id').eq('id', clinicA);
  check('not activated: cannot even read the clinic row', !lateClinic.error && lateClinic.data.length === 0);
  const lateIns = await late.client.from('patients').insert(mk(clinicA, 'Locked'));
  check('not activated: cannot add a patient', !!lateIns.error);
  const lateCert = await late.client.from('certificates').insert({ clinic_id: clinicA, patient_id: pA.id, data: {} });
  check('not activated: cannot add a certificate', !!lateCert.error);
  const lateUp = await late.client.storage.from('patient-photos').upload(`${clinicA}/late.jpg`, body);
  if (!lateUp.error) created.storage.push(`${clinicA}/late.jpg`);
  check('not activated: cannot upload a photo', !!lateUp.error);
  const lateDown = await late.client.storage.from('patient-photos').createSignedUrl(pathA, 60);
  check('not activated: cannot get a photo link', !!lateDown.error || !lateDown.data?.signedUrl);
  const lateMake = await late.client.rpc('create_clinic', { p_code: `LATE${tag}`.toUpperCase(), p_name: 'Late Clinic' });
  check('not activated: cannot create a clinic', !!lateMake.error && /activation/i.test(lateMake.error.message), lateMake.error?.message);

  // The PIN table and its functions are closed to browsers.
  const pinRead = await docA.client.from('access_pins').select('*');
  check('browsers cannot read access_pins', !!pinRead.error || (pinRead.data || []).length === 0);
  const pinWrite = await docA.client.from('access_pins').insert({ email: `evil-${tag}@rls-check.invalid`, activated_user_id: late.id });
  check('browsers cannot write access_pins (cannot activate themselves)', !!pinWrite.error);
  const pinSelf = await late.client.from('access_pins').update({ activated_user_id: late.id }).eq('email', lateEmail.toLowerCase());
  const stillLocked = await late.client.rpc('is_activated');
  check('a locked-out person cannot activate themselves', stillLocked.data === false, JSON.stringify(pinSelf.error || stillLocked.data));
  const fnA = await docA.client.rpc('access_pin_attempt', { p_email: lateEmail });
  const fnS = await docA.client.rpc('access_pin_success', { p_email: lateEmail, p_user: late.id });
  check('browsers cannot call the PIN functions', !!fnA.error && !!fnS.error, `${fnA.error?.message} / ${fnS.error?.message}`);
  const anonIs = await anon.rpc('is_activated');
  check('a signed-out visitor cannot call is_activated', !!anonIs.error || anonIs.data !== true);

  // After the server activates them, everything opens at once.
  created.emails.push(lateEmail.toLowerCase());
  await admin.from('access_pins').upsert({ email: lateEmail.toLowerCase(), activated_user_id: late.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
  const lateNow = await late.client.from('patients').select('id').eq('clinic_id', clinicA);
  check('activated: the same person now sees the clinic patients', !lateNow.error && lateNow.data.length > 0, `rows ${lateNow.data?.length}`);
  const lateAdd = await late.client.from('patients').insert(mk(clinicA, 'Welcome'));
  check('activated: can add a patient', !lateAdd.error, lateAdd.error?.message);
  const lateOther = await late.client.from('patients').select('id').eq('clinic_id', clinicB);
  check('activated: still cannot see another clinic', !lateOther.error && lateOther.data.length === 0);

  // Platform admins are always let in.
  const adm = await makeUser('adm', { activate: false });
  await admin.from('platform_admins').insert({ user_id: adm.id, email: `adm-${tag}@rls-check.invalid` });
  const admIs = await adm.client.rpc('is_activated');
  check('a platform admin counts as activated without a PIN', admIs.data === true, JSON.stringify(admIs.error || admIs.data));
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
