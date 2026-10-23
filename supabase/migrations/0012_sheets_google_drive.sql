-- Google Drive mode for the Sheets copy (2026-10-23).
--
-- Before: the clinic shared its sheet with our robot account (service account). That still works ("robot").
-- New:    the owner presses "Create my sheet", allows HomeoOS on Google's own screen, and the server creates
--         the sheet in the owner's Google Drive ("google"). Google's permission is the narrow one, drive.file:
--         HomeoOS can open only files it created itself, never the rest of the Drive.
--
-- To keep writing later without the owner present, the server keeps Google's long-lived "refresh token".
-- It is stored ENCRYPTED (AES-256-GCM); the key (SHEETS_TOKEN_KEY) exists only in the server's secret store,
-- so a copy of this table (or a backup) alone cannot be used against anyone's Drive.

alter table public.clinic_sheets
  add column mode text not null default 'robot' check (mode in ('robot', 'google')),
  add column google_email text,                           -- which Google account owns the sheet (shown to the owner)
  add column refresh_token_enc text,                      -- encrypted; only in mode 'google'
  add column needs_reconnect boolean not null default false; -- Google access was removed; stop until reconnected

-- One row per "Create my sheet" press that has not come back from Google yet. Only the server reads it.
-- The browser gets a random state value; only its SHA-256 is kept here, it works once and for 10 minutes.
create table public.sheet_google_starts (
  state_hash     text primary key,
  user_id        uuid not null,
  clinic_id      uuid not null references public.clinics(id) on delete cascade,
  code_verifier  text not null,     -- PKCE: proves the answer from Google belongs to this start
  return_origin  text not null,     -- the website address to send the owner back to (checked when saved)
  doctor_name    text,
  expires_at     timestamptz not null
);
alter table public.sheet_google_starts enable row level security;
revoke all on public.sheet_google_starts from anon, authenticated;

-- The worker must not keep trying a sheet whose Google access was removed.
create or replace function public.claim_sheet_visits(p_limit integer) returns setof public.visits
language plpgsql security definer set search_path = public as $$
begin
  return query
  with picked as (
    select v.id from visits v
    join clinic_sheets s on s.clinic_id = v.clinic_id
    where (v.sheet_synced_at is null or v.updated_at > v.sheet_synced_at)
      and (v.sheet_claimed_until is null or v.sheet_claimed_until < now())
      and (s.next_try_at is null or s.next_try_at < now())
      and not s.needs_reconnect
    order by v.updated_at
    limit p_limit
    for update of v skip locked
  )
  update visits v set sheet_claimed_until = now() + interval '5 minutes'
  from picked where v.id = picked.id
  returning v.*;
end $$;
revoke execute on function public.claim_sheet_visits(integer) from public, anon, authenticated;
