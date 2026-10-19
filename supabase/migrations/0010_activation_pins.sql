-- Activation PINs: a person who is not a platform admin cannot use any clinic data until they have
-- entered the one-time PIN that an admin (or, for staff, their clinic owner) set for their email.
--
-- The check lives in the database (is_activated()), not only in the app, because browsers talk to
-- Supabase directly: a PIN screen in the app alone could be skipped. The PIN itself is checked by the
-- server (scrypt hash, 5 tries, then locked) and is deleted from the table once it has been used.

create table public.access_pins (
  email             text primary key check (email = lower(email)),
  pin_hash          text,                       -- scrypt hash; null once the PIN has been used
  salt              text,
  set_by            uuid references auth.users(id) on delete set null,
  set_by_clinic     uuid references public.clinics(id) on delete set null,   -- set when an owner issued it for staff
  failed_attempts   int  not null default 0,
  locked_at         timestamptz,
  activated_user_id uuid references auth.users(id) on delete set null,
  activated_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index access_pins_activated_idx on public.access_pins (activated_user_id);

-- Server only, like platform_admins: RLS on, no policies, no browser privileges.
alter table public.access_pins enable row level security;
revoke all on public.access_pins from anon, authenticated;

-- Everyone who is already in a clinic keeps working (no lock-out of existing owners and staff).
insert into public.access_pins (email, activated_user_id, activated_at)
select lower(u.email), u.id, now()
from auth.users u
where u.email is not null
  and u.id in (select user_id from public.clinic_members)
on conflict (email) do nothing;

-- "Has this signed-in person been let in?" Platform admins are always let in.
create or replace function public.is_activated() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from platform_admins where user_id = auth.uid())
    or exists (select 1 from access_pins where activated_user_id = auth.uid())
  )
$$;
revoke execute on function public.is_activated() from public, anon;
grant execute on function public.is_activated() to authenticated;

-- Every clinic rule goes through these three helpers, so adding the check here gates everything:
-- patients, visits, certificates, WhatsApp, audit, photos, clinic edits.
create or replace function public.member_role(cid uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from clinic_members where clinic_id = cid and user_id = auth.uid() and is_activated()
$$;

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clinic_members where clinic_id = cid and user_id = auth.uid()) and is_activated()
$$;

create or replace function public.is_clinical(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clinic_members where clinic_id = cid and user_id = auth.uid() and role in ('owner','doctor'))
    and is_activated()
$$;

-- Creating a clinic also needs activation.
create or replace function public.create_clinic(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not is_activated() then raise exception 'activation required'; end if;
  insert into clinics (code, name) values (upper(btrim(p_code)), btrim(p_name)) returning id into cid;
  insert into hosted_clinics (clinic_id) values (cid);
  insert into clinic_members (clinic_id, user_id, role) values (cid, auth.uid(), 'owner');
  return cid;
end $$;

-- One PIN try, counted BEFORE the PIN is compared. The row is locked while this runs, so even
-- many parallel guesses get at most 5 tries in total. Returns what the server needs to compare.
create or replace function public.access_pin_attempt(p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r access_pins;
begin
  select * into r from access_pins where email = lower(p_email) for update;
  if not found or r.pin_hash is null then
    return jsonb_build_object('found', false);
  end if;
  if r.locked_at is not null then
    return jsonb_build_object('found', true, 'locked', true);
  end if;
  update access_pins
     set failed_attempts = failed_attempts + 1,
         locked_at = case when failed_attempts + 1 >= 5 then now() else null end,
         updated_at = now()
   where email = r.email;
  return jsonb_build_object('found', true, 'locked', false, 'attempts', r.failed_attempts + 1,
                            'pin_hash', r.pin_hash, 'salt', r.salt);
end $$;

-- The PIN was right: let the person in and throw the PIN away (it is one-time).
create or replace function public.access_pin_success(p_email text, p_user uuid) returns void
language sql security definer set search_path = public as $$
  update access_pins
     set activated_user_id = p_user, activated_at = now(),
         pin_hash = null, salt = null, failed_attempts = 0, locked_at = null, updated_at = now()
   where email = lower(p_email)
$$;

revoke execute on function public.access_pin_attempt(text) from public, anon, authenticated;
revoke execute on function public.access_pin_success(text, uuid) from public, anon, authenticated;
grant execute on function public.access_pin_attempt(text) to service_role;
grant execute on function public.access_pin_success(text, uuid) to service_role;
