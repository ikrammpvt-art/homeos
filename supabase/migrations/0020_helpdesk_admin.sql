-- 0020: help desk admin inbox (help desk chunk 2).
-- Platform admins with a confirmed authenticator code (aal2) see every clinic's tickets, WHO raised each
-- one (name, email, role, clinic), the whole conversation including screenshots, and can reply, write
-- internal notes the clinic never sees, and change the status. Every view and action is written to the
-- admin log first (fail closed). Clinics still see replies as "HomeOS Support".

create or replace function admin_private.helpdesk_person(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('userId', u.id, 'email', u.email,
    'name', coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), nullif(btrim(u.raw_user_meta_data->>'name'), ''), u.email, 'Unknown person'))
  from auth.users u where u.id = p_user
$$;
revoke all on function admin_private.helpdesk_person(uuid) from public, anon, authenticated;

create or replace function admin_private.helpdesk_row(t public.helpdesk_tickets) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'ticketNo', t.ticket_no, 'subject', t.subject, 'category', t.category,
    'priority', t.priority, 'status', t.status, 'createdAt', t.created_at,
    'lastMessageAt', t.last_message_at, 'lastMessageBy', t.last_message_by,
    'clinic', (select jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name) from public.clinics c where c.id = t.clinic_id),
    'requester', coalesce(admin_private.helpdesk_person(t.created_by), jsonb_build_object('userId', t.created_by, 'name', 'Deleted account', 'email', null))
      || jsonb_build_object('role', t.requester_role),
    'messages', (select count(*) from public.helpdesk_messages m where m.ticket_id = t.id and m.author_kind <> 'system'),
    'screenshots', (select count(*) from public.helpdesk_attachments a where a.ticket_id = t.id))
$$;
revoke all on function admin_private.helpdesk_row(public.helpdesk_tickets) from public, anon, authenticated;

