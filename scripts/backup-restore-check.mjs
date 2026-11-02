// The restore test: makes a fake clinic with data, backs it up (encrypted), DELETES it from Supabase,
// restores it from the backup, and checks that everything came back the same. Every check must pass.
//   set -a; . ./.env; set +a; npx -p node@22 node scripts/backup-restore-check.mjs
// Only the fake clinic (@backup-check.invalid) is touched. A backup you have never restored is only a hope.
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { exportAll, encryptBackup, decryptBackup, restoreBackup, generateKeyPair } from './backup-lib.mjs';

const { SUPABASE_A_URL: url, SUPABASE_A_PUBLISHABLE_KEY: PUB, SUPABASE_A_SECRET_KEY: secret } = process.env;
if (!url || !PUB || !secret) {
  console.error('Missing SUPABASE_A_URL / SUPABASE_A_PUBLISHABLE_KEY / SUPABASE_A_SECRET_KEY');
  process.exit(1);
}
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secret, opts);
const tag = crypto.randomBytes(3).toString('hex');
const password = crypto.randomBytes(16).toString('hex') + 'Aa1!';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name} ${detail}`); }
}

const state = { userId: null, clinicId: null, photoPath: null };

async function wipe() {
  const cid = state.clinicId;
  if (cid) {
    for (const t of ['visits', 'certificates', 'patients', 'clinic_sheets', 'clinic_counters', 'audit_logs', 'clinic_members', 'hosted_clinics']) {
      await admin.from(t).delete().eq('clinic_id', cid);
    }
    await admin.from('clinics').delete().eq('id', cid);
    const { data: files } = await admin.storage.from('patient-photos').list(cid);
    if (files?.length) await admin.storage.from('patient-photos').remove(files.map(f => `${cid}/${f.name}`));
  }
  await admin.from('access_pins').delete().like('email', '%@backup-check.invalid');
  if (state.userId) await admin.auth.admin.deleteUser(state.userId);
}

async function main() {
  console.log('Making a fake clinic with data');
  const email = `backup-${tag}@backup-check.invalid`;
  const { data: u, error: ue } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Backup Tester' } });
  if (ue) throw new Error(ue.message);
  state.userId = u.user.id;
  // Let the fake person in, like a real one after entering their PIN (migration 0010).
  await admin.from('access_pins').upsert({ email: email.toLowerCase(), activated_user_id: u.user.id, activated_at: new Date().toISOString() }, { onConflict: 'email' });
  const doc = createClient(url, PUB, opts);
  await doc.auth.signInWithPassword({ email, password });
  const code = `BAK${tag}`.toUpperCase();
  const { data: clinicId, error: ce } = await doc.rpc('create_clinic', { p_code: code, p_name: 'Backup Test' });
  if (ce) throw new Error(ce.message);
  state.clinicId = clinicId;

  const { data: p1 } = await doc.from('patients').insert({ clinic_id: clinicId, prn: '0007', data: { firstName: 'Asha', surname: 'Patil', phone: '9876543210', city: 'Pune' } }).select().single();
  const { data: p2 } = await doc.from('patients').insert({ clinic_id: clinicId, data: { firstName: 'Ravi', surname: 'Kumar' } }).select().single();
  const { data: v1 } = await doc.from('visits').insert({ clinic_id: clinicId, patient_id: p1.id, vitals: { pulseBpm: 72 }, case_history: { caseHistory: { chiefComplaints: 'Headache' } }, prescriptions: { items: [{ medicineName: 'Arnica', potency: '30C' }] }, notes: { doctorNotes: 'note one', feesCharged: 500 } }).select().single();
  const { data: v2 } = await doc.from('visits').insert({ clinic_id: clinicId, patient_id: p1.id }).select().single();
  await doc.from('certificates').insert({ clinic_id: clinicId, patient_id: p1.id, data: { type: 'Fitness Certificate', content: 'fit' } });
  await admin.from('clinic_sheets').insert({ clinic_id: clinicId, spreadsheet_id: `FakeSheetId_${tag}_0123456789abcdefgh`, tab_name: 'Dr_Test' });
  const photoBytes = crypto.randomBytes(2000);
  state.photoPath = `${clinicId}/${crypto.randomUUID()}.jpg`;
  const up = await doc.storage.from('patient-photos').upload(state.photoPath, photoBytes, { contentType: 'image/jpeg' });
  if (up.error) throw new Error('photo upload: ' + up.error.message);

  const before = {};
  for (const t of ['clinics', 'clinic_members', 'patients', 'visits', 'certificates', 'clinic_sheets', 'clinic_counters', 'hosted_clinics']) {
    const col = t === 'clinics' ? 'id' : 'clinic_id';
    const { data } = await admin.from(t).select('*').eq(col, clinicId).order('created_at', { ascending: true, nullsFirst: true }).then(r => r.error ? admin.from(t).select('*').eq(col, clinicId) : r);
    before[t] = data;
  }

  console.log('\nBackup and encryption');
  const { backup, counts } = await exportAll({ url, secret, clinicId });
  check('the backup holds the clinic, 2 patients, 2 visits, 1 certificate, 1 photo, 1 user', counts.clinics === 1 && counts.patients === 2 && counts.visits === 2 && counts.certificates === 1 && counts.photos === 1 && counts.authUsers === 1, JSON.stringify(counts));
  check('a one-clinic backup leaves out admin-wide tables', !('platform_admins' in backup.tables) && !('admin_access_log' in backup.tables) && !('access_pins' in backup.tables) && !('suspended_users' in backup.tables));
  const keys = generateKeyPair();
  const other = generateKeyPair();
  const file = encryptBackup(Buffer.from(JSON.stringify(backup)), keys.publicKey);
  check('the file does not contain readable patient text', !file.toString('latin1').includes('Patil') && !file.toString('latin1').includes('Headache'));
  const round = JSON.parse(decryptBackup(file, keys.privateKey).toString('utf8'));
  check('the right private key opens it', round.tables.patients.length === 2 && round.createdAt === backup.createdAt);
  let wrongKeyFailed = false;
  try { decryptBackup(file, other.privateKey); } catch { wrongKeyFailed = true; }
  check('a different private key cannot open it', wrongKeyFailed);
  const tampered = Buffer.from(file);
  tampered[tampered.length - 5] ^= 0xff;
  let tamperFailed = false;
  try { decryptBackup(tampered, keys.privateKey); } catch { tamperFailed = true; }
  check('a file changed by even one byte is refused', tamperFailed);
  let notBackup = false;
  try { decryptBackup(Buffer.from('hello world, not a backup'), keys.privateKey); } catch { notBackup = true; }
  check('a random file is refused', notBackup);

  console.log('\nDelete everything of that clinic, then restore');
  await wipe();
  const gone = await admin.from('patients').select('id').eq('clinic_id', clinicId);
  const goneUser = await admin.auth.admin.getUserById(state.userId);
  check('it is really gone (rows, photo and sign-in user)', gone.data.length === 0 && !goneUser.data?.user);

  const dry = await restoreBackup(round, { url, secret, dryRun: true });
  const stillGone = await admin.from('patients').select('id').eq('clinic_id', clinicId);
  check('a dry run reports what it would add and writes nothing', dry.patients === 2 && dry.visits === 2 && stillGone.data.length === 0);

  const done = await restoreBackup(round, { url, secret });
  check('restore adds the user, patients, visits, certificate and photo', done.authUsers === 1 && done.patients === 2 && done.visits === 2 && done.certificates === 1 && done.photos === 1, JSON.stringify(done));

  const back = await admin.auth.admin.getUserById(state.userId);
  check('the sign-in user is back with the same id and email', back.data?.user?.id === state.userId && back.data.user.email === email && back.data.user.user_metadata?.full_name === 'Backup Tester');
  const { data: bc } = await admin.from('clinics').select('*').eq('id', clinicId).single();
  check('the clinic is back with the same id and code', bc?.code === code && bc.id === before.clinics[0].id);
  const { data: bm } = await admin.from('clinic_members').select('*').eq('clinic_id', clinicId);
  check('the owner is a member again', bm.length === 1 && bm[0].user_id === state.userId && bm[0].role === 'owner');
  const { data: bp } = await admin.from('patients').select('*').eq('clinic_id', clinicId);
  const asha = bp.find(p => p.id === p1.id);
  check('patients are back with the same ids, PRNs and details', bp.length === 2 && asha.prn === '0007' && asha.data.city === 'Pune' && bp.find(p => p.id === p2.id).prn === p2.prn);
  const { data: bv } = await admin.from('visits').select('*').eq('clinic_id', clinicId).order('visit_no');
  const rv1 = bv.find(v => v.id === v1.id);
  check('visits are back with the same numbers and notes', bv.length === 2 && rv1.visit_no === 1 && rv1.opd_no === v1.opd_no && rv1.notes.doctorNotes === 'note one' && rv1.vitals.pulseBpm === 72 && bv.find(v => v.id === v2.id).visit_no === 2);
  check('the original audit history came back, not just the rows the restore itself wrote', done.audit_logs === round.tables.audit_logs.length && round.tables.audit_logs.length > 0, `restored ${done.audit_logs} of ${round.tables.audit_logs.length}`);
  check('creation times were kept', new Date(rv1.created_at).getTime() === new Date(v1.created_at).getTime());
  check('the sheet link is back', (await admin.from('clinic_sheets').select('tab_name').eq('clinic_id', clinicId)).data[0]?.tab_name === 'Dr_Test');
  const { data: dl } = await admin.storage.from('patient-photos').download(state.photoPath);
  check('the photo is back, byte for byte', dl && Buffer.from(await dl.arrayBuffer()).equals(photoBytes));
  const next = await admin.from('patients').insert({ clinic_id: clinicId, data: { firstName: 'Next' } }).select('prn').single();
  check('the next automatic PRN continues after the restored ones', Number(next.data?.prn) > Number(p2.prn), `got ${next.data?.prn}`);
  await admin.from('patients').delete().eq('id', (await admin.from('patients').select('id').eq('clinic_id', clinicId).eq('data->>firstName', 'Next')).data?.[0]?.id || '00000000-0000-0000-0000-000000000000');

  console.log('\nRestoring twice');
  const again = await restoreBackup(round, { url, secret });
  const { data: bp2 } = await admin.from('patients').select('id').eq('clinic_id', clinicId);
  const { data: bv2 } = await admin.from('visits').select('id').eq('clinic_id', clinicId);
  check('a second restore adds nothing and duplicates nothing', again.patients === 0 && again.visits === 0 && again.certificates === 0 && again.authUsers === 0 && again.photos === 0 && bp2.length === 2 + 0 && bv2.length === 2, JSON.stringify(again));
}

let crashed = false;
try {
  await main();
} catch (err) {
  crashed = true;
  console.error('\nTest crashed:', err.message);
} finally {
  console.log('\nCleaning up fake data...');
  await wipe();
  const { count } = await admin.from('clinics').select('id', { count: 'exact', head: true }).eq('id', state.clinicId || '00000000-0000-0000-0000-000000000000');
  console.log(`Leftover fake clinics: ${count ?? 0}`);
}
console.log(`\n${passed} passed, ${failed} failed${crashed ? ', crashed' : ''}`);
process.exit(failed > 0 || crashed ? 1 : 0);
