-- 0028: close the receptionist visit loopholes left by 0007.
--
-- 0007 guarded UPDATE of case_history / prescriptions / notes only. A receptionist could still
-- INSERT a visit with clinical notes, prescriptions, fee or status already filled, and could
-- mark an open visit Completed (or reopen a Completed visit) in a direct PostgREST call.
-- Front desk keeps its intended work: create a Waiting visit for the clinic's own patient,
-- record vitals, and move Waiting <-> In Consultation. Clinical fields stay empty on insert;
-- updates to them and the Completed transition stay doctor/owner only.

-- True when a JSON value contains any meaningful content (non-blank string, true boolean,
-- number, or any nested value). Empty strings, false, null, empty arrays and objects pass.
create or replace function public.jsonb_has_clinical_content(value jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  t text;
begin
  if value is null then return false; end if;
  t := jsonb_typeof(value);
  if t = 'null' then
    return false;
  elsif t = 'string' then
    return btrim(value #>> '{}') <> '';
  elsif t = 'boolean' then
    return value = 'true'::jsonb;
  elsif t = 'number' then
    return true;
  elsif t = 'array' then
    for item in select jsonb_array_elements(value) loop
      if public.jsonb_has_clinical_content(item) then return true; end if;
    end loop;
    return false;
  elsif t = 'object' then
    for item in select v from jsonb_each(value) as e(k, v) loop
      if public.jsonb_has_clinical_content(item) then return true; end if;
    end loop;
    return false;
  end if;
  return false;
end $$;
revoke execute on function public.jsonb_has_clinical_content(jsonb) from public, anon, authenticated;

create or replace function public.guard_receptionist_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rx_items jsonb;
begin
  -- Server/service-role writes (import, Sheet worker, admin wipe) keep working.
  if auth.uid() is null then return new; end if;

  if public.member_role(new.clinic_id) = 'receptionist' then
    if tg_op = 'INSERT' then
      if coalesce(btrim(new.status), '') <> 'Waiting' then
        raise exception 'front desk accounts can only create Waiting visits' using errcode = '42501';
      end if;
      if public.jsonb_has_clinical_content(new.case_history) then
        raise exception 'front desk accounts cannot add clinical notes' using errcode = '42501';
      end if;
      if new.prescriptions is not null then
        if jsonb_typeof(new.prescriptions) <> 'object' then
          raise exception 'front desk accounts cannot add prescriptions' using errcode = '42501';
        end if;
        rx_items := new.prescriptions->'items';
        if rx_items is not null and jsonb_typeof(rx_items) <> 'array' then
          raise exception 'front desk accounts cannot add prescriptions' using errcode = '42501';
        end if;
        if rx_items is not null and jsonb_array_length(rx_items) > 0 then
          raise exception 'front desk accounts cannot add prescriptions' using errcode = '42501';
        end if;
        if public.jsonb_has_clinical_content(new.prescriptions - 'items' - 'language') then
          raise exception 'front desk accounts cannot add prescriptions' using errcode = '42501';
        end if;
      end if;
      if new.notes is not null then
        if public.jsonb_has_clinical_content(
          new.notes - 'time' - 'isNewPatient' - 'followUpDate' - 'doctorNotes' - 'feesCharged'
        ) then
          raise exception 'front desk accounts cannot add clinical notes or fees' using errcode = '42501';
        end if;
        if coalesce(btrim(new.notes->>'doctorNotes'), '') <> '' then
          raise exception 'front desk accounts cannot add clinical notes' using errcode = '42501';
        end if;
        if new.notes ? 'feesCharged' and new.notes->'feesCharged' <> 'null'::jsonb then
          raise exception 'front desk accounts cannot set fees' using errcode = '42501';
        end if;
      end if;
    else
      if new.case_history is distinct from old.case_history
         or new.prescriptions is distinct from old.prescriptions
         or new.notes is distinct from old.notes then
        raise exception 'front desk accounts cannot change clinical notes, prescriptions or fees' using errcode = '42501';
      end if;
      if new.status = 'Completed' and old.status <> 'Completed' then
        raise exception 'front desk accounts cannot complete a visit' using errcode = '42501';
      end if;
      if old.status = 'Completed' and new.status <> 'Completed' then
        raise exception 'front desk accounts cannot reopen a completed visit' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_receptionist_visit() from public, anon, authenticated;

drop trigger if exists guard_receptionist on public.visits;
drop function if exists public.guard_receptionist_visit_update();
create trigger guard_receptionist
  before insert or update on public.visits
  for each row execute function public.guard_receptionist_visit();

notify pgrst, 'reload schema';
