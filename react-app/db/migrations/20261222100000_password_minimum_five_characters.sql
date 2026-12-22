begin;

create or replace function public.set_password_with_code(p_username text, p_code text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_code text := lower(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'));
begin
  if p_password is null or length(trim(p_password)) < 5 or octet_length(p_password) > 72 then
    return json_build_object('error', 'invalid_new_password');
  end if;
  if v_code !~ '^[0-9a-f]{32}$' then
    return json_build_object('error', 'invalid_password_setup_code');
  end if;

  select id into v_user_id from public.users
  where username = lower(trim(p_username)) and not coalesce(is_archived, false)
  for update;

  delete from private.password_setup_codes
  where user_id = v_user_id and expires_at > clock_timestamp()
    and code_hash = extensions.digest(v_code, 'sha256');
  if not found then return json_build_object('error', 'invalid_password_setup_code'); end if;

  update public.users
  set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10))
  where id = v_user_id;

  update public.user_sessions set revoked_at = now()
  where user_id = v_user_id and revoked_at is null;

  return json_build_object('ok', true);
end;
$$;

create or replace function public.set_new_account_password(p_username text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_password is null or length(trim(p_password)) < 5 or octet_length(p_password) > 72 then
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

notify pgrst, 'reload schema';
commit;
