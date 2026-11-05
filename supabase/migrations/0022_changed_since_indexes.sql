-- 0022: speed up the live check ("what changed since ...") that open screens run every ~10 seconds.
-- Additive and optional: the app works without these indexes, they only keep the check fast in big clinics.
-- Never edit an applied migration; this one only adds indexes.

create index if not exists visits_clinic_updated_idx   on public.visits   (clinic_id, updated_at);
create index if not exists patients_clinic_updated_idx on public.patients (clinic_id, updated_at);
