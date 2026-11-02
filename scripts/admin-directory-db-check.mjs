import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// This runner accepts an embedded Postgres module only; it never loads .env or connects to Supabase.
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const admin = uid(1), doctorA = uid(2), doctorB = uid(3), desk = uid(4);
const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0].value;
async function actor(id, role = 'authenticated', aal = 'aal2') {
  assert.ok(['authenticated', 'anon'].includes(role));
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '', aal })]);
  await db.exec(`set role ${role}`);
}
async function root() { await db.exec('reset role'); }
async function patients(q = '', doctor = null, clinic = null, cursor = null) {
  return scalar('select public.admin_directory_patients($1, $2, $3, $4) as value', [q, doctor, clinic, cursor]);
}
async function doctors(q = '', cursor = null) {
  return scalar('select public.admin_directory_doctors($1, $2) as value', [q, cursor]);
}
async function denied(run, code, message) {
  await assert.rejects(run, error => error.code === code, message);
  passed++;
}

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
  `);
  for (const file of ['0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql',
    '0007_security_hardening.sql', '0010_activation_pins.sql', '0011_suspension.sql', '0013_admin_patient_directory.sql', '0014_admin_code_required.sql', '0015_admin_directory_overview.sql']) {
    let sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
    // PGlite has core gen_random_uuid(), but does not package the unrelated pgcrypto extension.
    sql = sql.replace('create extension if not exists pgcrypto;', '');
    await db.exec(sql);
  }
  check(true, 'migrations compile on isolated Postgres');
  for (const [id, name] of [[admin, 'Example admin'], [doctorA, 'Example doctor A'], [doctorB, 'Example doctor B'], [desk, 'Example receptionist']]) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [id, `${id}@example.invalid`, { full_name: name, privateField: 'MUST_NOT_LEAK' }]);
  }
  await db.query('insert into public.platform_admins(user_id,email) values ($1,$2)', [admin, 'admin@example.invalid']);
  for (const [id, code] of [[cid(1), 'EXAMPLE_A'], [cid(2), 'EXAMPLE-B'], [cid(3), 'EXAMPLE_SHARED']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$3)', [id, code, code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [id]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$4,'owner'),($3,$4,'doctor'),($2,$5,'owner'),($3,$5,'doctor'),($1,$6,'receptionist')`, [cid(1), cid(2), cid(3), doctorA, doctorB, desk]);
  for (const id of [doctorA, doctorB, desk]) {
    await db.query('insert into public.access_pins(email,activated_user_id,activated_at) values ($1,$2,now())', [`${id}@example.invalid`, id]);
  }
  for (let n = 1; n <= 61; n++) {
    await db.query('insert into public.patients(id,clinic_id,prn,data,created_at) values ($1,$2,$3,$4,$5)', [
      `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`, cid(1), String(n).padStart(4, '0'),
      { title: 'Mr.', firstName: `Example patient ${n}`, middleName: '', surname: 'Directory', phone: '9876543210', clinicalSecret: 'MUST_NOT_LEAK' }, '2026-01-01T00:00:00Z']);
  }
  for (const n of [2, 3]) await db.query('insert into public.patients(clinic_id,prn,data) values ($1,$2,$3)',
    [cid(n), '0042', { firstName: 'Example patient 42', phone: '9123456789' }]);

  await actor(admin);
  let page = await doctors();
  check(page.doctors.length === 2, 'doctor directory excludes receptionists');
  check(page.doctors.find(d => d.userId === doctorA).clinics.length === 2, 'doctor includes every current clinic');
  check((await doctors('EXAMPLE-B')).doctors[0].userId === doctorB, 'doctor can be found by hyphenated clinic');
  check((await doctors('x*,or=(id.neq.0)')).doctors.length === 0, 'doctor search text remains literal');
  page = await patients('', doctorA);
  check(page.patients.length === 50 && page.hasMore && page.nextCursor, 'patient page is 50 with a cursor');
  const next = await patients('', doctorA, null, page.nextCursor);
  check(next.patients.length === 12 && !next.hasMore && !next.nextCursor, 'remaining patients are reachable');
  check(new Set([...page.patients, ...next.patients].map(p => p.patientId)).size === 62, 'equal timestamps cause no duplicates or missing patients');
  check((await patients('42')).patients.length === 3, 'identical PRNs across clinics remain three separate records');
  check((await patients('042')).patients.length === 3, 'PRN leading zeros are normalized');
  check((await patients('1', doctorA)).patients.length === 1, 'single-digit PRN is supported');
  check((await patients('42', doctorA)).patients.length === 2, 'doctor filter includes their shared clinic');
  check((await patients('42', doctorB)).patients.length === 2, 'other doctor includes the same shared patient');
  check((await patients('EXAMPLE-B-0042')).patients.length === 1, 'clinic codes containing hyphens work');
  check((await patients('EXAMPLE-B-0042', doctorA)).patients.length === 0, 'qualified PRN cannot override doctor selection');
  check((await patients('EXAMPLE-B-0042', null, cid(1))).patients.length === 0, 'qualified PRN cannot override clinic selection');
  check((await patients('', doctorA, cid(2))).patients.length === 0, 'unrelated doctor and clinic do not broaden the scope');
  check((await patients('+91 98765 43210', doctorA)).patients[0].matchKind === 'phone', 'formatted phone is normalized and labelled');
  check((await patients('Example patient 42')).patients.length === 3, 'partial name searches work');
  check((await patients('x*,or=(id.neq.0)')).patients.length === 0, 'patient query punctuation cannot inject filters');
  const exactId = page.patients[0].patientId;
  check((await patients(exactId)).patients[0].patientId === exactId, 'UUID selects the exact record');
  const row = (await patients('EXAMPLE_A-0042')).patients[0];
  check(!JSON.stringify(row).includes('MUST_NOT_LEAK'), 'patient and user JSON are not exposed wholesale');
  check(Object.keys(row).sort().join(',') === ['patientId','clinicId','clinicCode','clinicName','prn','nameParts','phone','registeredAt','matchKind','doctors'].sort().join(','), 'patient response is a directory allow-list');
  { const all = await patients(''); check(all.patients.length > 0 && all.patients.every(r => r.matchKind === 'all'), 'browsing with no filter lists patients of every clinic'); }
  { const ov = await scalar('select public.admin_directory_overview() as value');
    check(ov.totals.patients >= 1 && Array.isArray(ov.clinics) && ov.clinics.length === ov.totals.clinics, 'overview has totals and one row per clinic');
    check(ov.clinics.every(c => Array.isArray(c.doctors) && typeof c.patients === 'number' && typeof c.visits === 'number'), 'overview clinic rows carry counts and doctors');
    check(!JSON.stringify(ov).includes('MUST_NOT_LEAK'), 'overview leaks no private profile fields');
    { const listed = (await patients('', null, cid(1))).patients.length; const shown = ov.clinics.find(c => c.id === cid(1))?.patients; check(listed === Math.min(shown, 50) && shown > 50, `overview count (${shown}) agrees with the paged list (${listed} on page one)`); }
    await root();
    const lg = await scalar("select detail as value from public.admin_access_log where action = 'directory_overview' order by id desc limit 1");
    check(Object.keys(lg).sort().join() === 'clinics,patients', 'overview log row holds counts only'); }
  await actor(doctorA);
  await denied(() => scalar('select public.admin_directory_overview() as value'), '42501', 'a doctor cannot call the overview');
  await actor(admin, 'authenticated', 'aal1');
  await denied(() => scalar('select public.admin_directory_overview() as value'), '42501', 'overview needs a confirmed code');
  await actor(null, 'anon');
  await denied(() => scalar('select public.admin_directory_overview() as value'), '42501', 'anonymous cannot call the overview');
  await actor(admin);
  await denied(() => patients('', desk), '22023', 'receptionist cannot be selected as a doctor');
  await denied(() => patients('42', null, null, {}), '22023', 'incomplete patient cursor refused');
  await denied(() => doctors('', {}), '22023', 'incomplete doctor cursor refused');
  await denied(() => patients('42', null, null, { id: exactId, createdAt: 'infinity' }), '22023', 'infinite date cursor refused');
  check((await scalar('select count(*)::int as value from public.patients')) === 0, 'admin directory does not open ordinary patient RLS');
  await denied(() => db.query("select admin_private.directory_log('forged', '{}')"), '42501', 'direct audit helper cannot be called');
  await actor(doctorA);
  await denied(() => doctors(), '42501', 'non-admin cannot call doctor RPC');
  await denied(() => patients('42'), '42501', 'non-admin cannot call patient RPC');
  check(await scalar('select count(*)::int as value from public.patients where clinic_id=$1', [cid(2)]) === 0, 'ordinary doctor still cannot read another clinic');
  check(await scalar('select count(*)::int as value from public.patients where clinic_id=$1', [cid(1)]) === 61, 'ordinary doctor retains own-clinic access');
  await actor(null, 'anon');
  await denied(() => doctors(), '42501', 'anonymous RPC execution refused');
  await actor(admin);
  await root();
  await db.query('insert into public.suspended_users(user_id) values ($1)', [admin]);
  await actor(admin);
  await denied(() => patients('42'), '42501', 'suspension is checked inside the database');
  await root();
  await db.query('delete from public.suspended_users where user_id=$1', [admin]);
  await db.query('delete from public.platform_admins where user_id=$1', [admin]);
  await actor(admin);
  await denied(() => patients('42'), '42501', 'removed admin is denied with the same user identity');
  await root();
  await db.query('insert into public.platform_admins(user_id,email) values ($1,$2)', [admin, 'admin@example.invalid']);
  const log = await scalar('select jsonb_agg(detail)::text as value from public.admin_access_log');
  check(!log.includes('98765') && !log.includes('Example patient') && !log.includes('x*,or='), 'audit holds no search text or clinical values');
  await db.exec(`create function public.test_refuse_directory_log() returns trigger language plpgsql as $$ begin raise exception 'example log failure'; end $$;
    create trigger test_refuse_directory_log before insert on public.admin_access_log for each row execute function public.test_refuse_directory_log();`);
  await actor(admin);
  await assert.rejects(() => patients('42'), error => error.message === 'DIRECTORY_AUDIT_UNAVAILABLE');
  passed++;
  await actor(admin, 'authenticated', 'aal1');
  await denied(() => doctors(), '42501', 'an admin session not confirmed with a code is refused (doctors)');
  await denied(() => patients('Example'), '42501', 'an admin session not confirmed with a code is refused (patients)');
  await root();
  await db.exec('drop trigger test_refuse_directory_log on public.admin_access_log');
  for (let n = 10; n < 63; n++) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [uid(n), `example-${n}@example.invalid`, { full_name: `Example doctor ${n}` }]);
    await db.query("insert into public.clinic_members(clinic_id,user_id,role) values ($1,$2,'doctor')", [cid(1), uid(n)]);
  }
  await actor(admin);
  page = await doctors();
  const moreDoctors = await doctors('', page.nextCursor);
  check(page.doctors.length === 50 && page.hasMore && moreDoctors.doctors.length === 5 && !moreDoctors.hasMore, 'doctor directory supports multiple pages');
  check(new Set([...page.doctors, ...moreDoctors.doctors].map(d => d.userId)).size === 55, 'doctor cursor has no duplicates');
  console.log(`Admin directory database: ${passed} passed (isolated embedded Postgres; Auth/Storage schemas are test shims).`);
} finally {
  await db.close();
}
