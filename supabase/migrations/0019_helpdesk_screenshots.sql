-- 0019: screenshots on help desk tickets (help desk chunk 1b).
-- Owner decision: screenshots allowed, with a clear warning not to show patient details.
--  * Private bucket helpdesk-screenshots, path <clinic_id>/<ticket_id>/<uuid>.jpg, JPEG only, 1 MB max.
--    The app re-draws every picture as a new JPEG before upload, which also drops hidden photo data
--    (camera, place, time).
--  * Who may upload or view: exactly the people who may see that ticket (helpdesk_can_see), and only
--    while the ticket is not closed (upload). Nobody can change or delete a picture from the browser.
--  * A picture counts only once helpdesk_attach links it to the person's own newest message on that
--    ticket (within 15 minutes): at most 3 per message, 10 per ticket.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('helpdesk-screenshots', 'helpdesk-screenshots', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

create table public.helpdesk_attachments (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.helpdesk_tickets(id) on delete cascade,
  message_id  uuid not null references public.helpdesk_messages(id) on delete cascade,
  clinic_id   uuid not null references public.clinics(id) on delete cascade,
  path        text not null unique,
  uploaded_by uuid not null,
  created_at  timestamptz not null default now()
);
create index helpdesk_attachments_message on public.helpdesk_attachments (message_id);
alter table public.helpdesk_attachments enable row level security;
revoke all on public.helpdesk_attachments from anon, authenticated;

-- Folder check used by the storage rules: "<clinic>/<ticket>/<uuid>.jpg" naming a ticket this person may see.
create or replace function public.helpdesk_screenshot_allowed(p_name text, p_for_upload boolean) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare parts text[]; t public.helpdesk_tickets%rowtype;
begin
  if auth.uid() is null then return false; end if;
  if p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' then return false; end if;
  parts := string_to_array(p_name, '/');
  select * into t from public.helpdesk_tickets where id = parts[2]::uuid and clinic_id = parts[1]::uuid;
  if not found or not public.helpdesk_can_see(t.clinic_id, t.created_by) then return false; end if;
  if p_for_upload and t.status = 'closed' then return false; end if;
  return true;
end $$;
revoke execute on function public.helpdesk_screenshot_allowed(text, boolean) from public, anon;
grant execute on function public.helpdesk_screenshot_allowed(text, boolean) to authenticated;

create policy helpdesk_shots_read on storage.objects for select to authenticated
  using (bucket_id = 'helpdesk-screenshots' and public.helpdesk_screenshot_allowed(name, false));
create policy helpdesk_shots_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'helpdesk-screenshots' and public.helpdesk_screenshot_allowed(name, true));

create or replace function public.helpdesk_attach(p_ticket_id uuid, p_paths text[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.helpdesk_tickets%rowtype; m public.helpdesk_messages%rowtype; p text; added integer := 0;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into t from public.helpdesk_tickets where id = p_ticket_id;
  if not found or not public.helpdesk_can_see(t.clinic_id, t.created_by) then
    raise exception 'HELPDESK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if coalesce(array_length(p_paths, 1), 0) = 0 then return 0; end if;
  if array_length(p_paths, 1) > 3 then raise exception 'HELPDESK_TOO_MANY_SCREENSHOTS' using errcode = '22023'; end if;
  select * into m from public.helpdesk_messages
    where ticket_id = t.id and author_id = auth.uid() and author_kind = 'clinic' and not is_internal
    order by created_at desc, id desc limit 1;
  if not found or m.created_at < now() - interval '15 minutes' then
    raise exception 'HELPDESK_NO_RECENT_MESSAGE' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('helpdesk-attach:' || t.id::text));
  if (select count(*) from public.helpdesk_attachments where message_id = m.id) + array_length(p_paths, 1) > 3
     or (select count(*) from public.helpdesk_attachments where ticket_id = t.id) + array_length(p_paths, 1) > 10 then
    raise exception 'HELPDESK_TOO_MANY_SCREENSHOTS' using errcode = '22023';
  end if;
  foreach p in array p_paths loop
    if p !~ ('^' || t.clinic_id::text || '/' || t.id::text || '/[0-9a-f-]{36}\.jpg$') then
      raise exception 'HELPDESK_BAD_SCREENSHOT' using errcode = '22023';
    end if;
    -- The picture must really be in the bucket and uploaded by this same person.
    if not exists (select 1 from storage.objects o where o.bucket_id = 'helpdesk-screenshots' and o.name = p
                   and o.owner_id = auth.uid()::text) then
      raise exception 'HELPDESK_BAD_SCREENSHOT' using errcode = '22023';
    end if;
    insert into public.helpdesk_attachments (ticket_id, message_id, clinic_id, path, uploaded_by)
      values (t.id, m.id, t.clinic_id, p, auth.uid()) on conflict (path) do nothing;
    if found then added := added + 1; end if;
  end loop;
  return added;
end $$;
revoke execute on function public.helpdesk_attach(uuid, text[]) from public, anon;
grant execute on function public.helpdesk_attach(uuid, text[]) to authenticated;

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
      'body', m.body, 'createdAt', m.created_at,
      'attachments', (select coalesce(jsonb_agg(a.path order by a.created_at, a.id), '[]'::jsonb)
                        from public.helpdesk_attachments a where a.message_id = m.id)) order by m.created_at, m.id), '[]'::jsonb)
    into msgs
    from (select * from public.helpdesk_messages where ticket_id = t.id and not is_internal order by created_at desc, id desc limit 500) m;
  insert into public.helpdesk_reads (ticket_id, user_id, read_at) values (t.id, auth.uid(), clock_timestamp())
    on conflict (ticket_id, user_id) do update set read_at = clock_timestamp();
  -- The summary is built after the read mark so `unread` is already false.
  return jsonb_build_object('ticket', public.helpdesk_summary(t), 'messages', msgs);
end $$;
