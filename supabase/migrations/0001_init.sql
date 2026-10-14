-- HomeoOS 0001_init: single-project, cell-ready schema (ARCHITECTURE_TARGET.md sections 5, 7, 9.0).
-- Isolation: every row has clinic_id; RLS checks clinic_members for auth.uid().
-- No delete policies anywhere: nobody can delete rows through the API.

create extension if not exists pgcrypto;

-- ---------- core tables ----------
create table public.clinics (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9_-]{1,32}$'),
  name        text not null,
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.clinic_members (
  clinic_id   uuid not null references public.clinics(id),
  user_id     uuid not null references auth.users(id),
  role        text not null check (role in ('owner','doctor','receptionist')),
  created_at  timestamptz not null default now(),
  primary key (clinic_id, user_id)
);
create index on public.clinic_members (user_id);

-- Which clinics this database may hold (cell guard, section 9.4 layer 3).
create table public.hosted_clinics (
  clinic_id uuid primary key references public.clinics(id)
);

-- Atomic per-clinic counters for PRN and OPD numbers.
create table public.clinic_counters (
  clinic_id uuid not null references public.clinics(id),
  kind      text not null,            -- 'prn' or 'opd:YYYY-MM-DD'
  last_no   integer not null default 0,
  primary key (clinic_id, kind)
);

create table public.patients (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics(id),
  prn           text,                                  -- assigned by trigger when null
  data          jsonb not null default '{}'::jsonb,    -- demographics: title, firstName, middleName, surname, phone, ...
  phone_digits  text generated always as (right(regexp_replace(coalesce(data->>'phone',''), '\D', '', 'g'), 10)) stored,
  full_name     text generated always as (
                  btrim(regexp_replace(coalesce(data->>'firstName','') || ' ' || coalesce(data->>'middleName','') || ' ' || coalesce(data->>'surname',''), '\s+', ' ', 'g'))
                ) stored,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (clinic_id, prn)
);
create index on public.patients (phone_digits);

create table public.visits (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics(id),
  patient_id      uuid not null references public.patients(id),
  visit_no        integer,                              -- assigned by trigger when null
  opd_no          integer,                              -- assigned by trigger when null
  date            date not null default current_date,
  status          text not null default 'Waiting',
  vitals          jsonb not null default '{}'::jsonb,
  case_history    jsonb not null default '{}'::jsonb,
  prescriptions   jsonb not null default '{}'::jsonb,
  notes           jsonb not null default '{}'::jsonb,
  sheet_synced_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (patient_id, visit_no)
);
create index on public.visits (clinic_id, date desc);
create index on public.visits (clinic_id) where status <> 'Completed';
create index on public.visits (patient_id);

create table public.certificates (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics(id),
  patient_id  uuid references public.patients(id),
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.certificates (clinic_id);

create table public.whatsapp_messages (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics(id),
  patient_id  uuid references public.patients(id),
  direction   text not null check (direction in ('in','out')),
  phone_digits text,
  body        text,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.whatsapp_messages (clinic_id, created_at desc);

-- Insert-only. Stores which fields changed, never their values.
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  clinic_id   uuid not null,
  actor       uuid,
  table_name  text not null,
  row_id      uuid,
  action      text not null,
  changed     text[],
  created_at  timestamptz not null default now()
);
create index on public.audit_logs (clinic_id, created_at desc);

-- ---------- helper functions ----------
create or replace function public.member_role(cid uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from clinic_members where clinic_id = cid and user_id = auth.uid()
$$;

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clinic_members where clinic_id = cid and user_id = auth.uid())
$$;

create or replace function public.is_clinical(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clinic_members where clinic_id = cid and user_id = auth.uid() and role in ('owner','doctor'))
$$;

-- ---------- triggers ----------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create or replace function public.guard_hosted_clinic() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from hosted_clinics where clinic_id = new.clinic_id) then
    raise exception 'clinic % is not hosted in this database', new.clinic_id;
  end if;
  return new;
end $$;

