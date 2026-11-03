import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Embedded Postgres only: never loads .env, never connects to Supabase.
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const admin = uid(1), doctor = uid(2), desk = uid(3);
const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0].value;
async function actor(id, role = 'authenticated', aal = 'aal2') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '', aal })]);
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
  // Everything BEFORE the patient id, exactly as the live database was.
  await load(['0001_init.sql', '0002_numbering_definer.sql', '0003_guard_definer.sql', '0004_platform_admins.sql', '0005_prn_counter_follows_supplied.sql',
    '0007_security_hardening.sql', '0008_sheet_mirror.sql', '0010_activation_pins.sql', '0011_suspension.sql',
    '0013_admin_patient_directory.sql', '0014_admin_code_required.sql', '0015_admin_directory_overview.sql']);
  check(true, 'migrations before 0021 compile');

  for (const [id, name] of [[admin, 'Example admin'], [doctor, 'Example doctor'], [desk, 'Example desk']]) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [id, `${id}@example.invalid`, { full_name: name }]);
  }
  await db.query('insert into public.platform_admins(user_id,email) values ($1,$2)', [admin, 'admin@example.invalid']);
  for (const [n, code] of [[1, 'EXAMPLE_A'], [2, 'EXAMPLE_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values ($1,$3,'owner'),($1,$4,'receptionist'),($2,$3,'doctor')`, [cid(1), cid(2), doctor, desk]);
  await db.query(`insert into public.access_pins(email,activated_user_id,activated_at) select id||'@example.invalid', id, now() from auth.users`);
  // Patients that already exist before the update (like your live ones). PRN 0001 exists in BOTH clinics.
  for (const [n, c] of [[1, 1], [2, 1], [3, 2]]) {
    await db.query('insert into public.patients(id,clinic_id,prn,data) values ($1,$2,$3,$4)', [pid(n), cid(c), c === 1 ? String(n).padStart(4, '0') : '0001', { firstName: `Example ${n}`, phone: '9876543210' }]);
  }
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status) values ($1,$2,$3,'2026-11-03','Waiting')`, ['40000000-0000-4000-8000-000000000001', cid(1), pid(1)]);
  await db.query(`update public.visits set sheet_synced_at = '2026-11-03T05:00:00Z'`);
  const before = (await db.query('select id, updated_at from public.patients order by id')).rows;
  const auditBefore = Number((await db.query('select count(*) n from public.audit_logs')).rows[0].n);
  const syncBefore = (await db.query('select sheet_synced_at from public.visits')).rows[0].sheet_synced_at;

  await load(['0021_patient_hp_id.sql']);
  check(true, '0021 applies on top of existing patients');
  await db.exec('grant usage on schema public to service_role; grant all on all tables in schema public to service_role');

  // ---- the check character: same answers as the TypeScript code ----
  const vectors = [['2222222222', '3'], ['ABCDEFGHJK', '3'], ['7K4M9QXRT2', 'M'], ['ZZZZZZZZZZ', '3'], ['23456789AB', '6']];
  for (const [body, expected] of vectors) {
    check(await scalar('select public.hp_id_check_char($1) as value', [body]) === expected, `check character of ${body} matches the TypeScript value (${expected})`);
  }
  check(await scalar("select public.hp_id_check_char('7K4M9QXR0O') as value") === null, 'look-alike characters (0, O) are not in the alphabet');
  check(await scalar("select public.hp_id_valid('HP-7K4M9-QXRT2-M') as value") === true, 'a correct ID is valid');
  check(await scalar("select public.hp_id_valid('HP-7K4M9-QXRT2-N') as value") === false, 'a wrong check character is refused');
  check(await scalar("select public.hp_id_valid('HP-7K4M9-QXRT2') as value") === false, 'a short ID is refused');
  check(await scalar("select public.hp_id_valid('hp-7k4m9-qxrt2-m') as value") === false, 'the stored form is capitals only');

  // ---- existing patients were filled in, silently ----
  const rows = (await db.query('select id, hp_id, updated_at from public.patients order by id')).rows;
  check(rows.length === 3 && rows.every(r => r.hp_id && /^HP-/.test(r.hp_id)), 'every existing patient got an ID');
  check(new Set(rows.map(r => r.hp_id)).size === 3, 'and they are all different, even for the same PRN in two clinics');
  check((await db.query('select count(*) n from public.patients where public.hp_id_valid(hp_id)')).rows[0].n === 3, 'all IDs have a correct check character');
  check(rows.every((r, i) => r.updated_at.getTime() === before[i].updated_at.getTime()), 'the backfill did not change anyone\'s "last changed" time');
  check(Number((await db.query('select count(*) n from public.audit_logs')).rows[0].n) === auditBefore, 'the backfill wrote no audit lines');
  check((await db.query('select sheet_synced_at from public.visits')).rows[0].sheet_synced_at.getTime() === syncBefore.getTime(), 'the backfill did not queue any Google Sheet re-copy');

  // ---- new patients ----
  await actor(doctor);
  await db.query('insert into public.patients(id,clinic_id,data) values ($1,$2,$3)', [pid(10), cid(1), { firstName: 'New' }]);
  await root();
  const fresh = (await db.query('select hp_id, prn from public.patients where id = $1', [pid(10)])).rows[0];
  check(public_valid(fresh.hp_id) && fresh.prn === '0003', 'a new patient gets an ID and the next clinic PRN');
  function public_valid(id) { return /^HP-[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]$/.test(id); }
  await actor(doctor);
  await db.query('insert into public.patients(id,clinic_id,data,hp_id) values ($1,$2,$3,$4)', [pid(11), cid(1), { firstName: 'Chosen' }, 'HP-22222-22222-3']);
  await root();
  check((await db.query('select hp_id from public.patients where id = $1', [pid(11)])).rows[0].hp_id !== 'HP-22222-22222-3', 'a browser cannot choose its own ID');

  // ---- never changes ----
  await actor(doctor);
  await db.query(`update public.patients set data = '{"firstName":"Edited"}', hp_id = 'HP-22222-22222-3' where id = $1`, [pid(10)]);
  await root();
  check((await db.query('select hp_id from public.patients where id = $1', [pid(10)])).rows[0].hp_id === fresh.hp_id, 'a browser cannot change the ID of a patient');
  await db.query(`update public.patients set hp_id = 'HP-22222-22222-3' where id = $1`, [pid(10)]);
  check((await db.query('select hp_id from public.patients where id = $1', [pid(10)])).rows[0].hp_id === fresh.hp_id, 'nobody can change it, not even a server job');
  await actor(desk);
  await denied(() => db.query('select public.hp_id_new()'), '42501', 'browsers cannot call the ID maker directly');

  // ---- trusted server jobs (restore from backup / import) ----
  await db.exec('set role service_role');
  await db.query('insert into public.patients(id,clinic_id,data,hp_id) values ($1,$2,$3,$4)', [pid(12), cid(2), { firstName: 'Restored' }, 'HP-7K4M9-QXRT2-M']);
  await db.query('insert into public.patients(id,clinic_id,data,hp_id) values ($1,$2,$3,$4)', [pid(13), cid(2), { firstName: 'Bad value' }, 'HP-7K4M9-QXRT2-N']);
  await root();
  check((await db.query('select hp_id from public.patients where id = $1', [pid(12)])).rows[0].hp_id === 'HP-7K4M9-QXRT2-M', 'a restore keeps a valid ID exactly as it was');
  check((await db.query('select hp_id from public.patients where id = $1', [pid(13)])).rows[0].hp_id !== 'HP-7K4M9-QXRT2-N', 'an invalid supplied ID is replaced by a fresh one');
  await db.exec('set role service_role');
  await denied(() => db.query('insert into public.patients(id,clinic_id,data,hp_id) values ($1,$2,$3,$4)', [pid(14), cid(1), {}, 'HP-7K4M9-QXRT2-M']), '23505', 'two patients can never share an ID');
  await root();
  const keep = (await db.query('select hp_id from public.patients where id = $1', [pid(1)])).rows[0].hp_id;
  await db.query(`update public.patients set hp_id = null where id = $1`, [pid(1)]);
  check((await db.query('select hp_id from public.patients where id = $1', [pid(1)])).rows[0].hp_id === keep, 'the ID can never be removed');

  // ---- many patients, many clinics, no clash ----
  for (let n = 100; n < 400; n++) {
    await db.query('insert into public.patients(id,clinic_id,data) values ($1,$2,$3)', [pid(n), cid(1 + (n % 2)), { firstName: `Bulk ${n}` }]);
  }
  const all = (await db.query('select count(*) n, count(distinct hp_id) d from public.patients')).rows[0];
  check(Number(all.n) === Number(all.d) && Number(all.n) >= 300, `${all.n} patients, ${all.d} different IDs`);

  // ---- admin finder: exact search by ID ----
  const hp = (await db.query('select hp_id from public.patients where id = $1', [pid(1)])).rows[0].hp_id;
  const find = q => scalar('select public.admin_directory_patients($1, null, null, null) as value', [q]);
  await actor(admin);
  const one = await find(hp);
  check(one.patients.length === 1 && one.patients[0].hpId === hp && one.patients[0].matchKind === 'hp-id', 'searching a Patient ID finds exactly one patient');
  check((await find(hp.toLowerCase().replace(/-/g, ' '))).patients.length === 1, 'it works typed in lower case without dashes');
  const wrong = hp.slice(0, -1) + (hp.endsWith('2') ? '3' : '2');
  await denied(() => find(wrong), '22023', 'a mistyped ID is refused, not guessed');
  const prn1 = await find('1');
  check(prn1.patients.length >= 2 && prn1.patients.every(r => /^HP-/.test(r.hpId)), 'other searches now also show each patient\'s ID');
  check((await find('EXAMPLE_B-0001')).patients.length === 1, 'clinic-and-PRN search still works');
  await root();
  const logged = (await db.query(`select detail from public.admin_access_log where action = 'patient_search' order by id desc limit 1`)).rows[0].detail;
  check(!JSON.stringify(logged).includes('HP-'), 'the admin log does not contain the ID that was searched');

  console.log(`patient-id-db-check: ${passed} passed, 0 failed`);
} catch (err) {
  console.error(`patient-id-db-check failed after ${passed} passed:`, err);
  process.exitCode = 1;
}
