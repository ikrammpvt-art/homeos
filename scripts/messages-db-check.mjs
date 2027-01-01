import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Rules for message templates and reminders (migration 20261221120000_messages), tested on
// embedded Postgres only: never loads .env, never connects to Supabase.
// Run with: HOMEOS_PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node scripts/messages-db-check.mjs
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vid = n => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const doctorA = uid(1), deskA = uid(2), ownerB = uid(3), stranger = uid(4);
const unactivated = uid(5), suspended = uid(6);

async function actor(id, role = id ? 'authenticated' : 'anon') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '' })]);
  await db.exec(`set role ${role}`);
}
async function root() {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
  await db.query("select set_config('request.jwt.claims', '', false)");
}
// Superuser role with a signed-in identity, to exercise triggers without RLS/grant masking them.
async function elevatedAs(id) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id || '' })]);
}
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
async function denied(run, code, message) {
  await assert.rejects(run, e => e.code === code || String(e.message).includes(code), message);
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
    '0029_receptionist_visit_guard_default_mode.sql', '20261221120000_messages.sql',
  ]);
  check(true, 'migrations compile through 20261221120000_messages.sql');

  await root();
  for (const id of [doctorA, deskA, ownerB, stranger, unactivated, suspended]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
  }
  for (const [n, code] of [[1, 'MSG_A'], [2, 'MSG_B']]) {
    await db.query('insert into public.clinics(id,code,name) values ($1,$2,$2)', [cid(n), code]);
    await db.query('insert into public.hosted_clinics(clinic_id) values ($1)', [cid(n)]);
  }
  await db.query(`insert into public.clinic_members(clinic_id,user_id,role) values
    ($1,$3,'doctor'), ($1,$4,'receptionist'), ($1,$5,'doctor'), ($1,$6,'receptionist'), ($2,$7,'owner')`,
    [cid(1), cid(2), doctorA, deskA, unactivated, suspended, ownerB]);
  // Everyone except "unactivated" has entered their PIN; "suspended" is then suspended (0011).
  await db.query(`insert into public.access_pins(email,activated_user_id,activated_at)
    select id || '@example.invalid', id, now() from auth.users where id <> $1`, [unactivated]);
  await db.query('insert into public.suspended_users(user_id,email) values ($1,$2)',
    [suspended, `${suspended}@example.invalid`]);

  await root();
  await db.query(`insert into public.patients(id,clinic_id,prn,data) values
    ($1,$2,'0001',$3), ($4,$2,'0002',$5), ($6,$7,'0001',$8)`,
    [pid(1), cid(1), { firstName: 'Asha', phone: '9876543210' }, pid(2), { firstName: 'Bala' },
      pid(3), cid(2), { firstName: 'Chitra' }]);
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status) values
    ($1,$2,$3,'2026-12-01','Completed'), ($4,$2,$5,'2026-12-02','Completed'), ($6,$7,$8,'2026-12-03','Completed')`,
    [vid(1), cid(1), pid(1), vid(2), pid(2), vid(3), cid(2), pid(3)]);

  console.log('\nTemplates: writes, limits, checks and archive');
  await actor(doctorA);
  const t1 = await rows(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Welcome message','Hello {Patient name}')
    returning id, clinic_id, kind, name, body, archived_at, created_at, updated_at`, [cid(1)]);
  check(t1.length === 1 && t1[0].clinic_id === cid(1) && t1[0].archived_at === null,
    'a doctor can create a template in their own clinic');
  const templateA1 = t1[0].id;

  const updatedT1 = await rows(`update public.message_templates
    set name = 'Welcome updated', body = 'Hello {Patient name}, thank you'
    where id = $1 returning name, body`, [templateA1]);
  check(updatedT1.length === 1 && updatedT1[0].name === 'Welcome updated' && updatedT1[0].body.includes('thank you'),
    'a doctor can edit a template name and body');

  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','welcome updated','Body')`, [cid(1)]), '23505',
    'an active template name is unique per clinic and kind (case-insensitive)');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'other_kind','Some name','Body')`, [cid(1)]), '23514',
    'a template kind outside the allowed list is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','   ','Body')`, [cid(1)]), '23514', 'a blank template name is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient',' Padded name ','Body')`, [cid(1)]), '23514', 'an untrimmed template name is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Blank body','   ')`, [cid(1)]), '23514', 'a blank template body is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Padded body',' Padded body ')`, [cid(1)]), '23514', 'an untrimmed template body is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient',$2,'Body')`, [cid(1), 'N'.repeat(81)]), '23514',
    'a template name longer than 80 characters is refused');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Too long body',$2)`, [cid(1), 'B'.repeat(1501)]), '23514',
    'a template body longer than 1500 characters is refused');
  const longTemplate = await rows(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'overdue_followup',$2,$3) returning id`, [cid(1), 'N'.repeat(80), 'B'.repeat(1500)]);
  check(longTemplate.length === 1, 'a template at the 80-name and 1500-body limits is accepted');
  const templateLong = longTemplate[0].id;

  const archivedT1 = await rows(`update public.message_templates set archived_at = now()
    where id = $1 returning archived_at`, [templateA1]);
  check(archivedT1.length === 1 && archivedT1[0].archived_at !== null, 'a doctor can archive a template');
  const t2 = await rows(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','welcome updated','Body') returning id, archived_at`, [cid(1)]);
  check(t2.length === 1 && t2[0].archived_at === null,
    'an archived template name can be reused by a new active template');
  const templateA2 = t2[0].id;
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','welcome updated','Again')`, [cid(1)]), '23505',
    'the newly active reused name is unique again');
  await db.query('update public.message_templates set archived_at = now() where id = $1', [templateLong]);
  check(true, 'archiving a second template works');

  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body,created_at)
    values ($1,'new_patient','Backdated','Body','1990-01-01')`, [cid(1)]), '42501',
    'a browser cannot set created_at on a template insert');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body,updated_at)
    values ($1,'new_patient','Backdated','Body','1990-01-01')`, [cid(1)]), '42501',
    'a browser cannot set updated_at on a template insert');
  for (const [column, value] of [
    ['clinic_id', cid(2)], ['kind', 'overdue_followup'], ['created_at', '1990-01-01'],
    ['updated_at', '1990-01-01'], ['id', uid(99)],
  ]) {
    await denied(() => db.query(`update public.message_templates set ${column} = $1 where id = $2`,
      [value, templateA2]), '42501', `a browser cannot update template ${column}`);
  }
  await denied(() => db.query('delete from public.message_templates where id = $1', [templateA1]), '42501',
    'a browser cannot delete a template');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Foreign clinic','Body')`, [cid(2)]), '42501',
    'a doctor cannot create a template for another clinic');

  await actor(deskA);
  const seenTemplates = await rows('select id, clinic_id from public.message_templates');
  check(seenTemplates.length === 3 && seenTemplates.every(r => r.clinic_id === cid(1)),
    'a receptionist can read the clinic templates including archived rows');
  const deskTemplate = await rows(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Receptionist thank-you','Hello {Patient name} from {Clinic name}')
    returning id`, [cid(1)]);
  check(deskTemplate.length === 1, 'a receptionist can create a template');
  const templateDesk = deskTemplate[0].id;
  const deskUpdate = await rows(`update public.message_templates
    set body = 'Thanks from {Clinic name}' where id = $1 returning body`, [templateA2]);
  check(deskUpdate.length === 1 && deskUpdate[0].body === 'Thanks from {Clinic name}',
    'a receptionist can edit another clinic member template');
  await denied(() => db.query('delete from public.message_templates where id = $1', [templateDesk]), '42501',
    'a receptionist cannot delete a template');

  console.log('\nTemplates: clinic isolation');
  await actor(ownerB);
  check((await rows('select id from public.message_templates')).length === 0,
    "another clinic's owner sees no clinic A templates");
  const hijack = await rows(`update public.message_templates set name = 'Hijacked'
    where id = $1 returning id`, [templateA2]);
  check(hijack.length === 0, "another clinic's owner cannot rename a clinic A template");
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Hijack insert','Body')`, [cid(1)]), '42501',
    "another clinic's owner cannot insert a template for clinic A");
  const templateB = await rows(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Clinic B template','Body') returning id`, [cid(2)]);
  check(templateB.length === 1, "another clinic's owner can create a template in their own clinic");
  const templateBId = templateB[0].id;

  await actor(doctorA);
  check((await rows('select id from public.message_templates')).length === 4,
    'clinic A doctor still sees only the four clinic A templates');
  const crossTemplateUpdate = await rows(`update public.message_templates set name = 'Cross edited'
    where id = $1 returning id`, [templateBId]);
  check(crossTemplateUpdate.length === 0, 'clinic A doctor cannot edit a clinic B template');
  await root();
  check((await rows('select name from public.message_templates where id = $1', [templateA2]))[0].name === 'welcome updated',
    'the other clinic changed nothing on the clinic A template');
  check((await rows('select name from public.message_templates where id = $1', [templateBId]))[0].name === 'Clinic B template',
    'clinic A changed nothing on the clinic B template');

  console.log('\nStrangers, unactivated, suspended and signed-out visitors are denied');
  for (const [label, id] of [['stranger', stranger], ['unactivated member', unactivated], ['suspended member', suspended]]) {
    await actor(id);
    check((await rows('select id from public.message_templates')).length === 0, `a ${label} reads no templates`);
    check((await rows('select id from public.message_reminders')).length === 0, `a ${label} reads no reminders`);
    await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
      values ($1,'new_patient',$2,'Body')`, [cid(1), `${label} template`]), '42501',
      `a ${label} cannot create a template`);
    await denied(() => db.query(`insert into public.message_reminders
      (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
      values ($1,$2,'new_patient',null,'2026-12-21','opened',now())`, [cid(1), pid(1)]), '42501',
      `a ${label} cannot create a reminder`);
  }
  await actor(stranger);
  const strangerUpdate = await rows(`update public.message_templates set name = 'Nope'
    where id = $1 returning id`, [templateA2]);
  check(strangerUpdate.length === 0, 'a stranger cannot edit a template');

  await actor(null);
  await denied(() => db.query('select id from public.message_templates'), '42501',
    'a signed-out visitor cannot read templates');
  await denied(() => db.query('select id from public.message_reminders'), '42501',
    'a signed-out visitor cannot read reminders');
  await denied(() => db.query(`insert into public.message_templates(clinic_id,kind,name,body)
    values ($1,'new_patient','Anon','Body')`, [cid(1)]), '42501',
    'a signed-out visitor cannot create templates');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2026-12-21','opened',now())`, [cid(1), pid(1)]), '42501',
    'a signed-out visitor cannot create reminders');

  console.log('\nReminders: allowed writes, unique keys and consistency checks');
  await actor(doctorA);
  const r1Insert = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2026-12-21','opened',now())
    returning id, status, last_opened_at, contacted_at, skipped_at, created_at, updated_at`, [cid(1), pid(1)]);
  check(r1Insert.length === 1 && r1Insert[0].status === 'opened' && r1Insert[0].last_opened_at !== null
    && r1Insert[0].contacted_at === null && r1Insert[0].skipped_at === null,
    'a doctor can record an opened new-patient reminder');
  const reminderR1 = r1Insert[0].id;

  await actor(deskA);
  const r2Insert = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,contacted_at)
    values ($1,$2,'new_patient',null,'2026-12-21','contacted',now())
    returning id, status, contacted_at`, [cid(1), pid(2)]);
  check(r2Insert.length === 1 && r2Insert[0].status === 'contacted' && r2Insert[0].contacted_at !== null,
    'a receptionist can record a contacted new-patient reminder');
  const reminderR2 = r2Insert[0].id;

  await actor(doctorA);
  const o1Insert = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2026-12-20','opened',now()) returning id`,
    [cid(1), pid(1), vid(1)]);
  check(o1Insert.length === 1, 'a doctor can record an overdue reminder for a matching source visit');
  const reminderO1 = o1Insert[0].id;
  const o2Insert = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2026-12-19','opened',now()) returning id`,
    [cid(1), pid(1), vid(1)]);
  check(o2Insert.length === 1, 'the same source visit can have a reminder for a different anchor date');
  const reminderO2 = o2Insert[0].id;

  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2026-12-21','opened',now())`, [cid(1), pid(1)]), '23505',
    'the new-patient reminder key is unique per clinic, patient and anchor date');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2026-12-20','opened',now())`, [cid(1), pid(1), vid(1)]), '23505',
    'the overdue reminder key is unique per clinic, source visit and anchor date');

  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',$3,'2025-01-01','opened',now())`, [cid(1), pid(1), vid(1)]), '23514',
    'a new-patient reminder cannot carry a source visit');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',null,'2025-01-02','opened',now())`, [cid(1), pid(1)]), '23514',
    'an overdue reminder requires a source visit');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2025-01-03','opened',null)`, [cid(1), pid(1)]), '23514',
    'an opened reminder needs last_opened_at');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at,contacted_at)
    values ($1,$2,'new_patient',null,'2025-01-04','opened',now(),now())`, [cid(1), pid(1)]), '23514',
    'an opened reminder cannot carry a contacted timestamp');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status)
    values ($1,$2,'new_patient',null,'2025-01-05','contacted')`, [cid(1), pid(1)]), '23514',
    'a contacted reminder needs contacted_at');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,contacted_at,skipped_at)
    values ($1,$2,'new_patient',null,'2025-01-06','contacted',now(),now())`, [cid(1), pid(1)]), '23514',
    'a contacted reminder cannot carry skipped_at');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status)
    values ($1,$2,'new_patient',null,'2025-01-07','skipped')`, [cid(1), pid(1)]), '23514',
    'a skipped reminder needs skipped_at');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,contacted_at,skipped_at)
    values ($1,$2,'new_patient',null,'2025-01-08','skipped',now(),now())`, [cid(1), pid(1)]), '23514',
    'a skipped reminder cannot carry contacted_at');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2025-01-09','sent',now())`, [cid(1), pid(1)]), '23514',
    'a reminder status outside the allowed list is refused');

  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at,created_at)
    values ($1,$2,'new_patient',null,'2025-02-01','opened',now(),'1990-01-01')`, [cid(1), pid(1)]), '42501',
    'a browser cannot set created_at on a reminder insert');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at,updated_at)
    values ($1,$2,'new_patient',null,'2025-02-02','opened',now(),'1990-01-01')`, [cid(1), pid(1)]), '42501',
    'a browser cannot set updated_at on a reminder insert');
  for (const [column, value] of [
    ['clinic_id', cid(2)], ['patient_id', pid(2)], ['kind', 'new_patient'], ['source_visit_id', null],
    ['anchor_date', '2026-12-01'], ['created_at', '1990-01-01'], ['updated_at', '1990-01-01'], ['id', uid(99)],
  ]) {
    await denied(() => db.query(`update public.message_reminders set ${column} = $1 where id = $2`,
      [value, reminderO1]), '42501', `a browser cannot update reminder ${column}`);
  }

  console.log('\nReminders: patient and source-visit guards');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2025-02-03','opened',now())`, [cid(1), pid(3)]), '42501',
    "a reminder cannot point at another clinic's patient");
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2025-02-04','opened',now())`, [cid(1), pid(1), vid(3)]), '42501',
    "a reminder cannot point at another clinic's source visit");
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2025-02-05','opened',now())`, [cid(1), pid(1), vid(2)]), '42501',
    'a reminder source visit must belong to the same patient');
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2025-02-06','opened',now())`, [cid(1), pid(1), vid(99)]), '23503',
    'a reminder source visit must exist');

  await root();
  await denied(() => db.query('update public.message_reminders set patient_id = $1 where id = $2',
    [pid(3), reminderR1]), '42501',
    "updating a reminder onto another clinic's patient is refused by the guard trigger");
  await denied(() => db.query('update public.message_reminders set source_visit_id = $1 where id = $2',
    [vid(3), reminderO1]), '42501',
    "updating a reminder onto another clinic's source visit is refused by the guard trigger");
  await denied(() => db.query('update public.message_reminders set patient_id = $1 where id = $2',
    [pid(2), reminderO1]), '42501',
    'updating a reminder onto a patient that does not own its source visit is refused');

  await elevatedAs(doctorA);
  await denied(() => db.query('update public.message_templates set clinic_id = $1 where id = $2',
    [cid(2), templateA2]), '22023', 'the force_clinic_id trigger stops moving a template to another clinic');
  await denied(() => db.query('update public.message_reminders set clinic_id = $1 where id = $2',
    [cid(2), reminderR1]), '42501', 'the database guards stop moving a reminder to another clinic');

  console.log('\nReminder actions and shared tracking');
  await actor(doctorA);
  const contacted = await rows(`update public.message_reminders
    set status = 'contacted', contacted_at = now(), skipped_at = null
    where id = $1 returning status, last_opened_at, contacted_at, skipped_at`, [reminderR1]);
  check(contacted.length === 1 && contacted[0].status === 'contacted' && contacted[0].contacted_at !== null
    && contacted[0].skipped_at === null && contacted[0].last_opened_at !== null,
    'marking a reminder contacted records contacted_at and keeps last_opened_at');
  check(new Date(contacted[0].last_opened_at).getTime() === new Date(r1Insert[0].last_opened_at).getTime(),
    'marking contacted keeps the earlier opened timestamp unchanged');
  const skipped = await rows(`update public.message_reminders
    set status = 'skipped', skipped_at = now(), contacted_at = null
    where id = $1 returning status, last_opened_at, contacted_at, skipped_at`, [reminderR1]);
  check(skipped.length === 1 && skipped[0].status === 'skipped' && skipped[0].skipped_at !== null
    && skipped[0].contacted_at === null && skipped[0].last_opened_at !== null,
    'marking skipped clears contacted_at and keeps last_opened_at');
  const recontacted = await rows(`update public.message_reminders
    set status = 'contacted', contacted_at = now(), skipped_at = null
    where id = $1 returning status, contacted_at, skipped_at`, [reminderR1]);
  check(recontacted.length === 1 && recontacted[0].status === 'contacted'
    && recontacted[0].contacted_at !== null && recontacted[0].skipped_at === null,
    'marking contacted after skipped clears skipped_at');
  const reopened = await rows(`update public.message_reminders
    set status = 'opened', last_opened_at = now()
    where id = $1 returning status, last_opened_at`, [reminderO1]);
  check(reopened.length === 1 && reopened[0].status === 'opened' && reopened[0].last_opened_at !== null,
    'an opened action can refresh last_opened_at');
  await denied(() => db.query(`update public.message_reminders
    set status = 'contacted', contacted_at = null where id = $1`, [reminderO1]), '23514',
    'an update leaving a contacted reminder without contacted_at is refused');

  await actor(deskA);
  const deskAction = await rows(`update public.message_reminders
    set status = 'contacted', contacted_at = now(), skipped_at = null
    where id = $1 returning status, contacted_at, last_opened_at`, [reminderO2]);
  check(deskAction.length === 1 && deskAction[0].status === 'contacted'
    && deskAction[0].contacted_at !== null && deskAction[0].last_opened_at !== null,
    'a receptionist can mark a shared clinic reminder contacted');
  await denied(() => db.query('delete from public.message_reminders where id = $1', [reminderR2]), '42501',
    'a browser cannot delete a reminder');

  console.log('\nReminders: clinic isolation and cascade on visit delete');
  await actor(ownerB);
  check((await rows('select id from public.message_reminders')).length === 0,
    "another clinic's owner sees no clinic A reminders");
  const reminderBInsert = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2026-12-21','opened',now()) returning id`, [cid(2), pid(3)]);
  check(reminderBInsert.length === 1, "another clinic's owner can create a reminder for their own patient");
  const reminderB = reminderBInsert[0].id;
  const crossReminderUpdate = await rows(`update public.message_reminders
    set status = 'contacted', contacted_at = now(), skipped_at = null
    where id = $1 returning id`, [reminderR1]);
  check(crossReminderUpdate.length === 0, "another clinic's owner cannot change a clinic A reminder");
  await denied(() => db.query(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'new_patient',null,'2026-12-22','opened',now())`, [cid(1), pid(1)]), '42501',
    "another clinic's owner cannot insert a reminder for clinic A");

  await actor(doctorA);
  const clinicAReminders = await rows('select id, clinic_id from public.message_reminders');
  check(clinicAReminders.length === 4 && clinicAReminders.every(r => r.clinic_id === cid(1)),
    'clinic A doctor sees the four clinic A reminders and not clinic B');
  const crossReminderBUpdate = await rows(`update public.message_reminders
    set status = 'contacted', contacted_at = now(), skipped_at = null
    where id = $1 returning id`, [reminderB]);
  check(crossReminderBUpdate.length === 0, 'clinic A doctor cannot edit a clinic B reminder');
  await root();
  const r1Final = (await rows('select status, clinic_id from public.message_reminders where id = $1', [reminderR1]))[0];
  check(r1Final.status === 'contacted' && r1Final.clinic_id === cid(1),
    'the other clinic changed nothing on the clinic A reminder');
  const bFinal = (await rows('select status, clinic_id from public.message_reminders where id = $1', [reminderB]))[0];
  check(bFinal.status === 'opened' && bFinal.clinic_id === cid(2),
    'clinic A changed nothing on the clinic B reminder');

  await root();
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status)
    values ($1,$2,$3,'2026-12-10','Completed')`, [vid(9), cid(1), pid(2)]);
  await actor(doctorA);
  const tempReminder = await rows(`insert into public.message_reminders
    (clinic_id,patient_id,kind,source_visit_id,anchor_date,status,last_opened_at)
    values ($1,$2,'overdue_followup',$3,'2026-12-10','opened',now()) returning id`,
    [cid(1), pid(2), vid(9)]);
  check(tempReminder.length === 1, 'a reminder can be recorded for another completed source visit');
  await db.query('select public.delete_visit($1)', [vid(9)]);
  check(true, 'the existing delete_visit function can still delete a visit that has a reminder');
  const gone = await rows('select id from public.message_reminders where id = $1', [tempReminder[0].id]);
  check(gone.length === 0, 'deleting the source visit cascades its reminder without leaving a stale row');

  console.log(`\n${passed} checks passed.`);
} catch (err) {
  console.error(`\nFAIL after ${passed} passed:`, err);
  process.exitCode = 1;
} finally {
  await db.close();
}
