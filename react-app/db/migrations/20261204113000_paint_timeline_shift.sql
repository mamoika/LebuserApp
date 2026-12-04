begin;

create or replace function public.admin_paint_timeline_shift(
  p_session_token text,
  p_employee_id uuid,
  p_entry_date date,
  p_schedule_value text,
  p_hours integer[],
  p_role text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;
  if coalesce(private.user_module_access(v_user.id, 'work_schedule'), 0) < 2 then
    raise exception 'Work schedule edit access required' using errcode = '42501';
  end if;

  if p_employee_id is null or p_entry_date is null
     or coalesce(cardinality(p_hours), 0) not between 1 and 24
     or exists (select 1 from unnest(p_hours) as h(hour) where hour is null or hour not between 0 and 23) then
    raise exception 'Invalid timeline shift' using errcode = '22023';
  end if;
  if not exists (select 1 from public.roles where code = p_role) then
    raise exception 'Unknown timeline role' using errcode = '22023';
  end if;

  -- The monthly schedule must still contain the shift displayed by the editor.
  perform 1
  from public.schedule_entries
  where employee_id = p_employee_id
    and year = extract(year from p_entry_date)
    and month = extract(month from p_entry_date)
    and day = extract(day from p_entry_date)
    and upper(trim(value)) = p_schedule_value
    and p_schedule_value not in ('', 'I', 'W', 'UW', 'L4', 'NU', 'NN', 'END')
  for share;
  if not found then
    raise exception 'Work schedule shift changed' using errcode = '22023';
  end if;

  insert into public.timeline_entries as timeline (employee_id, entry_date, hour, role, updated_at, updated_by)
  select p_employee_id, p_entry_date, h.hour, p_role, now(), v_user.name
  from (select distinct hour from unnest(p_hours) as input(hour)) h
  order by h.hour
  on conflict (employee_id, entry_date, hour) do update set
    role = excluded.role,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by
  where timeline.role is distinct from excluded.role;

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.admin_paint_timeline_shift(text, uuid, date, text, integer[], text) from public, anon, authenticated;
grant execute on function public.admin_paint_timeline_shift(text, uuid, date, text, integer[], text) to anon, authenticated;

commit;
