begin;

create or replace function public.set_planned_course_vehicle(p_session_token text, p_trip_id uuid, p_car text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_trip public.driver_trips;
  v_car text := nullif(lower(trim(coalesce(p_car, ''))), '');
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;
  if v_user.role not in ('admin', 'admin_viewer_driver', 'driver') then
    raise exception 'Driver session required' using errcode = '42501';
  end if;

  if v_car is null or v_car not in ('fiat', 'isuzu', 'merc', 'iveco') then
    return json_build_object('error', 'course_vehicle_required');
  end if;

  update public.driver_trips
  set car = v_car
  where id = p_trip_id and status = 'planned'
    and (v_user.role = 'admin' or driver_id = v_user.id)
  returning * into v_trip;
  if not found then return json_build_object('error', 'course_vehicle_plan_changed'); end if;
  return json_build_object('ok', true, 'trip', row_to_json(v_trip));
end;
$$;

commit;
