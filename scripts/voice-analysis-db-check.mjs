import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Rules for voice case-analysis transcripts, analyses, server-only diarization jobs and the
// private voice-staging bucket (migration 20261224120000_voice_case_analysis), tested on
// embedded Postgres only: never loads .env, never connects to Supabase.
// Run with: HOMEOS_PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node scripts/voice-analysis-db-check.mjs
if (!process.env.HOMEOS_PGLITE_MODULE) throw new Error('Set HOMEOS_PGLITE_MODULE to a temporary installation of @electric-sql/pglite@0.5.14 (dist/index.js).');
const { PGlite } = await import(pathToFileURL(process.env.HOMEOS_PGLITE_MODULE).href);
const db = new PGlite();
let passed = 0;
const check = (condition, message) => { assert.ok(condition, message); passed++; };
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const vid = n => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sid = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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
  let err = null;
  try { await run(); } catch (e) { err = e; }
  assert.ok(err, `${message} (expected ${code} but the statement succeeded)`);
  assert.ok(err.code === code || String(err.message).includes(code),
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
    grant usage on schema storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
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
    '20261224120000_voice_case_analysis.sql',
  ]);
  check(true, 'migrations compile through 20261224120000_voice_case_analysis.sql');

  await root();
  for (const id of [doctorA, deskA, ownerB, stranger, unactivated, suspended]) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${id}@example.invalid`]);
  }
  for (const [n, code] of [[1, 'VOICE_A'], [2, 'VOICE_B']]) {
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
  await db.query(`insert into public.patients(id,clinic_id,prn,data) values
    ($1,$2,'0001',$3), ($4,$2,'0002',$5), ($6,$7,'0001',$8)`,
    [pid(1), cid(1), JSON.stringify({ firstName: 'Asha', phone: '9876543210' }), pid(2),
      JSON.stringify({ firstName: 'Bala' }), pid(3), cid(2), JSON.stringify({ firstName: 'Chitra' })]);
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status) values
    ($1,$2,$3,'2026-12-01','Completed'), ($4,$2,$5,'2026-12-02','Completed'), ($6,$7,$8,'2026-12-03','Completed')`,
    [vid(1), cid(1), pid(1), vid(2), pid(2), vid(3), cid(2), pid(3)]);

  console.log('\nSchema and storage bucket');
  const bucket = await rows("select id, name, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'voice-staging'");
  check(bucket.length === 1 && bucket[0].name === 'voice-staging' && bucket[0].public === false
    && String(bucket[0].file_size_limit) === '2097152'
    && Array.isArray(bucket[0].allowed_mime_types) && bucket[0].allowed_mime_types.length === 1
    && bucket[0].allowed_mime_types[0] === 'audio/wav',
    'voice-staging bucket is private, WAV-only and limited to 2 MiB');
  const rls = await rows(`select relname, relrowsecurity from pg_class
    where relnamespace = 'public'::regnamespace
      and relname in ('visit_voice_transcripts','visit_voice_analyses','voice_diarization_jobs')`);
  check(rls.length === 3 && rls.every(r => r.relrowsecurity === true),
    'row-level security is enabled on transcript, analysis and job tables');
  check((await rows(`select policyname from pg_policies where schemaname = 'public'
    and tablename in ('visit_voice_transcripts','visit_voice_analyses','voice_diarization_jobs') and cmd = 'DELETE'`)).length === 0,
    'no delete policies exist on transcript, analysis or job tables');

  console.log('\nTranscripts: doctor writes, constraints, guards and revision bumps');
  await actor(doctorA);
  const originalTurns = JSON.stringify([{ id: 't0', speakerId: 'A', role: 'unknown', text: 'Namaste doctor' }]);
  const reviewedTurns = JSON.stringify([{ id: 't0', speakerId: 'A', role: 'doctor', text: 'Namaste doctor' }]);
  const t1 = await rows(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, language, original_turns, reviewed_turns)
    values ($1,$2,$3,'en-IN',$4::jsonb,$5::jsonb)
    returning id, revision, created_by, diarization_status, diarization_error, created_at, updated_at`,
    [cid(1), pid(1), vid(1), originalTurns, reviewedTurns]);
  check(t1.length === 1 && t1[0].revision === 1 && t1[0].created_by === doctorA
    && t1[0].diarization_status === 'completed' && t1[0].diarization_error === null,
    'a doctor can save a transcript in their own clinic with revision 1 and default status');
  const transcript1 = t1[0].id;

  for (const [column, value] of [
    ['created_by', stranger], ['created_at', '1990-01-01'], ['updated_at', '1990-01-01'],
    ['revision', 2], ['diarization_error', 'provider failed'],
  ]) {
    await denied(() => db.query(`insert into public.visit_voice_transcripts
      (clinic_id, patient_id, visit_id, ${column}) values ($1,$2,$3,$4)`,
      [cid(1), pid(2), vid(2), value]), '42501',
      `a browser cannot set transcript ${column} on insert`);
  }
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(1), vid(1)]), '23505', 'only one transcript row is allowed per visit');

  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, diarization_status) values ($1,$2,$3,'bogus')`,
    [cid(1), pid(2), vid(2)]), '23514', 'a diarization status outside the allowed list is refused');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, language) values ($1,$2,$3,$4)`,
    [cid(1), pid(2), vid(2), 'x'.repeat(33)]), '23514', 'a transcript language longer than 32 characters is refused');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, original_turns) values ($1,$2,$3,'{}'::jsonb)`,
    [cid(1), pid(2), vid(2)]), '23514', 'original_turns must be a JSON array');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, reviewed_turns) values ($1,$2,$3,'{}'::jsonb)`,
    [cid(1), pid(2), vid(2)]), '23514', 'reviewed_turns must be a JSON array');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, original_turns) values ($1,$2,$3, jsonb_build_array(repeat('x', 4194304)))`,
    [cid(1), pid(2), vid(2)]), '23514', 'original_turns larger than 4 MiB is refused');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, reviewed_turns) values ($1,$2,$3, jsonb_build_array(repeat('x', 4194304)))`,
    [cid(1), pid(2), vid(2)]), '23514', 'reviewed_turns larger than 4 MiB is refused');

  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(3), vid(3)]), '42501', 'a transcript cannot point at another clinic visit');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(2), vid(1)]), '42501', 'a transcript patient must match the visit patient');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(2), pid(3), vid(3)]), '42501', 'a doctor cannot insert a transcript for another clinic');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(1), vid(99)]), '23503', 'a transcript visit must exist');

  const readT = await rows(`select id, clinic_id, revision, language, diarization_status,
    jsonb_array_length(original_turns) as original_count, original_turns->0->>'text' as first_text,
    jsonb_array_length(reviewed_turns) as reviewed_count
    from public.visit_voice_transcripts`);
  check(readT.length === 1 && readT[0].id === transcript1 && readT[0].clinic_id === cid(1)
    && readT[0].revision === 1 && readT[0].language === 'en-IN' && readT[0].original_count === 1
    && readT[0].first_text === 'Namaste doctor' && readT[0].reviewed_count === 1,
    'a doctor reads their own transcript with its saved turns and language');

  const u1 = await rows(`update public.visit_voice_transcripts set diarization_status = 'processing'
    where id = $1 returning revision, diarization_status`, [transcript1]);
  check(u1.length === 1 && u1[0].revision === 1 && u1[0].diarization_status === 'processing',
    'changing only diarization_status does not bump the transcript revision');
  const editedReviewed = JSON.stringify([{ id: 't0', speakerId: 'A', role: 'doctor', text: 'Edited by doctor' }]);
  const u2 = await rows(`update public.visit_voice_transcripts set reviewed_turns = $1::jsonb
    where id = $2 returning revision`, [editedReviewed, transcript1]);
  check(u2[0].revision === 2, 'changing reviewed_turns bumps the revision from 1 to 2');
  const editedOriginal = JSON.stringify([{ id: 't0', speakerId: 'A', role: 'unknown', text: 'Raw wording' }]);
  const u3 = await rows(`update public.visit_voice_transcripts set original_turns = $1::jsonb
    where id = $2 returning revision`, [editedOriginal, transcript1]);
  check(u3[0].revision === 3, 'changing original_turns bumps the revision from 2 to 3');
  const u4 = await rows(`update public.visit_voice_transcripts set language = 'hi'
    where id = $1 returning revision`, [transcript1]);
  check(u4[0].revision === 4, 'changing language bumps the revision from 3 to 4');
  const u5 = await rows(`update public.visit_voice_transcripts set reviewed_turns = $1::jsonb
    where id = $2 returning revision`, [editedReviewed, transcript1]);
  check(u5[0].revision === 4, 'rewriting the same reviewed turns does not bump the revision');
  const u6 = await rows(`update public.visit_voice_transcripts
    set diarization_status = 'manual', language = 'en-IN' where id = $1 returning revision, diarization_status, language`,
    [transcript1]);
  check(u6[0].revision === 5 && u6[0].diarization_status === 'manual' && u6[0].language === 'en-IN',
    'changing turns or language in one update bumps the revision once');

  for (const [column, value, cast] of [
    ['revision', 99, ''], ['clinic_id', cid(2), '::uuid'], ['patient_id', pid(2), '::uuid'],
    ['visit_id', vid(2), '::uuid'], ['created_by', stranger, '::uuid'],
    ['created_at', '1990-01-01', ''], ['updated_at', '1990-01-01', ''],
    ['diarization_error', 'browser error', ''], ['id', sid(90), '::uuid'],
  ]) {
    await denied(() => db.query(`update public.visit_voice_transcripts set ${column} = $1${cast}
      where id = $2`, [value, transcript1]), '42501',
      `a browser cannot update transcript ${column}`);
  }
  await denied(() => db.query(`update public.visit_voice_transcripts set diarization_status = 'bogus'
    where id = $1`, [transcript1]), '23514', 'an invalid diarization status update is refused');
  await denied(() => db.query(`update public.visit_voice_transcripts set language = $1 where id = $2`,
    ['y'.repeat(33), transcript1]), '23514', 'a too-long language update is refused');
  await denied(() => db.query(`update public.visit_voice_transcripts set original_turns = '{}'::jsonb
    where id = $1`, [transcript1]), '23514', 'a non-array original_turns update is refused');
  await denied(() => db.query('delete from public.visit_voice_transcripts where id = $1', [transcript1]),
    '42501', 'a browser cannot delete a transcript');

  console.log('\nTranscripts: another clinic owns a transcript for isolation tests');
  await actor(ownerB);
  const t2 = await rows(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id, language, original_turns, reviewed_turns)
    values ($1,$2,$3,'mr','[]'::jsonb,'[]'::jsonb)
    returning id, revision, created_by`, [cid(2), pid(3), vid(3)]);
  check(t2.length === 1 && t2[0].revision === 1 && t2[0].created_by === ownerB,
    "another clinic's owner can create their own clinic transcript");
  const transcript2 = t2[0].id;

  console.log('\nAnalyses: values, immutability, guards and revision links');
  await actor(doctorA);
  const a1 = await rows(`insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash,
     analysis, model, prompt_version)
    values ($1,$2,$3,$4,5,'hash-a-123',$5::jsonb,'assemblyai-stt-3-7','v1')
    returning id, clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash,
      jsonb_typeof(analysis) as analysis_type, analysis->>'summary' as summary,
      jsonb_array_length(selected_rubric_ids) as rubric_count, model, prompt_version,
      synthesis_applied_at, created_by`,
    [cid(1), pid(1), vid(1), transcript1, JSON.stringify({ summary: 'Case summary' })]);
  check(a1.length === 1 && a1[0].clinic_id === cid(1) && a1[0].transcript_id === transcript1
    && a1[0].transcript_revision === 5 && a1[0].transcript_hash === 'hash-a-123'
    && a1[0].analysis_type === 'object' && a1[0].summary === 'Case summary'
    && a1[0].rubric_count === 0 && a1[0].model === 'assemblyai-stt-3-7'
    && a1[0].prompt_version === 'v1' && a1[0].synthesis_applied_at === null
    && a1[0].created_by === doctorA,
    'a doctor can save an analysis tied to a transcript revision with default selection');
  const analysis1 = a1[0].id;

  const aDefault = await rows(`insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash)
    values ($1,$2,$3,$4,1,'hash-a-old')
    returning id, (analysis = '{}'::jsonb) as empty_analysis, jsonb_typeof(analysis) as analysis_type,
      jsonb_array_length(selected_rubric_ids) as rubric_count, model, prompt_version, synthesis_applied_at`,
    [cid(1), pid(1), vid(1), transcript1]);
  check(aDefault.length === 1 && aDefault[0].empty_analysis === true && aDefault[0].analysis_type === 'object'
    && aDefault[0].rubric_count === 0 && aDefault[0].model === '' && aDefault[0].prompt_version === ''
    && aDefault[0].synthesis_applied_at === null,
    'analysis, selection, model and prompt fields have safe defaults and a second revision analysis is allowed');

  const au = await rows(`update public.visit_voice_analyses
    set selected_rubric_ids = '["rubric-1","rubric-2"]'::jsonb, synthesis_applied_at = now()
    where id = $1
    returning jsonb_array_length(selected_rubric_ids) as rubric_count,
      selected_rubric_ids @> '["rubric-2"]'::jsonb as has_two,
      synthesis_applied_at is not null as applied, analysis->>'summary' as summary`, [analysis1]);
  check(au.length === 1 && au[0].rubric_count === 2 && au[0].has_two === true
    && au[0].applied === true && au[0].summary === 'Case summary',
    'a doctor can update only selected_rubric_ids and synthesis_applied_at');

  for (const [column, value, cast] of [
    ['analysis', JSON.stringify({ summary: 'changed' }), '::jsonb'],
    ['clinic_id', cid(2), '::uuid'], ['patient_id', pid(2), '::uuid'], ['visit_id', vid(2), '::uuid'],
    ['transcript_id', transcript2, '::uuid'], ['transcript_revision', 6, ''],
    ['transcript_hash', 'changed-hash', ''], ['model', 'other-model', ''],
    ['prompt_version', 'v2', ''], ['created_by', stranger, '::uuid'],
    ['created_at', '1990-01-01', ''], ['updated_at', '1990-01-01', ''], ['id', sid(91), '::uuid'],
  ]) {
    await denied(() => db.query(`update public.visit_voice_analyses set ${column} = $1${cast}
      where id = $2`, [value, analysis1]), '42501',
      `a browser cannot update analysis ${column}`);
  }
  await denied(() => db.query('delete from public.visit_voice_analyses where id = $1', [analysis1]),
    '42501', 'a browser cannot delete an analysis');

  const baseAnalysis = `insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash`;
  await denied(() => db.query(`${baseAnalysis}, analysis)
    values ($1,$2,$3,$4,$5,$6,'[]'::jsonb)`,
    [cid(1), pid(1), vid(1), transcript1, 1, 'h1']), '23514', 'analysis must be a JSON object');
  await denied(() => db.query(`${baseAnalysis}, analysis)
    values ($1,$2,$3,$4,$5,$6, jsonb_build_object('x', repeat('x', 4194304)))`,
    [cid(1), pid(1), vid(1), transcript1, 1, 'h1']), '23514', 'analysis larger than 4 MiB is refused');
  await denied(() => db.query(`${baseAnalysis}, selected_rubric_ids)
    values ($1,$2,$3,$4,$5,$6,'["rubric-1"]'::jsonb)`,
    [cid(1), pid(1), vid(1), transcript1, 1, 'h1']), '42501',
    'a browser cannot set selected_rubric_ids on an analysis insert');
  await denied(() => db.query(`update public.visit_voice_analyses
    set selected_rubric_ids = '{}'::jsonb where id = $1`, [analysis1]), '23514',
    'selected_rubric_ids must be a JSON array');
  await denied(() => db.query(`update public.visit_voice_analyses
    set selected_rubric_ids = jsonb_build_array(repeat('x', 262144)) where id = $1`, [analysis1]), '23514',
    'selected_rubric_ids larger than 256 KiB is refused');
  await denied(() => db.query(`${baseAnalysis}) values ($1,$2,$3,$4,0,$5)`,
    [cid(1), pid(1), vid(1), transcript1, 'h1']), '23514', 'transcript_revision must be greater than zero');
  await denied(() => db.query(`${baseAnalysis}) values ($1,$2,$3,$4,1,'')`,
    [cid(1), pid(1), vid(1), transcript1]), '23514', 'an empty transcript_hash is refused');
  await denied(() => db.query(`${baseAnalysis}) values ($1,$2,$3,$4,1,$5)`,
    [cid(1), pid(1), vid(1), transcript1, 'h'.repeat(129)]), '23514', 'a transcript_hash longer than 128 characters is refused');
  await denied(() => db.query(`${baseAnalysis}, model) values ($1,$2,$3,$4,1,'h1',$5)`,
    [cid(1), pid(1), vid(1), transcript1, 'm'.repeat(121)]), '23514', 'a model name longer than 120 characters is refused');
  await denied(() => db.query(`${baseAnalysis}, prompt_version) values ($1,$2,$3,$4,1,'h1',$5)`,
    [cid(1), pid(1), vid(1), transcript1, 'p'.repeat(81)]), '23514', 'a prompt_version longer than 80 characters is refused');

  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(1), pid(2), vid(2), transcript1]), '42501', 'an analysis transcript must match its visit and patient');
  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(1), pid(2), vid(1), transcript1]), '42501', 'an analysis patient must match its visit patient');
  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(1), pid(1), vid(1), transcript2]), '42501', 'an analysis cannot use another clinic transcript');
  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(1), pid(1), vid(1), sid(99)]), '23503', 'an analysis transcript must exist');
  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(2), pid(3), vid(3), transcript2]), '42501', 'a doctor cannot insert an analysis for another clinic');
  await denied(() => db.query(`${baseAnalysis})
    values ($1,$2,$3,$4,1,'h-mismatch')`,
    [cid(1), pid(3), vid(3), transcript1]), '42501', 'an analysis visit must belong to the analysis clinic');

  const readA = await rows(`select id, clinic_id from public.visit_voice_analyses`);
  check(readA.length === 2 && readA.every(r => r.clinic_id === cid(1)),
    'a doctor reads only their own clinic analyses');

  await actor(ownerB);
  const a2 = await rows(`insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash, analysis)
    values ($1,$2,$3,$4,1,'hash-b',$5::jsonb) returning id, created_by`,
    [cid(2), pid(3), vid(3), transcript2, JSON.stringify({ summary: 'Clinic B case' })]);
  check(a2.length === 1 && a2[0].created_by === ownerB,
    "another clinic's owner can create an analysis for their own transcript");
  const analysis2 = a2[0].id;

  console.log('\nClinic isolation and shared guards');
  const ownRead = await rows(`select
    (select count(*)::int from public.visit_voice_transcripts where clinic_id = $1) as transcript_count,
    (select count(*)::int from public.visit_voice_analyses where clinic_id = $1) as analysis_count`, [cid(2)]);
  check(ownRead[0].transcript_count === 1 && ownRead[0].analysis_count === 1,
    "another clinic's owner sees only their own transcript and analysis");
  const foreignRead = await rows(`select
    (select count(*)::int from public.visit_voice_transcripts where clinic_id = $1) as transcript_count,
    (select count(*)::int from public.visit_voice_analyses where clinic_id = $1) as analysis_count`, [cid(1)]);
  check(foreignRead[0].transcript_count === 0 && foreignRead[0].analysis_count === 0,
    "another clinic's owner cannot read clinic A transcripts or analyses");
  const crossTUpdate = await rows(`update public.visit_voice_transcripts
    set diarization_status = 'failed' where id = $1 returning id`, [transcript1]);
  check(crossTUpdate.length === 0, "another clinic's owner cannot update a clinic A transcript");
  const crossAUpdate = await rows(`update public.visit_voice_analyses
    set selected_rubric_ids = '[]'::jsonb where id = $1 returning id`, [analysis1]);
  check(crossAUpdate.length === 0, "another clinic's owner cannot update a clinic A analysis");
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(1), vid(2)]), '42501', "another clinic's owner cannot insert a clinic A transcript");
  await denied(() => db.query(`insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash)
    values ($1,$2,$3,$4,1,'cross')`,
    [cid(1), pid(1), vid(1), transcript1]), '42501', "another clinic's owner cannot insert a clinic A analysis");

  await actor(doctorA);
  const doctorTRead = await rows('select id, clinic_id from public.visit_voice_transcripts');
  check(doctorTRead.length === 1 && doctorTRead[0].id === transcript1 && doctorTRead[0].clinic_id === cid(1),
    'a doctor sees their clinic transcript and not clinic B');
  const doctorARead = await rows('select id, clinic_id from public.visit_voice_analyses');
  check(doctorARead.length === 2 && doctorARead.every(r => r.clinic_id === cid(1)),
    'a doctor sees only their clinic analyses and not clinic B');
  const crossBUpdate = await rows(`update public.visit_voice_transcripts
    set diarization_status = 'failed' where id = $1 returning id`, [transcript2]);
  check(crossBUpdate.length === 0, 'a doctor cannot update another clinic transcript');
  const crossBAUpdate = await rows(`update public.visit_voice_analyses
    set selected_rubric_ids = '[]'::jsonb where id = $1 returning id`, [analysis2]);
  check(crossBAUpdate.length === 0, 'a doctor cannot update another clinic analysis');

  await root();
  const unchangedT = await rows('select id, clinic_id, revision, diarization_status from public.visit_voice_transcripts where id = $1', [transcript1]);
  check(unchangedT.length === 1 && unchangedT[0].clinic_id === cid(1) && unchangedT[0].revision === 5
    && unchangedT[0].diarization_status === 'manual', 'cross-clinic updates changed nothing on the clinic A transcript');
  const unchangedA = await rows(`select clinic_id, jsonb_array_length(selected_rubric_ids) as rubric_count,
    analysis->>'summary' as summary from public.visit_voice_analyses where id = $1`, [analysis1]);
  check(unchangedA.length === 1 && unchangedA[0].clinic_id === cid(1) && unchangedA[0].rubric_count === 2
    && unchangedA[0].summary === 'Case summary', 'cross-clinic updates changed nothing on the clinic A analysis');
  const untouchedB = await rows(`select
    (select diarization_status from public.visit_voice_transcripts where id = $1) as status,
    (select jsonb_array_length(selected_rubric_ids) from public.visit_voice_analyses where id = $2) as rubrics`,
    [transcript2, analysis2]);
  check(untouchedB[0].status === 'completed' && untouchedB[0].rubrics === 0,
    'a foreign doctor changed nothing on the clinic B rows');

  await elevatedAs(doctorA);
  await denied(() => db.query('update public.visit_voice_transcripts set clinic_id = $1 where id = $2',
    [cid(2), transcript1]), '22023', 'the force_clinic_id trigger stops moving a transcript to another clinic');
  await denied(() => db.query('update public.visit_voice_analyses set clinic_id = $1 where id = $2',
    [cid(2), analysis1]), '22023', 'the force_clinic_id trigger stops moving an analysis to another clinic');
  const revisionReset = await rows(`update public.visit_voice_transcripts set revision = 99
    where id = $1 returning revision`, [transcript1]);
  check(revisionReset.length === 1 && revisionReset[0].revision === 5,
    'the revision trigger ignores a supplied revision when turns and language did not change');
  await root();

  console.log('\nReceptionist, stranger, unactivated, suspended and signed-out visitors are denied');
  await actor(deskA);
  const deskRead = await rows(`select
    (select count(*)::int from public.visit_voice_transcripts) as t_count,
    (select count(*)::int from public.visit_voice_analyses) as a_count`);
  check(deskRead[0].t_count === 0 && deskRead[0].a_count === 0,
    'a receptionist reads no transcripts or analyses');
  await denied(() => db.query(`insert into public.visit_voice_transcripts
    (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
    [cid(1), pid(2), vid(2)]), '42501', 'a receptionist cannot insert a transcript');
  const deskTUpdate = await rows(`update public.visit_voice_transcripts
    set diarization_status = 'failed' where id = $1 returning id`, [transcript1]);
  check(deskTUpdate.length === 0, 'a receptionist cannot update a transcript');
  await denied(() => db.query('delete from public.visit_voice_transcripts where id = $1', [transcript1]),
    '42501', 'a receptionist cannot delete a transcript');
  await denied(() => db.query(`insert into public.visit_voice_analyses
    (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash)
    values ($1,$2,$3,$4,1,'desk')`,
    [cid(1), pid(1), vid(1), transcript1]), '42501', 'a receptionist cannot insert an analysis');
  const deskAUpdate = await rows(`update public.visit_voice_analyses
    set selected_rubric_ids = '[]'::jsonb where id = $1 returning id`, [analysis1]);
  check(deskAUpdate.length === 0, 'a receptionist cannot update an analysis');
  await denied(() => db.query('delete from public.visit_voice_analyses where id = $1', [analysis1]),
    '42501', 'a receptionist cannot delete an analysis');
  for (const [label, sql, args] of [
    ['read', 'select id from public.voice_diarization_jobs', []],
    ['insert', `insert into public.voice_diarization_jobs
      (clinic_id,patient_id,visit_id,created_by,session_id,piece_count)
      values ($1,$2,$3,$4,$5,1)`, [cid(1), pid(1), vid(1), deskA, sid(70)]],
    ['update', "update public.voice_diarization_jobs set status = 'failed'", []],
    ['delete', 'delete from public.voice_diarization_jobs', []],
  ]) {
    await denied(() => db.query(sql, args), '42501', `a receptionist cannot ${label} diarization jobs`);
  }
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${sid(60)}/1.wav`]), '42501', 'a receptionist cannot upload to voice-staging');

  for (const [label, id] of [
    ['stranger', stranger], ['unactivated member', unactivated], ['suspended member', suspended],
  ]) {
    await actor(id);
    const visible = await rows(`select
      (select count(*)::int from public.visit_voice_transcripts) as t_count,
      (select count(*)::int from public.visit_voice_analyses) as a_count`);
    check(visible[0].t_count === 0 && visible[0].a_count === 0, `a ${label} reads no transcripts or analyses`);
    const updateT = await rows(`update public.visit_voice_transcripts
      set diarization_status = 'failed' where id = $1 returning id`, [transcript1]);
    check(updateT.length === 0, `a ${label} cannot update a transcript`);
    await denied(() => db.query(`insert into public.visit_voice_transcripts
      (clinic_id, patient_id, visit_id) values ($1,$2,$3)`,
      [cid(1), pid(2), vid(2)]), '42501', `a ${label} cannot insert a transcript`);
    await denied(() => db.query(`insert into public.visit_voice_analyses
      (clinic_id, patient_id, visit_id, transcript_id, transcript_revision, transcript_hash)
      values ($1,$2,$3,$4,1,'blocked')`,
      [cid(1), pid(1), vid(1), transcript1]), '42501', `a ${label} cannot insert an analysis`);
    await denied(() => db.query('select id from public.voice_diarization_jobs'), '42501',
      `a ${label} cannot read diarization jobs`);
    await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
      [`${cid(1)}/${vid(1)}/${sid(61)}/1.wav`]), '42501', `a ${label} cannot upload to voice-staging`);
  }

  await actor(null);
  for (const [label, sql, args] of [
    ['transcript', 'select id from public.visit_voice_transcripts', []],
    ['analyses', 'select id from public.visit_voice_analyses', []],
    ['jobs', 'select id from public.voice_diarization_jobs', []],
    ['transcript insert', `insert into public.visit_voice_transcripts (clinic_id,patient_id,visit_id)
      values ($1,$2,$3)`, [cid(1), pid(2), vid(2)]],
    ['storage upload', `insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
      [`${cid(1)}/${vid(1)}/${sid(62)}/1.wav`]],
  ]) {
    await denied(() => db.query(sql, args), '42501', `a signed-out visitor cannot access voice ${label}`);
  }
  await denied(() => db.query('select id from public.visit_voice_transcripts where false'), '42501',
    'a signed-out visitor has no transcript table privilege');

  console.log('\nVoice staging upload policy');
  await actor(doctorA);
  const ownPath = `${cid(1)}/${vid(1)}/${sid(60)}/1.wav`;
  const up1 = await db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`, [ownPath]);
  check(up1.affectedRows === 1, 'a doctor can upload a WAV piece under their own clinic and visit');
  const up2 = await db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${sid(63)}/1234.wav`]);
  check(up2.affectedRows === 1, 'a four-digit piece index is accepted by the staging path policy');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(2)}/${vid(3)}/${sid(60)}/1.wav`]), '42501', 'a doctor cannot upload under another clinic path');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(3)}/${sid(60)}/1.wav`]), '42501', 'a doctor cannot upload under another clinic visit');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(99)}/${sid(60)}/1.wav`]), '42501', 'a doctor cannot upload under a missing visit');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${sid(60)}/1.mp3`]), '42501', 'a non-WAV extension is refused');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${sid(60)}/1/extra.wav`]), '42501', 'a too-deep staging path is refused');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    ['not/a/valid/path.wav']), '42501', 'a malformed staging path is refused');
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${'50000000-0000-4000-8000-00000000006a'.toUpperCase()}/1.wav`]), '42501',
    'an uppercase session id staging path is refused');
  const ownStorage = await rows('select id from storage.objects');
  check(ownStorage.length === 0, 'a browser cannot list voice-staging objects');
  const upUpdate = await rows(`update storage.objects set name = $1 returning id`, [`${cid(1)}/${vid(1)}/${sid(60)}/2.wav`]);
  check(upUpdate.length === 0, 'a browser cannot rename a voice-staging object');
  const upDelete = await rows('delete from storage.objects returning id');
  check(upDelete.length === 0, 'a browser cannot delete a voice-staging object');

  await actor(ownerB);
  const bUp = await db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(2)}/${vid(3)}/${sid(64)}/1.wav`]);
  check(bUp.affectedRows === 1, "another clinic's owner can upload under their own clinic and visit");
  await denied(() => db.query(`insert into storage.objects (bucket_id, name) values ('voice-staging', $1)`,
    [`${cid(1)}/${vid(1)}/${sid(64)}/1.wav`]), '42501', "another clinic's owner cannot upload under clinic A");

  await root();
  const stored = await rows('select id, bucket_id, name from storage.objects order by name');
  check(stored.length === 3 && stored.every(r => r.bucket_id === 'voice-staging'),
    'allowed objects remain after blocked browser reads, updates and deletes');

  console.log('\nServer-only diarization jobs');
  const j1 = await rows(`insert into public.voice_diarization_jobs
    (clinic_id, patient_id, visit_id, created_by, session_id, piece_count, language)
    values ($1,$2,$3,$4,$5,3,'en-IN')
    returning id, status, provider_job_id, error_code, result_turns, result_language,
      (expires_at - created_at = interval '24 hours') as expires_ok`,
    [cid(1), pid(1), vid(1), doctorA, sid(70)]);
  check(j1.length === 1 && j1[0].status === 'uploading' && j1[0].provider_job_id === null
    && j1[0].error_code === null && j1[0].result_turns === null && j1[0].expires_ok === true,
    'a server insert creates an uploading job with a 24-hour expiry');
  const job1 = j1[0].id;
  const jUp1 = await rows(`update public.voice_diarization_jobs
    set status = 'processing', provider_job_id = 'provider-123' where id = $1
    returning status, provider_job_id`, [job1]);
  check(jUp1.length === 1 && jUp1[0].status === 'processing' && jUp1[0].provider_job_id === 'provider-123',
    'a server can move a job to processing with a provider id');
  const jUp2 = await rows(`update public.voice_diarization_jobs
    set status = 'completed', result_turns = '[{"speakerId":"A","role":"unknown","text":"hello"}]'::jsonb,
        result_language = 'en-IN' where id = $1
    returning status, jsonb_array_length(result_turns) as turn_count, result_language`, [job1]);
  check(jUp2.length === 1 && jUp2[0].status === 'completed' && jUp2[0].turn_count === 1
    && jUp2[0].result_language === 'en-IN', 'a server can store completed turns and detected language');

  const jobBase = `insert into public.voice_diarization_jobs
    (clinic_id, patient_id, visit_id, created_by, session_id, piece_count, language`;
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,0,'en-IN')`,
    [cid(1), pid(1), vid(1), doctorA, sid(71)]), '23514', 'a job needs at least one piece');
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,501,'en-IN')`,
    [cid(1), pid(1), vid(1), doctorA, sid(71)]), '23514', 'a job cannot have more than 500 pieces');
  await denied(() => db.query(`${jobBase}, status) values ($1,$2,$3,$4,$5,1,'en-IN','bogus')`,
    [cid(1), pid(1), vid(1), doctorA, sid(71)]), '23514', 'a job status outside the allowed list is refused');
  await denied(() => db.query(`${jobBase}, provider_job_id) values ($1,$2,$3,$4,$5,1,'en-IN',$6)`,
    [cid(1), pid(1), vid(1), doctorA, sid(71), 'p'.repeat(129)]), '23514', 'a provider_job_id longer than 128 characters is refused');
  await denied(() => db.query(`${jobBase}, error_code) values ($1,$2,$3,$4,$5,1,'en-IN',$6)`,
    [cid(1), pid(1), vid(1), doctorA, sid(71), 'e'.repeat(81)]), '23514', 'an error_code longer than 80 characters is refused');
  await denied(() => db.query(`${jobBase}, result_turns) values ($1,$2,$3,$4,$5,1,'en-IN','{}'::jsonb)`,
    [cid(1), pid(1), vid(1), doctorA, sid(71)]), '23514', 'result_turns must be a JSON array');
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,1,$6)`,
    [cid(1), pid(1), vid(1), doctorA, sid(71), 'l'.repeat(33)]), '23514', 'a job language longer than 32 characters is refused');
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,1,'en-IN')`,
    [cid(1), pid(2), vid(1), doctorA, sid(71)]), '42501', 'a job patient must match the visit patient');
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,1,'en-IN')`,
    [cid(1), pid(3), vid(3), doctorA, sid(71)]), '42501', 'a job visit must belong to the job clinic');
  await denied(() => db.query(`${jobBase}) values ($1,$2,$3,$4,$5,1,'en-IN')`,
    [cid(1), pid(1), vid(99), doctorA, sid(71)]), '23503', 'a job visit must exist');

  await actor(doctorA);
  for (const [label, sql, args] of [
    ['read', 'select id from public.voice_diarization_jobs', []],
    ['insert', `insert into public.voice_diarization_jobs
      (clinic_id,patient_id,visit_id,created_by,session_id,piece_count)
      values ($1,$2,$3,$4,$5,1)`, [cid(1), pid(1), vid(1), doctorA, sid(72)]],
    ['update', "update public.voice_diarization_jobs set status = 'failed'", []],
    ['delete', 'delete from public.voice_diarization_jobs', []],
  ]) {
    await denied(() => db.query(sql, args), '42501', `a doctor cannot ${label} server-only diarization jobs`);
  }

  console.log('\nCascade on visit/transcript delete and remaining constraints');
  await root();
  await db.query(`insert into public.visits(id,clinic_id,patient_id,date,status)
    values ($1,$2,$3,'2026-12-10','Completed')`, [vid(4), cid(1), pid(1)]);
  await actor(doctorA);
  const t4 = await rows(`insert into public.visit_voice_transcripts
    (clinic_id,patient_id,visit_id) values ($1,$2,$3) returning id`, [cid(1), pid(1), vid(4)]);
  const transcript4 = t4[0].id;
  const a4 = await rows(`insert into public.visit_voice_analyses
    (clinic_id,patient_id,visit_id,transcript_id,transcript_revision,transcript_hash)
    values ($1,$2,$3,$4,1,'hash-cascade') returning id`, [cid(1), pid(1), vid(4), transcript4]);
  const analysis4 = a4[0].id;
  await root();
  const j4 = await rows(`insert into public.voice_diarization_jobs
    (clinic_id,patient_id,visit_id,created_by,session_id,piece_count)
    values ($1,$2,$3,$4,$5,1) returning id`, [cid(1), pid(1), vid(4), doctorA, sid(73)]);
  const job4 = j4[0].id;
  await db.query('delete from public.visits where id = $1', [vid(4)]);
  const cascade = await rows(`select
    (select count(*)::int from public.visit_voice_transcripts where id = $1) as t_count,
    (select count(*)::int from public.visit_voice_analyses where id = $2) as a_count,
    (select count(*)::int from public.voice_diarization_jobs where id = $3) as j_count`,
    [transcript4, analysis4, job4]);
  check(cascade[0].t_count === 0, 'deleting a visit cascades its transcript');
  check(cascade[0].a_count === 0, 'deleting a visit cascades its analysis');
  check(cascade[0].j_count === 0, 'deleting a visit cascades its diarization job');

  await actor(doctorA);
  const t5 = await rows(`insert into public.visit_voice_transcripts
    (clinic_id,patient_id,visit_id) values ($1,$2,$3) returning id`, [cid(1), pid(2), vid(2)]);
  const transcript5 = t5[0].id;
  const a5 = await rows(`insert into public.visit_voice_analyses
    (clinic_id,patient_id,visit_id,transcript_id,transcript_revision,transcript_hash)
    values ($1,$2,$3,$4,1,'hash-cascade-2') returning id`, [cid(1), pid(2), vid(2), transcript5]);
  const analysis5 = a5[0].id;
  await root();
  await db.query('delete from public.visit_voice_transcripts where id = $1', [transcript5]);
  const transcriptCascade = await rows(`select
    (select count(*)::int from public.visit_voice_transcripts where id = $1) as t_count,
    (select count(*)::int from public.visit_voice_analyses where id = $2) as a_count,
    (select count(*)::int from public.visits where id = $3) as v_count`,
    [transcript5, analysis5, vid(2)]);
  check(transcriptCascade[0].t_count === 0 && transcriptCascade[0].a_count === 0
    && transcriptCascade[0].v_count === 1,
    'deleting a transcript cascades its analyses without deleting the visit');
  await denied(() => db.query(`update public.visit_voice_transcripts set diarization_error = $1
    where id = $2`, ['e'.repeat(81), transcript1]), '23514',
    'a diarization_error longer than 80 characters is refused');
  const err80 = await rows(`update public.visit_voice_transcripts set diarization_error = $1
    where id = $2 returning char_length(diarization_error) as len`, ['e'.repeat(80), transcript1]);
  check(err80.length === 1 && err80[0].len === 80, 'a diarization_error at the 80-character limit is accepted');

  console.log('\nAudit records field names only');
  const auditTInsert = await rows(`select actor, action, changed from public.audit_logs
    where table_name = 'visit_voice_transcripts' and row_id = $1 and action = 'INSERT'
    order by id limit 1`, [transcript1]);
  check(auditTInsert.length === 1 && auditTInsert[0].actor === doctorA && auditTInsert[0].changed === null,
    'a transcript insert writes an audit row with no field values');
  const auditTUpdate = await rows(`select changed from public.audit_logs
    where table_name = 'visit_voice_transcripts' and row_id = $1 and action = 'UPDATE'
      and changed @> array['reviewed_turns','revision']::text[] limit 1`, [transcript1]);
  check(auditTUpdate.length === 1, 'a transcript edit audit lists changed field names including reviewed_turns and revision');
  const auditUpdatedAt = await rows(`select count(*)::int as n from public.audit_logs
    where table_name in ('visit_voice_transcripts','visit_voice_analyses')
      and 'updated_at' = any(coalesce(changed, '{}'::text[]))`);
  check(auditUpdatedAt[0].n === 0, 'audit rows never list updated_at as a changed field');
  const auditAInsert = await rows(`select actor, action, changed from public.audit_logs
    where table_name = 'visit_voice_analyses' and row_id = $1 and action = 'INSERT'
    order by id limit 1`, [analysis1]);
  check(auditAInsert.length === 1 && auditAInsert[0].actor === doctorA && auditAInsert[0].changed === null,
    'an analysis insert writes an audit row with no field values');
  const auditAUpdate = await rows(`select changed from public.audit_logs
    where table_name = 'visit_voice_analyses' and row_id = $1 and action = 'UPDATE'
      and changed @> array['selected_rubric_ids','synthesis_applied_at']::text[] limit 1`, [analysis1]);
  check(auditAUpdate.length === 1, 'an analysis edit audit lists selected_rubric_ids and synthesis_applied_at');

  console.log(`\n${passed} checks passed.`);
} catch (err) {
  console.error(`\nFAIL after ${passed} passed:`, err);
  process.exitCode = 1;
} finally {
  await db.close();
}
