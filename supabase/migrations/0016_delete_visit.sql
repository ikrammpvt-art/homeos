-- Permanent delete of one OPD visit (doctor made it by mistake).
--
-- Rules (owner decision 2026-11-03):
--   * Only the visit goes. The patient and their PRN stay.
--   * Only an owner or doctor of that clinic may do it (receptionists may not).
--   * The browser has no delete right on tables, so the only way is this one function.
--   * The visit's Google Sheet row is removed too: this function leaves a note in
--     sheet_row_deletions (PRN + visit number only, no medical data) and the Sheets worker
--     removes that one row, then marks the note done.
--   * The audit log records who deleted which visit id, never its content.

create table public.sheet_row_deletions (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null,
  prn        text not null,
  visit_no   integer not null,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index sheet_row_deletions_pending on public.sheet_row_deletions (clinic_id) where done_at is null;
alter table public.sheet_row_deletions enable row level security;
revoke all on public.sheet_row_deletions from anon, authenticated;

create or replace function public.delete_visit(p_visit_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.visits%rowtype; v_prn text;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    return; -- already gone (a retry after a lost reply): nothing to do
  end if;
  if not is_clinical(v.clinic_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select prn into v_prn from public.patients where id = v.patient_id;
  insert into public.sheet_row_deletions (clinic_id, patient_id, prn, visit_no)
  values (v.clinic_id, v.patient_id, coalesce(v_prn, ''), v.visit_no);
  delete from public.visits where id = v.id;
  insert into public.audit_logs (clinic_id, actor, table_name, row_id, action, changed)
  values (v.clinic_id, auth.uid(), 'visits', v.id, 'DELETE', null);
end $$;

revoke execute on function public.delete_visit(uuid) from public, anon;
grant execute on function public.delete_visit(uuid) to authenticated;
