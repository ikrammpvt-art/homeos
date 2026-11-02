-- 0018: safety fixes for delete-visit (0016) and the help desk (0017), from the 2026-11-03 code review.
--  * delete_visit: checks permission BEFORE locking the visit; at most 30 deletions per person per
--    hour (a stolen login or a runaway script cannot wipe a clinic); search_path pinned with pg_temp.
--  * help desk: the "5 tickets / 30 replies per hour" limits take a per-person lock first, so
--    sending many requests at the same moment can no longer slip past the count; a long ticket
--    now shows its newest 500 messages instead of the oldest 500.
-- Additive: replaces function bodies only, no table or data change.

create or replace function public.delete_visit(p_visit_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.visits%rowtype; v_prn text;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- Only rows this person may delete are ever locked.
  select * into v from public.visits where id = p_visit_id and is_clinical(clinic_id) for update;
  if not found then
    if exists (select 1 from public.visits where id = p_visit_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return; -- already gone (a retry after a lost reply): nothing to do
  end if;
  perform pg_advisory_xact_lock(hashtext('delete_visit:' || auth.uid()::text));
  if (select count(*) from public.audit_logs where actor = auth.uid() and table_name = 'visits'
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

create or replace function public.helpdesk_create_ticket(
  p_clinic_id uuid, p_subject text, p_category text, p_body text, p_context jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text;
  subj text := btrim(coalesce(p_subject, ''));
  msg text := btrim(coalesce(p_body, ''));
  ctx jsonb := coalesce(p_context, '{}'::jsonb);
  t public.helpdesk_tickets%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  v_role := member_role(p_clinic_id);
  if v_role is null then raise exception 'not allowed' using errcode = '42501'; end if;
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

create or replace function public.helpdesk_reply(p_ticket_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  msg text := btrim(coalesce(p_body, ''));
  t public.helpdesk_tickets%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id for update;
  if not found or not public.helpdesk_can_see(t.clinic_id, t.created_by) then
    raise exception 'HELPDESK_NOT_FOUND' using errcode = 'P0002'; -- same answer for "missing" and "not yours"
  end if;
  if t.status = 'closed' then raise exception 'HELPDESK_CLOSED' using errcode = '55000'; end if;
  if char_length(msg) < 1 or char_length(msg) > 5000 then raise exception 'HELPDESK_BODY' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('helpdesk:' || auth.uid()::text));
  if (select count(*) from public.helpdesk_messages where author_id = auth.uid() and author_kind = 'clinic' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'HELPDESK_RATE_LIMIT' using errcode = '54000';
  end if;

  insert into public.helpdesk_messages (ticket_id, clinic_id, author_id, author_kind, body)
  values (t.id, t.clinic_id, auth.uid(), 'clinic', msg);
  update public.helpdesk_tickets
     set status = 'open', solved_at = null, last_message_at = now(), last_message_by = 'clinic', updated_at = now()
   where id = t.id returning * into t;
  insert into public.helpdesk_reads (ticket_id, user_id, read_at) values (t.id, auth.uid(), clock_timestamp())
    on conflict (ticket_id, user_id) do update set read_at = clock_timestamp();
  return public.helpdesk_summary(t);
end $$;

create or replace function public.helpdesk_get_ticket(p_ticket_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.helpdesk_tickets%rowtype; msgs jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id;
  if not found or not public.helpdesk_can_see(t.clinic_id, t.created_by) then
    raise exception 'HELPDESK_NOT_FOUND' using errcode = 'P0002';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'authorKind', m.author_kind, 'mine', coalesce(m.author_id = auth.uid(), false),
      'body', m.body, 'createdAt', m.created_at) order by m.created_at, m.id), '[]'::jsonb)
    into msgs
    from (select * from public.helpdesk_messages where ticket_id = t.id and not is_internal order by created_at desc, id desc limit 500) m;
  insert into public.helpdesk_reads (ticket_id, user_id, read_at) values (t.id, auth.uid(), clock_timestamp())
    on conflict (ticket_id, user_id) do update set read_at = clock_timestamp();
  -- The summary is built after the read mark so `unread` is already false.
  return jsonb_build_object('ticket', public.helpdesk_summary(t), 'messages', msgs);
end $$;
