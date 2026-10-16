-- The app now sends its own PRN so the screen can show it at once (and imports bring their own).
-- When a numeric PRN is supplied, move the clinic counter up to it, so a later automatic PRN
-- can never repeat one that is already used.
create or replace function public.assign_prn() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.prn is null or btrim(new.prn) = '' then
    new.prn := lpad(next_counter(new.clinic_id, 'prn')::text, 4, '0');
  elsif btrim(new.prn) ~ '^[0-9]{1,9}$' then
    insert into clinic_counters (clinic_id, kind, last_no)
    values (new.clinic_id, 'prn', btrim(new.prn)::integer)
    on conflict (clinic_id, kind)
    do update set last_no = greatest(clinic_counters.last_no, excluded.last_no);
  end if;
  return new;
end $$;
