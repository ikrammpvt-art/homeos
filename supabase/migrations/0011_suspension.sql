-- 0011: suspension that keeps every record, and a safer PIN success step.
--
-- Suspending a person must not delete anything. A row in suspended_users makes is_activated() false,
-- and every clinic rule already goes through is_activated() (0010), so the database refuses that
-- person's reads and writes at once. Removing the row restores exactly what they had before,
-- with no new PIN. The server also bans the login so they cannot sign in (see server/adminApi.js).

create table public.suspended_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  email        text,
  suspended_at timestamptz not null default now(),
  suspended_by uuid references auth.users(id) on delete set null
);

-- Server only, like platform_admins and access_pins: RLS on, no policies, no browser privileges.
alter table public.suspended_users enable row level security;
revoke all on public.suspended_users from anon, authenticated;

-- "Is this signed-in person suspended?" Only used to choose which screen to show; the real block is
-- is_activated() below. Returns only the caller's own answer.
create or replace function public.is_suspended() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from suspended_users where user_id = auth.uid())
$$;
revoke execute on function public.is_suspended() from public, anon;
grant execute on function public.is_suspended() to authenticated;

-- Same as 0010, plus: a suspended person is never let in (admins cannot be suspended by the server).
create or replace function public.is_activated() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and not exists (select 1 from suspended_users where user_id = auth.uid())
    and (
      exists (select 1 from platform_admins where user_id = auth.uid())
      or exists (select 1 from access_pins where activated_user_id = auth.uid())
    )
$$;

-- PIN success that only works if the PIN row is still the one that was compared. If an admin revokes
-- or replaces the PIN in the instant between the server comparing it and calling this, nothing is
-- activated. Returns true only when exactly one row was activated. The old 2-argument function from
-- 0010 stays so a server that has not been updated yet keeps working; drop it later.
create or replace function public.access_pin_success(p_email text, p_user uuid, p_hash text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update access_pins
     set activated_user_id = p_user, activated_at = now(),
         pin_hash = null, salt = null, failed_attempts = 0, locked_at = null, updated_at = now()
   where email = lower(p_email) and pin_hash is not null and pin_hash = p_hash;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke execute on function public.access_pin_success(text, uuid, text) from public, anon, authenticated;
grant execute on function public.access_pin_success(text, uuid, text) to service_role;
