-- 0023: doctor and clinic profiles, printed on prescriptions instead of made-up letterhead text.
--   * doctor_profiles: one row per signed-in person (name, qualification, registration number).
--     Only that person can read or change their own row.
--   * clinic_profiles: one row per clinic (address, phone, email, website). Every member of the clinic
--     can read it (it goes on the printout); only the clinic owner can write it.
--     The clinic NAME stays in clinics.name (owners can already rename their clinic, 0008).
-- Additive: two new tables, nothing existing changes. Empty text means "not filled in yet"; the app
-- decides which fields are required before printing.

create table public.doctor_profiles (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  full_name        text not null default '' check (length(full_name) <= 120),
  qualification    text not null default '' check (length(qualification) <= 120),
  registration_no  text not null default '' check (length(registration_no) <= 60),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.clinic_profiles (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null unique references public.clinics(id),
  address     text not null default '' check (length(address) <= 500),
  phone       text not null default '' check (length(phone) <= 40),
  email       text not null default '' check (length(email) <= 254),
  website     text not null default '' check (length(website) <= 200),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger touch before update on public.doctor_profiles for each row execute function touch_updated_at();
create trigger touch before update on public.clinic_profiles for each row execute function touch_updated_at();
create trigger guard before insert or update on public.clinic_profiles for each row execute function guard_hosted_clinic();
-- Clinic contact changes are recorded in the clinic's audit log (who changed which field, not the values).
create trigger audit after insert or update on public.clinic_profiles for each row execute function write_audit();

alter table public.doctor_profiles enable row level security;
alter table public.clinic_profiles enable row level security;

-- Own row only. is_activated() keeps people without a PIN out, like every other table.
create policy doctor_profiles_select on public.doctor_profiles for select to authenticated
  using (user_id = auth.uid() and is_activated());
create policy doctor_profiles_insert on public.doctor_profiles for insert to authenticated
  with check (user_id = auth.uid() and is_activated());
create policy doctor_profiles_update on public.doctor_profiles for update to authenticated
  using (user_id = auth.uid() and is_activated())
  with check (user_id = auth.uid() and is_activated());

-- member_role() and is_member() already include is_activated() (0010).
create policy clinic_profiles_select on public.clinic_profiles for select to authenticated
  using (is_member(clinic_id));
create policy clinic_profiles_insert on public.clinic_profiles for insert to authenticated
  with check (member_role(clinic_id) = 'owner');
create policy clinic_profiles_update on public.clinic_profiles for update to authenticated
  using (member_role(clinic_id) = 'owner')
  with check (member_role(clinic_id) = 'owner');

-- No deletes from browsers. Keys (user_id, clinic_id, id) cannot be changed after insert.
revoke all on public.doctor_profiles, public.clinic_profiles from anon, authenticated;
grant select on public.doctor_profiles, public.clinic_profiles to authenticated;
grant insert (user_id, full_name, qualification, registration_no) on public.doctor_profiles to authenticated;
grant update (full_name, qualification, registration_no) on public.doctor_profiles to authenticated;
grant insert (clinic_id, address, phone, email, website) on public.clinic_profiles to authenticated;
grant update (address, phone, email, website) on public.clinic_profiles to authenticated;
