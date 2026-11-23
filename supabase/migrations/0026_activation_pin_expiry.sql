-- 0026: activation PINs expire.
--
-- A PIN is a one-time door key. Before this migration it stayed valid until somebody used or
-- replaced it. It now expires 24 hours after it is issued. Existing pending PINs get a 7-day grace
-- so nobody is locked out in the middle of onboarding; already activated people are untouched.
--
-- The check lives in the database (access_pin_attempt) before the hash is compared, so a stale PIN
-- cannot be used even if an old server copy still calls the function.
-- Additive: one nullable column; function bodies replaced.

alter table public.access_pins add column if not exists expires_at timestamptz;

-- Give already-pending PINs a short grace period; do not change activated or empty rows.
update public.access_pins
   set expires_at = now() + interval '7 days'
 where pin_hash is not null
   and activated_user_id is null
   and expires_at is null;

create or replace function public.access_pin_attempt(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.access_pins;
begin
  select * into r from public.access_pins where email = lower(p_email) for update;
  if not found or r.pin_hash is null then
    return jsonb_build_object('found', false);
  end if;
  if r.expires_at is not null and r.expires_at <= now() then
    return jsonb_build_object('found', true, 'expired', true);
  end if;
  if r.locked_at is not null then
    return jsonb_build_object('found', true, 'locked', true);
  end if;
  update public.access_pins
     set failed_attempts = failed_attempts + 1,
         locked_at = case when failed_attempts + 1 >= 5 then now() else null end,
         updated_at = now()
   where email = r.email;
  return jsonb_build_object('found', true, 'locked', false, 'attempts', r.failed_attempts + 1,
                            'pin_hash', r.pin_hash, 'salt', r.salt);
end $$;

-- Old 2-argument step, kept for a server that has not been updated yet.
create or replace function public.access_pin_success(p_email text, p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.access_pins
     set activated_user_id = p_user, activated_at = now(),
         pin_hash = null, salt = null, failed_attempts = 0, locked_at = null, updated_at = now()
   where email = lower(p_email)
     and pin_hash is not null
     and (expires_at is null or expires_at > now())
$$;

-- Current 3-argument step: activate only the exact hash that was compared, and only while valid.
create or replace function public.access_pin_success(p_email text, p_user uuid, p_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.access_pins
     set activated_user_id = p_user, activated_at = now(),
         pin_hash = null, salt = null, failed_attempts = 0, locked_at = null, updated_at = now()
   where email = lower(p_email)
     and pin_hash is not null
     and pin_hash = p_hash
     and (expires_at is null or expires_at > now());
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke execute on function public.access_pin_attempt(text) from public, anon, authenticated;
revoke execute on function public.access_pin_success(text, uuid) from public, anon, authenticated;
revoke execute on function public.access_pin_success(text, uuid, text) from public, anon, authenticated;
grant execute on function public.access_pin_attempt(text) to service_role;
grant execute on function public.access_pin_success(text, uuid) to service_role;
grant execute on function public.access_pin_success(text, uuid, text) to service_role;
