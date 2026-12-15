begin;

-- Explicit ownership takes priority over stop tasks built from shared laundry entries.
create or replace function private.trip_has_cancellation_activity(p_trip public.driver_trips)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.entries entry
    where entry.deleted_at is null
      and (
        entry.dirty_pickup_trip_id = p_trip.id
        or (entry.driver_pickup_trip_id = p_trip.id and (entry.done or entry.delivered))
      )
  ) or exists (
    select 1
    from public.trip_stops stop
    where stop.trip_id = p_trip.id and stop.status = 'completed'
  ) or exists (
    -- A legacy entry without a trip ID needs evidence from this course.
    select 1
    from public.trip_stops stop
    join public.trip_stop_tasks task on task.stop_id = stop.id
    join public.entries entry on entry.id = task.entry_id
    where stop.trip_id = p_trip.id
      and entry.deleted_at is null
      and entry.driver_pickup_trip_id is null
      and (
        (task.task_type = 'pickup_clean' and entry.done and (
          (entry.picked_by = p_trip.driver_name and case
            when entry.picked_at ~ '^\d{4}-\d{2}-\d{2}'
              and pg_catalog.pg_input_is_valid(entry.picked_at, 'timestamp with time zone')
              then entry.picked_at::timestamptz >= p_trip.started_at
            else false
          end)
          or exists (
            select 1 from public.trip_events event
            where event.trip_id = p_trip.id and event.event_type = 'laundry_pickup_completed'
              and event.data->>'entry_id' = entry.id
          )
        ))
        or (task.task_type = 'deliver_clean' and entry.delivered and (
          (entry.delivered_by = p_trip.driver_name and entry.delivered_at >= p_trip.started_at)
          or exists (
            select 1 from public.trip_events event
            where event.trip_id = p_trip.id and event.event_type = 'delivery_completed'
              and event.data->>'entry_id' = entry.id
          )
        ))
      )
  );
$$;

revoke all on function private.trip_has_cancellation_activity(public.driver_trips) from public, anon, authenticated;

create or replace function public.get_driver_course(p_session_token text)
returns json
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_user record;
  v_trip public.driver_trips;
  v_stops json := '[]'::json;
  v_report json;
  v_employee json;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then raise exception 'Invalid or expired session' using errcode = '28000'; end if;
  if v_user.role not in ('admin', 'driver', 'admin_viewer_driver') then
    raise exception 'Driver session required' using errcode = '42501';
  end if;

  select * into v_trip
  from public.driver_trips
  where driver_id = v_user.id
    and status = 'active'
  order by started_at desc nulls last, id desc
  limit 1;

  if v_trip.id is null then
    select * into v_trip
    from public.driver_trips
    where driver_id = v_user.id
      and status = 'planned'
    order by
      (trip_date = public.lebuser_operational_date()) desc,
      (trip_date = (now() at time zone 'Europe/Warsaw')::date) desc,
      trip_date desc,
      id desc
    limit 1;
  end if;

  if v_trip.id is null then
    return json_build_object('ok', true, 'trip', null, 'stops', '[]'::json);
  end if;

  perform private.sync_trip_course(v_trip.id);

  select coalesce(json_agg(row_to_json(stop_row) order by stop_row.position), '[]'::json)
  into v_stops
  from (
    select
      s.*,
      c.lat, c.lng,
      coalesce(receipt.address, '') as address,
      coalesce(tasks.items, '[]'::json) as tasks
    from public.trip_stops s
    left join public.clients c on c.id = s.client_id
    left join lateral (
      select lr.address from public.laundry_receipts lr
      where lr.client_name = s.client_name and lr.deleted_at is null and nullif(trim(coalesce(lr.address, '')), '') is not null
      order by lr.created_at desc limit 1
    ) receipt on true
    left join lateral (
      select json_agg(row_to_json(task_row) order by task_row.id) as items
      from (
        select task.*, e.done, e.delivered, e.picked_by, e.delivered_by,
               e.laundry_packed_at, e.laundry_ready_at, e.laundry_trolley_no, e.laundry_trolley_cycle_id
        from public.trip_stop_tasks task
        left join public.entries e on e.id = task.entry_id
        where task.stop_id = s.id
      ) task_row
    ) tasks on true
    where s.trip_id = v_trip.id
  ) stop_row;

  select row_to_json(r) into v_report
  from public.work_time_reports r where r.source_trip_id = v_trip.id order by r.reported_at desc limit 1;
  select row_to_json(e) into v_employee
  from (
    select emp.id, emp.name, emp.default_start, emp.default_end
    from public.users u join public.employees emp on emp.id = u.employee_id
    where u.id = v_trip.driver_id
  ) e;

  return json_build_object(
    'ok', true, 'trip', row_to_json(v_trip), 'stops', v_stops,
    'work_time_report', v_report, 'employee', v_employee,
    'can_cancel', v_trip.status = 'active' and not private.trip_has_cancellation_activity(v_trip)
  );
end;
$$;

create or replace function public.driver_cancel_trip(
  p_session_token text,
  p_trip_id uuid
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_trip public.driver_trips;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;
  if v_user.role not in ('admin', 'driver', 'admin_viewer_driver') then
    raise exception 'Driver session required' using errcode = '42501';
  end if;

  select * into v_trip from public.driver_trips where id = p_trip_id for update;
  if v_trip.id is null then
    return json_build_object('error', 'Nie znaleziono trasy');
  end if;
  if v_user.role <> 'admin' and v_trip.driver_id is distinct from v_user.id then
    return json_build_object('error', 'To nie Twoja trasa');
  end if;
  if v_trip.status not in ('active', 'planned') then
    return json_build_object('error', 'Tę trasę nie można anulować');
  end if;

  -- Entry actions lock the entry before updating course state. Retry if an
  -- action already holds an entry lock, so the two operations cannot race.
  perform 1
  from public.entries entry
  where entry.deleted_at is null
    and (
      entry.driver_pickup_trip_id = v_trip.id
      or entry.dirty_pickup_trip_id = v_trip.id
      or (entry.driver_pickup_trip_id is null and exists (
        select 1
        from public.trip_stops stop
        join public.trip_stop_tasks task on task.stop_id = stop.id
        where stop.trip_id = v_trip.id and task.entry_id = entry.id
          and task.task_type in ('pickup_clean', 'deliver_clean')
      ))
    )
  order by entry.id
  for update of entry nowait;

  if private.trip_has_cancellation_activity(v_trip) then
    return json_build_object('error', 'course_cancel_has_activity');
  end if;

  delete from public.driver_trips where id = v_trip.id;
  return json_build_object('ok', true);
exception when lock_not_available then
  return json_build_object('error', 'course_cancel_busy');
end;
$$;

commit;
