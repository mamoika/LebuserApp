begin;

create table private.first_password_setup_windows (
  user_id uuid primary key references public.users(id) on delete cascade,
  expires_at timestamptz not null
);

alter table private.first_password_setup_windows enable row level security;
revoke all on private.first_password_setup_windows from public, anon, authenticated;

create function private.first_password_staff_role(p_role text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_role in ('viewer', 'driver', 'tunnel', 'packer'), false);
$$;

create function private.close_first_password_setup_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.first_password_setup_windows where user_id = new.id;
  return new;
end;
$$;

create trigger close_first_password_setup_window
after update of password_hash, is_archived, role on public.users
for each row when (
  new.password_hash is not null or coalesce(new.is_archived, false) or new.role is distinct from old.role
)
execute function private.close_first_password_setup_window();

create function public.admin_open_first_password_setup(p_session_token text, p_user_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires_at timestamptz;
begin
  perform public.require_admin(p_session_token);

  perform 1 from public.users as u
  where u.id = p_user_id and u.password_hash is null and not coalesce(u.is_archived, false)
    and private.first_password_staff_role(u.role)
  for update;
  if not found then return json_build_object('error', 'first_password_unavailable'); end if;

  v_expires_at := clock_timestamp() + interval '15 minutes';
  insert into private.first_password_setup_windows (user_id, expires_at)
  values (p_user_id, v_expires_at)
  on conflict (user_id) do update set expires_at = excluded.expires_at;

  return json_build_object('ok', true, 'expires_at', v_expires_at);
end;
$$;

create function public.admin_create_user_with_first_password_setup(
  p_session_token text, p_username text, p_name text, p_role text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result json;
begin
  v_result := public.admin_create_user(p_session_token, p_username, p_name, p_role);
  if v_result->>'ok' = 'true' and private.first_password_staff_role(lower(trim(p_role))) then
    perform public.admin_open_first_password_setup(p_session_token, (v_result->>'id')::uuid);
  end if;
  return v_result;
end;
$$;

create function public.get_login_step(p_username text)
returns json
language sql
security definer
set search_path = ''
as $$
  select json_build_object('first_password', exists (
    select 1
    from public.users as u
    join private.first_password_setup_windows as setup on setup.user_id = u.id
    where u.username = left(lower(trim(coalesce(p_username, ''))), 160)
      and u.password_hash is null and not coalesce(u.is_archived, false)
      and private.first_password_staff_role(u.role) and setup.expires_at > clock_timestamp()
  ));
$$;

create function public.set_new_account_password(p_username text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_password is null or length(trim(p_password)) < 12 or octet_length(p_password) > 72 then
    return json_build_object('error', 'invalid_new_password');
  end if;

  select u.id into v_user_id from public.users as u
  where u.username = left(lower(trim(coalesce(p_username, ''))), 160)
    and u.password_hash is null and not coalesce(u.is_archived, false)
    and private.first_password_staff_role(u.role)
  for update;

  delete from private.first_password_setup_windows
  where user_id = v_user_id and expires_at > clock_timestamp();
  if not found then return json_build_object('error', 'first_password_unavailable'); end if;

  update public.users
  set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10))
  where id = v_user_id;

  delete from private.password_setup_codes where user_id = v_user_id;
  update public.user_sessions set revoked_at = now() where user_id = v_user_id and revoked_at is null;

  return json_build_object('ok', true);
end;
$$;

revoke all on function private.first_password_staff_role(text), private.close_first_password_setup_window()
from public, anon, authenticated;
revoke all on function public.admin_open_first_password_setup(text, uuid),
  public.admin_create_user_with_first_password_setup(text, text, text, text),
  public.get_login_step(text), public.set_new_account_password(text, text)
from public, anon, authenticated;
grant execute on function public.admin_open_first_password_setup(text, uuid),
  public.admin_create_user_with_first_password_setup(text, text, text, text),
  public.get_login_step(text), public.set_new_account_password(text, text)
to anon, authenticated;

notify pgrst, 'reload schema';
commit;
