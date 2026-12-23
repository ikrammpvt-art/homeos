-- Voice case analysis: transcript revisions, immutable analyses, server-only diarization jobs
-- and the private voice-staging bucket for recorded WAV pieces.
-- Additive migration. Browsers talk to Supabase directly; RLS and column grants keep every row
-- inside its own clinic, stop browser deletes, and stop bookkeeping or analysis JSON rewrites.

-- ---------- tables ----------
create table public.visit_voice_transcripts (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references public.clinics(id) on delete cascade,
  patient_id         uuid not null references public.patients(id) on delete cascade,
  visit_id           uuid not null references public.visits(id) on delete cascade,
  revision           integer not null default 1 check (revision >= 1),
  language           text not null default '' check (char_length(language) <= 32),
  original_turns     jsonb not null default '[]'::jsonb check (jsonb_typeof(original_turns) = 'array'),
  reviewed_turns     jsonb not null default '[]'::jsonb check (jsonb_typeof(reviewed_turns) = 'array'),
  diarization_status text not null default 'completed'
    check (diarization_status in ('pending', 'processing', 'completed', 'failed', 'manual')),
  diarization_error  text check (diarization_error is null or char_length(diarization_error) <= 80),
  created_by         uuid not null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (visit_id),
  constraint visit_voice_transcripts_original_size check (pg_column_size(original_turns) <= 4194304),
  constraint visit_voice_transcripts_reviewed_size check (pg_column_size(reviewed_turns) <= 4194304)
);

