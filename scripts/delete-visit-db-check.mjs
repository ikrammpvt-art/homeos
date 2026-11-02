import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Embedded Postgres only: this runner never loads .env and never connects to Supabase.
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vid = n => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), doctor = uid(2), desk = uid(3), other = uid(4), stranger = uid(5);
const count = async (sql, args = []) => Number((await db.query(sql, args)).rows[0].n);
async function actor(id) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '', aal: 'aal2' })]);
  await db.exec('set role authenticated');
}
const root = () => db.exec('reset role');
async function denied(run, message) {
  await assert.rejects(run, error => error.code === '42501', message);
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
    '0007_security_hardening.sql', '0010_activation_pins.sql', '0011_suspension.sql', '0016_delete_visit.sql', '0017_helpdesk.sql', '0018_review_fixes.sql']) {
    let sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
    sql = sql.replace('create extension if not exists pgcrypto;', '');
    await db.exec(sql);
  }
  check(true, 'migrations compile on isolated Postgres');

  for (const id of [owner, doctor, desk, other, stranger]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
    await db.query('insert into public.access_pins(email,activated_user_id,activated_at) values ($1,$2,now())', [`${id}@example.invalid`, id]);
  }
  for (const [n, code] of [[1, 'EXAMPLE_A'], [2, 'EXAMPLE_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$3,'owner'),($1,$4,'doctor'),($1,$5,'receptionist'),($2,$6,'owner')`, [cid(1), cid(2), owner, doctor, desk, other]);
  await db.query(`insert into public.patients(id,clinic_id,prn,data) values ($1,$2,'0042','{"firstName":"Example"}'), ($3,$4,'0042','{"firstName":"Other"}')`,
    [pid(1), cid(1), pid(2), cid(2)]);
  // Visit 1 and 2 belong to the same patient; visit 3 to the other clinic.
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status,case_history) values
    ($1,$2,$3,'2026-11-03','Waiting','{"chiefComplaints":"MUST_NOT_BE_LOGGED"}'),
    ($4,$2,$3,'2026-11-03','Waiting','{}'),
    ($5,$6,$7,'2026-11-03','Waiting','{}')`, [vid(1), cid(1), pid(1), vid(2), vid(3), cid(2), pid(2)]);
  check(await count('select count(*) n from public.visits') === 3, 'three visits seeded');

  // Browsers have no delete right on the table itself.
  await actor(owner);
  await denied(() => db.query('delete from public.visits where id = $1', [vid(1)]), 'direct table delete is refused');
  check(await count('select count(*) n from public.visits where id = $1', [vid(1)]) === 1, 'direct delete removed nothing');

  // Not allowed: receptionist, other clinic, signed-out, unknown member.
  await actor(desk);
  await denied(() => db.query('select public.delete_visit($1)', [vid(1)]), 'receptionist cannot delete a visit');
  await actor(other);
  await denied(() => db.query('select public.delete_visit($1)', [vid(1)]), 'a doctor of another clinic cannot delete it');
  await actor(stranger);
  await denied(() => db.query('select public.delete_visit($1)', [vid(1)]), 'a person with no membership cannot delete it');
  await actor(null);
  await denied(() => db.query('select public.delete_visit($1)', [vid(1)]), 'signed out cannot delete');
  await root();
  check(await count('select count(*) n from public.visits') === 3, 'refused attempts deleted nothing');
  check(await count('select count(*) n from public.sheet_row_deletions') === 0, 'refused attempts left no sheet note');

  // The owner and the doctor can.
  await actor(owner);
  await db.query('select public.delete_visit($1)', [vid(1)]);
  await actor(doctor);
  await db.query('select public.delete_visit($1)', [vid(2)]);
  await root();
  check(await count('select count(*) n from public.visits where clinic_id = $1', [cid(1)]) === 0, 'owner and doctor deleted their visits');
  check(await count('select count(*) n from public.visits where id = $1', [vid(3)]) === 1, 'the other clinic visit is untouched');
  check(await count('select count(*) n from public.patients') === 2, 'both patients stay');

  // One sheet note per deleted visit, with PRN and visit number only.
  const notes = (await db.query('select clinic_id, patient_id, prn, visit_no, done_at from public.sheet_row_deletions order by visit_no')).rows;
  check(notes.length === 2 && notes.every(n => n.prn === '0042' && n.done_at === null && n.clinic_id === cid(1)), 'two pending sheet notes for the right PRN');
  check(notes.map(n => n.visit_no).join() === '1,2', 'notes keep the visit numbers');

  // Audit: who and which id, never content.
  const audit = (await db.query(`select actor, row_id, changed from public.audit_logs where action = 'DELETE' order by id`)).rows;
  check(audit.length === 2 && audit[0].actor === owner && audit[1].actor === doctor, 'audit names who deleted');
  check(audit.map(a => a.row_id).join() === `${vid(1)},${vid(2)}`, 'audit names the visit ids');
  check(!JSON.stringify((await db.query('select * from public.audit_logs')).rows).includes('MUST_NOT_BE_LOGGED'), 'audit holds no medical text');

  // A repeat (lost reply, double click) is quiet and adds nothing.
  await actor(owner);
  await db.query('select public.delete_visit($1)', [vid(1)]);
  await root();
  check(await count('select count(*) n from public.sheet_row_deletions') === 2, 'a repeat adds no second note');
  check(await count(`select count(*) n from public.audit_logs where action = 'DELETE'`) === 2, 'a repeat adds no second audit line');

  // The sheet notes are server-only.
  await actor(owner);
  await denied(() => db.query('select * from public.sheet_row_deletions'), 'browsers cannot read the sheet notes');
  await denied(() => db.query('update public.sheet_row_deletions set done_at = now()'), 'browsers cannot change the sheet notes');

  // The next visit of the same patient may reuse number 1: it is a new visit, not the deleted one.
  await root();
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status) values ($1,$2,$3,'2026-11-03','Waiting')`, [vid(4), cid(1), pid(1)]);
  check(await count('select visit_no n from public.visits where id = $1', [vid(4)]) === 1, 'the next visit reuses number 1 (the worker handles this)');

  // 0018: at most 30 deletions per person per hour.
  await root();
  for (let n = 10; n < 41; n++) {
    await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status) values ($1,$2,$3,'2026-11-03','Waiting')`, [vid(n), cid(1), pid(1)]);
  }
  await actor(doctor);
  for (let n = 10; n < 39; n++) await db.query('select public.delete_visit($1)', [vid(n)]);
  await root();
  const byDoctor = await count(`select count(*) n from public.audit_logs where action = 'DELETE' and actor = $1`, [doctor]);
  check(byDoctor === 30, `the doctor reached 30 deletions this hour (${byDoctor})`);
  await actor(doctor);
  await assert.rejects(() => db.query('select public.delete_visit($1)', [vid(39)]), e => e.code === '54000', 'the 31st deletion in an hour is refused');
  passed++;
  await root();
  check(await count('select count(*) n from public.visits where id = $1', [vid(39)]) === 1, 'the refused visit is still there');
  await actor(owner);
  await db.query('select public.delete_visit($1)', [vid(39)]);
  await root();
  check(await count('select count(*) n from public.visits where id = $1', [vid(39)]) === 0, 'the limit is per person: the owner can still delete');

  console.log(`delete-visit-db-check: ${passed} passed, 0 failed`);
} catch (err) {
  console.error(`delete-visit-db-check failed after ${passed} passed:`, err);
  process.exitCode = 1;
}