-- p_filter: 'active' (open + waiting on clinic), 'needs_reply' (clinic spoke last, not closed),
-- 'solved', 'closed', 'all'. p_query: ticket number, subject, clinic code/name, requester name/email.
create or replace function admin_private.helpdesk_inbox(p_filter text, p_query text, p_cursor jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_pattern text;
  v_no bigint;
  v_after_at timestamptz;
  v_after_id uuid;
  v_rows jsonb;
  v_more boolean;
  v_counts jsonb;
begin
  perform admin_private.directory_admin();
  if p_filter not in ('active', 'needs_reply', 'solved', 'closed', 'all') then
    raise exception using errcode = '22023', message = 'INVALID_FILTER';
  end if;
  if length(v_query) > 60 or v_query ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = 'INVALID_QUERY';
  end if;
  if p_cursor is not null then
    v_after_at := (p_cursor->>'lastMessageAt')::timestamptz;
    v_after_id := (p_cursor->>'id')::uuid;
  end if;
  if v_query ~ '^#?[0-9]{1,12}$' then v_no := ltrim(v_query, '#')::bigint; end if;
  v_pattern := '%' || replace(replace(replace(v_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%';

  select coalesce(jsonb_agg(admin_private.helpdesk_row(x) order by x.last_message_at desc, x.id desc), '[]'::jsonb)
    into v_rows
  from (
    select t.* from public.helpdesk_tickets t
    join public.clinics c on c.id = t.clinic_id
    left join auth.users u on u.id = t.created_by
    where (p_filter = 'all'
        or (p_filter = 'active' and t.status in ('open', 'waiting_on_clinic'))
        or (p_filter = 'needs_reply' and t.status <> 'closed' and t.last_message_by = 'clinic' and t.status <> 'solved')
        or (p_filter = t.status))
      and (v_query = ''
        or (v_no is not null and t.ticket_no = v_no)
        or (v_no is null and (t.subject ilike v_pattern escape E'\\' or c.code ilike v_pattern escape E'\\' or c.name ilike v_pattern escape E'\\'
          or u.email ilike v_pattern escape E'\\' or (u.raw_user_meta_data->>'full_name') ilike v_pattern escape E'\\')))
      and (p_cursor is null or (t.last_message_at, t.id) < (v_after_at, v_after_id))
    order by t.last_message_at desc, t.id desc
    limit 51
  ) x;
  v_more := jsonb_array_length(v_rows) > 50;
  select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) with ordinality e where e.ordinality <= 50;
  select jsonb_build_object(
    'needsReply', count(*) filter (where status in ('open', 'waiting_on_clinic') and last_message_by = 'clinic'),
    'active', count(*) filter (where status in ('open', 'waiting_on_clinic')),
    'solved', count(*) filter (where status = 'solved'),
    'closed', count(*) filter (where status = 'closed'),
    'all', count(*)) into v_counts from public.helpdesk_tickets;
  perform admin_private.directory_log('helpdesk_inbox', jsonb_build_object('filter', p_filter, 'searched', v_query <> '', 'results', jsonb_array_length(v_rows)));
  return jsonb_build_object('tickets', v_rows, 'counts', v_counts, 'hasMore', v_more,
    'nextCursor', case when v_more then jsonb_build_object('lastMessageAt', v_rows->-1->>'lastMessageAt', 'id', v_rows->-1->>'id') end);
end $$;
revoke all on function admin_private.helpdesk_inbox(text, text, jsonb) from public, anon;
grant execute on function admin_private.helpdesk_inbox(text, text, jsonb) to authenticated;

create or replace function admin_private.helpdesk_ticket(p_ticket_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.helpdesk_tickets%rowtype; msgs jsonb;
begin
  perform admin_private.directory_admin();
  select * into t from public.helpdesk_tickets where id = p_ticket_id;
  if not found then raise exception using errcode = 'P0002', message = 'HELPDESK_NOT_FOUND'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'authorKind', m.author_kind, 'internal', m.is_internal, 'body', m.body, 'createdAt', m.created_at,
      'author', case when m.author_id is null then null else admin_private.helpdesk_person(m.author_id) end,
      'attachments', (select coalesce(jsonb_agg(a.path order by a.created_at, a.path), '[]'::jsonb)
                        from public.helpdesk_attachments a where a.message_id = m.id))
      order by m.created_at, m.id), '[]'::jsonb)
    into msgs from public.helpdesk_messages m where m.ticket_id = t.id;
  perform admin_private.directory_log('helpdesk_view', jsonb_build_object('ticketNo', t.ticket_no, 'clinicId', t.clinic_id));
  return jsonb_build_object('ticket', admin_private.helpdesk_row(t), 'context', t.context, 'messages', msgs);
end $$;
revoke all on function admin_private.helpdesk_ticket(uuid) from public, anon;
grant execute on function admin_private.helpdesk_ticket(uuid) to authenticated;

-- Reply (or internal note). A public reply moves the ticket to "waiting on clinic" unless a status is given.
create or replace function admin_private.helpdesk_admin_reply(p_ticket_id uuid, p_body text, p_internal boolean, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.helpdesk_tickets%rowtype; msg text := btrim(coalesce(p_body, '')); v_status text;
begin
  perform admin_private.directory_admin();
  if char_length(msg) < 1 or char_length(msg) > 5000 then raise exception using errcode = '22023', message = 'HELPDESK_BODY'; end if;
  if p_status is not null and p_status not in ('open', 'waiting_on_clinic', 'solved', 'closed') then
    raise exception using errcode = '22023', message = 'INVALID_STATUS';
  end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'HELPDESK_NOT_FOUND'; end if;
  perform admin_private.directory_log('helpdesk_reply', jsonb_build_object('ticketNo', t.ticket_no, 'internal', coalesce(p_internal, false), 'status', p_status));
  insert into public.helpdesk_messages (ticket_id, clinic_id, author_id, author_kind, is_internal, body)
  values (t.id, t.clinic_id, auth.uid(), 'admin', coalesce(p_internal, false), msg);
  if coalesce(p_internal, false) then
    if p_status is not null and p_status <> t.status then
      update public.helpdesk_tickets set status = p_status, updated_at = now(),
        solved_at = case when p_status = 'solved' then now() when p_status in ('open', 'waiting_on_clinic') then null else solved_at end,
        closed_at = case when p_status = 'closed' then now() else null end
      where id = t.id;
    end if;
  else
    v_status := coalesce(p_status, 'waiting_on_clinic');
    update public.helpdesk_tickets set status = v_status, last_message_at = now(), last_message_by = 'admin', updated_at = now(),
      solved_at = case when v_status = 'solved' then now() when v_status in ('open', 'waiting_on_clinic') then null else solved_at end,
      closed_at = case when v_status = 'closed' then now() else null end
    where id = t.id;
  end if;
  return admin_private.helpdesk_ticket(t.id);
end $$;
revoke all on function admin_private.helpdesk_admin_reply(uuid, text, boolean, text) from public, anon;
grant execute on function admin_private.helpdesk_admin_reply(uuid, text, boolean, text) to authenticated;

create or replace function admin_private.helpdesk_set_status(p_ticket_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.helpdesk_tickets%rowtype;
begin
  perform admin_private.directory_admin();
  if p_status not in ('open', 'waiting_on_clinic', 'solved', 'closed') then
    raise exception using errcode = '22023', message = 'INVALID_STATUS';
  end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'HELPDESK_NOT_FOUND'; end if;
  if t.status <> p_status then
    perform admin_private.directory_log('helpdesk_status', jsonb_build_object('ticketNo', t.ticket_no, 'from', t.status, 'to', p_status));
    update public.helpdesk_tickets set status = p_status, updated_at = now(),
      solved_at = case when p_status = 'solved' then now() when p_status in ('open', 'waiting_on_clinic') then null else solved_at end,
      closed_at = case when p_status = 'closed' then now() else null end
    where id = t.id;
    insert into public.helpdesk_messages (ticket_id, clinic_id, author_id, author_kind, body)
    values (t.id, t.clinic_id, auth.uid(), 'system', case p_status
      when 'solved' then 'HomeOS Support marked this ticket as solved.'
      when 'closed' then 'HomeOS Support closed this ticket.'
      when 'waiting_on_clinic' then 'HomeOS Support is waiting for your answer.'
      else 'HomeOS Support reopened this ticket.' end);
  end if;
  return admin_private.helpdesk_ticket(t.id);
end $$;
revoke all on function admin_private.helpdesk_set_status(uuid, text) from public, anon;
grant execute on function admin_private.helpdesk_set_status(uuid, text) to authenticated;

-- Public entry points (security invoker): the checks above run with the caller's own identity.
create or replace function public.admin_helpdesk_inbox(p_filter text default 'active', p_query text default '', p_cursor jsonb default null)
returns jsonb language sql security invoker set search_path = '' as $$ select admin_private.helpdesk_inbox(p_filter, p_query, p_cursor) $$;
create or replace function public.admin_helpdesk_ticket(p_ticket_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$ select admin_private.helpdesk_ticket(p_ticket_id) $$;
create or replace function public.admin_helpdesk_reply(p_ticket_id uuid, p_body text, p_internal boolean default false, p_status text default null)
returns jsonb language sql security invoker set search_path = '' as $$ select admin_private.helpdesk_admin_reply(p_ticket_id, p_body, p_internal, p_status) $$;
create or replace function public.admin_helpdesk_set_status(p_ticket_id uuid, p_status text)
returns jsonb language sql security invoker set search_path = '' as $$ select admin_private.helpdesk_set_status(p_ticket_id, p_status) $$;
revoke all on function public.admin_helpdesk_inbox(text, text, jsonb), public.admin_helpdesk_ticket(uuid),
  public.admin_helpdesk_reply(uuid, text, boolean, text), public.admin_helpdesk_set_status(uuid, text) from public, anon;
grant execute on function public.admin_helpdesk_inbox(text, text, jsonb), public.admin_helpdesk_ticket(uuid),
  public.admin_helpdesk_reply(uuid, text, boolean, text), public.admin_helpdesk_set_status(uuid, text) to authenticated;

-- Admins (with a code) may open screenshots of any ticket.
create or replace function public.helpdesk_admin_may_read() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2'
     and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
     and not exists (select 1 from public.suspended_users s where s.user_id = auth.uid())
$$;
revoke execute on function public.helpdesk_admin_may_read() from public, anon;
grant execute on function public.helpdesk_admin_may_read() to authenticated;
create policy helpdesk_shots_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'helpdesk-screenshots' and public.helpdesk_admin_may_read());
