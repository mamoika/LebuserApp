begin;

alter table public.driver_route_plan_assignments
  add column co_driver_id uuid references public.users(id) on delete set null,
  add constraint weekly_route_plan_distinct_drivers
    check (co_driver_id is null or co_driver_id is distinct from driver_id);

create index driver_route_plan_assignments_co_driver_date_idx
  on public.driver_route_plan_assignments (co_driver_id, plan_date)
  where co_driver_id is not null;

-- Older editors and dispatch can replace the primary driver without editing the crew.
create function private.clear_promoted_weekly_route_co_driver()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.co_driver_id := null;
  return new;
end;
$$;

revoke all on function private.clear_promoted_weekly_route_co_driver() from public, anon, authenticated;

create trigger weekly_route_plan_clear_promoted_co_driver
before update of driver_id on public.driver_route_plan_assignments
for each row when (new.driver_id = old.co_driver_id and new.co_driver_id = old.co_driver_id)
execute function private.clear_promoted_weekly_route_co_driver();

create function public.admin_upsert_weekly_route_crew(
  p_session_token text,
  p_route_id integer,
  p_trip_date date,
  p_driver_id uuid,
  p_co_driver_id uuid,
  p_car text,
  p_planned_start timestamptz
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
  -- The existing RPC authorizes the editor, validates the vehicle and locks
  -- the assignment row until the crew and route are saved in one transaction.
  v_result := public.admin_upsert_weekly_route_assignment(
    p_session_token, p_route_id, p_trip_date, p_driver_id, p_car, p_planned_start
  );
  if v_result->>'ok' is distinct from 'true' then return v_result; end if;

  if p_co_driver_id = p_driver_id then
    raise exception 'weekly_plan_duplicate_driver';
  end if;

  update public.driver_route_plan_assignments assignment
  set co_driver_id = p_co_driver_id
  where assignment.plan_date = p_trip_date and assignment.route_id = p_route_id
    and (
      p_co_driver_id is null or p_co_driver_id = assignment.co_driver_id
      or exists (
        select 1 from public.users driver
        where driver.id = p_co_driver_id
          and driver.role in ('admin', 'admin_viewer_driver', 'driver')
          and coalesce(driver.is_archived, false) = false
      )
    )
  returning * into v_assignment;

  if not found then raise exception 'weekly_plan_invalid_co_driver'; end if;
  return json_build_object('ok', true, 'assignment', row_to_json(v_assignment));
end;
$$;

revoke all on function public.admin_upsert_weekly_route_crew(text, integer, date, uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.admin_upsert_weekly_route_crew(text, integer, date, uuid, uuid, text, timestamptz)
  to anon, authenticated;

create or replace function public.get_weekly_route_plan(
  p_session_token text,
  p_week_start date
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_start date;
  v_is_admin_view boolean;
  v_assignments json;
  v_routes json;
  v_clients json;
  v_drivers json := '[]'::json;
  v_availability json := '[]'::json;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;
  if v_user.role not in ('admin', 'admin_viewer', 'admin_viewer_driver', 'driver') then
    raise exception 'Route plan access required' using errcode = '42501';
  end if;

  v_start := date_trunc('week', coalesce(p_week_start, (now() at time zone 'Europe/Warsaw')::date))::date;
  v_is_admin_view := v_user.role in ('admin', 'admin_viewer', 'admin_viewer_driver');

  select coalesce(json_agg(row_to_json(assignment_row) order by assignment_row.trip_date, assignment_row.driver_name), '[]'::json)
  into v_assignments
  from (
    select assignment.id, assignment.driver_id, assignment.driver_name,
      assignment.co_driver_id, co_driver.name as co_driver_name,
      assignment.plan_date as trip_date, assignment.car,
      assignment.route_id::text as routes, assignment.planned_start, 'informational'::text as status
    from public.driver_route_plan_assignments assignment
    left join public.users co_driver on co_driver.id = assignment.co_driver_id
    where assignment.plan_date >= v_start and assignment.plan_date < v_start + 7
      and (v_is_admin_view or v_user.id in (assignment.driver_id, assignment.co_driver_id))
  ) assignment_row;

  if v_is_admin_view then
    select coalesce(json_agg(row_to_json(driver_row) order by driver_row.name), '[]'::json)
    into v_drivers
    from (
      select id, name, role
      from public.users
      where role in ('admin', 'admin_viewer_driver', 'driver')
        and coalesce(is_archived, false) = false
    ) driver_row;

    select coalesce(json_agg(row_to_json(availability_row) order by availability_row.driver_id, availability_row.work_date), '[]'::json)
    into v_availability
    from (
      select app_user.id as driver_id, day_value::date as work_date,
        case
          when app_user.employee_id is null then null
          else coalesce(schedule.value, case when extract(isodow from day_value) in (6, 7) then 'W' else 'I' end)
        end as value
      from public.users app_user
      cross join generate_series(v_start, v_start + 6, interval '1 day') as day_value
      left join public.schedule_entries schedule
        on schedule.employee_id = app_user.employee_id
       and schedule.year = extract(year from day_value)::integer
       and schedule.month = extract(month from day_value)::integer
       and schedule.day = extract(day from day_value)::integer
      where app_user.role in ('admin', 'admin_viewer_driver', 'driver')
        and coalesce(app_user.is_archived, false) = false
    ) availability_row;
  end if;

  select coalesce(json_agg(row_to_json(route_row) order by route_row.sort_order), '[]'::json)
  into v_routes
  from (
    select route.*,
      coalesce((
        select json_agg(json_build_object(
          'id', rule.id,
          'weekday', rule.weekday,
          'interval_weeks', rule.interval_weeks,
          'anchor_week', to_char(rule.anchor_week, 'YYYY-MM-DD')
        ) order by rule.weekday)
        from public.route_service_rules rule
        where rule.route_id = route.id
      ), '[]'::json) as service_rules
    from public.routes route
  ) route_row;

  select coalesce(json_agg(row_to_json(client_row) order by client_row.sort_order), '[]'::json)
  into v_clients
  from (
    select client.*,
      coalesce((
        select json_agg(json_build_object(
          'id', rule.id,
          'weekday', rule.weekday,
          'interval_weeks', rule.interval_weeks,
          'anchor_week', to_char(rule.anchor_week, 'YYYY-MM-DD')
        ) order by rule.weekday)
        from public.client_service_rules rule
        where rule.client_id = client.id
      ), '[]'::json) as service_rules
    from public.clients client
    where client.archived_at is null
  ) client_row;

  return json_build_object(
    'ok', true, 'week_start', v_start, 'trips', v_assignments,
    'routes', v_routes, 'clients', v_clients, 'drivers', v_drivers, 'availability', v_availability
  );
end;
$$;

-- Add the crew to both sides of the copy while retaining the installed
-- function's authorization and target-week validation.
do $$
declare
  v_columns constant text := 'route_id, driver_id, driver_name, car,';
  v_crew_columns constant text := 'route_id, driver_id, driver_name, co_driver_id, car,';
  v_definition text := pg_get_functiondef('public.admin_copy_weekly_route_plan(text,date,date)'::regprocedure);
  v_updated text := replace(v_definition, v_columns, v_crew_columns);
begin
  if length(v_updated) - length(v_definition) <> 2 * (length(v_crew_columns) - length(v_columns)) then
    raise exception 'Could not add the co-driver to the weekly plan copy';
  end if;

  -- The difference between two dates is an integer. Shift the local start
  -- time by an interval so the copied time also stays correct across DST.
  v_updated := replace(
    v_updated,
    'planned_start + (v_target - v_source)',
    '((planned_start at time zone ''Europe/Warsaw'') + (v_target - v_source) * interval ''1 day'') at time zone ''Europe/Warsaw'''
  );
  execute v_updated;
end;
$$;

notify pgrst, 'reload schema';
commit;
