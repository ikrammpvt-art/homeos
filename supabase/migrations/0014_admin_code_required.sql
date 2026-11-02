-- 0014: admin directory functions also require a session confirmed with an authenticator code (aal2).
-- The API server checks this too (server/adminStepUp.js); the database checks it again on its own, so a
-- server mistake or a direct call with a stolen password-only session still gets nothing.
create or replace function admin_private.directory_admin() returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if coalesce(auth.jwt()->>'aal', '') <> 'aal2' then
    raise exception using errcode = '42501', message = 'ADMIN_CODE_REQUIRED';
  end if;
  select a.email into v_email from public.platform_admins a
  where a.user_id = auth.uid()
    and not exists (select 1 from public.suspended_users s where s.user_id = auth.uid());
  if not found then
    raise exception using errcode = '42501', message = 'ADMIN_DIRECTORY_FORBIDDEN';
  end if;
  return v_email;
end $$;
revoke all on function admin_private.directory_admin() from public, anon, authenticated;
