import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Embedded Postgres only: never loads .env, never connects to Supabase.
// Run with: HOMEOS_PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node scripts/integrity-db-check.mjs
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vid = n => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const certId = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), other = uid(2), stranger = uid(3);
async function actor(id, role = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '' })]);
  await db.exec(`set role ${role}`);
}
const root = () => db.exec('reset role');
async function denied(run, code, message) {
  await assert.rejects(run, e => e.code === code || String(e.message).includes(code), message);
  passed++;
}
const load = async files => {
  for (const file of files) {
    let sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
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
  await load(['0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql',
    '0005_prn_counter_follows_supplied.sql', '0007_security_hardening.sql', '0008_sheet_mirror.sql',
    '0010_activation_pins.sql', '0011_suspension.sql', '0013_admin_patient_directory.sql',
    '0014_admin_code_required.sql', '0015_admin_directory_overview.sql', '0016_delete_visit.sql',
    '0017_helpdesk.sql', '0018_review_fixes.sql', '0021_patient_hp_id.sql',
    '0023_doctor_clinic_profiles.sql', '0024_security_integrity.sql',
    '0025_security_function_hardening.sql', '0026_activation_pin_expiry.sql',
    '0027_ownership_guards.sql', '0028_receptionist_visit_guard.sql',
    '0029_receptionist_visit_guard_default_mode.sql']);
  check(true, 'migrations compile through 0029');

  for (const id of [owner, other, stranger]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
  }
  for (const [n, code] of [[1, 'EXAMPLE_A'], [2, 'EXAMPLE_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$3,'owner'),($1,$4,'doctor'),($2,$4,'owner')`, [cid(1), cid(2), owner, other]);
  await db.query(`insert into public.access_pins(email,activated_user_id,activated_at)
    values ($1,$3,now()),($2,$4,now())`, [`${owner}@example.invalid`, `${other}@example.invalid`, owner, other]);

  // A signed-in stranger with no activation PIN still cannot create a clinic.
  await actor(stranger);
  await denied(() => db.query('select public.create_clinic($1,$2)', ['STRANGER1', 'Stranger']), '42501',
    'a new sign-up without a PIN cannot create a clinic');

  await actor(owner);
  await denied(() => db.query('select public.create_clinic($1,$2)', ['SECONDCLINIC', 'Second clinic']), '55000',
    'an owner cannot farm a second self-service clinic');

  await actor(other);
  await db.query('insert into public.patients(id,clinic_id,prn,data) values ($1,$2,$3,$4)',
    [pid(2), cid(2), '0001', { firstName: 'Other clinic' }]);
  await db.query("insert into public.visits(id,clinic_id,patient_id,status) values ($1,$2,$3,'Waiting')",
    [vid(2), cid(2), pid(2)]);
  await actor(owner);

  // ---------- allowed writes still work ----------
  const patient = await db.query('insert into public.patients(id,clinic_id,data) values ($1,$2,$3) returning id,prn,created_at',
    [pid(1), cid(1), { firstName: 'Example', phone: '9876543210' }]);
  check(patient.rows.length === 1 && Boolean(patient.rows[0].prn), 'owner can register a patient (PRN assigned)');
  const justNow = Date.now() - new Date(patient.rows[0].created_at).getTime();
  check(justNow >= 0 && justNow < 60_000, 'created_at is set by the database, not back-dated');

  await db.query("update public.patients set data = $1 where id = $2", [{ firstName: 'Example', phone: '9876543211' }, pid(1)]);
  check(true, 'owner can update patient demographics');

  const visit = await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status,vitals,case_history,prescriptions,notes)
    values ($1,$2,$3,current_date,$4,$5,$6,$7,$8) returning id`,
    [vid(1), cid(1), pid(1), 'Waiting', { pulse: '72' }, {}, {}, {}]);
  check(visit.rows.length === 1, 'owner can create a visit');
  await db.query("update public.visits set status = 'In Consultation', vitals = $1 where id = $2", [{ pulse: '74' }, vid(1)]);
  check(true, 'owner can update the visit status and vitals');

  await db.query('insert into public.certificates(id,clinic_id,patient_id,data) values ($1,$2,$3,$4)',
    [certId(1), cid(1), pid(1), { type: 'medical' }]);
  check(true, 'owner can create a certificate for their own patient');

  // ---------- bookkeeping columns are server-only ----------
  await denied(() => db.query(`insert into public.visits(id,clinic_id,patient_id,status,sheet_synced_at)
    values ($1,$2,$3,'Waiting',now())`, [vid(9), cid(1), pid(1)]), '42501',
    'a browser cannot set sheet_synced_at on insert');
  await denied(() => db.query("update public.visits set sheet_synced_at = now() where id = $1", [vid(1)]), '42501',
    'a browser cannot set sheet_synced_at on update');
  await denied(() => db.query(`insert into public.patients(id,clinic_id,data,created_at)
    values ($1,$2,$3,'1990-01-01')`, [pid(9), cid(1), { firstName: 'Backdated' }]), '42501',
    'a browser cannot back-date created_at on insert');
  await denied(() => db.query("update public.patients set created_at = '1990-01-01' where id = $1", [pid(1)]), '42501',
    'a browser cannot back-date created_at on update');

  // The Sheet worker (secret-key role) still can.
  await root();
  await db.query("update public.visits set sheet_synced_at = now() where id = $1", [vid(1)]);
  check(true, 'the Sheet worker can still mark a visit as copied');
  await actor(owner);

  // ---------- status and size limits ----------
  await denied(() => db.query("update public.visits set status = 'HACKED' where id = $1", [vid(1)]), '23514',
    'a visit status outside the allowed list is refused');
  const huge = 'x'.repeat(1024 * 1024 + 100);
  await denied(() => db.query('insert into public.patients(clinic_id,data) values ($1,$2)',
    [cid(1), { firstName: 'Huge', notes: huge }]), '23514',
    'a patient record over 1 MB is refused');
  await denied(() => db.query(`insert into public.visits(clinic_id,patient_id,status,notes)
    values ($1,$2,'Waiting',$3)`, [cid(1), pid(1), { doctorNotes: huge }]), '23514',
    'a visit note over 1 MB is refused');

  // ---------- a child row must use a patient of the same clinic ----------
  await denied(() => db.query(`insert into public.visits(id,clinic_id,patient_id,status)
    values ($1,$2,$3,'Waiting')`, [vid(10), cid(1), pid(2)]), '42501',
    "clinic A cannot create a visit for clinic B's patient");
  await denied(() => db.query('insert into public.certificates(clinic_id,patient_id,data) values ($1,$2,$3)',
    [cid(1), pid(2), { type: 'medical' }]), '42501',
    "clinic A cannot create a certificate for clinic B's patient");
  await denied(() => db.query('update public.certificates set patient_id = $1 where id = $2', [pid(2), certId(1)]), '42501',
    "clinic A cannot move its certificate onto clinic B's patient");

  // ---------- 0027: shared ownership guards ----------
  await denied(() => db.query('insert into public.patients(id,clinic_id,data) values ($1,$2,$3)',
    [pid(9), cid(2), { firstName: 'Smuggled' }]), '42501',
    'a patient row cannot be created in a clinic the caller does not belong to');
  await denied(() => db.query('update public.patients set clinic_id = $1 where id = $2', [cid(2), pid(1)]), '42501',
    'a patient row cannot be moved to another clinic');
  await denied(() => db.query('select public.delete_visit($1)', [vid(2)]), '42501',
    "clinic A cannot delete clinic B's visit");
  await root();
  const foreignVisitStill = await db.query('select id from public.visits where id = $1', [vid(2)]);
  check(foreignVisitStill.rows.length === 1, "clinic B's visit was not deleted");
  await actor(owner);
  await denied(() => db.query('select public.helpdesk_my_tickets($1)', [cid(2)]), '42501',
    "clinic A cannot list clinic B's helpdesk tickets");
  await denied(() => db.query(`insert into public.clinic_members(clinic_id,user_id,role)
    values ($1,$2,'owner')`, [cid(1), stranger]), '42501',
    'a browser cannot add a membership row directly');

  // ---------- 0026: an expired PIN cannot open the door ----------
  await root();
  await db.query(`insert into public.access_pins(email,pin_hash,salt,expires_at)
    values ('expired@example.invalid','deadbeef','00', now() - interval '1 hour')`);
  const expiredAttempt = await db.query("select public.access_pin_attempt('expired@example.invalid') as v");
  check(expiredAttempt.rows[0].v.expired === true, 'the database reports an expired PIN as expired');
  const expiredSuccess = await db.query("select public.access_pin_success('expired@example.invalid',$1,'deadbeef') as ok", [stranger]);
  check(expiredSuccess.rows[0].ok === false, 'the success step refuses an expired PIN even with the right hash');
  const expiredRow = await db.query("select activated_user_id from public.access_pins where email='expired@example.invalid'");
  check(expiredRow.rows[0].activated_user_id === null, 'the expired PIN did not activate anyone');

  console.log(`\n${passed} checks passed.`);
} finally {
  await db.close();
}
