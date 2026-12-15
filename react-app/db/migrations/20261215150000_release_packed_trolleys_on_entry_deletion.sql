begin;

create or replace function private.cancel_unused_packing_after_entry_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle record;
begin
  -- Lock each cycle before checking its other entries, so two deletions of
  -- a shared load cannot both leave behind a reservation with no live entries.
  for v_cycle in
    select cycle.id, cycle.entry_ids
    from public.laundry_trolley_cycles cycle
    where cycle.entry_ids @> array[new.id]
      and cycle.load_kind = 'laundry'
      and lower(trim(cycle.trolley_no)) not in ('', 'brak', 'bez wózka')
      and cycle.status = 'packed'
      and cycle.released_at is null
      and cycle.delivered_at is null
      and cycle.returned_at is null
    order by cycle.id
    for update of cycle nowait
  loop
    if not exists (
      select 1
      from public.entries entry
      where entry.id = any(v_cycle.entry_ids)
        and entry.id <> new.id
        and entry.deleted_at is null
    ) then
      update public.laundry_trolley_cycles
      set status = 'canceled',
          returned_at = new.deleted_at,
          returned_by = new.deleted_by,
          updated_at = now()
      where id = v_cycle.id;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function private.cancel_unused_packing_after_entry_delete() from public, anon, authenticated;

drop trigger if exists cancel_unused_packing_after_entry_delete on public.entries;
create trigger cancel_unused_packing_after_entry_delete
after update of deleted_at on public.entries
for each row when (old.deleted_at is null and new.deleted_at is not null)
execute function private.cancel_unused_packing_after_entry_delete();

commit;
