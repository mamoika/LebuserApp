begin;

alter table public.laundry_trolley_cycles
  add column if not exists planned_pickup_adjustment text
  check (planned_pickup_adjustment in ('added', 'left'));

create or replace function private.refresh_pickup_trolley_refs(p_ids text[])
returns void
language sql
set search_path = ''
as $$
  with refs as (
    select entry.id, (array_agg(cycle.id order by cycle.packed_at desc, cycle.id)
      filter (where cycle.id is not null))[1] as cycle_id,
      string_agg(distinct trim(cycle.trolley_no), ', ' order by trim(cycle.trolley_no)) as trolley_nos
    from public.entries entry
    left join public.laundry_trolley_cycles cycle
      on cycle.entry_ids @> array[entry.id]
      and cycle.returned_at is null and cycle.status in ('packed', 'released')
      and cycle.load_kind <> 'empty_transfer' and trim(cycle.trolley_no) ~ '^[0-9]+$'
    where entry.id = any(p_ids)
    group by entry.id
  )
  update public.entries entry
  set laundry_trolley_cycle_id = refs.cycle_id,
      laundry_trolley_no = coalesce(refs.trolley_nos, 'brak')
  from refs where entry.id = refs.id
$$;

revoke all on function private.refresh_pickup_trolley_refs(text[]) from public, anon, authenticated;

create or replace function public.pickup_planned_clean_with_trolleys(
  p_session_token text,
  p_trip_id uuid,
  p_ids text[],
  p_packed_cycle_ids uuid[],
  p_left_cycle_ids uuid[],
  p_added_trolley_nos text[],
  p_admin_mode boolean,
  p_include_client text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_driver_id uuid;
  v_trip public.driver_trips;
  v_client text;
  v_count integer;
  v_actual_cycles uuid[];
  v_no text;
  v_result json;
begin
  if p_admin_mode then
    perform public.require_admin(p_session_token);
  else
    select id into v_driver_id from public.require_driver(p_session_token);
  end if;

  select * into v_trip from public.driver_trips trip
  where trip.id = p_trip_id and trip.status = 'planned'
    and (p_admin_mode or trip.driver_id = v_driver_id)
  for update;

  if not found or v_trip.driver_id is null or coalesce(cardinality(p_ids), 0) = 0
     or cardinality(p_ids) <> (select count(distinct id) from unnest(p_ids) id) then
    raise exception 'planned_pickup_unavailable';
  end if;

  perform 1 from public.entries where id = any(p_ids) order by id for update;
  select min(client_name) into v_client from public.entries where id = any(p_ids);
  if v_client is null or exists (
    select 1 from public.entries where id = any(p_ids) and client_name is distinct from v_client
  ) then
    raise exception 'planned_pickup_unavailable';
  end if;

  if p_packed_cycle_ids is null or p_left_cycle_ids is null or p_added_trolley_nos is null
     or not (p_left_cycle_ids <@ p_packed_cycle_ids)
     or exists (select 1 from unnest(p_added_trolley_nos) no where no is null or no !~ '^[1-9][0-9]?$')
     or cardinality(p_added_trolley_nos) <> (select count(distinct no) from unnest(p_added_trolley_nos) no) then
    raise exception 'delivery_trolley_state_changed';
  end if;

  -- Use the same physical and dirty-arrival locks as the laundry and driver workflows.
  for v_no in
    select trim(cycle.trolley_no) from public.laundry_trolley_cycles cycle
    where cycle.id = any(p_packed_cycle_ids)
    union
    select no from unnest(p_added_trolley_nos) no
    order by 1
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('physical-trolley|' || v_no, 0))
       or not pg_try_advisory_xact_lock(hashtextextended('arrival-trolley|' || v_no, 0)) then
      raise exception 'pickup_trolley_unavailable';
    end if;
  end loop;

  select coalesce(array_agg(cycle.id), '{}'::uuid[]) into v_actual_cycles
  from (
    select physical.id
    from public.laundry_trolley_cycles physical
    where physical.entry_ids && p_ids and physical.returned_at is null
      and physical.status in ('packed', 'released')
      and physical.load_kind <> 'empty_transfer' and trim(physical.trolley_no) ~ '^[0-9]+$'
    order by physical.id
    for update nowait
  ) cycle;

  if not (v_actual_cycles <@ p_packed_cycle_ids and p_packed_cycle_ids <@ v_actual_cycles)
     or exists (
       select 1 from public.laundry_trolley_cycles cycle
       join public.entries linked on linked.id = any(cycle.entry_ids)
       where cycle.id = any(v_actual_cycles) and linked.deleted_at is null
         and (linked.done or linked.delivered or not (linked.id = any(p_ids)))
     ) then
    raise exception 'delivery_trolley_state_changed';
  end if;

  if cardinality(p_added_trolley_nos) > 0 then
    v_count := (public.get_laundry_workflow(p_session_token)->>'trolley_count')::integer;
    if exists (
      select 1 from unnest(p_added_trolley_nos) no
      where v_count is null or no::integer > v_count
        or exists (select 1 from private.active_laundry_trolley_cycle(no))
        or exists (
          select 1 from private.active_arrival_trolley_reservations() reservation
          where trim(reservation.trolley_no) = no
        )
        or private.trolley_inventory_on_hold(no)
    ) then
      raise exception 'pickup_trolley_unavailable';
    end if;
  end if;

  update public.laundry_trolley_cycles
  set status = 'returned', returned_at = now(), returned_by = v_trip.driver_name,
      updated_at = now(), planned_pickup_adjustment = 'left'
  where id = any(p_left_cycle_ids);

  insert into public.laundry_trolley_cycles (trolley_no, client_name, entry_ids, packed_by, planned_pickup_adjustment)
  select no, v_client, p_ids, v_trip.driver_name, 'added'
  from unnest(p_added_trolley_nos) no;

  perform private.refresh_pickup_trolley_refs(p_ids);

  -- Reuse the existing trip/date/route checks, event logging and course sync.
  -- Raise on rejection so every trolley change above rolls back with it.
  if p_admin_mode then
    v_result := public.admin_pickup_planned_clean(p_session_token, p_trip_id, p_ids, false, p_include_client);
  else
    v_result := public.driver_pickup_planned_clean(p_session_token, p_trip_id, p_ids, false, p_include_client);
  end if;
  if (v_result->>'ok') is distinct from 'true' then
    raise exception 'planned_pickup_unavailable';
  end if;
  return v_result;
