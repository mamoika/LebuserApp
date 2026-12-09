begin;

-- The React app uses session-token RPCs and polls the laundry workflow when
-- Realtime cannot deliver updates. The station writes telemetry as service_role.
revoke all on table
  public.driver_trips,
  public.laundry_trolley_cycles,
  public.laundry_trolley_delivery_events,
  public.tunnel_bags,
  public.tunnel_events,
  public.tunnel_gateway_status
from public, anon, authenticated;

drop policy if exists "driver_trips access" on public.driver_trips;
drop policy if exists "laundry trolley cycles read" on public.laundry_trolley_cycles;
drop policy if exists "tunnel bags read" on public.tunnel_bags;
drop policy if exists "tunnel events read" on public.tunnel_events;
drop policy if exists "tunnel status read" on public.tunnel_gateway_status;

-- The scheduled job runs as postgres. The browser has a separate wrapper
-- that validates a driver session before calling the system function.
revoke all on function public.auto_start_due_trips_system() from public, anon, authenticated;
revoke all on function public.reassign_loaded_entries(public.driver_trips, text, text) from public, anon, authenticated;

commit;
