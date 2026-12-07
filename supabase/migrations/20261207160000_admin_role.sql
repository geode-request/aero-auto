-- Admin role lives in auth.users.raw_app_meta_data (only the server / service role can change it,
-- unlike user_metadata which users can edit themselves).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid() and coalesce(u.raw_app_meta_data->>'role', '') = 'admin'
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Account overview for admins only: who has an account and how much they use Aero.
-- Counts only, no conversation or file contents.
create or replace function public.admin_list_users()
returns table (
  id uuid, email text, role text, created_at timestamptz, last_sign_in_at timestamptz,
  conversations bigint, workflows bigint, agents bigint, runtime_seen_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
    select u.id, u.email::text, coalesce(u.raw_app_meta_data->>'role', 'user'), u.created_at, u.last_sign_in_at,
      (select count(*) from public.conversations c where c.user_id = u.id),
      (select count(*) from public.workflows w where w.user_id = u.id),
      (select count(*) from public.agents a where a.user_id = u.id),
      (select p.runtime_seen_at from public.user_preferences p where p.user_id = u.id)
    from auth.users u
    order by u.created_at;
end;
$$;
revoke all on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;

-- The admin account.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(email) = 'lukelabrador05@gmail.com';
