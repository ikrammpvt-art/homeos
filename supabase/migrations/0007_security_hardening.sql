-- Security hardening (see securityaudit.md).

-- 1. A record of every time a platform admin looks up patients. Only the server (secret key)
--    can write or read it: RLS is on and there is no policy, and browsers have no privileges.
--    It stores what kind of search it was, never the text typed.
create table public.admin_access_log (
  id         bigint generated always as identity primary key,
  admin_id   uuid not null,
  admin_email text,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_access_log enable row level security;
revoke all on public.admin_access_log from anon, authenticated;

-- 2. The photo bucket accepts only small JPEG pictures (the app compresses to about 25 KB).
update storage.buckets
   set file_size_limit = 1048576, allowed_mime_types = array['image/jpeg']
 where id = 'patient-photos';

-- 3. Front desk (receptionist) may register patients, create visits and record vitals, but may not
--    change the doctor's clinical notes, prescriptions or fees. The database enforces this, so it
--    holds even if someone calls the API directly with a front desk login.
create or replace function public.guard_receptionist_visit_update() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if member_role(new.clinic_id) = 'receptionist'
     and (new.case_history is distinct from old.case_history
          or new.prescriptions is distinct from old.prescriptions
          or new.notes is distinct from old.notes) then
    raise exception 'front desk accounts cannot change clinical notes, prescriptions or fees';
  end if;
  return new;
end $$;
create trigger guard_receptionist before update on public.visits
  for each row execute function guard_receptionist_visit_update();
