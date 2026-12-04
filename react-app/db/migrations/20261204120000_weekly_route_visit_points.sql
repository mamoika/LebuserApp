begin;

-- NULL keeps the ordinary planning rules. An empty array opts out of the
-- scheduled visits for this date. Laundry tasks are synchronized separately.
alter table public.driver_route_plan_assignments
  add column visit_client_ids uuid[];

alter table public.driver_trips
  add column visit_point_snapshot jsonb;

alter table public.trip_stops
  add column is_weekly_visit boolean not null default false;

create function public.admin_upsert_weekly_route_crew_with_points(
  p_session_token text,
  p_route_id integer,
  p_trip_date date,
  p_driver_id uuid,
  p_co_driver_id uuid,
  p_car text,
  p_planned_start timestamptz,
  p_visit_client_ids uuid[]
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result json;
  v_assignment public.driver_route_plan_assignments;
begin
  v_result := public.admin_upsert_weekly_route_crew(
    p_session_token, p_route_id, p_trip_date, p_driver_id, p_co_driver_id, p_car, p_planned_start
  );
  if v_result->>'ok' is distinct from 'true' then return v_result; end if;

  if exists (
    select 1
    from unnest(p_visit_client_ids) as requested(id)
    where not exists (
      select 1
      from public.clients client
      where client.id = requested.id
        and client.route_id = p_route_id and client.archived_at is null
    )
  ) then
    raise exception 'weekly_plan_invalid_visit_points';
  end if;

  update public.driver_route_plan_assignments
  set visit_client_ids = case when p_visit_client_ids is not null then
    array(select distinct id from unnest(p_visit_client_ids) as requested(id) order by id)
  end
  where plan_date = p_trip_date and route_id = p_route_id
  returning * into v_assignment;

  return json_build_object('ok', true, 'assignment', row_to_json(v_assignment));
end;
$$;

revoke all on function public.admin_upsert_weekly_route_crew_with_points(text, integer, date, uuid, uuid, text, timestamptz, uuid[])
  from public, anon, authenticated;
grant execute on function public.admin_upsert_weekly_route_crew_with_points(text, integer, date, uuid, uuid, text, timestamptz, uuid[])
  to anon, authenticated;

create function private.weekly_visit_points(p_date date, p_driver_id uuid, p_routes text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(assignment.route_id, assignment.visit_client_ids), '{}'::jsonb)
  from public.driver_route_plan_assignments assignment
  where assignment.plan_date = p_date
    and assignment.driver_id = p_driver_id
    and assignment.route_id = any(private.weekly_route_ids(p_routes))
    and assignment.visit_client_ids is not null;
$$;

create function private.trip_schedules_visit(
  p_visit_points jsonb, p_route_id integer, p_client_id uuid, p_dispatcher boolean, p_date date
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case when p_visit_points ? p_route_id::text then
    (p_visit_points -> p_route_id::text) ? p_client_id::text
  else p_dispatcher and private.client_service_is_due(p_client_id, p_date)
  end;
$$;

-- A prepared trip follows its current plan. Starting it captures the points
-- for the primary driver, so later edits do not rewrite a trip in progress.
create function private.snapshot_trip_visit_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('active', 'handover')
    and (tg_op = 'INSERT' or old.status = 'planned')
    and new.visit_point_snapshot is null
  then
    new.visit_point_snapshot := private.weekly_visit_points(new.trip_date, new.driver_id, new.routes);
  end if;
  return new;
end;
$$;

create trigger snapshot_trip_visit_points
before insert or update of status on public.driver_trips
for each row execute function private.snapshot_trip_visit_points();

-- Some start paths update only status and started_at. Materialize the points
-- on departure through the same sync used when preparing or reading the trip.
create trigger sync_departure_visit_points
after update of status on public.driver_trips
for each row when (
  old.status = 'planned' and new.status in ('active', 'handover')
  and new.visit_point_snapshot <> '{}'::jsonb
)
execute function public.driver_trip_course_sync_trigger();

revoke all on function private.weekly_visit_points(date, uuid, text) from public, anon, authenticated;
revoke all on function private.trip_schedules_visit(jsonb, integer, uuid, boolean, date) from public, anon, authenticated;
revoke all on function private.snapshot_trip_visit_points() from public, anon, authenticated;

-- Keep the installed authorization, task synchronization and stop rules.
-- Only expose the new assignment field and replace scheduled-visit eligibility.
do $migration$
declare
  v_def text;
  v_plan_column constant text := 'assignment.plan_date as trip_date, assignment.car,';
  v_sync_start constant text := 'if v_trip.id is null then return; end if;';
  v_cleanup constant text := $old$v_trip.planning_source is distinct from 'dispatcher'
      or stop.client_id is null
      or not private.client_service_is_due(stop.client_id, v_trip.trip_date)
      or not private.trip_includes_client(
        v_trip.routes, v_trip.extra_clients, stop.route_id, stop.client_name
      )$old$;
  v_generate constant text := $old$where v_trip.planning_source = 'dispatcher'
        and private.client_service_is_due(scheduled.id, v_trip.trip_date)$old$;
  v_client_update constant text := 'set client_id = coalesce(stop.client_id, client.id),';
  v_guard constant text := 'if v_trip.status not in (''active'', ''handover'') or new.stop_kind = ''dirty_only'' then';
  v_finalize_skip constant text := 'and s.stop_kind <> ''dirty_only''';
  v_start_skip constant text := 'and stop.stop_kind <> ''dirty_only''';
  v_finalize_call constant text := 'v_result := public.driver_finalize_trip_plan(p_session_token, p_trip_id);';
begin
  v_def := pg_get_functiondef('public.get_weekly_route_plan(text,date)'::regprocedure);
  if strpos(v_def, v_plan_column) = 0 then
    raise exception 'Could not add visit points to the weekly plan response';
  end if;
  execute replace(v_def, v_plan_column, v_plan_column || ' assignment.visit_client_ids,');

  v_def := pg_get_functiondef('private.sync_trip_course(uuid)'::regprocedure);
  if strpos(v_def, v_sync_start) = 0 or strpos(v_def, 'v_max_position integer;') = 0
    or strpos(v_def, v_cleanup) = 0 or strpos(v_def, v_generate) = 0 or strpos(v_def, v_client_update) = 0 then
    raise exception 'Could not integrate visit points with course synchronization';
  end if;
  v_def := replace(v_def, 'v_max_position integer;', E'v_max_position integer;\n  v_visit_points jsonb;');
  v_def := replace(v_def, v_sync_start, v_sync_start || $new$
  v_visit_points := case when v_trip.status = 'planned' and v_trip.visit_point_snapshot is null then
    private.weekly_visit_points(v_trip.trip_date, v_trip.driver_id, v_trip.routes)
  else v_trip.visit_point_snapshot end;$new$);
  v_def := replace(v_def, v_cleanup, $new$not exists (
        select 1 from public.clients client
        where client.id = stop.client_id and client.archived_at is null
          and private.trip_schedules_visit(
            v_visit_points, client.route_id, client.id,
            v_trip.planning_source = 'dispatcher', v_trip.trip_date
          )
          and private.trip_includes_client(
            v_trip.routes, v_trip.extra_clients, client.route_id, client.name
          )
      )$new$);
  v_def := replace(v_def, v_generate, $new$where scheduled.archived_at is null
        and private.trip_schedules_visit(
          v_visit_points, scheduled.route_id, scheduled.id,
          v_trip.planning_source = 'dispatcher', v_trip.trip_date
        )$new$);
  v_def := replace(v_def, v_client_update, v_client_update || $new$
      is_weekly_visit = client.archived_at is null and coalesce(
        (v_visit_points -> client.route_id::text) ? client.id::text, false
      ),$new$);
  execute v_def;

  v_def := pg_get_functiondef('private.guard_active_trip_stop()'::regprocedure);
  if strpos(v_def, v_guard) = 0 then
    raise exception 'Could not allow scheduled visit points after departure';
  end if;
  execute replace(v_def, v_guard, $new$if v_trip.status not in ('active', 'handover') or new.stop_kind = 'dirty_only'
    or (v_trip.visit_point_snapshot -> new.route_id::text) ? new.client_id::text
  then$new$);

  -- Keep explicitly selected visits when the predeparture RPC removes
  -- uncollected laundry tasks and drops stops with no remaining work.
  v_def := pg_get_functiondef('public.driver_finalize_trip_plan(text,uuid)'::regprocedure);
  if strpos(v_def, v_finalize_skip) = 0 then
    raise exception 'Could not retain visit points when finalizing the trip plan';
  end if;
  execute replace(v_def, v_finalize_skip, v_finalize_skip || E'\n    and not s.is_weekly_visit');

  v_def := pg_get_functiondef('public.driver_start_finalized_trip(text,uuid)'::regprocedure);
  if strpos(v_def, v_start_skip) = 0 or strpos(v_def, v_finalize_call) = 0 then
    raise exception 'Could not retain visit points when starting the trip';
  end if;
  v_def := replace(v_def, v_start_skip, v_start_skip || E'\n    and not stop.is_weekly_visit');
  v_def := replace(v_def, v_finalize_call, $new$update public.driver_trips
  set visit_point_snapshot = private.weekly_visit_points(v_trip.trip_date, v_trip.driver_id, v_trip.routes)
  where id = v_trip.id and status = 'planned' and visit_point_snapshot is null;

  $new$ || v_finalize_call);
  execute v_def;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
