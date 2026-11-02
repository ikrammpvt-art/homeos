-- Directory-only RPCs use the caller's JWT, including when called through the API server.
create schema if not exists admin_private;
revoke all on schema admin_private from public, anon;
grant usage on schema admin_private to authenticated;

create function admin_private.directory_admin() returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select a.email into v_email from public.platform_admins a
  where a.user_id = auth.uid()
    and not exists (select 1 from public.suspended_users s where s.user_id = auth.uid());
  if not found then
    raise exception using errcode = '42501', message = 'ADMIN_DIRECTORY_FORBIDDEN';
  end if;
  return v_email;
end $$;
revoke all on function admin_private.directory_admin() from public, anon, authenticated;

create function admin_private.directory_log(p_action text, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admin_access_log(admin_id, admin_email, action, detail)
  values (auth.uid(), admin_private.directory_admin(), p_action, p_detail);
exception when others then
  raise exception using errcode = 'P0001', message = 'DIRECTORY_AUDIT_UNAVAILABLE';
end $$;
revoke all on function admin_private.directory_log(text, jsonb) from public, anon, authenticated;

create function admin_private.directory_doctors(p_query text, p_cursor jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_after_name text;
  v_after_id uuid;
  v_rows jsonb;
  v_last jsonb;
  v_more boolean;
begin
  perform admin_private.directory_admin();
  if length(v_query) > 60 or v_query ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'INVALID_QUERY';
  end if;
  if p_cursor is not null then
    if jsonb_typeof(p_cursor) <> 'object' or p_cursor->>'name' is null or p_cursor->>'id' is null
       or length(p_cursor->>'name') > 1000 then
      raise exception using errcode = '22023', message = 'INVALID_CURSOR';
    end if;
    v_after_name := p_cursor->>'name';
    v_after_id := (p_cursor->>'id')::uuid;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.sort_name, d."userId"), '[]'::jsonb) into v_rows
  from (
    select u.id as "userId", n.label as name, coalesce(u.email, '') as email,
      lower(n.label) as sort_name,
      (select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name) order by c.code)
       from public.clinic_members m join public.clinics c on c.id = m.clinic_id
       where m.user_id = u.id and m.role in ('owner', 'doctor')) as clinics
    from auth.users u
    cross join lateral (select coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'name'), ''), u.email, 'Unnamed doctor') as label) n
    where exists (select 1 from public.clinic_members m where m.user_id = u.id and m.role in ('owner', 'doctor'))
      and (v_query = '' or position(lower(v_query) in lower(n.label || ' ' || coalesce(u.email, ''))) > 0
        or exists (select 1 from public.clinic_members m join public.clinics c on c.id = m.clinic_id
          where m.user_id = u.id and m.role in ('owner', 'doctor')
            and position(lower(v_query) in lower(c.code || ' ' || c.name)) > 0))
      and (p_cursor is null or (lower(n.label), u.id) > (v_after_name, v_after_id))
    order by lower(n.label), u.id limit 51
  ) d;
  v_more := jsonb_array_length(v_rows) > 50;
  select coalesce(jsonb_agg(e.value - 'sort_name' order by e.ordinality), '[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) with ordinality e where e.ordinality <= 50;
  v_last := v_rows->-1;
  perform admin_private.directory_log('doctor_directory', jsonb_build_object(
    'filtered', v_query <> '', 'results', jsonb_array_length(v_rows)));
  return jsonb_build_object('doctors', v_rows, 'hasMore', v_more, 'nextCursor',
    case when v_more then jsonb_build_object('name', lower(v_last->>'name'), 'id', v_last->>'userId') else null end);
end $$;
revoke all on function admin_private.directory_doctors(text, jsonb) from public, anon;
grant execute on function admin_private.directory_doctors(text, jsonb) to authenticated;

create function admin_private.directory_patients(p_query text, p_doctor_id uuid, p_clinic_id uuid, p_cursor jsonb)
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
  if v_query = '' and p_doctor_id is null and p_clinic_id is null then
    raise exception using errcode = '22023', message = 'SEARCH_SCOPE_REQUIRED';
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
    v_kind := case when p_doctor_id is not null then 'doctor-clinic' else 'clinic' end;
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
        v_kind in ('doctor-clinic', 'clinic')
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
revoke all on function admin_private.directory_patients(text, uuid, uuid, jsonb) from public, anon;
grant execute on function admin_private.directory_patients(text, uuid, uuid, jsonb) to authenticated;

-- Wrappers expose only the guarded entry points, without opening table SELECT policies.
create function public.admin_directory_doctors(p_query text default '', p_cursor jsonb default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select admin_private.directory_doctors(p_query, p_cursor)
$$;
revoke all on function public.admin_directory_doctors(text, jsonb) from public, anon;
grant execute on function public.admin_directory_doctors(text, jsonb) to authenticated;

create function public.admin_directory_patients(p_query text default '', p_doctor_id uuid default null,
  p_clinic_id uuid default null, p_cursor jsonb default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select admin_private.directory_patients(p_query, p_doctor_id, p_clinic_id, p_cursor)
$$;
revoke all on function public.admin_directory_patients(text, uuid, uuid, jsonb) from public, anon;
grant execute on function public.admin_directory_patients(text, uuid, uuid, jsonb) to authenticated;

create index patients_directory_clinic_page on public.patients (clinic_id, created_at desc, id desc);
create index patients_directory_page on public.patients (created_at desc, id desc);
create index patients_directory_normalized_prn on public.patients ((coalesce(nullif(ltrim(prn, '0'), ''), '0')));
