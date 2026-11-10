// End-to-end test of the old-data import. Every check must pass, or exit code is 1.
// Run: npx -p node@22 node scripts/import-legacy-check.mjs [real-clinic-file.json]
//   (needs SUPABASE_A_URL, _PUBLISHABLE_KEY, _SECRET_KEY in env; Node 22 because the importer needs it)
//
// What it proves, using fake people (emails @import-check.invalid) that are removed at the end:
//   1. A wrong email, an unconfirmed owner, or a missing --owner-email: the import refuses and writes nothing.
//   2. A dry run with the right email writes nothing.
//   3. The real import with the right email puts in every patient and visit, keeping the old PRNs.
//   4. The owner, signed in the normal way, sees exactly all of it; a stranger in another clinic sees none.
//   5. Running the import again adds nothing (safe to repeat).
//   6. Changes made in the old app later: without --update they are not applied (new records still are); with --update
//      only the changed records are overwritten, untouched ones are not written at all, and a repeat changes nothing.
//   7. After the import a new patient gets the next free PRN, never one already used.
// With a file argument it uses that real file (so the real data is checked too); without one it makes fake people.
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

const created = { users: [], clinics: [], emails: [] };

async function makeUser(label, { confirmed = true, signIn = true } = {}) {
  const email = `${label}-${tag}@import-check.invalid`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: confirmed });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  created.users.push(data.user.id);
  created.emails.push(email);
  let client = null;
  if (signIn) {
    // Let the fake person in, like a real one after they enter their PIN (migration 0010).
    const { error: eAct } = await admin.from('access_pins').upsert({ email, activated_user_id: data.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
    if (eAct) throw new Error(`activate ${label}: ${eAct.message}`);
    client = createClient(URL, PUB, opts);
    const { error: e2 } = await client.auth.signInWithPassword({ email, password });
    if (e2) throw new Error(`signIn ${label}: ${e2.message}`);
  }
  return { id: data.user.id, email, client };
}

async function cleanup() {
  console.log('\nCleaning up fake data...');
  for (const cid of created.clinics) {
    for (const t of ['certificates', 'visits', 'patients', 'sheet_row_deletions', 'clinic_sheets', 'clinic_counters', 'audit_logs']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinic_members').delete().eq('clinic_id', cid);
    await admin.from('hosted_clinics').delete().eq('clinic_id', cid);
    await admin.from('clinics').delete().eq('id', cid);
  }
  if (created.emails.length) await admin.from('access_pins').delete().in('email', created.emails);
  await admin.from('access_pins').delete().like('email', '%@import-check.invalid');
  for (const uid of created.users) await admin.auth.admin.deleteUser(uid);
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).in('id', created.clinics.length ? created.clinics : ['00000000-0000-0000-0000-000000000000']);
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}

// ---- the old data: a real file if given, otherwise fake people in the old shape ----
function fakeFile() {
  const patients = [];
  const visits = [];
  for (let i = 1; i <= 6; i++) {
    const id = `old-pat-${i}`;
    patients.push({ id, prn: String(100 + i).padStart(4, '0'), title: 'Mr.', firstName: `Test${i}`, middleName: '', surname: 'Person', gender: 'Male', age: 30 + i, ageUnit: 'Years', phone: '9876543210', city: 'Pune', registeredDate: '2026-10-01', registeredTime: '10:00' });
    for (let v = 1; v <= (i === 1 ? 4 : 1); v++) {
      visits.push({ id: `old-vis-${i}-${v}`, patientId: id, prn: String(100 + i).padStart(4, '0'), visitNo: v, date: `2026-10-0${v}`, time: '10:30', status: 'Completed', symptoms: [], prescriptions: [], vitals: {}, feesCharged: 300 });
    }
  }
  return { patients, visits, certificates: [] };
}

const realFile = process.argv[2];
const legacy = realFile ? JSON.parse(fs.readFileSync(realFile, 'utf8')) : fakeFile();
const dummy = p => ['pat-001', 'pat-002', 'pat-003'].includes(String(p?.id || '').toLowerCase()) || String(p?.prn || '').toLowerCase().startsWith('peace2609/');
const goodPatients = (legacy.patients || []).filter(p => p && !dummy(p) && p.id);
const goodIds = new Set(goodPatients.map(p => String(p.id)));
const goodVisits = (legacy.visits || []).filter(v => v?.id && goodIds.has(String(v.patientId)));
const expectPatients = goodPatients.length;
const expectVisits = goodVisits.length;
const oldPrns = new Set(goodPatients.map(p => String(p.prn).trim().toLowerCase()).filter(Boolean));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-check-'));
const dataFile = path.join(dir, 'clinic.json');
fs.writeFileSync(dataFile, JSON.stringify(legacy), { mode: 0o600 });

// The importer needs Node 22 (strips TypeScript types). Use this Node if it is 22+, otherwise fetch 22 via npx.
function runImport(code, extraArgs) {
  const base = ['--experimental-strip-types', 'scripts/import-legacy.mjs', dataFile, '--clinic', code, ...extraArgs];
  const r = Number(process.versions.node.split('.')[0]) >= 22
    ? spawnSync(process.execPath, base, { encoding: 'utf8', env: process.env })
    : spawnSync('npx', ['-y', '-p', 'node@22.23.4', 'node', ...base], { encoding: 'utf8', env: process.env });
  return { code: r.status, out: `${r.stdout || ''}\n${r.stderr || ''}` };
}

async function countRows(client, table, cid) {
  const { count, error } = await client.from(table).select('id', { count: 'exact', head: true }).eq('clinic_id', cid);
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

async function main() {
  console.log(`Old data used: ${realFile ? 'REAL file' : 'fake people'} (${expectPatients} patients, ${expectVisits} visits)`);
  const owner = await makeUser('owner');
  const stranger = await makeUser('stranger');
  const unconf = await makeUser('unconf', { confirmed: false, signIn: false });

  const codeMain = `IMPCHK${tag}`.toUpperCase();
  const codeUnconf = `IMPUNC${tag}`.toUpperCase();
  const codeStranger = `IMPSTR${tag}`.toUpperCase();

  const { data: clinicMain, error: e1 } = await owner.client.rpc('create_clinic', { p_code: codeMain, p_name: 'Import Check' });
  const { data: clinicStr, error: e2 } = await stranger.client.rpc('create_clinic', { p_code: codeStranger, p_name: 'Stranger Clinic' });
  if (e1 || e2) throw new Error(`create_clinic failed: ${e1?.message || e2?.message}`);
  created.clinics.push(clinicMain, clinicStr);

  // A clinic whose owner never confirmed their email (made directly, as such a person cannot sign in).
  const { data: cu, error: e3 } = await admin.from('clinics').insert({ code: codeUnconf, name: 'Unconfirmed' }).select('id').single();
  if (e3) throw new Error(`unconfirmed clinic: ${e3.message}`);
  created.clinics.push(cu.id);
  await admin.from('hosted_clinics').insert({ clinic_id: cu.id });
  await admin.from('clinic_members').insert({ clinic_id: cu.id, user_id: unconf.id, role: 'owner' });

  console.log('\nRefusals: nothing may be written');
  let r = runImport(codeMain, ['--owner-email', 'someone.else@import-check.invalid']);
  check('wrong owner email is refused', r.code !== 0 && /Stopped/.test(r.out), r.out.slice(-200));
  check('wrong email wrote 0 patients', (await countRows(admin, 'patients', clinicMain)) === 0);
  r = runImport(codeMain, []);
  check('real import without --owner-email is refused', r.code !== 0);
  check('missing email wrote 0 patients', (await countRows(admin, 'patients', clinicMain)) === 0);
  r = runImport(codeUnconf, ['--owner-email', unconf.email]);
  check('owner with an unconfirmed email is refused', r.code !== 0 && /NOT confirmed/.test(r.out), r.out.slice(-200));
  check('unconfirmed wrote 0 patients', (await countRows(admin, 'patients', cu.id)) === 0);
  r = runImport(codeMain, ['--owner-email', stranger.email]);
  check('another real user\'s email (not this clinic\'s owner) is refused', r.code !== 0);

  console.log('\nDry run with the right email');
  r = runImport(codeMain, ['--dry-run', '--owner-email', owner.email]);
  check('dry run succeeds and says same email, confirmed', r.code === 0 && /same email, confirmed/.test(r.out), r.out.slice(-200));
  check('dry run wrote 0 patients', (await countRows(admin, 'patients', clinicMain)) === 0);

  console.log('\nReal import with the right email');
  r = runImport(codeMain, ['--owner-email', owner.email]);
  check('import exits OK', r.code === 0, r.out.slice(-400));
  const pAll = await countRows(admin, 'patients', clinicMain);
  const vAll = await countRows(admin, 'visits', clinicMain);
  check(`all ${expectPatients} patients are in the database`, pAll === expectPatients, `got ${pAll}`);
  check(`all ${expectVisits} visits are in the database`, vAll === expectVisits, `got ${vAll}`);

  console.log('\nThe owner signs in and looks');
  const ownerPatients = await countRows(owner.client, 'patients', clinicMain);
  const ownerVisits = await countRows(owner.client, 'visits', clinicMain);
  check('owner sees every patient', ownerPatients === expectPatients, `got ${ownerPatients}`);
  check('owner sees every visit', ownerVisits === expectVisits, `got ${ownerVisits}`);
  const prns = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await owner.client.from('patients').select('prn, full_name').eq('clinic_id', clinicMain).range(from, from + 999);
    if (error) throw new Error(error.message);
    prns.push(...data);
    if (data.length < 1000) break;
  }
  const keptPrns = prns.filter(p => oldPrns.has(String(p.prn).trim().toLowerCase())).length;
  check('old PRN numbers were kept', keptPrns === oldPrns.size, `${keptPrns} of ${oldPrns.size}`);
  check('no patient name has a double space', prns.every(p => !/\s{2,}/.test(p.full_name || '')));

  console.log('\nA stranger cannot see it');
  check('stranger sees 0 of the owner\'s patients', (await countRows(stranger.client, 'patients', clinicMain)) === 0);
  check('stranger sees 0 of the owner\'s visits', (await countRows(stranger.client, 'visits', clinicMain)) === 0);
  const strAll = await stranger.client.from('patients').select('id', { count: 'exact', head: true });
  check('stranger sees 0 patients overall (own clinic is empty)', (strAll.count ?? 0) === 0);

  console.log('\nSafe to repeat, and new patients carry on after the old ones');
  r = runImport(codeMain, ['--owner-email', owner.email]);
  check('second import exits OK', r.code === 0, r.out.slice(-300));
  check('second import added no patients', (await countRows(admin, 'patients', clinicMain)) === expectPatients);
  check('second import added no visits', (await countRows(admin, 'visits', clinicMain)) === expectVisits);
  console.log('\nThe doctor keeps working in the old app: a later change, and a later copy');
  const p1 = goodPatients[0];
  const v1o = goodVisits.find(v => String(v.patientId) === String(p1.id));
  const untouched = goodPatients[1];
  const maxPrn = Math.max(...goodPatients.map(p => parseInt(String(p.prn).replace(/\D/g, ''), 10)).filter(Number.isFinite));
  const newPatient = { id: `old-new-${tag}`, prn: String(maxPrn + 1).padStart(4, '0'), title: 'Mrs.', firstName: 'Later', middleName: '', surname: 'Arrival', gender: 'Female', age: 40, ageUnit: 'Years', phone: '9000000001', registeredDate: '2026-11-10', registeredTime: '09:00' };
  const newVisit = { id: `old-newvis-${tag}`, patientId: newPatient.id, prn: newPatient.prn, visitNo: 1, date: '2026-11-10', time: '09:10', status: 'Completed', symptoms: [], prescriptions: [], vitals: {}, feesCharged: 300 };
  const changed = JSON.parse(JSON.stringify(legacy));
  changed.patients.find(p => String(p.id) === String(p1.id)).phone = '9111111111';
  changed.visits.find(v => v.id === v1o.id).doctorNotes = `changed-in-old-${tag}`;
  changed.patients.push(newPatient);
  changed.visits.push(newVisit);
  fs.writeFileSync(dataFile, JSON.stringify(changed), { mode: 0o600 });

  const rowOf = async id => (await admin.from('patients').select('id, updated_at, data').eq('clinic_id', clinicMain).eq('prn', id).single()).data;
  const untouchedBefore = await rowOf(untouched.prn);
  const phoneBefore = (await rowOf(p1.prn)).data.phone;

  r = runImport(codeMain, ['--owner-email', owner.email]);
  check('without --update the import still exits OK', r.code === 0, r.out.slice(-300));
  check('without --update the new patient and visit are added', (await countRows(admin, 'patients', clinicMain)) === expectPatients + 1 && (await countRows(admin, 'visits', clinicMain)) === expectVisits + 1);
  check('without --update the changed phone is NOT overwritten', (await rowOf(p1.prn)).data.phone === phoneBefore);

  r = runImport(codeMain, ['--owner-email', owner.email, '--update']);
  check('with --update the import exits OK', r.code === 0, r.out.split('\n').filter(l => /rror|Stopped|violat|update/.test(l)).slice(-3).join(' / '));
  const after = await rowOf(p1.prn);
  check('with --update the changed phone is now the new one', after.data.phone === '9111111111', `got ${after.data.phone}`);
  const visitAfter = (await admin.from('visits').select('notes').eq('clinic_id', clinicMain).eq('patient_id', after.id).order('visit_no')).data;
  check('with --update the changed visit note is now the new one', visitAfter.some(v => JSON.stringify(v.notes).includes(`changed-in-old-${tag}`)));
  const untouchedAfter = await rowOf(untouched.prn);
  check('a patient that did not change was not written at all', untouchedAfter.updated_at === untouchedBefore.updated_at);
  check('counts are unchanged by --update (no duplicates)', (await countRows(admin, 'patients', clinicMain)) === expectPatients + 1 && (await countRows(admin, 'visits', clinicMain)) === expectVisits + 1);
  check('the owner sees the updated phone when signed in', (await owner.client.from('patients').select('data').eq('clinic_id', clinicMain).eq('prn', p1.prn).single()).data?.data?.phone === '9111111111');
  const a1 = (await rowOf(p1.prn)).updated_at;
  r = runImport(codeMain, ['--owner-email', owner.email, '--update']);
  check('repeating --update changes nothing', r.code === 0 && (await rowOf(p1.prn)).updated_at === a1);
  check('stranger still sees 0 after the update', (await countRows(stranger.client, 'patients', clinicMain)) === 0);

  const np = await owner.client.from('patients').insert({ clinic_id: clinicMain, data: { firstName: 'New', surname: 'Patient' } }).select('prn').single();
  check('a new patient gets a PRN', !np.error && !!np.data?.prn, np.error?.message || '');
  check('new PRN is not one of the imported PRNs', !oldPrns.has(String(np.data?.prn).trim().toLowerCase()), `got ${np.data?.prn}`);
  console.log(`  (info) new patient PRN after import: ${np.data?.prn}`);
}

try {
  await main();
} catch (e) {
  failed++;
  console.log(`  FAIL  unexpected error: ${e.message}`);
} finally {
  await cleanup();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
