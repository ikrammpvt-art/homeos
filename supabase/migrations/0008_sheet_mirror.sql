-- Google Sheets mirror (chunk 8). The sheet is a one-way, slightly delayed copy of the visits table.
--
-- Which sheet belongs to which clinic lives in its own table that only the server can touch. It is
-- NOT inside clinics.settings: clinic owners may edit their own clinic row, and a sheet id edited by
-- an owner could point their patients' rows at someone else's sheet.
create table public.clinic_sheets (
  clinic_id      uuid primary key references public.clinics(id),
  spreadsheet_id text not null unique,          -- one sheet belongs to one clinic, never shared
  tab_name       text not null,
  is_master      boolean not null default false, -- the owner's master sheet; only a platform admin may link it
  last_sync_at   timestamptz,
  last_error     text,
  next_try_at    timestamptz,                    -- back-off after a Google rate limit
  created_at     timestamptz not null default now()
);
alter table public.clinic_sheets enable row level security;
revoke all on public.clinic_sheets from anon, authenticated;

-- A worker marks the visits it is working on so two workers never take the same ones.
alter table public.visits add column sheet_claimed_until timestamptz;
create index visits_sheet_pending on public.visits (clinic_id) where sheet_synced_at is null;

-- Touching only the sheet bookkeeping columns must not look like a new edit, otherwise every sync
-- would make the visit "changed" again, forever. Same for the audit log.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'visits'
     and (to_jsonb(new) - 'sheet_synced_at' - 'sheet_claimed_until' - 'updated_at')
         = (to_jsonb(old) - 'sheet_synced_at' - 'sheet_claimed_until' - 'updated_at') then
    new.updated_at := old.updated_at;
    return new;
  end if;
  new.updated_at := now();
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
    where n.value is distinct from (to_jsonb(old) -> n.key)
      and n.key not in ('updated_at', 'sheet_synced_at', 'sheet_claimed_until');
    if changed is null then
      return new; -- only sheet bookkeeping changed: nothing worth recording
    end if;
  end if;
  insert into audit_logs (clinic_id, actor, table_name, row_id, action, changed)
  values (cid, auth.uid(), tg_table_name, rid, tg_op, changed);
  return coalesce(new, old);
end $$;

-- When a patient's details change (name, phone, PRN...), their visits need to be written again.
create or replace function public.patient_changed_resync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.data is distinct from old.data or new.prn is distinct from old.prn then
    update visits set sheet_synced_at = null where patient_id = new.id;
  end if;
  return new;
end $$;
create trigger patient_resync after update on public.patients
  for each row execute function patient_changed_resync();

-- Takes up to p_limit visits that need writing and marks them as taken for 5 minutes.
-- "skip locked" means two workers running at the same time get different visits.
create or replace function public.claim_sheet_visits(p_limit integer) returns setof public.visits
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select v.id from visits v
    join clinic_sheets s on s.clinic_id = v.clinic_id
    where (v.sheet_synced_at is null or v.updated_at > v.sheet_synced_at)
      and (v.sheet_claimed_until is null or v.sheet_claimed_until < now())
      and (s.next_try_at is null or s.next_try_at < now())
    order by v.updated_at
    limit p_limit
    for update of v skip locked
  )
  update visits v set sheet_claimed_until = now() + interval '5 minutes'
  from picked where v.id = picked.id
  returning v.*;
end $$;
revoke execute on function public.claim_sheet_visits(integer) from public, anon, authenticated;
revoke execute on function public.patient_changed_resync() from public, anon, authenticated;

-- Owners may rename their clinic and nothing else. (Before, they could write any column, including settings.)
revoke update on public.clinics from authenticated;
grant update (name) on public.clinics to authenticated;
