-- 0027: shared ownership assertions and clinic-id write guards.
--
-- The browser never gets to choose which clinic a row belongs to. RLS already does this;
-- these helpers and triggers make the rule explicit at the database boundary as well, so a
-- future policy/grant mistake cannot silently attach a row to another clinic.
--
-- No JWT clinic claim is used. Membership is read live from clinic_members, which keeps
-- multi-clinic users working and makes a removal take effect on the next request.
-- Additive: helper functions, triggers and an explicit membership-write revoke.

-- ---------- helpers ----------
create or replace function public.assert_member(target uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if target is null then
    raise exception 'NO_CLINIC' using errcode = '42501';
  end if;
  if not public.is_activated() then
    raise exception 'ACTIVATION_REQUIRED' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.clinic_members
     where user_id = auth.uid() and clinic_id = target
  ) then
    raise exception 'NOT_A_MEMBER' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.assert_member(uuid) from public, anon;
grant execute on function public.assert_member(uuid) to authenticated;

create or replace function public.assert_clinical(target uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(target);
  if not exists (
    select 1 from public.clinic_members
     where user_id = auth.uid() and clinic_id = target and role in ('owner', 'doctor')
  ) then
    raise exception 'NOT_CLINICAL' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.assert_clinical(uuid) from public, anon;
grant execute on function public.assert_clinical(uuid) to authenticated;

-- ---------- clinic_id cannot be smuggled in or moved ----------
create or replace function public.force_clinic_id() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Imports, the Sheet worker and service-role maintenance run without a user; they keep the id.
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.clinic_id is distinct from old.clinic_id then
    raise exception 'CLINIC_IMMUTABLE' using errcode = '22023';
  end if;
  perform public.assert_member(new.clinic_id);
  return new;
end $$;
revoke execute on function public.force_clinic_id() from public, anon, authenticated;

create trigger patients_clinic_guard
  before insert or update on public.patients
  for each row execute function public.force_clinic_id();
create trigger visits_clinic_guard
  before insert or update on public.visits
  for each row execute function public.force_clinic_id();
create trigger certificates_clinic_guard
  before insert or update on public.certificates
  for each row execute function public.force_clinic_id();
create trigger whatsapp_messages_clinic_guard
  before insert or update on public.whatsapp_messages
  for each row execute function public.force_clinic_id();

-- Membership is server-only. The browser may read its own row; it may never add or change one.
revoke insert, update, delete on public.clinic_members from anon, authenticated;

-- ---------- delete_visit: look up, assert clinical membership, then lock the row ----------
create or replace function public.delete_visit(p_visit_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.visits%rowtype; v_clinic uuid; v_prn text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  -- Find the clinic without locking a row the caller may not touch.
  select clinic_id into v_clinic from public.visits where id = p_visit_id;
  if not found then
    return; -- already gone (a retry after a lost reply): nothing to do
  end if;
  perform public.assert_clinical(v_clinic);

  select * into v from public.visits where id = p_visit_id for update;
  if not found then return; end if;

  perform pg_advisory_xact_lock(hashtext('delete_visit:' || auth.uid()::text));
  if (select count(*) from public.audit_logs
      where actor = auth.uid() and table_name = 'visits'
        and action = 'DELETE' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'DELETE_RATE_LIMIT' using errcode = '54000';
  end if;

  select prn into v_prn from public.patients where id = v.patient_id;
  insert into public.sheet_row_deletions (clinic_id, patient_id, prn, visit_no)
  values (v.clinic_id, v.patient_id, coalesce(v_prn, ''), coalesce(v.visit_no, 0));
  delete from public.visits where id = v.id;
  insert into public.audit_logs (clinic_id, actor, table_name, row_id, action, changed)
  values (v.clinic_id, auth.uid(), 'visits', v.id, 'DELETE', null);
end $$;
revoke execute on function public.delete_visit(uuid) from public, anon;
grant execute on function public.delete_visit(uuid) to authenticated;

-- ---------- helpdesk create/list: use the shared membership assertion ----------
create or replace function public.helpdesk_create_ticket(
  p_clinic_id uuid, p_subject text, p_category text, p_body text, p_context jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
  subj text := btrim(coalesce(p_subject, ''));
  msg text := btrim(coalesce(p_body, ''));
  ctx jsonb := coalesce(p_context, '{}'::jsonb);
  t public.helpdesk_tickets%rowtype;
begin
  perform public.assert_member(p_clinic_id);
  v_role := public.member_role(p_clinic_id);
  if v_role is null then raise exception 'NOT_A_MEMBER' using errcode = '42501'; end if;
  if char_length(subj) < 3 or char_length(subj) > 120 then raise exception 'HELPDESK_SUBJECT' using errcode = '22023'; end if;
  if char_length(msg) < 1 or char_length(msg) > 5000 then raise exception 'HELPDESK_BODY' using errcode = '22023'; end if;
  if p_category is null or p_category not in ('question','problem','billing','idea','other') then
    raise exception 'HELPDESK_CATEGORY' using errcode = '22023';
  end if;
  if jsonb_typeof(ctx) <> 'object' or pg_column_size(ctx) > 2000 then raise exception 'HELPDESK_CONTEXT' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('helpdesk:' || auth.uid()::text));
  if (select count(*) from public.helpdesk_tickets where created_by = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'HELPDESK_RATE_LIMIT' using errcode = '54000';
  end if;

  insert into public.helpdesk_tickets (clinic_id, created_by, requester_role, subject, category, context)
  values (p_clinic_id, auth.uid(), v_role, subj, p_category, ctx)
  returning * into t;
  insert into public.helpdesk_messages (ticket_id, clinic_id, author_id, author_kind, body)
  values (t.id, t.clinic_id, auth.uid(), 'clinic', msg);
  insert into public.helpdesk_reads (ticket_id, user_id, read_at) values (t.id, auth.uid(), clock_timestamp());
  return public.helpdesk_summary(t);
end $$;
revoke execute on function public.helpdesk_create_ticket(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.helpdesk_create_ticket(uuid, text, text, text, jsonb) to authenticated;

create or replace function public.helpdesk_my_tickets(p_clinic_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_clinic_id);
  return coalesce((
    select jsonb_agg(public.helpdesk_summary(x) order by x.last_message_at desc)
    from public.helpdesk_tickets x
    where x.id in (
      select id from public.helpdesk_tickets
      where clinic_id = p_clinic_id and public.helpdesk_can_see(clinic_id, created_by)
      order by last_message_at desc limit 100
    )
  ), '[]'::jsonb);
end $$;
revoke execute on function public.helpdesk_my_tickets(uuid) from public, anon;
grant execute on function public.helpdesk_my_tickets(uuid) to authenticated;
