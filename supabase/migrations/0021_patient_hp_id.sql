-- 0021: HomeOS Patient ID, one system-wide unique ID for every patient (owner decision 2026-11-03).
--   Format  HP-XXXXX-XXXXX-C : 10 random characters + 1 check character, from an alphabet with no
--   0, 1, O, I, L or U (nothing that looks like something else). The check character (ISO 7064 hybrid
--   mod 31,30) catches any single wrong character and any two swapped neighbours, so a mistyped ID is
--   refused instead of opening another patient.
--   * The database makes it when a patient is registered. A browser cannot choose or change it.
--   * Only a trusted server job (restore from backup, import) may supply one, and only a valid one.
--   * Every existing patient gets one now. The PRN stays the clinic's own number.
-- Additive: one new column, helper functions and two triggers on patients.

create or replace function public.hp_id_check_char(p_body text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  p integer := 30; s integer; v integer; i integer; c integer;
begin
  for i in 1..length(p_body) loop
    v := position(substr(p_body, i, 1) in alphabet) - 1;
    if v < 0 then return null; end if;
    s := (p + v) % 30;
    if s = 0 then s := 30; end if;
    p := (s * 2) % 31;
  end loop;
  c := 31 - p;
  if c = 30 then c := 0; end if;
  return substr(alphabet, c + 1, 1);
end $$;

create or replace function public.hp_id_valid(p_id text) returns boolean
language sql immutable set search_path = '' as $$
  select p_id ~ '^HP-[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]$'
     and public.hp_id_check_char(substr(p_id, 4, 5) || substr(p_id, 10, 5)) = substr(p_id, 16, 1)
$$;

-- A new ID nobody has. Needs to see every clinic's patients, so it runs with the owner's rights.
create or replace function public.hp_id_new() returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  bytes bytea; body text; candidate text; i integer; tries integer := 0;
begin
  loop
    bytes := decode(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20), 'hex');
    body := '';
    for i in 0..9 loop
      body := body || substr(alphabet, (get_byte(bytes, i) % 30) + 1, 1);
    end loop;
    candidate := 'HP-' || substr(body, 1, 5) || '-' || substr(body, 6, 5) || '-' || public.hp_id_check_char(body);
    exit when not exists (select 1 from public.patients p where p.hp_id = candidate);
    tries := tries + 1;
    if tries > 20 then raise exception 'could not make a unique patient id'; end if;
  end loop;
  return candidate;
end $$;
revoke execute on function public.hp_id_new() from public, anon, authenticated;

alter table public.patients add column hp_id text;

-- Fill existing patients one by one. The other triggers (audit, updated_at, Sheets re-copy) are paused,
-- because this is not an edit by anyone and must not touch the clinic's data or sheets.
alter table public.patients disable trigger user;
do $$
declare r record;
begin
  for r in select id from public.patients where hp_id is null loop
    update public.patients set hp_id = public.hp_id_new() where id = r.id;
  end loop;
end $$;
alter table public.patients enable trigger user;

alter table public.patients alter column hp_id set not null;
alter table public.patients add constraint patients_hp_id_valid check (public.hp_id_valid(hp_id));
create unique index patients_hp_id_key on public.patients (hp_id);

-- New patients: the database always chooses (a browser's value is ignored). A trusted server job
-- (restore, import) may keep a valid value it supplies.
create or replace function public.patients_hp_id_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('role', true), '') in ('authenticated', 'anon')
     or new.hp_id is null or not public.hp_id_valid(new.hp_id) then
    new.hp_id := public.hp_id_new();
  end if;
  return new;
end $$;
revoke execute on function public.patients_hp_id_insert() from public, anon, authenticated;
create trigger patients_hp_id_insert before insert on public.patients
  for each row execute function public.patients_hp_id_insert();

-- Never changes once given.
create or replace function public.patients_hp_id_frozen() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.hp_id := old.hp_id;
  return new;
end $$;
create trigger patients_hp_id_frozen before update on public.patients
  for each row execute function public.patients_hp_id_frozen();

