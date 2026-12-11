-- Skany wózków jako źródło inwentaryzacji.
--
-- Do tej pory baza nie wiedziała, czy wózek wybrano z listy, czy zeskanowano.
-- Od teraz każdy skan ze skanera (tylko skan, nie kliknięcie) zapisuje się
-- w osobnej tabeli: kto, kiedy, przy jakiej czynności i gdzie.
--
-- * Skan w pralni (spis, pakowanie, przyjęcie brudnego) w trakcie liczenia
--   oznacza wózek jako „Widziany” w tym liczeniu (zdarzenie inventory_present,
--   jak dotychczasowy przycisk „Jest w pralni”, z informacją o źródle skanu).
-- * Skan kierowcy u klienta (odbiór, dostawa) nie liczy się jako wózek
--   w pralni — zapisuje się jako „ostatnio zeskanowany u klienta”.
--
-- Osobna tabela zamiast public.laundry_trolley_events: tamten dziennik
-- decyduje o położeniu wózka i aktualności potwierdzeń (movement_id), więc
-- skany nie mogą być w nim traktowane jako ruch.
--
-- Miejsce (pralnia / klient) i uprawnienia ustala serwer na podstawie źródła
-- skanu i sesji — przeglądarka podaje tylko numer, źródło i nazwę klienta.

begin;

create table if not exists private.laundry_trolley_scans (
  id uuid primary key default gen_random_uuid(),
  trolley_no text not null,
  scanned_at timestamptz not null default clock_timestamp(),
  actor_user_id uuid,
  actor_name text not null,
  source text not null check (source in ('inventory', 'packing', 'arrival', 'pickup', 'delivery')),
  location text not null check (location in ('laundry', 'client')),
  client_name text,
  inventory_id uuid
);

alter table private.laundry_trolley_scans enable row level security;
revoke all on private.laundry_trolley_scans from public, anon, authenticated;

create index if not exists laundry_trolley_scans_trolley_time_idx
  on private.laundry_trolley_scans (trolley_no, scanned_at desc);
create index if not exists laundry_trolley_scans_location_time_idx
  on private.laundry_trolley_scans (location, trolley_no, scanned_at desc);

create or replace function public.record_trolley_scan(
  p_session_token text,
  p_trolley_no text,
  p_source text,
  p_client_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_actor text;
  v_location text;
  v_no text := nullif(regexp_replace(trim(coalesce(p_trolley_no, '')), '^0+', ''), '');
  v_inventory private.laundry_trolley_inventory;
  v_movement_id uuid;
  v_previous_type text;
  v_previous_movement text;
  v_counted boolean := false;
begin
  if p_source is null or p_source not in ('inventory', 'packing', 'arrival', 'pickup', 'delivery') then
    return jsonb_build_object('error', 'trolley_scan_invalid_source');
  end if;
  v_location := case when p_source in ('pickup', 'delivery') then 'client' else 'laundry' end;

  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then
    raise exception 'Invalid or expired session' using errcode = '28000';
  end if;

  if v_location = 'laundry' then
    -- Te same osoby, które mogą prowadzić spis wózków w pralni.
    v_actor := private.require_trolley_inventory_editor(p_session_token);
  else
    if greatest(
      coalesce(private.user_module_access(v_user.id, 'route'), 0),
      coalesce(private.user_module_access(v_user.id, 'wash'), 0)
    ) < 2 then
      raise exception 'Route edit access required' using errcode = '42501';
    end if;
    v_actor := v_user.name;
  end if;

  if v_no is null or v_no !~ '^[0-9]{1,3}$' or not exists (
    select 1 from public.laundry_trolleys trolley where trolley.trolley_no = v_no and trolley.active
  ) then
    return jsonb_build_object('error', 'trolley_inventory_invalid_number');
  end if;

  if v_location = 'laundry' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('trolley-inventory', 0));
    select * into v_inventory from private.laundry_trolley_inventory order by started_at desc, id desc limit 1;

    if v_inventory.id is not null and v_inventory.expected_trolley_nos is not null
       and v_inventory.completed_at is null and v_no = any(v_inventory.trolley_nos) then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('physical-trolley|' || v_no, 0));
      v_movement_id := private.latest_trolley_movement(v_no);
      select event.event_type, event.metadata->>'movement_id' into v_previous_type, v_previous_movement
      from public.laundry_trolley_events event
      where event.trolley_no = v_no and event.metadata->>'inventory_id' = v_inventory.id::text
        and event.event_type in ('inventory_present', 'inventory_missing')
      order by event.occurred_at desc, event.id desc
      limit 1;

      -- Ten sam wózek bez ruchu od ostatniego potwierdzenia nie jest zapisywany drugi raz.
      if v_previous_type is distinct from 'inventory_present'
         or v_previous_movement is distinct from v_movement_id::text then
        perform private.record_trolley_event(
          v_no, 'inventory_present', null, 'present_at_laundry', 'laundry',
          null, null, null, v_actor, clock_timestamp(),
          jsonb_build_object('inventory_id', v_inventory.id, 'movement_id', v_movement_id, 'scan_source', p_source)
        );
      end if;
      v_counted := true;
    end if;
  end if;

  insert into private.laundry_trolley_scans (
    trolley_no, actor_user_id, actor_name, source, location, client_name, inventory_id
  ) values (
    v_no, v_user.id, v_actor, p_source, v_location,
    case when v_location = 'client' then left(nullif(trim(coalesce(p_client_name, '')), ''), 200) end,
    case when v_counted then v_inventory.id end
  );

  return jsonb_build_object('ok', true, 'counted', v_counted);
