-- A harmless call that reaches the database, used by the keep-alive job (every 12 hours) so a free
-- Supabase project is never idle for 7 days. It reveals only the current time.
create or replace function public.heartbeat() returns timestamptz
language sql stable as $$ select now() $$;
grant execute on function public.heartbeat() to anon, authenticated;
