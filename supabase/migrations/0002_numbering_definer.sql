-- Numbering triggers must call next_counter(), which browsers cannot call directly.
-- Run the triggers as the function owner so numbering works without opening next_counter.
create or replace function public.assign_prn() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.prn is null or btrim(new.prn) = '' then
    new.prn := lpad(next_counter(new.clinic_id, 'prn')::text, 4, '0');
  end if;
  return new;
end $$;

create or replace function public.assign_visit_numbers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.visit_no is null then
    perform 1 from patients where id = new.patient_id for update;
    select coalesce(max(visit_no), 0) + 1 into new.visit_no from visits where patient_id = new.patient_id;
  end if;
  if new.opd_no is null then
    new.opd_no := next_counter(new.clinic_id, 'opd:' || new.date::text);
  end if;
  return new;
end $$;