-- Admin patient finder: search by Patient ID (exact, with check), and show it on each row.
create or replace function admin_private.directory_patients(p_query text, p_doctor_id uuid, p_clinic_id uuid, p_cursor jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_digits text;
  v_pair text[];
  v_prn text;
  v_uuid uuid;
  v_pattern text;
  v_kind text;
  v_hp text;
  v_after_date timestamptz;
  v_after_id uuid;
  v_rows jsonb;
  v_last jsonb;
  v_more boolean;
begin
  perform admin_private.directory_admin();
  if length(v_query) > 60 or v_query ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'INVALID_QUERY';
  end if;
  if p_doctor_id is not null and not exists (
    select 1 from public.clinic_members m where m.user_id = p_doctor_id and m.role in ('owner', 'doctor')) then
    raise exception using errcode = '22023', message = 'DOCTOR_NOT_FOUND';
  end if;
  if p_clinic_id is not null and not exists (select 1 from public.clinics c where c.id = p_clinic_id) then
    raise exception using errcode = '22023', message = 'CLINIC_NOT_FOUND';
  end if;
  if p_cursor is not null then
    if jsonb_typeof(p_cursor) <> 'object' or p_cursor->>'createdAt' is null or p_cursor->>'id' is null then
      raise exception using errcode = '22023', message = 'INVALID_CURSOR';
    end if;
    v_after_date := (p_cursor->>'createdAt')::timestamptz;
    v_after_id := (p_cursor->>'id')::uuid;
    if not isfinite(v_after_date) then
      raise exception using errcode = '22023', message = 'INVALID_CURSOR';
    end if;
  end if;
  v_pair := regexp_match(upper(v_query), '^([A-Z0-9_-]{1,32})-([0-9]+)$');
  -- A HomeOS Patient ID (HP-XXXXX-XXXXX-C) is tried first: its last group can look like "clinic-number".
  v_hp := regexp_replace(upper(v_query), '[\s-]', '', 'g');
  if v_hp ~ '^HP[2-9A-HJKMNP-TV-Z]{11}$' then
    v_hp := 'HP-' || substr(v_hp, 3, 5) || '-' || substr(v_hp, 8, 5) || '-' || substr(v_hp, 13, 1);
    if not public.hp_id_valid(v_hp) then
      raise exception using errcode = '22023', message = 'INVALID_PATIENT_ID';
    end if;
    v_kind := 'hp-id';
  elsif v_pair is not null then
    v_prn := coalesce(nullif(ltrim(v_pair[2], '0'), ''), '0');
    v_kind := 'clinic-prn';
  elsif v_query ~ '^[0-9]+$' then
    v_prn := coalesce(nullif(ltrim(v_query, '0'), ''), '0');
    if length(v_query) between 7 and 15 then v_digits := right(v_query, 10); end if;
    v_kind := 'number';
  elsif v_query ~ '^\+?[0-9[:space:]().-]+$' then
    v_digits := regexp_replace(v_query, '\D', '', 'g');
    if length(v_digits) < 7 or length(v_digits) > 15 then
      raise exception using errcode = '22023', message = 'PHONE_TOO_SHORT';
    end if;
    v_digits := right(v_digits, 10);
    v_kind := 'phone';
  elsif v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_uuid := v_query::uuid;
    v_kind := 'record-id';
  elsif v_query <> '' then
    if length(v_query) < 2 then raise exception using errcode = '22023', message = 'QUERY_TOO_SHORT'; end if;
    v_pattern := '%' || replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';
    v_kind := 'name';
  else
    v_kind := case when p_doctor_id is not null then 'doctor-clinic' when p_clinic_id is not null then 'clinic' else 'all' end;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d."registeredAt" desc, d."patientId" desc), '[]'::jsonb) into v_rows
  from (
    select p.id as "patientId", p.clinic_id as "clinicId", c.code as "clinicCode", c.name as "clinicName",
      p.prn, p.hp_id as "hpId", jsonb_build_object('title', p.data->>'title', 'firstName', p.data->>'firstName',
        'middleName', p.data->>'middleName', 'surname', p.data->>'surname') as "nameParts",
      p.phone_digits as phone, p.created_at as "registeredAt",
      case when v_kind = 'number' then case when coalesce(nullif(ltrim(p.prn, '0'), ''), '0') = v_prn
        then 'prn' else 'phone' end else v_kind end as "matchKind",
      (select coalesce(jsonb_agg(jsonb_build_object('userId', u.id, 'name',
          coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), ''), u.email, 'Unnamed doctor'))
          order by u.id), '[]'::jsonb)
        from public.clinic_members m join auth.users u on u.id = m.user_id
        where m.clinic_id = p.clinic_id and m.role in ('owner', 'doctor')) as doctors
    from public.patients p join public.clinics c on c.id = p.clinic_id
    where (p_clinic_id is null or p.clinic_id = p_clinic_id)
      and (p_doctor_id is null or exists (select 1 from public.clinic_members m
        where m.user_id = p_doctor_id and m.clinic_id = p.clinic_id and m.role in ('owner', 'doctor')))
      and (p_cursor is null or (p.created_at, p.id) < (v_after_date, v_after_id))
      and (
        v_kind in ('doctor-clinic', 'clinic', 'all')
        or (v_kind = 'clinic-prn' and c.code = v_pair[1] and coalesce(nullif(ltrim(p.prn, '0'), ''), '0') = v_prn)
        or (v_kind = 'number' and (coalesce(nullif(ltrim(p.prn, '0'), ''), '0') = v_prn
          or (v_digits is not null and p.phone_digits like '%' || v_digits)))
        or (v_kind = 'phone' and p.phone_digits like '%' || v_digits)
        or (v_kind = 'hp-id' and p.hp_id = v_hp)
        or (v_kind = 'record-id' and p.id = v_uuid)
        or (v_kind = 'name' and p.full_name ilike v_pattern escape E'\\')
      )
    order by p.created_at desc, p.id desc limit 51
  ) d;
  v_more := jsonb_array_length(v_rows) > 50;
  select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) with ordinality e where e.ordinality <= 50;
  v_last := v_rows->-1;
  perform admin_private.directory_log('patient_search', jsonb_build_object(
    'kind', v_kind, 'doctorId', p_doctor_id, 'clinicId', p_clinic_id, 'results', jsonb_array_length(v_rows)));
  return jsonb_build_object('patients', v_rows, 'hasMore', v_more, 'nextCursor',
    case when v_more then jsonb_build_object('createdAt', v_last->>'registeredAt', 'id', v_last->>'patientId') else null end);
end $$;
