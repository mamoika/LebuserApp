create or replace function public.get_trip_course_with_trolleys(
  p_session_token text,
  p_trip_id uuid
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with course as (
    select public.get_trip_course(p_session_token, p_trip_id)::jsonb as payload
  ),
  course_entries as (
    select stop.id as stop_id, task.task_type, entry.*
    from course
    join public.trip_stops stop on stop.trip_id = p_trip_id and stop.status is distinct from 'skipped'
    join public.trip_stop_tasks task on task.stop_id = stop.id and task.status is distinct from 'skipped'
    join public.entries entry on entry.id = task.entry_id and entry.deleted_at is null
    where course.payload->>'ok' = 'true'
  ),
  clean_pickups as (
    select entry.*
    from course_entries entry
    where entry.task_type = 'pickup_clean' and entry.done is true
      and (
        entry.driver_pickup_trip_id = p_trip_id
        or (entry.driver_pickup_trip_id is null and exists (
          select 1 from public.trip_events event
          where event.trip_id = p_trip_id and event.stop_id = entry.stop_id
            and event.event_type = 'laundry_pickup_completed'
            and event.data->>'entry_id' = entry.id
            and to_char(event.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = entry.picked_at
        ))
      )
  ),
  clean_deliveries as (
    select entry.*
    from course_entries entry
    where entry.task_type = 'deliver_clean' and entry.delivered is true and entry.delivered_at is not null
      and (
        entry.driver_pickup_trip_id = p_trip_id
        or (entry.driver_pickup_trip_id is null and exists (
          select 1 from public.trip_events event
          where event.trip_id = p_trip_id and event.stop_id = entry.stop_id
            and event.event_type = 'delivery_completed'
            and event.data->>'entry_id' = entry.id and event.created_at = entry.delivered_at
        ))
      )
  ),
  dirty_entries as (
    select entry.stop_id, entry.id, entry.arrival_trolley_nos, entry.dirty_pickup_trip_id
    from course_entries entry
    where entry.task_type = 'pickup_dirty'
      and (entry.dirty_pickup_trip_id is null or entry.dirty_pickup_trip_id = p_trip_id)
  ),
  dirty_receipts as (
    select entry.stop_id, entry.id, event.trolley_no
    from dirty_entries entry
    join public.laundry_trolley_events event on event.entry_id = entry.id
    where event.event_type = 'dirty_received_at_laundry' and event.metadata->>'trip_id' = p_trip_id::text
  ),
  movements as (
    -- Packing and a trolley left in the laundry are not a physical loading.
    select entry.stop_id, 'loaded_clean' as kind, cycle.trolley_no
    from clean_pickups entry
    join public.laundry_trolley_cycles cycle on cycle.entry_ids @> array[entry.id]
    where cycle.load_kind <> 'empty_transfer'
      and cycle.planned_pickup_adjustment is distinct from 'left'
      and cycle.released_at is not null
      and to_char(cycle.released_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = entry.picked_at
    union all
    select entry.stop_id, 'left_at_laundry', cycle.trolley_no
    from clean_pickups entry
    join public.laundry_trolley_cycles cycle on cycle.entry_ids @> array[entry.id]
    where cycle.load_kind <> 'empty_transfer' and cycle.status = 'returned'
      and (cycle.planned_pickup_adjustment = 'left' or cycle.released_at is null)
      and cycle.returned_by = entry.picked_by
      and to_char(cycle.returned_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') = entry.picked_at
    union all
    select entry.stop_id,
      case change->>'new_status' when 'at_client' then 'left_at_client' else 'collected_empty' end,
      cycle.trolley_no
    from clean_deliveries entry
    join public.laundry_trolley_delivery_events delivery
      on delivery.entry_ids @> array[entry.id] and delivery.created_at = entry.delivered_at
      and delivery.undone_at is null
    cross join lateral jsonb_array_elements(delivery.changes) change
    join public.laundry_trolley_cycles cycle on cycle.id = (change->>'cycle_id')::uuid
    where change->>'new_status' in ('at_client', 'returned')
    union all
    -- Older deliveries may have a cycle timestamp but no delivery change record.
    select entry.stop_id, 'left_at_client', cycle.trolley_no
    from clean_deliveries entry
    join public.laundry_trolley_cycles cycle on cycle.entry_ids @> array[entry.id]
    where cycle.status <> 'canceled' and cycle.delivered_at = entry.delivered_at
    union all
    select entry.stop_id, 'collected_dirty', number.trolley_no
    from dirty_entries entry
    cross join lateral regexp_split_to_table(coalesce(entry.arrival_trolley_nos, ''), '[,;]') number(trolley_no)
    where entry.dirty_pickup_trip_id = p_trip_id
      or exists (select 1 from dirty_receipts receipt where receipt.id = entry.id)
    union all
    select receipt.stop_id, 'received_dirty', receipt.trolley_no from dirty_receipts receipt
  )
  select case when course.payload->>'ok' = 'true' then course.payload || jsonb_build_object(
    'trolley_movements',
    coalesce((
      select jsonb_agg(to_jsonb(movement_row) order by movement_row.stop_id, movement_row.kind, movement_row.trolley_no)
      from (
        select distinct movement.stop_id, movement.kind, trim(movement.trolley_no) as trolley_no
        from movements movement
        where lower(trim(movement.trolley_no)) not in ('', 'brak', 'bez wózka')
      ) movement_row
    ), '[]'::jsonb)
  ) else course.payload end
  from course
$$;

revoke all on function public.get_trip_course_with_trolleys(text, uuid) from public;
grant execute on function public.get_trip_course_with_trolleys(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
