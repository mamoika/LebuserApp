begin;

create or replace function public.driver_start_trip(
  p_session_token text,
  p_planned_trip_id uuid default null,
  p_trip_date date default null,
  p_car text default null,
  p_routes text default ''
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_trip public.driver_trips;
  v_car text := trim(coalesce(p_car, ''));
  v_trip_date date := coalesce(p_trip_date, public.lebuser_operational_date());
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then raise exception 'Invalid or expired session' using errcode = '28000'; end if;
  if v_user.role not in ('admin', 'driver') then raise exception 'Driver session required' using errcode = '42501'; end if;

  if p_planned_trip_id is not null then
    select * into v_trip from public.driver_trips where id = p_planned_trip_id for update;
    if v_trip.id is null then return json_build_object('error', 'Nie znaleziono zaplanowanej trasy'); end if;
    if v_trip.status <> 'planned' then return json_build_object('error', 'Ta trasa nie jest zaplanowana'); end if;
    if v_user.role <> 'admin' and v_trip.driver_id is distinct from v_user.id then return json_build_object('error', 'To nie Twoja trasa'); end if;
    update public.driver_trips
    set car = coalesce(nullif(v_car, ''), car),
        routes = coalesce(nullif(p_routes, ''), routes),
        status = 'active', started_at = now(),
        driver_id = coalesce(driver_id, v_user.id), driver_name = coalesce(driver_name, v_user.name)
    where id = p_planned_trip_id
    returning * into v_trip;
  else
    -- Serialize preparation for this driver across tabs and devices.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('driver-prepare-trip:' || v_user.id::text, 0)
    );

    if exists (
      select 1 from public.driver_trips
      where driver_id = v_user.id and trip_date = v_trip_date and status = 'active'
    ) then return json_build_object('error', 'Masz już aktywną trasę'); end if;
    select * into v_trip from public.driver_trips
    where driver_id = v_user.id and trip_date = v_trip_date and status = 'planned'
    order by id desc limit 1;
    if v_trip.id is not null then return json_build_object('ok', true, 'trip', row_to_json(v_trip)); end if;
    insert into public.driver_trips (
      driver_id, driver_name, trip_date, car, routes, status, started_at,
      planning_source, planned_by_user_id, planned_by_name
    ) values (
      v_user.id, v_user.name, v_trip_date, v_car, coalesce(p_routes, ''), 'planned', null,
      'driver', v_user.id, v_user.name
    )
    returning * into v_trip;
  end if;
  return json_build_object('ok', true, 'trip', row_to_json(v_trip));
end;
$$;

create or replace function public.get_my_driver_trips_on_date(
  p_session_token text,
  p_trip_date date
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_trips json;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then raise exception 'Invalid or expired session' using errcode = '28000'; end if;
  if v_user.role not in ('admin', 'admin_viewer', 'admin_viewer_driver', 'driver') then
    raise exception 'Driver data access required' using errcode = '42501';
  end if;

  select coalesce(json_agg(row_to_json(trip) order by trip.id desc), '[]'::json)
  into v_trips
  from public.driver_trips trip
  where trip.driver_id = v_user.id
    and trip.trip_date = p_trip_date
    and trip.status in ('planned', 'finished');

  return json_build_object('ok', true, 'trips', v_trips);
end;
$$;

revoke all on function public.get_my_driver_trips_on_date(text, date) from public, anon, authenticated;
grant execute on function public.get_my_driver_trips_on_date(text, date) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
