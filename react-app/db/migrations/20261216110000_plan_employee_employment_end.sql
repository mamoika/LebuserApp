begin;

comment on column public.employees.employment_last_working_on is
  'Ostatni dzień pracy włącznie, także zaplanowany z wyprzedzeniem. Null oznacza brak daty końca.';

create or replace function public.admin_save_employee_employment_profile(
  p_session_token text,
  p_employee_id uuid,
  p_started_on date,
  p_currently_employed boolean,
  p_last_working_on date default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := timezone('Europe/Warsaw', now())::date;
  -- Legacy clients send true for an open-ended period.
  v_last_working_on date := case when not coalesce(p_currently_employed, true) then p_last_working_on end;
  v_previous_start date;
  v_previous_end date;
  v_rehire boolean;
  v_period_id uuid;
begin
  perform public.require_admin(p_session_token);

  if p_employee_id is null then
    return json_build_object('error', 'Brak pracownika');
  end if;
  if p_started_on is null then
    return json_build_object('error', 'Data rozpoczęcia pracy jest wymagana');
  end if;
  if not coalesce(p_currently_employed, true) and v_last_working_on is null then
    return json_build_object('error', 'Data zakończenia pracy jest wymagana');
  end if;
  if v_last_working_on < p_started_on then
    return json_build_object('error', 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia');
  end if;

  select employment_started_on, employment_last_working_on
  into v_previous_start, v_previous_end
  from public.employees
  where id = p_employee_id
  for update;

  if not found then
    return json_build_object('error', 'Nie znaleziono pracownika');
  end if;

  v_rehire := v_last_working_on is null and coalesce(v_previous_end < v_today, false);
  if not v_rehire then
    -- Moving or clearing a future end edits the existing period.
    select period.id into v_period_id
    from public.employee_employment_periods period
    where period.employee_id = p_employee_id
      and (period.started_on = v_previous_start or period.ended_on is null)
    order by (period.started_on = v_previous_start) desc nulls last, period.started_on desc
    limit 1;
  end if;

  if v_period_id is not null then
    update public.employee_employment_periods
    set started_on = p_started_on, ended_on = v_last_working_on, updated_at = now()
    where id = v_period_id;
  else
    insert into public.employee_employment_periods (employee_id, started_on, ended_on)
    values (p_employee_id, p_started_on, v_last_working_on)
    on conflict (employee_id, started_on) do update set
      ended_on = excluded.ended_on, updated_at = now();
  end if;

  if v_rehire then
    insert into public.employee_employment_events (employee_id, event_type, effective_on)
    values (p_employee_id, 'employment_restarted', p_started_on)
    on conflict (employee_id, event_type, effective_on) do nothing;
  end if;

  update public.employees
  set active = v_last_working_on is null or v_last_working_on >= v_today,
      employment_started_on = p_started_on,
      employment_last_working_on = v_last_working_on,
      employment_ended_on = v_last_working_on + 1
  where id = p_employee_id;

  -- The roster already applies the end date. Preserve future roster settings
  -- while the date can still be moved or cancelled.
  if v_last_working_on < v_today then
    insert into public.employee_employment_events (employee_id, event_type, effective_on)
    values (p_employee_id, 'employment_ended', v_last_working_on + 1)
    on conflict (employee_id, event_type, effective_on) do nothing;

    update public.employee_months
    set active = false, updated_at = now()
    where employee_id = p_employee_id
      and make_date(year, month, 1) > v_last_working_on;
  end if;

  return json_build_object(
    'ok', true,
    'employment_started_on', p_started_on,
    'employment_last_working_on', v_last_working_on
  );
end;
$$;

revoke all on function public.admin_save_employee_employment_profile(text, uuid, date, boolean, date) from public, anon, authenticated;
grant execute on function public.admin_save_employee_employment_profile(text, uuid, date, boolean, date) to anon, authenticated;

-- Keep the global active flag used by other modules in sync as the date passes.
create or replace function private.finalize_planned_employment_ends()
returns void
language sql
security definer
set search_path = ''
as $$
  with ended as (
    update public.employees
    set active = false
    where active and employment_ended_on <= timezone('Europe/Warsaw', now())::date
    returning id, employment_ended_on
  )
  insert into public.employee_employment_events (employee_id, event_type, effective_on)
  select id, 'employment_ended', employment_ended_on from ended
  on conflict (employee_id, event_type, effective_on) do nothing;
$$;

revoke all on function private.finalize_planned_employment_ends() from public, anon, authenticated;

create extension if not exists pg_cron with schema extensions;
select cron.schedule(
  'finalize-planned-employment-ends',
  '* * * * *',
  $$select private.finalize_planned_employment_ends();$$
);

notify pgrst, 'reload schema';
commit;
