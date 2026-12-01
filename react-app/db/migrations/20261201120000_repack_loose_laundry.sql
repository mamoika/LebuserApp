begin;

create or replace function public.admin_repack_loose_laundry(
  p_session_token text, p_loose_cycle_ids uuid[], p_trolley_nos text[]
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user record;
  v_entry_ids text[];
  v_linked_ids text[] := array[]::text[];
  v_cycle public.laundry_trolley_cycles;
  v_cycle_count integer := 0;
  v_result json;
begin
  select * into v_user from public.session_user(p_session_token) limit 1;
  if v_user.id is null then raise exception 'Invalid or expired session' using errcode = '28000'; end if;
  if v_user.role not in ('admin', 'admin_viewer_driver', 'packer') then
    raise exception 'Laundry manager session required' using errcode = '42501';
  end if;

  select array_agg(distinct linked.entry_id order by linked.entry_id) into v_entry_ids
  from public.laundry_trolley_cycles cycle
  cross join lateral unnest(cycle.entry_ids) as linked(entry_id)
  where cycle.id = any(p_loose_cycle_ids) and linked.entry_id is not null;
  if v_entry_ids is null then raise exception 'packing_batch_changed'; end if;

  -- Match the lock order of packing and driver pickup, then check the selected
  -- cycles again in case either workflow changed the batch while we waited.
  perform 1 from public.entries entry where entry.id = any(v_entry_ids) order by entry.id for update;
  for v_cycle in
    select cycle.* from public.laundry_trolley_cycles cycle
    where cycle.trolley_no = 'brak' and cycle.status <> 'canceled' and cycle.entry_ids && v_entry_ids
    order by cycle.id for update
  loop
    if not coalesce(v_cycle.id = any(p_loose_cycle_ids), false)
       or not (v_cycle.entry_ids <@ v_entry_ids)
       or v_cycle.status not in ('packed', 'returned')
       or v_cycle.load_kind = 'empty_transfer'
       or v_cycle.released_at is not null or v_cycle.delivered_at is not null
       or exists (
         select 1 from public.entries entry where entry.id = any(v_cycle.entry_ids)
           and entry.client_name is distinct from v_cycle.client_name
       ) then
      raise exception 'packing_batch_changed';
    end if;
    v_cycle_count := v_cycle_count + 1;
    v_linked_ids := v_linked_ids || v_cycle.entry_ids;
  end loop;

  if v_cycle_count <> cardinality(p_loose_cycle_ids) or not (v_entry_ids <@ v_linked_ids) then
    raise exception 'packing_batch_changed';
  end if;

  -- Exclude the old loose cycles when the ready-batch path rebuilds entry
  -- references. A failed availability or driver check rolls back both changes.
  update public.laundry_trolley_cycles
  set status = 'canceled', returned_at = coalesce(returned_at, now()), returned_by = v_user.name, updated_at = now()
  where id = any(p_loose_cycle_ids);

  v_result := public.admin_save_laundry_trolleys(p_session_token, v_entry_ids, p_trolley_nos, false, true);
  if v_result->>'ok' is distinct from 'true' then raise exception 'packing_batch_changed'; end if;

  return v_result;
end;
$$;

revoke all on function public.admin_repack_loose_laundry(text, uuid[], text[]) from public;
grant execute on function public.admin_repack_loose_laundry(text, uuid[], text[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