exception when lock_not_available or unique_violation then
  raise exception 'pickup_trolley_unavailable';
end;
$$;

revoke all on function public.pickup_planned_clean_with_trolleys(text, uuid, text[], uuid[], uuid[], text[], boolean, text)
  from public, anon, authenticated;
grant execute on function public.pickup_planned_clean_with_trolleys(text, uuid, text[], uuid[], uuid[], text[], boolean, text)
  to anon, authenticated;

-- The existing driver and dispatcher undo paths both call this helper.
create or replace function private.restore_trolleys_from_reopened_pickup(p_ids text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_cycle public.laundry_trolley_cycles;
  v_changed_entries text[] := '{}'::text[];
begin
  for v_cycle in
    select cycle.* from public.laundry_trolley_cycles cycle
    where cycle.entry_ids && p_ids and cycle.delivered_at is null
      and cycle.load_kind is distinct from 'empty_transfer' and cycle.trolley_no <> 'brak'
      and (
        (cycle.status = 'returned' and cycle.planned_pickup_adjustment is distinct from 'added' and exists (
          select 1 from public.entries entry
          where entry.id = any(cycle.entry_ids) and entry.id = any(p_ids)
            and entry.picked_by = cycle.returned_by
            and (entry.laundry_trolley_cycle_id is null or cycle.planned_pickup_adjustment = 'left')
            and entry.picked_at = to_char(cycle.returned_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        ))
        or (cycle.status = 'released' and cycle.returned_at is null and cycle.planned_pickup_adjustment = 'added'
          and exists (
            select 1 from public.entries entry
            where entry.id = any(cycle.entry_ids) and entry.id = any(p_ids)
              and entry.picked_by = cycle.released_by
              and entry.picked_at = to_char(cycle.released_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ))
      )
    order by cycle.id for update
  loop
    if exists (
      select 1 from public.entries entry
      where entry.id = any(v_cycle.entry_ids) and entry.deleted_at is null
        and not (entry.id = any(p_ids))
        and (v_cycle.planned_pickup_adjustment is not null or entry.done or entry.delivered)
    ) then
      raise exception 'delivery_trolley_state_changed';
    end if;

    if not pg_try_advisory_xact_lock(hashtextextended('physical-trolley|' || lower(trim(v_cycle.trolley_no)), 0))
       or not pg_try_advisory_xact_lock(hashtextextended('arrival-trolley|' || lower(trim(v_cycle.trolley_no)), 0)) then
      raise exception 'delivery_trolley_state_changed';
    end if;

    if v_cycle.planned_pickup_adjustment = 'added' then
      update public.laundry_trolley_cycles
      set status = 'returned', returned_at = now(), returned_by = v_cycle.released_by, updated_at = now()
      where id = v_cycle.id;
    else
      if exists (select 1 from private.active_laundry_trolley_cycle(v_cycle.trolley_no))
         or exists (
           select 1 from private.active_arrival_trolley_reservations() reservation
           where lower(reservation.trolley_no) = lower(v_cycle.trolley_no)
         )
         or exists (
           select 1 from public.laundry_trolley_events event
           where lower(event.trolley_no) = lower(v_cycle.trolley_no)
             and event.occurred_at > v_cycle.returned_at
         ) then
        raise exception 'pickup_trolley_reused';
      end if;

      update public.laundry_trolley_cycles
      set status = 'packed', released_at = null, released_by = null,
          returned_at = null, returned_by = null, updated_at = now(), planned_pickup_adjustment = null
      where id = v_cycle.id;
    end if;
    v_changed_entries := v_changed_entries || v_cycle.entry_ids;
  end loop;

  if cardinality(v_changed_entries) > 0 then
    perform private.refresh_pickup_trolley_refs(array(
      select distinct id from unnest(v_changed_entries) id where id = any(p_ids)
    ));
  end if;
end;
$$;

revoke all on function private.restore_trolleys_from_reopened_pickup(text[]) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
