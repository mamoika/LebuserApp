begin;

create or replace function public.driver_return_trip_to_planning(p_session_token text, p_trip_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver record;
  v_trip public.driver_trips;
  v_segment_id uuid;
begin
  select * into v_driver from public.require_driver(p_session_token) limit 1;

  select * into v_trip
  from public.driver_trips
  where id = p_trip_id and driver_id = v_driver.id
  for update nowait;

  if v_trip.id is null or v_trip.status not in ('active', 'planned') then
    return json_build_object('error', 'course_return_plan_changed');
  end if;
  if v_trip.status = 'planned' then
    return public.get_trip_course(p_session_token, v_trip.id);
  end if;

  -- A stop or laundry action may already hold its row lock when the driver
  -- tries to return to planning from a second tab.
  perform 1
  from public.trip_stops stop
  where stop.trip_id = v_trip.id
  order by stop.id
  for update of stop nowait;

  perform 1
  from public.entries entry
  where entry.deleted_at is null and (
    entry.driver_pickup_trip_id = v_trip.id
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

  if exists (
    select 1 from public.trip_stops stop
    where stop.trip_id = v_trip.id and stop.status = 'completed'
  ) or exists (
    select 1 from public.entries entry
    where entry.deleted_at is null and (
      entry.dirty_pickup_trip_id = v_trip.id
      or (entry.driver_pickup_trip_id = v_trip.id and entry.delivered)
      or (entry.driver_pickup_trip_id is null and entry.delivered
        and entry.delivered_by = v_trip.driver_name and entry.delivered_at >= v_trip.started_at
        and exists (
          select 1
          from public.trip_stops stop
          join public.trip_stop_tasks task on task.stop_id = stop.id
          where stop.trip_id = v_trip.id and task.entry_id = entry.id and task.task_type = 'deliver_clean'
        ))
    )
  ) or exists (
    select 1 from public.trip_events event
    where event.trip_id = v_trip.id and (
      event.event_type in ('stop_completed', 'car_changed', 'driver_handoff')
      or (event.event_type = 'client_unavailable' and event.data->>'problem_type' = 'closed')
      or (event.event_type = 'delivery_completed' and not exists (
        select 1
        from public.trip_events reopened
        where reopened.trip_id = event.trip_id
          and reopened.event_type = 'delivery_reopened'
          and reopened.data->>'entry_id' = event.data->>'entry_id'
          and (reopened.created_at, reopened.id) > (event.created_at, event.id)
      ))
    )
  ) then
    return json_build_object('error', 'course_return_plan_has_activity');
  end if;

  update public.trip_segments
  set ended_at = greatest(started_at, now())
  where trip_id = v_trip.id and ended_at is null
  returning id into v_segment_id;

  -- The driver restarts explicitly after correcting the plan. Clearing the
  -- departure time keeps the automatic start job from reopening the drive.
  update public.driver_trips
  set status = 'planned', started_at = null, planned_start = null
  where id = v_trip.id;

  -- Finalizing the plan skips unused stops without marking them as acted on.
  update public.trip_stops
  set status = 'pending', updated_at = now()
  where trip_id = v_trip.id and status = 'skipped' and completed_at is null;

  insert into public.trip_events (trip_id, segment_id, event_type, actor_user_id, actor_name, data)
  values (v_trip.id, v_segment_id, 'course_returned_to_planning', v_driver.id, v_driver.name,
          jsonb_build_object('started_at', v_trip.started_at, 'planned_start', v_trip.planned_start));

  return public.get_trip_course(p_session_token, v_trip.id);
exception when lock_not_available then
  return json_build_object('error', 'course_return_plan_busy');
end;
$$;

revoke all on function public.driver_return_trip_to_planning(text, uuid) from public;
grant execute on function public.driver_return_trip_to_planning(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