end;
$$;

-- Stan inwentaryzacji: dotychczasowe pola + źródło skanu przy obserwacji,
-- ostatni skan u klienta i ostatnia aktywność wózka (ruch albo skan).
create or replace function private.trolley_inventory_snapshot()
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', inventory.id,
    'started_at', inventory.started_at,
    'completed_at', inventory.completed_at,
    'trolley_nos', inventory.trolley_nos,
    'expected_trolley_nos', case when inventory.expected_trolley_nos is not null then
      case when inventory.completed_at is null then private.trolley_inventory_expected_here(inventory.expected_trolley_nos)
           else inventory.expected_trolley_nos end
    end,
    'checks', coalesce((
      select jsonb_object_agg(verification.trolley_no, jsonb_build_object(
        'status', verification.to_status, 'client_name', verification.client_name,
        'verified_at', verification.occurred_at,
        'movement_since_check', (verification.metadata->>'movement_id') is distinct from
          private.latest_trolley_movement(verification.trolley_no)::text
      ))
      from (
        select distinct on (event.trolley_no) event.*
        from public.laundry_trolley_events event
        where event.event_type = 'inventory_verified' and event.metadata->>'inventory_id' = inventory.id::text
        order by event.trolley_no, event.occurred_at desc, event.id desc
      ) verification
    ), '{}'::jsonb),
    'observations', coalesce((
      select jsonb_object_agg(observation.trolley_no, jsonb_build_object(
        'status', case observation.event_type when 'inventory_present' then 'present' else 'missing' end,
        'observed_at', observation.occurred_at, 'actor_name', observation.actor_name,
        'scan_source', observation.metadata->>'scan_source',
        'movement_since_check', (observation.metadata->>'movement_id') is distinct from
          private.latest_trolley_movement(observation.trolley_no)::text
      ))
      from (
        select distinct on (event.trolley_no) event.*
        from public.laundry_trolley_events event
        where event.event_type in ('inventory_present', 'inventory_missing')
          and event.metadata->>'inventory_id' = inventory.id::text
        order by event.trolley_no, event.occurred_at desc, event.id desc
      ) observation
    ), '{}'::jsonb),
    'last_seen_at', coalesce((
      select jsonb_object_agg(number, (
        select max(event.occurred_at) from public.laundry_trolley_events event
        where lower(event.trolley_no) = number and (
          event.event_type = 'inventory_present'
          or (event.event_type = 'inventory_verified' and event.to_status in ('free_at_laundry', 'dirty_at_laundry'))
        )
      ))
      from unnest(inventory.trolley_nos) number
    ), '{}'::jsonb),
    'last_client_scans', coalesce((
      select jsonb_object_agg(scan.trolley_no, jsonb_build_object(
        'client_name', scan.client_name, 'actor_name', scan.actor_name,
        'scanned_at', scan.scanned_at, 'source', scan.source
      ))
      from (
        select distinct on (client_scan.trolley_no) client_scan.*
        from private.laundry_trolley_scans client_scan
        where client_scan.location = 'client' and client_scan.trolley_no = any(inventory.trolley_nos)
        order by client_scan.trolley_no, client_scan.scanned_at desc, client_scan.id desc
      ) scan
    ), '{}'::jsonb),
    'last_activity_at', coalesce((
      select jsonb_object_agg(number, greatest(
        (select event.occurred_at from public.laundry_trolley_events event
         where lower(event.trolley_no) = number and event.event_type <> 'inventory_missing'
         order by event.occurred_at desc limit 1),
        (select scan.scanned_at from private.laundry_trolley_scans scan
         where scan.trolley_no = number
         order by scan.scanned_at desc limit 1)
      ))
      from unnest(inventory.trolley_nos) number
    ), '{}'::jsonb),
    'packing_holds', array(
      select number from unnest(inventory.trolley_nos) number
      where private.trolley_inventory_on_hold(number)
    )
  )
  from private.laundry_trolley_inventory inventory
  order by inventory.started_at desc, inventory.id desc
  limit 1
$$;

revoke all on function public.record_trolley_scan(text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_trolley_scan(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
