begin;

create table private.password_setup_codes (
  user_id uuid primary key references public.users(id) on delete cascade,
  code_hash bytea not null,
  expires_at timestamptz not null
);

alter table private.password_setup_codes enable row level security;
revoke all on private.password_setup_codes from public, anon, authenticated;

create function public.admin_issue_password_setup_code(p_session_token text, p_user_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_expires_at timestamptz := now() + interval '24 hours';
begin
  perform public.require_admin(p_session_token);

  perform 1 from public.users
  where id = p_user_id and not coalesce(is_archived, false)
  for update;
  if not found then return json_build_object('error', 'account_unavailable'); end if;

  v_code := encode(extensions.gen_random_bytes(16), 'hex');
  insert into private.password_setup_codes (user_id, code_hash, expires_at)
  values (p_user_id, extensions.digest(v_code, 'sha256'), v_expires_at)
  on conflict (user_id) do update
  set code_hash = excluded.code_hash, expires_at = excluded.expires_at;

  return json_build_object('ok', true, 'code', upper(v_code), 'expires_at', v_expires_at);
end;
$$;

create function public.set_password_with_code(p_username text, p_code text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_code text := lower(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'));
begin
  if p_password is null or length(trim(p_password)) < 12 or octet_length(p_password) > 72 then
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

-- Invalidate pending codes if an administrator archives the account.
create function private.clear_password_setup_code_on_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.password_setup_codes where user_id = new.id;
  return new;
end;
$$;

create trigger clear_password_setup_code_on_archive
after update of is_archived on public.users
for each row when (new.is_archived and not coalesce(old.is_archived, false))
execute function private.clear_password_setup_code_on_archive();

revoke all on function private.clear_password_setup_code_on_archive() from public, anon, authenticated;
revoke all on function public.admin_issue_password_setup_code(text, uuid) from public, anon, authenticated;
revoke all on function public.set_password_with_code(text, text, text) from public, anon, authenticated;
grant execute on function public.admin_issue_password_setup_code(text, uuid) to anon, authenticated;
grant execute on function public.set_password_with_code(text, text, text) to anon, authenticated;

-- Cached frontends must refresh before they can issue a code. Existing
-- passwords and sessions are preserved until the user redeems a valid code.
revoke all on function public.set_first_password(text, text) from public, anon, authenticated;
revoke all on function public.admin_reset_password(text, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
