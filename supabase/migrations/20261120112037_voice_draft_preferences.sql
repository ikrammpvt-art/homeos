-- Doctor-private instructions for the optional AI voice-draft refinement.
-- This intentionally stores style only, never reusable patient transcripts or generated notes.
-- Visit text remains in its own clinic-scoped visit record and is sent to an AI provider only when
-- a clinician explicitly presses Create/Re-improve draft for that visit.

create table public.voice_draft_preferences (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  doctor_id uuid not null references auth.users(id) on delete cascade,
  instructions text not null default '' check (char_length(instructions) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (clinic_id, doctor_id)
);

create trigger touch before update on public.voice_draft_preferences
  for each row execute function touch_updated_at();
create trigger guard before insert or update on public.voice_draft_preferences
  for each row execute function guard_hosted_clinic();

alter table public.voice_draft_preferences enable row level security;

-- A doctor can see and change only their own preferences in a clinic where they are clinical staff.
-- The clinic_id and doctor_id are both checked on writes, so neither may be reassigned.
create policy voice_draft_preferences_select on public.voice_draft_preferences for select to authenticated
  using (doctor_id = (select auth.uid()) and is_clinical(clinic_id));
create policy voice_draft_preferences_insert on public.voice_draft_preferences for insert to authenticated
  with check (doctor_id = (select auth.uid()) and is_clinical(clinic_id));
create policy voice_draft_preferences_update on public.voice_draft_preferences for update to authenticated
  using (doctor_id = (select auth.uid()) and is_clinical(clinic_id))
  with check (doctor_id = (select auth.uid()) and is_clinical(clinic_id));

revoke all on public.voice_draft_preferences from anon, authenticated;
grant select on public.voice_draft_preferences to authenticated;
grant insert (clinic_id, doctor_id, instructions) on public.voice_draft_preferences to authenticated;
grant update (instructions) on public.voice_draft_preferences to authenticated;
