create or replace function public.get_history_entries_with_trolleys(
  p_session_token text,
  p_limit integer default 1500
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with history as (
    select public.get_history_entries(p_session_token, p_limit)::jsonb as payload
  )
  select case when history.payload ? 'entries' then jsonb_set(
    history.payload,
    '{entries}',
    coalesce((
      select jsonb_agg(
        entry.data || jsonb_build_object('departure_trolley_nos', array(
          select distinct cycle.trolley_no
          from public.laundry_trolley_cycles cycle
          where cycle.entry_ids @> array[entry.data->>'id']
            and cycle.load_kind is distinct from 'empty_transfer'
            and cycle.status <> 'canceled'
            and lower(trim(cycle.trolley_no)) not in ('', 'brak')
            and (cycle.released_at is not null or cycle.delivered_at is not null
              or cycle.status in ('released', 'at_client'))
        ))
        order by entry.position
      )
      from jsonb_array_elements(history.payload->'entries') with ordinality as entry(data, position)
    ), '[]'::jsonb)
  ) else history.payload end
  from history;
$$;

revoke all on function public.get_history_entries_with_trolleys(text, integer) from public;
grant execute on function public.get_history_entries_with_trolleys(text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
