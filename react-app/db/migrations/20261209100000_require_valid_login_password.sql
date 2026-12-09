begin;

create or replace function public.login_user(p_username text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_session record;
  v_username text := left(lower(trim(coalesce(p_username, ''))), 160);
begin
  select id, username, name, role, routes, password_hash,
    privacy_notice_ack_at, privacy_notice_ack_version, language, is_archived
  into v_user
  from public.users
  where username = v_username
  for update;

  if v_user.id is null then
    perform private.audit_login_failure(null, 'Nieznany użytkownik', 'anonymous', v_username, null, 'unknown_user');
  elsif coalesce(v_user.is_archived, false) then
    perform private.audit_login_failure(v_user.id, v_user.name, v_user.role, v_user.username, v_user.id::text, 'account_archived');
  elsif v_user.password_hash is null then
    perform private.audit_login_failure(v_user.id, v_user.name, v_user.role, v_user.username, v_user.id::text, 'password_not_set');
  elsif p_password is null or extensions.crypt(p_password, v_user.password_hash) is distinct from v_user.password_hash then
    perform private.audit_login_failure(v_user.id, v_user.name, v_user.role, v_user.username, v_user.id::text, 'invalid_password');
  else
    select * into v_session from public.create_user_session(v_user.id) limit 1;
    return json_build_object(
      'ok', true, 'id', v_user.id, 'username', v_user.username, 'name', v_user.name,
      'role', v_user.role, 'routes', v_user.routes, 'language', v_user.language,
      'privacy_notice_ack_at', v_user.privacy_notice_ack_at,
      'privacy_notice_ack_version', v_user.privacy_notice_ack_version,
      'session_token', v_session.session_token, 'session_expires_at', v_session.expires_at
    );
  end if;

  return json_build_object('error', 'Nieprawidłowa nazwa użytkownika lub hasło', 'code', 'invalid_credentials');
end;
$$;

commit;
