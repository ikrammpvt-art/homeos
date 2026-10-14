-- The hosted-clinics guard must read hosted_clinics, which browsers cannot read directly.
create or replace function public.guard_hosted_clinic() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from hosted_clinics where clinic_id = new.clinic_id) then
    raise exception 'clinic % is not hosted in this database', new.clinic_id;
  end if;
  return new;
end $$;
