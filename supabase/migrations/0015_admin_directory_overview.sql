-- 0015: admin overview (all doctors, clinics and counts at a glance) and "browse all patients".
-- Additive: one new function plus a relaxed filter rule. Still directory data only (name, phone, PRN,
-- clinic, doctors); no medical content. Both need an admin session confirmed with a code (aal2) and write
-- the admin log first; the log holds counts only.

create or replace function admin_private.directory_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_clinics jsonb;
  v_total int;
  v_totals jsonb;
begin
  perform admin_private.directory_admin();
  select count(*) into v_total from public.clinics;
  select coalesce(jsonb_agg(to_jsonb(c) order by c."patients" desc, c."code"), '[]'::jsonb) into v_clinics
  from (
    select cl.id, cl.code, cl.name, cl.created_at as "createdAt",
      (select count(*) from public.patients p where p.clinic_id = cl.id) as "patients",
      (select count(*) from public.visits v where v.clinic_id = cl.id) as "visits",
      (select max(v.created_at) from public.visits v where v.clinic_id = cl.id) as "lastVisitAt",
      (select count(*) from public.clinic_members m where m.clinic_id = cl.id and m.role = 'receptionist') as "desk",
      (select coalesce(jsonb_agg(jsonb_build_object('userId', u.id, 'name',
          coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), ''), u.email, 'Unnamed doctor'),
          'email', u.email, 'role', m.role) order by m.role, u.email), '[]'::jsonb)
        from public.clinic_members m join auth.users u on u.id = m.user_id
        where m.clinic_id = cl.id and m.role in ('owner', 'doctor')) as "doctors"
    from public.clinics cl order by 5 desc, cl.code limit 300
  ) c;
  select jsonb_build_object(
    'clinics', v_total,
    'doctors', (select count(distinct m.user_id) from public.clinic_members m where m.role in ('owner', 'doctor')),
    'patients', (select count(*) from public.patients),
    'visits', (select count(*) from public.visits)) into v_totals;
  perform admin_private.directory_log('directory_overview', jsonb_build_object(
    'clinics', jsonb_array_length(v_clinics), 'patients', v_totals->'patients'));
  return jsonb_build_object('totals', v_totals, 'clinics', v_clinics, 'truncated', v_total > 300);
end $$;
revoke all on function admin_private.directory_overview() from public, anon;
grant execute on function admin_private.directory_overview() to authenticated;

create or replace function public.admin_directory_overview()
returns jsonb language sql security invoker set search_path = '' as $$
  select admin_private.directory_overview()
$$;
revoke all on function public.admin_directory_overview() from public, anon;
grant execute on function public.admin_directory_overview() to authenticated;

-- Browsing with no filter now lists every clinic's patients, newest first, 50 per page.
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
  if v_pair is not null then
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
      p.prn, jsonb_build_object('title', p.data->>'title', 'firstName', p.data->>'firstName',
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
