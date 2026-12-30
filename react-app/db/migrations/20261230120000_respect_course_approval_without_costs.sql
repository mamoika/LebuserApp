-- Mileage approved without a cost write must not trigger missing-readings warnings.
create or replace function public.get_costs_integrity_report(
  p_session_token text,
  p_from_date date default (current_date - interval '12 months')::date
)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare v_result json;
begin
  perform public.require_admin(p_session_token);
  with readings as (
    select d.entry_date, v.meter, v.raw, v.is_reset,
      case when replace(trim(coalesce(v.raw, '')), ',', '.') ~ '^\d+(\.\d*)?$'
        then replace(trim(v.raw), ',', '.')::numeric end as reading
    from public.daily_costs d
    cross join lateral (values
      ('fiat', d.fiat_end, d.fiat_reset), ('isuzu', d.isuzu_end, d.isuzu_reset),
      ('merc', d.merc_end, d.merc_reset), ('iveco', d.iveco_end, d.iveco_reset),
      ('elec', d.elec_end, d.elec_reset), ('gas_prod', d.gas_prod_end, d.gas_prod_reset),
      ('gas_heat', d.gas_heat_end, d.gas_heat_reset), ('water', d.water_end, d.water_reset)
    ) v(meter, raw, is_reset)
    where d.entry_date >= p_from_date::text and nullif(trim(coalesce(v.raw, '')), '') is not null
  ), sequenced as (
    select *, lag(reading) over (partition by meter order by entry_date) as previous_reading from readings
  ), meter_issues as (
    select entry_date, meter,
      case when reading is null then 'invalid' else 'decreased_without_reset' end as issue,
      raw, previous_reading
    from sequenced
    where reading is null or (reading < previous_reading and not is_reset)
  ), approved_for_costs as (
    select t.id, t.trip_date, t.car, t.end_km
    from public.driver_trips t
    where t.km_approval_status = 'approved' and t.trip_date >= p_from_date
      -- Older approvals can lack an event. Keep auditing them unless costs were explicitly skipped.
      and (
        select event.data->'written_to_costs'
        from public.trip_events event
        where event.trip_id = t.id and event.event_type = 'kilometers_approved'
        -- The approval locks the trip before inserting the event, so IDs follow approval order.
        order by event.id desc
        limit 1
      ) is distinct from 'false'::jsonb
  ), expected as (
    select entry_date, car, max(end_km) end_km from (
      select t.trip_date::text entry_date, lower(s.car) car, s.end_km
      from public.trip_segments s join approved_for_costs t on t.id = s.trip_id
      where s.end_km is not null
      union all
      select t.trip_date::text, lower(t.car), t.end_km from approved_for_costs t
      where t.end_km is not null
    ) e group by entry_date, car
  ), course_issues as (
    select e.entry_date, e.car, e.end_km expected_end_km,
      case e.car when 'fiat' then d.fiat_end when 'isuzu' then d.isuzu_end
        when 'merc' then d.merc_end when 'mercedes' then d.merc_end when 'iveco' then d.iveco_end end actual_end_km
    from expected e left join public.daily_costs d on d.entry_date = e.entry_date
    where case e.car when 'fiat' then d.fiat_end when 'isuzu' then d.isuzu_end
      when 'merc' then d.merc_end when 'mercedes' then d.merc_end when 'iveco' then d.iveco_end end is null
  )
  select json_build_object(
    'ok', true,
    'meter_issue_count', (select count(*) from meter_issues),
    'meter_issues', coalesce((select json_agg(row_to_json(m)) from meter_issues m), '[]'::json),
    'course_issue_count', (select count(*) from course_issues),
    'course_issues', coalesce((select json_agg(row_to_json(c)) from course_issues c), '[]'::json)
  ) into v_result;
  return v_result;
end;
$$;
