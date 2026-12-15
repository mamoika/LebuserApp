begin;

create or replace function public.add_dirty_laundry_to_trip(
  p_session_token text,
  p_trip_id uuid,
  p_id text,
  p_week_key text,
  p_client_name text,
  p_arr_day integer,
  p_pick_day integer,
  p_pick_week_key text,
  p_route_id integer,
  p_type text,
  p_weight numeric,
  p_trolleys integer,
  p_urgent boolean,
  p_arrival_trolley_nos text
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_trip public.driver_trips;
  v_extra jsonb;
  v_result json;
  v_delivery record;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then raise exception 'Invalid or expired session' using errcode = '28000'; end if;

  select * into v_trip from public.driver_trips where id = p_trip_id for update;
  if v_trip.id is null
     or not coalesce((
       (v_user.role = 'admin' and v_trip.status in ('active', 'handover', 'planned', 'finished'))
       or (v_user.role in ('driver', 'admin_viewer_driver') and v_trip.status = 'active' and v_trip.driver_id is not distinct from v_user.id)
     ), false)
     or private.entry_arrival_date(p_week_key, p_arr_day) is distinct from v_trip.trip_date then
    return json_build_object('error', 'dirty_pickup_trip_changed');
  end if;

  if v_trip.status in ('active', 'handover') then
    begin
      -- Use the entry's live delivery status. Hold a lock through registration
      -- so that a delivery or its reversal cannot overtake the pickup check.
      for v_delivery in
        select entry.delivered
        from public.entries entry
        where entry.client_name = p_client_name
          and entry.deleted_at is null
          and (
            (entry.driver_pickup_trip_id = v_trip.id and entry.done is true)
            or (entry.driver_pickup_trip_id is null and exists (
              select 1
              from public.trip_stops stop
              join public.trip_stop_tasks task on task.stop_id = stop.id
              where stop.trip_id = v_trip.id and stop.client_name = p_client_name
                and stop.status <> 'skipped' and task.status <> 'skipped'
                and task.task_type = 'deliver_clean' and task.entry_id = entry.id
            ))
          )
        order by entry.id
        for share of entry nowait
      loop
        if v_delivery.delivered is distinct from true then
          return json_build_object('error', 'dirty_pickup_delivery_pending');
        end if;
      end loop;
    exception when lock_not_available then
      return json_build_object('error', 'dirty_pickup_delivery_busy');
    end;
  end if;

  v_result := public.admin_insert_entry(
    p_session_token, p_id, p_week_key, p_client_name, p_arr_day, p_pick_day, p_pick_week_key,
    p_route_id, p_type, p_weight, p_trolleys, p_urgent, v_user.name, p_arrival_trolley_nos
  );
  if v_result->>'error' is not null then return v_result; end if;

  update public.entries set dirty_pickup_trip_id = v_trip.id where id = p_id;

  if not coalesce(private.trip_includes_client(v_trip.routes, v_trip.extra_clients, p_route_id, p_client_name), false) then
    v_extra := case when jsonb_typeof(nullif(v_trip.extra_clients, '')::jsonb) = 'array'
      then v_trip.extra_clients::jsonb else '[]'::jsonb end;
    update public.driver_trips
    set extra_clients = (v_extra || jsonb_build_array(p_client_name))::text
    where id = v_trip.id;
  end if;

  perform private.sync_trip_course(v_trip.id);
  return v_result;
end;
$$;

revoke all on function public.add_dirty_laundry_to_trip(text, uuid, text, text, text, integer, integer, text, integer, text, numeric, integer, boolean, text) from public;
grant execute on function public.add_dirty_laundry_to_trip(text, uuid, text, text, text, integer, integer, text, integer, text, numeric, integer, boolean, text) to anon, authenticated;

commit;
