import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Rules for doctor and clinic profiles (migration 0023), tested on embedded Postgres only:
// never loads .env, never connects to Supabase.
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; console.log(`  PASS  ${message}`); };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ownerA = uid(1), doctorA = uid(2), deskA = uid(3), ownerB = uid(4), locked = uid(5);
async function actor(id) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '' })]);
  await db.exec(`set role ${id ? 'authenticated' : 'anon'}`);
}
const root = () => db.exec('reset role');
async function refused(run, message) {
  await assert.rejects(run, undefined, message);
  passed++;
  console.log(`  PASS  ${message}`);
}
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;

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
  for (const file of ['0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql',
    '0007_security_hardening.sql', '0008_sheet_mirror.sql', '0010_activation_pins.sql', '0011_suspension.sql', '0023_doctor_clinic_profiles.sql']) {
    const sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
    await db.exec(sql.replace('create extension if not exists pgcrypto;', ''));
  }
  check(true, 'migrations up to 0023 compile');

  for (const id of [ownerA, doctorA, deskA, ownerB, locked]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
  }
  // Everyone except "locked" has entered their PIN (0010).
  await db.query(`insert into public.access_pins(email,activated_user_id,activated_at) select id||'@example.invalid', id, now() from auth.users where id <> $1`, [locked]);
  for (const [n, code] of [[1, 'EXAMPLE_A'], [2, 'EXAMPLE_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$3,'owner'),($1,$4,'doctor'),($1,$5,'receptionist'),($2,$6,'owner'),($1,$7,'doctor')`,
    [cid(1), cid(2), ownerA, doctorA, deskA, ownerB, locked]);

  console.log('\nDoctor profiles: own row only');
  await actor(doctorA);
  await db.query(`insert into public.doctor_profiles(user_id,full_name,qualification,registration_no) values ($1,'Example Doctor','BHMS','REG-1')`, [doctorA]);
  check((await rows('select full_name from public.doctor_profiles')).length === 1, 'a doctor can save and read their own profile');
  await db.query(`update public.doctor_profiles set qualification = 'BHMS, MD (Hom)' where user_id = $1`, [doctorA]);
  check((await rows('select qualification from public.doctor_profiles'))[0].qualification === 'BHMS, MD (Hom)', 'a doctor can edit their own profile later');
  await refused(() => db.query(`insert into public.doctor_profiles(user_id,full_name) values ($1,'Fake Owner')`, [ownerA]), 'a doctor cannot create a profile for someone else');
  await refused(() => db.query(`update public.doctor_profiles set user_id = $1`, [ownerA]), 'a doctor cannot move their profile to another account');
  await refused(() => db.query(`delete from public.doctor_profiles where user_id = $1`, [doctorA]), 'a browser cannot delete a profile');

  await actor(ownerA);
  await db.query(`insert into public.doctor_profiles(user_id,full_name) values ($1,'Example Owner')`, [ownerA]);
  check((await rows('select user_id from public.doctor_profiles')).every(r => r.user_id === ownerA), 'even the clinic owner sees only their own doctor profile');
  await db.query(`update public.doctor_profiles set full_name = 'Changed' where user_id = $1`, [doctorA]);
  await root();
  check((await rows('select full_name from public.doctor_profiles where user_id = $1', [doctorA]))[0].full_name === 'Example Doctor', 'the owner cannot change a colleague\'s profile (0 rows changed)');

  await actor(ownerB);
  check((await rows('select * from public.doctor_profiles')).length === 0, 'a doctor of another clinic reads no profiles');
  await actor(locked);
  check((await rows('select * from public.doctor_profiles')).length === 0, 'a person without a PIN reads nothing');
  await refused(() => db.query(`insert into public.doctor_profiles(user_id,full_name) values ($1,'Locked')`, [locked]), 'a person without a PIN cannot save a profile');
  await actor(null);
  await refused(() => db.query('select * from public.doctor_profiles'), 'a signed-out visitor cannot read profiles');
  await root();
  await refused(() => db.query(`insert into public.doctor_profiles(user_id,full_name) values ($1,$2)`, [uid(9), 'x']), 'a profile must belong to a real account');
  await refused(() => db.query(`update public.doctor_profiles set full_name = $1 where user_id = $2`, ['x'.repeat(121), doctorA]), 'over-long names are refused');

  console.log('\nClinic profiles: members read, owner writes');
  await actor(doctorA);
  await refused(() => db.query(`insert into public.clinic_profiles(clinic_id,address) values ($1,'Doctor wrote this')`, [cid(1)]), 'a non-owner doctor cannot create the clinic profile');
  await actor(ownerA);
  await db.query(`insert into public.clinic_profiles(clinic_id,address,phone,email) values ($1,'1 Example Road','9876543210','clinic@example.invalid')`, [cid(1)]);
  check((await rows('select address from public.clinic_profiles'))[0].address === '1 Example Road', 'the owner can save the clinic profile');
  await db.query(`update public.clinic_profiles set website = 'example.invalid' where clinic_id = $1`, [cid(1)]);
  check((await rows('select website from public.clinic_profiles'))[0].website === 'example.invalid', 'the owner can edit the clinic profile later');
  await refused(() => db.query(`update public.clinic_profiles set clinic_id = $1`, [cid(2)]), 'the owner cannot move the profile to another clinic');
  await refused(() => db.query(`insert into public.clinic_profiles(clinic_id,address) values ($1,'Second row')`, [cid(1)]), 'a clinic has only one profile');
  await refused(() => db.query(`delete from public.clinic_profiles where clinic_id = $1`, [cid(1)]), 'a browser cannot delete the clinic profile');
  await refused(() => db.query(`insert into public.clinic_profiles(clinic_id,address) values ($1,'Hijack')`, [cid(2)]), 'an owner cannot create another clinic\'s profile');

  await actor(doctorA);
  check((await rows('select address from public.clinic_profiles'))[0]?.address === '1 Example Road', 'a doctor of the clinic can read the profile (for printing)');
  await db.query(`update public.clinic_profiles set address = 'Doctor changed' where clinic_id = $1`, [cid(1)]);
  await actor(deskA);
  check((await rows('select address from public.clinic_profiles')).length === 1, 'the receptionist can read the profile');
  await db.query(`update public.clinic_profiles set phone = '0000000000' where clinic_id = $1`, [cid(1)]);
  await root();
  const after = (await rows('select address, phone from public.clinic_profiles where clinic_id = $1', [cid(1)]))[0];
  check(after.address === '1 Example Road' && after.phone === '9876543210', 'doctor and receptionist edits change nothing (0 rows)');

  await actor(ownerB);
  check((await rows('select * from public.clinic_profiles')).length === 0, 'another clinic\'s owner reads 0 rows');
  await db.query(`update public.clinic_profiles set address = 'Hacked' where clinic_id = $1`, [cid(1)]);
  await actor(locked);
  check((await rows('select * from public.clinic_profiles')).length === 0, 'a doctor without a PIN reads 0 rows of their own clinic');
  await root();
  check((await rows('select address from public.clinic_profiles where clinic_id = $1', [cid(1)]))[0].address === '1 Example Road', 'another clinic\'s owner changed nothing');

  const audit = await rows(`select action, changed, actor from public.audit_logs where table_name = 'clinic_profiles' order by created_at`);
  check(audit.length === 2 && audit[1].changed.includes('website') && audit[1].actor === ownerA, 'clinic profile changes are written to the audit log (field names only)');
  await db.query(`insert into public.clinics(id,code,name) values ($1,'NOT_HOSTED','x')`, [cid(3)]);
  await refused(() => db.query(`insert into public.clinic_profiles(clinic_id) values ($1)`, [cid(3)]), 'a clinic not hosted in this database is refused');

  console.log(`\n${passed} passed, 0 failed`);
} catch (err) {
  console.error(`\nFAIL after ${passed} passed:`, err.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
