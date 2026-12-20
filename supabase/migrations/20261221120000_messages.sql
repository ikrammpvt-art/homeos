-- Messages feature: clinic-shared saved templates and shared reminder action tracking.
-- Additive migration. Browsers talk to Supabase directly; RLS and column grants keep every row
-- inside its own clinic, stop browser deletes, and stop bookkeeping or key column rewrites.

create table public.message_templates (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics(id) on delete cascade,
  kind        text not null check (kind in ('new_patient', 'overdue_followup')),
  name        text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  body        text not null check (body = btrim(body) and char_length(body) between 1 and 1500),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Active template names are unique per clinic and kind, ignoring letter case.
create unique index message_templates_active_name_idx
  on public.message_templates (clinic_id, kind, lower(btrim(name)))
  where archived_at is null;

create table public.message_reminders (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  patient_id      uuid not null references public.patients(id) on delete cascade,
  kind            text not null check (kind in ('new_patient', 'overdue_followup')),
  source_visit_id uuid references public.visits(id) on delete cascade,
  anchor_date     date not null,
  status          text not null default 'opened' check (status in ('opened', 'contacted', 'skipped')),
  last_opened_at  timestamptz,
  contacted_at    timestamptz,
  skipped_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint message_reminders_kind_source check (
    (kind = 'new_patient' and source_visit_id is null)
    or (kind = 'overdue_followup' and source_visit_id is not null)
  ),
  constraint message_reminders_action_timestamps check (
    (status = 'opened' and last_opened_at is not null and contacted_at is null and skipped_at is null)
    or (status = 'contacted' and contacted_at is not null and skipped_at is null)
    or (status = 'skipped' and skipped_at is not null and contacted_at is null)
  )
);

create unique index message_reminders_new_patient_key
  on public.message_reminders (clinic_id, patient_id, anchor_date)
  where kind = 'new_patient';
create unique index message_reminders_overdue_key
  on public.message_reminders (clinic_id, source_visit_id, anchor_date)
  where kind = 'overdue_followup';
create index message_reminders_clinic_anchor_idx
  on public.message_reminders (clinic_id, anchor_date desc);

-- ---------- triggers ----------
create trigger touch before update on public.message_templates
  for each row execute function public.touch_updated_at();
create trigger message_templates_clinic_guard
  before insert or update on public.message_templates
  for each row execute function public.force_clinic_id();

create trigger touch before update on public.message_reminders
  for each row execute function public.touch_updated_at();
create trigger message_reminders_clinic_guard
  before insert or update on public.message_reminders
  for each row execute function public.force_clinic_id();
create trigger guard_message_reminder_patient_clinic
  before insert or update of patient_id, clinic_id on public.message_reminders
  for each row execute function public.guard_patient_clinic();

-- A follow-up reminder's source visit must exist and belong to the same clinic and patient.
create or replace function public.guard_message_reminder_source_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic  uuid;
  v_patient uuid;
begin
  if new.source_visit_id is null then
    return new;
  end if;
  select clinic_id, patient_id into v_clinic, v_patient
    from public.visits
   where id = new.source_visit_id;
  if v_clinic is null then
    raise exception 'source visit not found' using errcode = '23503';
  end if;
  if v_clinic <> new.clinic_id then
    raise exception 'source visit belongs to another clinic' using errcode = '42501';
  end if;
  if v_patient <> new.patient_id then
    raise exception 'source visit belongs to another patient' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_message_reminder_source_visit() from public, anon, authenticated;

create trigger guard_message_reminder_source_visit
  before insert or update of source_visit_id, patient_id, clinic_id, kind
  on public.message_reminders
  for each row execute function public.guard_message_reminder_source_visit();

-- ---------- row-level security ----------
alter table public.message_templates enable row level security;
alter table public.message_reminders enable row level security;

create policy message_templates_select on public.message_templates
  for select to authenticated
  using (public.is_member(clinic_id));
create policy message_templates_insert on public.message_templates
  for insert to authenticated
  with check (public.is_member(clinic_id));
create policy message_templates_update on public.message_templates
  for update to authenticated
  using (public.is_member(clinic_id))
  with check (public.is_member(clinic_id));

create policy message_reminders_select on public.message_reminders
  for select to authenticated
  using (public.is_member(clinic_id));
create policy message_reminders_insert on public.message_reminders
  for insert to authenticated
  with check (public.is_member(clinic_id));
create policy message_reminders_update on public.message_reminders
  for update to authenticated
  using (public.is_member(clinic_id))
  with check (public.is_member(clinic_id));

-- No delete policies: browsers may not delete templates or reminders.

-- ---------- grants ----------
revoke all on public.message_templates from anon, authenticated;
revoke all on public.message_reminders from anon, authenticated;

grant select on public.message_templates to authenticated;
grant insert (id, clinic_id, kind, name, body)
  on public.message_templates to authenticated;
grant update (name, body, archived_at)
  on public.message_templates to authenticated;

grant select on public.message_reminders to authenticated;
grant insert (id, clinic_id, patient_id, kind, source_visit_id, anchor_date, status,
              last_opened_at, contacted_at, skipped_at)
  on public.message_reminders to authenticated;
grant update (status, last_opened_at, contacted_at, skipped_at)
  on public.message_reminders to authenticated;