create or replace function public.next_counter(cid uuid, k text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into clinic_counters (clinic_id, kind, last_no) values (cid, k, 1)
  on conflict (clinic_id, kind) do update set last_no = clinic_counters.last_no + 1
  returning last_no into n;
  return n;
end $$;

create or replace function public.assign_prn() returns trigger
language plpgsql as $$
begin
  if new.prn is null or btrim(new.prn) = '' then
    new.prn := lpad(next_counter(new.clinic_id, 'prn')::text, 4, '0');
  end if;
  return new;
end $$;

create or replace function public.assign_visit_numbers() returns trigger
language plpgsql as $$
begin
  if new.visit_no is null then
    perform 1 from patients where id = new.patient_id for update;
    select coalesce(max(visit_no), 0) + 1 into new.visit_no from visits where patient_id = new.patient_id;
  end if;
  if new.opd_no is null then
    new.opd_no := next_counter(new.clinic_id, 'opd:' || new.date::text);
  end if;
  return new;
end $$;

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare changed text[]; cid uuid; rid uuid;
begin
  cid := coalesce(new.clinic_id, old.clinic_id);
  rid := coalesce(new.id, old.id);
  if tg_op = 'UPDATE' then
    select array_agg(n.key) into changed
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from (to_jsonb(old) -> n.key) and n.key <> 'updated_at';
  end if;
  insert into audit_logs (clinic_id, actor, table_name, row_id, action, changed)
  values (cid, auth.uid(), tg_table_name, rid, tg_op, changed);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['clinics','patients','visits','certificates','whatsapp_messages'] loop
    execute format('create trigger touch before update on public.%I for each row execute function touch_updated_at()', t);
  end loop;
  foreach t in array array['patients','visits','certificates','whatsapp_messages','clinic_counters'] loop
    execute format('create trigger guard before insert or update on public.%I for each row execute function guard_hosted_clinic()', t);
  end loop;
  foreach t in array array['patients','visits','certificates'] loop
    execute format('create trigger audit after insert or update on public.%I for each row execute function write_audit()', t);
  end loop;
end $$;

create trigger assign_prn before insert on public.patients for each row execute function assign_prn();
create trigger assign_visit_numbers before insert on public.visits for each row execute function assign_visit_numbers();

-- ---------- create a clinic (used at sign-up) ----------
create or replace function public.create_clinic(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into clinics (code, name) values (upper(btrim(p_code)), btrim(p_name)) returning id into cid;
  insert into hosted_clinics (clinic_id) values (cid);
  insert into clinic_members (clinic_id, user_id, role) values (cid, auth.uid(), 'owner');
  return cid;
end $$;

-- ---------- row level security ----------
alter table public.clinics           enable row level security;
alter table public.clinic_members    enable row level security;
alter table public.hosted_clinics    enable row level security;
alter table public.clinic_counters   enable row level security;
alter table public.patients          enable row level security;
alter table public.visits            enable row level security;
alter table public.certificates      enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.audit_logs        enable row level security;

create policy clinics_read   on public.clinics for select to authenticated using (is_member(id));
create policy clinics_update on public.clinics for update to authenticated
  using (member_role(id) = 'owner') with check (member_role(id) = 'owner');

create policy members_read on public.clinic_members for select to authenticated
  using (user_id = auth.uid() or is_member(clinic_id));
-- Staff are added by the server (secret key), not from the browser.

-- patients and visits: all roles (receptionist does intake)
create policy patients_read   on public.patients for select to authenticated using (is_member(clinic_id));
create policy patients_insert on public.patients for insert to authenticated with check (is_member(clinic_id));
create policy patients_update on public.patients for update to authenticated
  using (is_member(clinic_id)) with check (is_member(clinic_id));

create policy visits_read   on public.visits for select to authenticated using (is_member(clinic_id));
create policy visits_insert on public.visits for insert to authenticated with check (is_member(clinic_id));
create policy visits_update on public.visits for update to authenticated
  using (is_member(clinic_id)) with check (is_member(clinic_id));

-- certificates and WhatsApp: owner and doctor only
create policy certs_read   on public.certificates for select to authenticated using (is_clinical(clinic_id));
create policy certs_insert on public.certificates for insert to authenticated with check (is_clinical(clinic_id));
create policy certs_update on public.certificates for update to authenticated
  using (is_clinical(clinic_id)) with check (is_clinical(clinic_id));

create policy wa_read   on public.whatsapp_messages for select to authenticated using (is_clinical(clinic_id));
create policy wa_insert on public.whatsapp_messages for insert to authenticated with check (is_clinical(clinic_id));

create policy audit_read on public.audit_logs for select to authenticated using (is_clinical(clinic_id));
-- hosted_clinics, clinic_counters, audit inserts: no browser policies (server / triggers only).

-- ---------- privileges ----------
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update on public.patients, public.visits, public.certificates to authenticated;
grant select, insert on public.whatsapp_messages to authenticated;
grant select, update on public.clinics to authenticated;
grant select on public.clinic_members, public.audit_logs to authenticated;
grant execute on function public.create_clinic(text, text) to authenticated;
revoke execute on function public.next_counter(uuid, text) from public, anon, authenticated;

-- ---------- private photo bucket: path = clinic_id/patient_id.jpg ----------
insert into storage.buckets (id, name, public) values ('patient-photos', 'patient-photos', false)
on conflict (id) do nothing;

create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'patient-photos' and is_member(((storage.foldername(name))[1])::uuid));
create policy photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'patient-photos' and is_member(((storage.foldername(name))[1])::uuid));
create policy photos_update on storage.objects for update to authenticated
  using (bucket_id = 'patient-photos' and is_member(((storage.foldername(name))[1])::uuid));
