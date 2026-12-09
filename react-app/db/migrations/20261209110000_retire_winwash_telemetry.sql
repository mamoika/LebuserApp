begin;
set local lock_timeout = '5s';

-- Keep the station records for administrator access in PostgreSQL.
-- Remove the integration from Realtime and the public API.
do $$
declare
  v_table text;
begin
  for v_table in
    select tablename
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename in ('tunnel_bags', 'tunnel_events', 'tunnel_gateway_status')
    order by tablename
  loop
    execute format('alter publication supabase_realtime drop table public.%I', v_table);
  end loop;
end;
$$;

drop function if exists public.get_tunnel_bags(text);

alter table public.tunnel_bags set schema private;
alter table public.tunnel_events set schema private;
alter table public.tunnel_gateway_status set schema private;

revoke all on table private.tunnel_bags, private.tunnel_events, private.tunnel_gateway_status
from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
