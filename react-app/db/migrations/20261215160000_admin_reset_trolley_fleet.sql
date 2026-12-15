begin;

create or replace function public.admin_reset_trolley_fleet(p_session_token text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_count integer;
  v_trolleys text[];
  v_linked_entries text[];
  v_at timestamptz;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;
  if v_user.role is distinct from 'admin' then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  -- The reset changes packing, transport and arrival reservations together.
  -- Keep readers available and retry if a laundry operation is in progress.
  lock table public.entries, public.laundry_trolley_cycles in exclusive mode nowait;
  v_at := clock_timestamp();
  v_count := (public.get_laundry_workflow(p_session_token)->>'trolley_count')::integer;

  select array_agg(fleet.trolley_no order by fleet.trolley_no) into v_trolleys
  from (
    select number::text as trolley_no from generate_series(1, v_count) number
    union
    select trim(cycle.trolley_no)
    from public.laundry_trolley_cycles cycle
    where cycle.returned_at is null and cycle.status not in ('returned', 'canceled')
      and trim(cycle.trolley_no) ~ '^[0-9]+$'
    union
    select trim(reservation.trolley_no)
    from private.active_arrival_trolley_reservations() reservation
    where trim(reservation.trolley_no) ~ '^[0-9]+$'
  ) fleet;

  with closed_cycles as (
    update public.laundry_trolley_cycles cycle
    set status = case when cycle.status = 'at_client' then 'returned' else 'canceled' end,
        returned_at = v_at,
        returned_by = v_user.name,
        updated_at = v_at
    where trim(cycle.trolley_no) = any(v_trolleys)
      and cycle.returned_at is null and cycle.status not in ('returned', 'canceled')
    returning cycle.entry_ids
  )
  select array_agg(distinct linked.entry_id) into v_linked_entries
  from closed_cycles cycle
  cross join lateral unnest(cycle.entry_ids) as linked(entry_id);

  -- Keep issued and delivered laundry at its current stage. Unissued
  -- laundry formerly packed on a physical trolley goes back to packing.
  -- Preserve any loose packing already recorded for the same entries.
  with packing as (
    select entry.id, loose.id as loose_cycle_id,
           (coalesce(entry.done, false) or coalesce(entry.delivered, false)
             or entry.picked_at is not null or entry.delivered_at is not null) as keep_stage
    from public.entries entry
    left join lateral (
      select cycle.id from public.laundry_trolley_cycles cycle
      where cycle.entry_ids @> array[entry.id] and cycle.trolley_no = 'brak'
        and cycle.load_kind = 'laundry' and cycle.status <> 'canceled'
      order by cycle.packed_at desc, cycle.id desc limit 1
    ) loose on true
    where entry.id = any(v_linked_entries) and entry.deleted_at is null
  )
  update public.entries entry
  set laundry_trolley_no = case when packing.keep_stage or packing.loose_cycle_id is not null then 'brak' end,
      laundry_trolley_cycle_id = packing.loose_cycle_id,
      laundry_status = case
        when packing.keep_stage then entry.laundry_status
        when entry.washed then 'washed' else 'pending'
      end,
      laundry_ready_at = case when packing.keep_stage then entry.laundry_ready_at end,
      laundry_packed_at = case when packing.keep_stage then entry.laundry_packed_at end,
      laundry_packed_by = case when packing.keep_stage then entry.laundry_packed_by end
  from packing where entry.id = packing.id;

  update public.entries entry
  set arrival_trolley_nos = null, trolleys = 0
  where entry.deleted_at is null and not coalesce(entry.washed, false)
    and exists (
      select 1 from unnest(string_to_array(entry.arrival_trolley_nos, ',')) as number(value)
      where trim(number.value) = any(v_trolleys)
    );

  -- A real return event also clears older inventory holds. Record the
  -- administrator's correction without treating it as a barcode scan.
  insert into public.laundry_trolley_events (
    trolley_no, event_type, to_status, location_type, actor_name, occurred_at, created_at, metadata
  )
  select number, 'returned_to_laundry', 'free_at_laundry', 'laundry', v_user.name, v_at, clock_timestamp(),
         jsonb_build_object('source', 'fleet_reset', 'correction', true)
  from unnest(v_trolleys) number;

  return json_build_object('ok', true, 'trolleys_reset', cardinality(v_trolleys));
exception when lock_not_available then
  return json_build_object('error', 'trolley_fleet_reset_busy');
end;
$$;

revoke all on function public.admin_reset_trolley_fleet(text) from public;
grant execute on function public.admin_reset_trolley_fleet(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
