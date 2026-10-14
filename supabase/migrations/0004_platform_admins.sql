-- Platform admins: the few people who can open the admin panel and the master repertory/sheet.
-- RLS is on and there are NO policies, so browsers (anon or signed-in) can neither read nor write
-- this table. Only the server, using the secret key, can look rows up.
create table public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null unique,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;
