-- Help desk, chunk 1 (clinic side): a clinic writes tickets, reads replies, replies back, marks solved.
-- The admin inbox (chunk 2), email notices (chunk 3) and admin settings (chunk 4) are added later.
--
-- Rules:
--   * Every ticket belongs to one clinic. A person sees their own tickets; a clinic owner sees every
--     ticket of that clinic. Nobody sees another clinic's tickets.
--   * Browsers have NO table rights here. Everything goes through the functions at the bottom, which
--     decide who may do what and fix who the author is and what the status becomes.
--   * No foreign key to auth.users: removing a login must never be blocked by, or erase, ticket history.
--   * Tickets are about the software, not patients. The app warns about this; nothing here reads clinical data.

create table public.helpdesk_tickets (
  id              uuid primary key default gen_random_uuid(),
  ticket_no       bigint generated always as identity unique,
  clinic_id       uuid not null references public.clinics(id) on delete cascade,
  created_by      uuid not null,
  requester_role  text not null,
  subject         text not null check (char_length(subject) between 3 and 120),
  category        text not null check (char_length(category) between 1 and 40),
  priority        text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status          text not null default 'open' check (status in ('open','waiting_on_clinic','solved','closed')),
  context         jsonb not null default '{}' check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 2000),
  assignee        uuid,
  last_message_at timestamptz not null default now(),
  last_message_by text not null default 'clinic' check (last_message_by in ('clinic','admin')),
  solved_at       timestamptz,
  closed_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index helpdesk_tickets_clinic on public.helpdesk_tickets (clinic_id, last_message_at desc);
create index helpdesk_tickets_creator on public.helpdesk_tickets (created_by, last_message_at desc);

create table public.helpdesk_messages (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.helpdesk_tickets(id) on delete cascade,
  clinic_id   uuid not null references public.clinics(id) on delete cascade,
  author_id   uuid,
  author_kind text not null check (author_kind in ('clinic','admin','system')),
  is_internal boolean not null default false, -- admin-only notes (chunk 2); never shown to a clinic
  body        text not null check (char_length(body) between 1 and 5000),
  created_at  timestamptz not null default now()
);
create index helpdesk_messages_ticket on public.helpdesk_messages (ticket_id, created_at);

-- When a person last opened a ticket: a reply is "unread" until then.
create table public.helpdesk_reads (
  ticket_id uuid not null references public.helpdesk_tickets(id) on delete cascade,
  user_id   uuid not null,
  read_at   timestamptz not null default now(),
  primary key (ticket_id, user_id)
);

alter table public.helpdesk_tickets  enable row level security;
alter table public.helpdesk_messages enable row level security;
alter table public.helpdesk_reads    enable row level security;
revoke all on public.helpdesk_tickets, public.helpdesk_messages, public.helpdesk_reads from anon, authenticated;

-- ---------- helpers (not callable from a browser) ----------

-- May the signed-in person see this ticket? Own tickets, or any ticket of a clinic they own.
create or replace function public.helpdesk_can_see(p_clinic uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member(p_clinic) and (p_created_by = auth.uid() or member_role(p_clinic) = 'owner')
$$;

-- The ticket as the clinic sees it. `unread` = an admin replied after this person last opened it.
create or replace function public.helpdesk_summary(t public.helpdesk_tickets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id,
    'ticketNo', t.ticket_no,
    'subject', t.subject,
    'category', t.category,
    'priority', t.priority,
    'status', t.status,
    'createdAt', t.created_at,
    'lastMessageAt', t.last_message_at,
    'lastMessageBy', t.last_message_by,
    'mine', t.created_by = auth.uid(),
    'unread', t.last_message_by = 'admin' and not exists (
      select 1 from public.helpdesk_reads r
      where r.ticket_id = t.id and r.user_id = auth.uid() and r.read_at >= t.last_message_at)
  )
$$;

revoke execute on function public.helpdesk_can_see(uuid, uuid), public.helpdesk_summary(public.helpdesk_tickets)
  from public, anon, authenticated;

-- ---------- what a clinic can do ----------

create or replace function public.helpdesk_create_ticket(
  p_clinic_id uuid, p_subject text, p_category text, p_body text, p_context jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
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
language plpgsql security definer set search_path = public as $$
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

create or replace function public.helpdesk_mark_solved(p_ticket_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.helpdesk_tickets%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id for update;
  if not found or not public.helpdesk_can_see(t.clinic_id, t.created_by) then
    raise exception 'HELPDESK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if t.status in ('open', 'waiting_on_clinic') then
    update public.helpdesk_tickets set status = 'solved', solved_at = now(), updated_at = now()
     where id = t.id returning * into t;
    insert into public.helpdesk_messages (ticket_id, clinic_id, author_id, author_kind, body)
    values (t.id, t.clinic_id, auth.uid(), 'system', 'The clinic marked this ticket as solved.');
  end if;
  return public.helpdesk_summary(t);
end $$;

create or replace function public.helpdesk_my_tickets(p_clinic_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_member(p_clinic_id) then raise exception 'not allowed' using errcode = '42501'; end if;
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

-- One ticket with its public messages (internal admin notes are never included). Opening it marks it read.
create or replace function public.helpdesk_get_ticket(p_ticket_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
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
    from (select * from public.helpdesk_messages where ticket_id = t.id and not is_internal order by created_at, id limit 500) m;
  insert into public.helpdesk_reads (ticket_id, user_id, read_at) values (t.id, auth.uid(), clock_timestamp())
    on conflict (ticket_id, user_id) do update set read_at = clock_timestamp();
  -- The summary is built after the read mark so `unread` is already false.
  return jsonb_build_object('ticket', public.helpdesk_summary(t), 'messages', msgs);
end $$;

create or replace function public.helpdesk_unread_count(p_clinic_id uuid) returns integer
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_member(p_clinic_id) then return 0; end if;
  return (
    select count(*)::integer from public.helpdesk_tickets t
    where t.clinic_id = p_clinic_id
      and public.helpdesk_can_see(t.clinic_id, t.created_by)
      and t.last_message_by = 'admin'
      and t.status <> 'closed'
      and not exists (select 1 from public.helpdesk_reads r
                      where r.ticket_id = t.id and r.user_id = auth.uid() and r.read_at >= t.last_message_at)
  );
end $$;

revoke execute on function
  public.helpdesk_create_ticket(uuid, text, text, text, jsonb),
  public.helpdesk_reply(uuid, text),
  public.helpdesk_mark_solved(uuid),
  public.helpdesk_my_tickets(uuid),
  public.helpdesk_get_ticket(uuid),
  public.helpdesk_unread_count(uuid)
  from public, anon;
grant execute on function
  public.helpdesk_create_ticket(uuid, text, text, text, jsonb),
  public.helpdesk_reply(uuid, text),
  public.helpdesk_mark_solved(uuid),
  public.helpdesk_my_tickets(uuid),
  public.helpdesk_get_ticket(uuid),
  public.helpdesk_unread_count(uuid)
  to authenticated;
