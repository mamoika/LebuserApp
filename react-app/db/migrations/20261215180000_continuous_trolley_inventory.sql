begin;

-- A reset is a cutoff for the counters. The scan log and the movement log
-- remain authoritative for activity, location and missing-cart holds.
create table if not exists private.laundry_trolley_inventory_resets (
  reset_at timestamptz not null default clock_timestamp(),
  actor_user_id uuid not null,
  actor_name text not null
);

alter table private.laundry_trolley_inventory_resets enable row level security;
revoke all on private.laundry_trolley_inventory_resets from public, anon, authenticated;

create or replace function public.admin_reset_trolley_inventory_confirmations(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_reset_at timestamptz;
begin
  perform public.require_admin(p_session_token);
  select * into v_user from public.session_user(p_session_token) limit 1;

  insert into private.laundry_trolley_inventory_resets (actor_user_id, actor_name)
  values (v_user.id, v_user.name)
  returning reset_at into v_reset_at;

  return jsonb_build_object('ok', true, 'confirmation_since', v_reset_at);
end;
$$;

revoke all on function public.admin_reset_trolley_inventory_confirmations(text) from public, anon, authenticated;
grant execute on function public.admin_reset_trolley_inventory_confirmations(text) to anon, authenticated;

create or replace function private.trolley_inventory_on_hold(p_trolley_no text)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1
    from (
      select event.event_type, event.created_at, event.occurred_at
      from public.laundry_trolley_events event
      where lower(event.trolley_no) = p_trolley_no
        and event.event_type in ('inventory_present', 'inventory_missing')
      order by event.occurred_at desc, event.id desc
      limit 1
    ) observation
    where observation.event_type = 'inventory_missing'
      and not exists (
        select 1 from public.laundry_trolley_events movement
        where lower(movement.trolley_no) = p_trolley_no and movement.created_at > observation.created_at
          and movement.event_type in ('returned_to_laundry', 'dirty_received_at_laundry', 'released_after_wash')
      )
      and not exists (
        select 1 from private.laundry_trolley_scans scan
        where scan.trolley_no = p_trolley_no and scan.location = 'laundry'
          and scan.scanned_at > observation.occurred_at
      )
  );
$$;

create or replace function private.continuous_trolley_inventory_snapshot(p_trolley_count integer)
returns jsonb
language sql stable
set search_path = ''
as $$
  with fleet as (
    select number as order_no, trolley.trolley_no, trolley.created_at, trolley.commissioned_at
    from generate_series(1, p_trolley_count) as series(number)
    join public.laundry_trolleys trolley on trolley.trolley_no = number::text and trolley.active
  ), evidence as (
    select fleet.*,
      laundry_scan.scanned_at as laundry_at, laundry_scan.actor_name as laundry_actor, laundry_scan.source as laundry_source,
      client_scan.scanned_at as client_at, client_scan.client_name, client_scan.actor_name as client_actor, client_scan.source as client_source,
      last_confirmation.occurred_at as legacy_seen_at,
      last_confirmation.created_at as legacy_seen_recorded_at,
      last_confirmation.metadata->>'movement_id' as legacy_movement_id,
      movement.created_at as last_movement_recorded_at, movement.id as last_movement_id,
      greatest(fleet.created_at, fleet.commissioned_at::timestamp at time zone 'Europe/Warsaw',
        activity.occurred_at, laundry_scan.scanned_at, client_scan.scanned_at) as last_activity_at,
      private.trolley_inventory_on_hold(fleet.trolley_no) as on_hold
    from fleet
    left join lateral (
      select scan.scanned_at, scan.actor_name, scan.source
      from private.laundry_trolley_scans scan
      where scan.trolley_no = fleet.trolley_no and scan.location = 'laundry'
      order by scan.scanned_at desc, scan.id desc limit 1
    ) laundry_scan on true
    left join lateral (
      select scan.scanned_at, scan.client_name, scan.actor_name, scan.source
      from private.laundry_trolley_scans scan
      where scan.trolley_no = fleet.trolley_no and scan.location = 'client'
      order by scan.scanned_at desc, scan.id desc limit 1
    ) client_scan on true
    left join lateral (
      select event.occurred_at, event.created_at, event.metadata
      from public.laundry_trolley_events event
      where lower(event.trolley_no) = fleet.trolley_no and (
        event.event_type = 'inventory_present'
        or (event.event_type = 'inventory_verified' and event.to_status in ('free_at_laundry', 'dirty_at_laundry'))
      )
      order by event.occurred_at desc, event.id desc limit 1
    ) last_confirmation on true
    left join lateral (
      select event.occurred_at
      from public.laundry_trolley_events event
      where lower(event.trolley_no) = fleet.trolley_no
        and event.event_type not in ('inventory_verified', 'inventory_present', 'inventory_missing')
      order by event.occurred_at desc limit 1
    ) activity on true
    left join lateral (
      select event.id, event.created_at
      from public.laundry_trolley_events event
      where event.trolley_no = fleet.trolley_no
        and event.event_type not in ('inventory_verified', 'inventory_present', 'inventory_missing')
      order by event.created_at desc, event.id desc limit 1
    ) movement on true
  )
  select jsonb_build_object(
    'mode', 'continuous',
    'confirmation_since', (select max(reset_at) from private.laundry_trolley_inventory_resets),
    'trolley_nos', coalesce(array_agg(trolley_no order by order_no), '{}'::text[]),
    'last_laundry_scans', coalesce(jsonb_object_agg(trolley_no, jsonb_build_object(
      'scanned_at', laundry_at, 'actor_name', laundry_actor, 'source', laundry_source
    )) filter (where laundry_at is not null), '{}'::jsonb),
    'last_client_scans', coalesce(jsonb_object_agg(trolley_no, jsonb_build_object(
      'scanned_at', client_at, 'actor_name', client_actor, 'source', client_source, 'client_name', client_name
    )) filter (where client_at is not null), '{}'::jsonb),
    'last_seen_at', coalesce(jsonb_object_agg(trolley_no, greatest(laundry_at, legacy_seen_at)), '{}'::jsonb),
    'last_activity_at', coalesce(jsonb_object_agg(trolley_no, last_activity_at), '{}'::jsonb),
    'packing_holds', coalesce(array_agg(trolley_no order by order_no) filter (where on_hold), '{}'::text[]),
    'observations', coalesce(jsonb_object_agg(trolley_no, jsonb_build_object(
      'status', 'present',
      'movement_since_check', case
        when legacy_seen_at is not null and (laundry_at is null or legacy_seen_at >= laundry_at)
          then coalesce(legacy_movement_id is distinct from last_movement_id::text
                        and last_movement_recorded_at > legacy_seen_recorded_at, false)
        else coalesce(last_movement_recorded_at > laundry_at, false)
      end
    )) filter (where not on_hold and (laundry_at is not null or legacy_seen_at is not null)), '{}'::jsonb)
  )
  from evidence;
$$;

revoke all on function private.continuous_trolley_inventory_snapshot(integer) from public, anon, authenticated;

-- Keep the old workflow available to clients that still show round controls.
create or replace function public.get_laundry_workflow_with_continuous_inventory(p_session_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow jsonb;
begin
  v_workflow := public.get_laundry_workflow(p_session_token)::jsonb;
  return v_workflow || jsonb_build_object(
    'trolley_inventory', private.continuous_trolley_inventory_snapshot((v_workflow->>'trolley_count')::integer)
  );
end;
$$;

revoke all on function public.get_laundry_workflow_with_continuous_inventory(text) from public, anon, authenticated;
grant execute on function public.get_laundry_workflow_with_continuous_inventory(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