create table public.visit_voice_analyses (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references public.clinics(id) on delete cascade,
  patient_id          uuid not null references public.patients(id) on delete cascade,
  visit_id            uuid not null references public.visits(id) on delete cascade,
  transcript_id       uuid not null references public.visit_voice_transcripts(id) on delete cascade,
  transcript_revision integer not null check (transcript_revision > 0),
  transcript_hash     text not null check (char_length(transcript_hash) between 1 and 128),
  analysis            jsonb not null default '{}'::jsonb
    check (jsonb_typeof(analysis) = 'object' and pg_column_size(analysis) <= 4194304),
  selected_rubric_ids jsonb not null default '[]'::jsonb
    check (jsonb_typeof(selected_rubric_ids) = 'array' and pg_column_size(selected_rubric_ids) <= 262144),
  model               text not null default '' check (char_length(model) <= 120),
  prompt_version      text not null default '' check (char_length(prompt_version) <= 80),
  synthesis_applied_at timestamptz,
  created_by          uuid not null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index visit_voice_analyses_visit_created_idx
  on public.visit_voice_analyses (visit_id, created_at desc);
create index visit_voice_analyses_transcript_revision_idx
  on public.visit_voice_analyses (transcript_id, transcript_revision);

-- Server-only (service role) job tracking. No browser privileges or policies.
create table public.voice_diarization_jobs (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  patient_id      uuid not null references public.patients(id) on delete cascade,
  visit_id        uuid not null references public.visits(id) on delete cascade,
  created_by      uuid not null,
  session_id      uuid not null,
  piece_count     integer not null check (piece_count between 1 and 500),
  language        text not null default '' check (char_length(language) <= 32),
  provider_job_id text check (provider_job_id is null or char_length(provider_job_id) <= 128),
  status          text not null default 'uploading'
    check (status in ('uploading', 'queued', 'processing', 'completed', 'failed')),
  error_code      text check (error_code is null or char_length(error_code) <= 80),
  result_turns    jsonb check (
    result_turns is null
    or (jsonb_typeof(result_turns) = 'array' and pg_column_size(result_turns) <= 4194304)
  ),
  result_language text,
  expires_at      timestamptz not null default (now() + interval '24 hours'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index voice_diarization_jobs_clinic_created_idx
  on public.voice_diarization_jobs (clinic_id, created_at desc);
create index voice_diarization_jobs_expires_idx
  on public.voice_diarization_jobs (expires_at);

-- ---------- guards, revision bump and triggers ----------
-- Every voice row must point at a visit in the same clinic and patient.
create or replace function public.guard_voice_visit_links() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic  uuid;
  v_patient uuid;
begin
  select clinic_id, patient_id into v_clinic, v_patient
    from public.visits
   where id = new.visit_id;
  if v_clinic is null then
    raise exception 'VOICE_VISIT_NOT_FOUND' using errcode = '23503';
  end if;
  if v_clinic <> new.clinic_id then
    raise exception 'VOICE_VISIT_CLINIC_MISMATCH' using errcode = '42501';
  end if;
  if v_patient <> new.patient_id then
    raise exception 'VOICE_VISIT_PATIENT_MISMATCH' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_voice_visit_links() from public, anon, authenticated;

-- An analysis must belong to the exact clinic, patient and visit of its transcript.
create or replace function public.guard_voice_analysis_transcript() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic  uuid;
  v_patient uuid;
  v_visit   uuid;
begin
  select clinic_id, patient_id, visit_id into v_clinic, v_patient, v_visit
    from public.visit_voice_transcripts
   where id = new.transcript_id;
  if v_clinic is null then
    raise exception 'VOICE_TRANSCRIPT_NOT_FOUND' using errcode = '23503';
  end if;
  if v_clinic <> new.clinic_id or v_patient <> new.patient_id or v_visit <> new.visit_id then
    raise exception 'VOICE_TRANSCRIPT_MISMATCH' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_voice_analysis_transcript() from public, anon, authenticated;

-- Turns and language edits bump the revision; all other updates keep it.
create or replace function public.bump_voice_transcript_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.original_turns is distinct from old.original_turns
     or new.reviewed_turns is distinct from old.reviewed_turns
     or new.language is distinct from old.language then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end $$;
revoke execute on function public.bump_voice_transcript_revision() from public, anon, authenticated;

create trigger visit_voice_transcripts_touch before update on public.visit_voice_transcripts
  for each row execute function public.touch_updated_at();
create trigger visit_voice_transcripts_clinic_guard
  before insert or update on public.visit_voice_transcripts
  for each row execute function public.force_clinic_id();
create trigger visit_voice_transcripts_links_guard
  before insert or update on public.visit_voice_transcripts
  for each row execute function public.guard_voice_visit_links();
create trigger visit_voice_transcripts_revision_bump
  before update on public.visit_voice_transcripts
  for each row execute function public.bump_voice_transcript_revision();
create trigger visit_voice_transcripts_audit
  after insert or update on public.visit_voice_transcripts
  for each row execute function public.write_audit();

create trigger visit_voice_analyses_touch before update on public.visit_voice_analyses
  for each row execute function public.touch_updated_at();
create trigger visit_voice_analyses_clinic_guard
  before insert or update on public.visit_voice_analyses
  for each row execute function public.force_clinic_id();
create trigger visit_voice_analyses_links_guard
  before insert or update on public.visit_voice_analyses
  for each row execute function public.guard_voice_visit_links();
create trigger visit_voice_analyses_transcript_guard
  before insert or update on public.visit_voice_analyses
  for each row execute function public.guard_voice_analysis_transcript();
create trigger visit_voice_analyses_audit
  after insert or update on public.visit_voice_analyses
  for each row execute function public.write_audit();

create trigger voice_diarization_jobs_touch before update on public.voice_diarization_jobs
  for each row execute function public.touch_updated_at();
create trigger voice_diarization_jobs_links_guard
  before insert or update on public.voice_diarization_jobs
  for each row execute function public.guard_voice_visit_links();

-- ---------- row-level security ----------
alter table public.visit_voice_transcripts enable row level security;
alter table public.visit_voice_analyses enable row level security;
alter table public.voice_diarization_jobs enable row level security;

create policy visit_voice_transcripts_select on public.visit_voice_transcripts
  for select to authenticated
  using (public.is_clinical(clinic_id));
create policy visit_voice_transcripts_insert on public.visit_voice_transcripts
  for insert to authenticated
  with check (public.is_clinical(clinic_id));
create policy visit_voice_transcripts_update on public.visit_voice_transcripts
  for update to authenticated
  using (public.is_clinical(clinic_id))
  with check (public.is_clinical(clinic_id));

create policy visit_voice_analyses_select on public.visit_voice_analyses
  for select to authenticated
  using (public.is_clinical(clinic_id));
create policy visit_voice_analyses_insert on public.visit_voice_analyses
  for insert to authenticated
  with check (public.is_clinical(clinic_id));
create policy visit_voice_analyses_update on public.visit_voice_analyses
  for update to authenticated
  using (public.is_clinical(clinic_id))
  with check (public.is_clinical(clinic_id));

-- No delete policies: browsers may not delete transcripts or analyses.
-- No policies on voice_diarization_jobs: server secret key only.

-- ---------- grants ----------
revoke all on public.visit_voice_transcripts from anon, authenticated;
revoke all on public.visit_voice_analyses from anon, authenticated;
revoke all on public.voice_diarization_jobs from anon, authenticated;

grant select on public.visit_voice_transcripts to authenticated;
grant insert (id, clinic_id, patient_id, visit_id, language, original_turns, reviewed_turns,
              diarization_status)
  on public.visit_voice_transcripts to authenticated;
grant update (original_turns, reviewed_turns, language, diarization_status)
  on public.visit_voice_transcripts to authenticated;

grant select on public.visit_voice_analyses to authenticated;
grant insert (id, clinic_id, patient_id, visit_id, transcript_id, transcript_revision,
              transcript_hash, analysis, model, prompt_version)
  on public.visit_voice_analyses to authenticated;
grant update (selected_rubric_ids, synthesis_applied_at)
  on public.visit_voice_analyses to authenticated;

-- ---------- private voice staging bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-staging', 'voice-staging', false, 2097152, array['audio/wav'])
on conflict (id) do update
  set name = excluded.name,
      public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Path: <clinic_id>/<visit_id>/<session_id>/<index>.wav, only for a clinical member of the
-- clinic that owns the visit. No browser select/update/delete policy on this bucket.
create or replace function public.voice_staging_upload_allowed(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and p_name is not null
    and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{1,4}\.wav$'
    and exists (
      select 1
        from public.visits v
       where v.id::text = split_part(p_name, '/', 2)
         and v.clinic_id::text = split_part(p_name, '/', 1)
         and public.is_clinical(v.clinic_id)
    )
$$;
revoke execute on function public.voice_staging_upload_allowed(text) from public, anon;
grant execute on function public.voice_staging_upload_allowed(text) to authenticated;

create policy voice_staging_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'voice-staging' and public.voice_staging_upload_allowed(name));
