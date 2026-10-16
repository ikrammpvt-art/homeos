-- Fast "contains" search on patient names for the platform admin patient finder.
-- PRN lookups are already fast: unique (clinic_id, prn) is an index. Phone has its own index (phone_digits).
create extension if not exists pg_trgm with schema extensions;
create index patients_full_name_trgm on public.patients using gin (full_name extensions.gin_trgm_ops);
