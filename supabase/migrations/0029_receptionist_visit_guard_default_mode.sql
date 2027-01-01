-- 0029: the app's new visit always starts with caseHistory.caseTakingMode 'R' (or 'D'), a UI
-- preference rather than clinical content. Without this, every front-desk visit INSERT failed.

create or replace function public.guard_receptionist_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rx_items jsonb;
  history_check jsonb;
begin
  -- Server/service-role writes (import, Sheet worker, admin wipe) keep working.
  if auth.uid() is null then return new; end if;

  if public.member_role(new.clinic_id) = 'receptionist' then
    if tg_op = 'INSERT' then
      if coalesce(btrim(new.status), '') <> 'Waiting' then
        raise exception 'front desk accounts can only create Waiting visits' using errcode = '42501';
      end if;
      history_check := new.case_history;
      if history_check is not null
         and jsonb_typeof(history_check) = 'object'
         and jsonb_typeof(history_check->'caseHistory') = 'object'
         and history_check->'caseHistory'->>'caseTakingMode' in ('R', 'D') then
        history_check := jsonb_set(
          history_check,
          '{caseHistory}',
          (history_check->'caseHistory') - 'caseTakingMode',
          true
        );
      end if;
      if public.jsonb_has_clinical_content(history_check) then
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
