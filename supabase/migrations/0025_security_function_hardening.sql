-- 0025: harden SECURITY DEFINER helpers and stop one account from farming owned clinics.
--
-- * Helpers used inside RLS policies now run with an empty search_path and fully qualified names.
--   This removes any chance of a shadowing object changing what a definer function reads or writes.
-- * create_clinic still needs a real signed-in, activated person. It now also refuses a second
--   self-service clinic for an account that already OWNS one. A doctor who is only staff somewhere
--   may still create their own clinic; an owner who needs another clinic is added by an admin.
--   The error is 55000 (not 23505) so the app does not mistake it for a duplicate clinic code.
--
-- Additive: replaces function bodies only; no table or data change.

-- ---------- identity and membership helpers (the same answers as before) ----------
create or replace function public.is_suspended() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists (select 1 from public.suspended_users where user_id = auth.uid())
$$;
revoke execute on function public.is_suspended() from public, anon;
grant execute on function public.is_suspended() to authenticated;

create or replace function public.is_activated() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and not exists (select 1 from public.suspended_users where user_id = auth.uid())
    and (
      exists (select 1 from public.platform_admins where user_id = auth.uid())
      or exists (select 1 from public.access_pins where activated_user_id = auth.uid())
    )
$$;
revoke execute on function public.is_activated() from public, anon;
grant execute on function public.is_activated() to authenticated;

create or replace function public.member_role(cid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.clinic_members
   where clinic_id = cid and user_id = auth.uid() and public.is_activated()
$$;
revoke execute on function public.member_role(uuid) from public, anon;
grant execute on function public.member_role(uuid) to authenticated;

create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clinic_members
     where clinic_id = cid and user_id = auth.uid()
  ) and public.is_activated()
$$;
revoke execute on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;

create or replace function public.is_clinical(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clinic_members
     where clinic_id = cid and user_id = auth.uid() and role in ('owner', 'doctor')
  ) and public.is_activated()
$$;
revoke execute on function public.is_clinical(uuid) from public, anon;
grant execute on function public.is_clinical(uuid) to authenticated;

-- ---------- self-service clinic creation ----------
create or replace function public.create_clinic(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_cid  uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.is_activated() then
    raise exception 'ACTIVATION_REQUIRED' using errcode = '42501';
  end if;
  if v_code !~ '^[A-Z0-9_-]{3,32}$' then
    raise exception 'BAD_CODE' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'BAD_NAME' using errcode = '22023';
  end if;
  -- One self-service clinic per account. Staff who are not owners may still become owners once;
  -- an owner who genuinely needs a second clinic is added by an administrator.
  if exists (
    select 1 from public.clinic_members
     where user_id = v_uid and role = 'owner'
  ) then
    raise exception 'ALREADY_OWNS_CLINIC' using errcode = '55000';
  end if;

  insert into public.clinics (code, name) values (v_code, v_name) returning id into v_cid;
  insert into public.hosted_clinics (clinic_id) values (v_cid);
  insert into public.clinic_members (clinic_id, user_id, role) values (v_cid, v_uid, 'owner');
  return v_cid;
end $$;
revoke all on function public.create_clinic(text, text) from public, anon;
grant execute on function public.create_clinic(text, text) to authenticated;
