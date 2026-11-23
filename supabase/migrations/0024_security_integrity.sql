-- 0024: close the integrity holes found by scripts/attack-check.mjs.
--
-- The browser may only change the fields the screens actually edit. Before this migration the
-- table-level grants let a signed-in member write bookkeeping columns directly (sheet copy state,
-- created_at) and store multi-megabyte records. Cross-clinic patient references were also accepted
-- on visits/certificates. None of this crossed tenant RLS, but it could block the Sheet mirror,
-- back-date records or attach one clinic's visit to another clinic's patient.
--
-- Additive and non-destructive: new constraints are NOT VALID, so existing rows are left alone and
-- only new writes are checked. Column grants are narrowed, never widened.

-- ---------- 1. Browser write columns: patients ----------
revoke insert, update on public.patients from authenticated;
grant insert (id, clinic_id, prn, data) on public.patients to authenticated;
grant update (prn, data) on public.patients to authenticated;

-- ---------- 2. Browser write columns: visits ----------
-- sheet_synced_at / sheet_claimed_until belong to the Sheet worker only (secret-key server role).
revoke insert, update on public.visits from authenticated;
grant insert (id, clinic_id, patient_id, visit_no, opd_no, date, status, vitals,
              case_history, prescriptions, notes) on public.visits to authenticated;
grant update (date, status, vitals, case_history, prescriptions, notes) on public.visits to authenticated;

-- ---------- 3. Browser write columns: certificates ----------
revoke insert, update on public.certificates from authenticated;
grant insert (id, clinic_id, patient_id, data) on public.certificates to authenticated;
grant update (patient_id, data) on public.certificates to authenticated;

-- ---------- 4. Browser write columns: WhatsApp messages ----------
revoke insert on public.whatsapp_messages from authenticated;
grant insert (id, clinic_id, patient_id, direction, phone_digits, body, meta)
  on public.whatsapp_messages to authenticated;

-- ---------- 5. Visit status must be one the app understands ----------
-- NOT VALID keeps any historical odd value readable; new writes must use the real list.
alter table public.visits
  add constraint visits_status_allowed
  check (status in ('Waiting', 'In Consultation', 'Completed')) not valid;

-- ---------- 6. Record size limits (one visit stays a normal row, not a storage dump) ----------
alter table public.patients
  add constraint patients_data_size check (pg_column_size(data) <= 1048576) not valid;
alter table public.visits
  add constraint visits_vitals_size check (pg_column_size(vitals) <= 1048576) not valid,
  add constraint visits_case_history_size check (pg_column_size(case_history) <= 1048576) not valid,
  add constraint visits_prescriptions_size check (pg_column_size(prescriptions) <= 1048576) not valid,
  add constraint visits_notes_size check (pg_column_size(notes) <= 1048576) not valid;
alter table public.certificates
  add constraint certificates_data_size check (pg_column_size(data) <= 1048576) not valid;

-- ---------- 7. A child row must point at a patient of the same clinic ----------
-- FKs check that the patient exists; this trigger also checks the patient's clinic_id.
create or replace function public.guard_patient_clinic() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare p_clinic uuid;
begin
  if new.patient_id is null then
    return new;
  end if;
  select clinic_id into p_clinic from public.patients where id = new.patient_id;
  if p_clinic is null then
    raise exception 'patient not found' using errcode = '23503';
  end if;
  if p_clinic <> new.clinic_id then
    raise exception 'patient belongs to another clinic' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_patient_clinic() from public, anon, authenticated;

create trigger guard_visit_patient_clinic
  before insert or update of patient_id, clinic_id on public.visits
  for each row execute function public.guard_patient_clinic();
create trigger guard_certificate_patient_clinic
  before insert or update of patient_id, clinic_id on public.certificates
  for each row execute function public.guard_patient_clinic();
create trigger guard_whatsapp_patient_clinic
  before insert or update of patient_id, clinic_id on public.whatsapp_messages
  for each row execute function public.guard_patient_clinic();
