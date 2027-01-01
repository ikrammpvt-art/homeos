import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Isolated Postgres checks for migrations 0028/0029: front desk can create a Waiting visit and
// record vitals/status, but cannot insert or change clinical notes, prescriptions, fees or Completed.
// Run with:
//   HOMEOS_PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node scripts/receptionist-visit-guard-check.mjs
if (!process.env.HOMEOS_PGLITE_MODULE) {
  throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
}
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vid = n => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const doctor = uid(1), desk = uid(2);

async function actor(id, role = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '' })]);
  await db.exec(`set role ${role}`);
}
const root = async () => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)");
};
async function denied(run, code, message) {
  let err = null;
  try { await run(); } catch (e) { err = e; }
  assert.ok(err, `${message} (expected ${code} but the statement succeeded)`);
  assert.ok(String(err.code) === code || String(err.message).includes(code),
    `${message} (expected ${code}, got ${err.code}: ${err.message})`);
  passed++;
}
const load = async files => {
  for (const file of files) {
    const sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql.replace('create extension if not exists pgcrypto;', ''));
  }
};

try {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `);
  await load([
    '0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql',
    '0005_prn_counter_follows_supplied.sql', '0007_security_hardening.sql', '0008_sheet_mirror.sql',
    '0010_activation_pins.sql', '0011_suspension.sql', '0013_admin_patient_directory.sql',
    '0014_admin_code_required.sql', '0015_admin_directory_overview.sql', '0016_delete_visit.sql',
    '0017_helpdesk.sql', '0018_review_fixes.sql', '0021_patient_hp_id.sql',
    '0023_doctor_clinic_profiles.sql', '0024_security_integrity.sql',
    '0025_security_function_hardening.sql', '0026_activation_pin_expiry.sql',
    '0027_ownership_guards.sql', '0028_receptionist_visit_guard.sql',
    '0029_receptionist_visit_guard_default_mode.sql',
  ]);
  check(true, 'migrations compile through 0029');

  await root();
  for (const [id, email] of [[doctor, 'doctor@example.invalid'], [desk, 'desk@example.invalid']]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, email]);
  }
  await db.query("insert into public.clinics(id,code,name) values ($1,'GUARD','Guard clinic')", [cid(1)]);
  await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(1)]);
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$2,'doctor'), ($1,$3,'receptionist')`, [cid(1), doctor, desk]);
  await db.query(`insert into public.access_pins(email,activated_user_id,activated_at)
    values ('doctor@example.invalid',$1,now()),('desk@example.invalid',$2,now())`, [doctor, desk]);
  await db.query("insert into public.patients(id,clinic_id,prn,data) values ($1,$2,'0001','{}'::jsonb)", [pid(1), cid(1)]);

  const emptyCase = {
    caseHistory: { caseTakingMode: 'R', chiefComplaints: '', associatedComplaints: '' },
    symptoms: [],
    physicalGenerals: { appetite: '', addictions: { noAddiction: false, smoking: { onset: '' } } },
    functionalMatrix: { timeline: [] },
    audioTranscript: '',
  };

  await actor(desk);
  const normal = await db.query(
    `insert into public.visits(id,clinic_id,patient_id,status,case_history,prescriptions,notes)
     values ($1,$2,$3,'Waiting',$4,$5,$6) returning id`,
    [vid(1), cid(1), pid(1), emptyCase,
     { items: [], language: 'English' },
     { time: '10:30 AM', isNewPatient: true, followUpDate: '', doctorNotes: '', feesCharged: null }],
  );
  check(normal.rows.length === 1, 'front desk can create a Waiting visit with the app empty defaults');

  await actor(desk);
  await db.query("update public.visits set vitals = '{\"pulseBpm\":\"80\"}'::jsonb, status = 'In Consultation' where id = $1", [vid(1)]);
  check(true, 'front desk can record vitals and move Waiting to In Consultation');

  for (const [label, extra] of [
    ['case history', { case_history: { caseHistory: { caseTakingMode: 'R', chiefComplaints: 'forged' } } }],
    ['case taking mode text', { case_history: { caseHistory: { caseTakingMode: 'forged notes' } } }],
    ['prescription items', { prescriptions: { items: [{ medicineName: 'forged' }] } }],
    ['prescription extra key', { prescriptions: { items: [], note: 'forged' } }],
    ['doctor notes', { notes: { doctorNotes: 'forged' } }],
    ['fee', { notes: { feesCharged: 500 } }],
  ]) {
    await actor(desk);
    await denied(async () => {
      await db.query(
        `insert into public.visits(id,clinic_id,patient_id,status,case_history,prescriptions,notes)
         values ($1,$2,$3,'Waiting',coalesce($4::jsonb,'{}'::jsonb),coalesce($5::jsonb,'{}'::jsonb),coalesce($6::jsonb,'{}'::jsonb))`,
        [vid(2), cid(1), pid(1), extra.case_history ?? null, extra.prescriptions ?? null, extra.notes ?? null],
      );
    }, '42501', `front desk cannot insert ${label}`);
  }

  await actor(desk);
  await denied(async () => {
    await db.query(`insert into public.visits(id,clinic_id,patient_id,status) values ($1,$2,$3,'Completed')`,
      [vid(2), cid(1), pid(1)]);
  }, '42501', 'front desk cannot insert a Completed visit');

  await actor(desk);
  await denied(async () => {
    await db.query("update public.visits set status = 'Completed' where id = $1", [vid(1)]);
  }, '42501', 'front desk cannot complete a visit');

  await actor(desk);
  await denied(async () => {
    await db.query("update public.visits set case_history = '{\"caseHistory\":{\"chiefComplaints\":\"x\"}}'::jsonb where id = $1", [vid(1)]);
  }, '42501', 'front desk cannot change case history');

  await actor(doctor);
  await db.query("update public.visits set case_history = '{\"caseHistory\":{\"chiefComplaints\":\"fever\"}}'::jsonb, notes = '{\"feesCharged\":500}'::jsonb, status = 'Completed' where id = $1", [vid(1)]);
  check(true, 'doctor can write clinical notes, fees and complete the visit');

  await actor(desk);
  await denied(async () => {
    await db.query("update public.visits set status = 'Waiting' where id = $1", [vid(1)]);
  }, '42501', 'front desk cannot reopen a completed visit');

  // Service-role/server imports are not blocked by the browser guard.
  await root();
  const imported = await db.query(
    `insert into public.visits(id,clinic_id,patient_id,status,case_history)
     values ($1,$2,$3,'Completed','{"caseHistory":{"chiefComplaints":"import"}}'::jsonb) returning id`,
    [vid(3), cid(1), pid(1)],
  );
  check(imported.rows.length === 1, 'service role can still import completed visits');

  console.log(`\n${passed} checks passed.`);
} finally {
  await db.close?.();
}
