# Security Deployment Checklist

## Release Review — 2026-12-09

Vercel was serving commit `2fac767`. The production Supabase catalog was
missing these migrations' entry points. Verify each migration on staging before
applying it to the live database.

| Feature | Migration | Verification |
| --- | --- | --- |
| Vehicle sharing | `db/migrations/20261127140000_shared_route_plan_vehicles.sql`, then `db/migrations/20261209111500_fix_planned_course_vehicle_session_role.sql` | Change the vehicle on a planned course as its driver. Plan two shifts with the same vehicle and verify that only one course can use it at a time. |
| Repacking loose laundry | `db/migrations/20261201120000_repack_loose_laundry.sql` | Repack a ready loose batch and verify the replacement trolley history. |
| Painting a whole shift | `db/migrations/20261204113000_paint_timeline_shift.sql` | Apply a role across a saved shift and reload the timeline. |
| Weekly route visit points | `db/migrations/20261204120000_weekly_route_visit_points.sql` | Save selected visit points and verify them in the course after departure. |
| Warehouse carton layouts | `db/migrations/warehouse_carton_layouts.sql` | Save and reopen a multi-layer layout, then confirm that a stock move marks it for reconciliation. |

The vehicle migration creates a unique index for running courses. Before
applying it, confirm that there are no running courses sharing a vehicle. The
weekly visit migration rewrites installed course functions and checks their
definitions before doing so. Verify compatibility after applying the vehicle
migration and before applying the weekly visit migration.

Current authentication and table-access rollout order

1. Apply `db/migrations/20261209100000_require_valid_login_password.sql`. Check
   normal sign-in and rejection of missing or invalid credentials.
2. Verify course and laundry reads through RPCs. Apply
   `db/migrations/20261209104500_revoke_operational_table_access.sql` and repeat
   those checks. Check that the scheduled start job still runs and that a
   handover transfers the loaded entries through the session-protected RPC.
   Confirm that anon no longer has direct access to course rows.
3. Apply `db/migrations/20261209101500_password_setup_codes.sql` with the frontend
   release. Administrators copy a one-time password setup link from the account
   editor. The link expires after 24 hours. Redemption saves the new password
   and revokes existing sessions. Verify new and existing accounts, expired
   links, previously issued codes and kiosk sign-in.
4. Confirm the new frontend is live before applying
   `db/migrations/20261209103000_revoke_public_username_lookup.sql`.
5. After the frontend release that removes WinWash, apply
   `db/migrations/20261209110000_retire_winwash_telemetry.sql`. Confirm that
   the old station tables are in the private schema, Realtime no longer
   publishes them, and the laundry workflow still uses its existing RPCs.
6. Apply `db/migrations/20261209120000_first_password_setup_windows.sql` before
   releasing the username-first frontend. New staff accounts have 15 minutes
   to set their first password. Administrators can reopen setup for a staff
   account that has no password. Verify expiration, reuse and ordinary sign-in.
   Password resets and the first password for administrative roles use a one-time link.

The repository includes historical SQL snapshots and migrations with names that
do not match the live history. Apply the specific verified files rather than
replaying the directory against production.

Verify that the Vercel build of the driver-card API uses the Go version from
`go.mod`, then exercise a card preview and detail download on staging.

Use this order to avoid breaking the live app.

## Phase 1: Add RPCs

Run these SQL files in Supabase:

1. `db/migrations/driver_trips_rpc.sql`
2. `db/migrations/admin_costs_settings_rpc.sql`
3. `db/migrations/logs_rpc.sql`

Then deploy the frontend that uses those RPCs.

For the costs-table integrity fixes, run after the course-dispatch migrations are present:

4. `db/migrations/costs_meter_integrity.sql`
5. `db/migrations/costs_meter_missing_markers.sql`
6. `db/migrations/workforce_planning.sql`
7. `db/migrations/workforce_floor_visual.sql`

Smoke-test two finished courses using the same car on one day and a course that changes cars; the daily costs row must retain the greatest reported meter for every involved vehicle. Also verify:

- historical approved-course readings are backfilled and the costs integrity warning is empty or actionable,
- marking a meter reset gives zero usage on the reset day and a correct delta on the next day,
- saving `-` or `—` as a no-reading marker succeeds and does not create usage,
- the overview separates costs to date, planned costs and the full-month forecast,
- two simultaneous edits of the same costs row do not silently overwrite one another.

## Phase 2: Smoke Test

Verify these flows in the app:

- Driver starts a trip.
- Driver finishes a trip.
- Driver changes car with and without progress.
- Admin plans a trip.
- Admin deletes a trip.
- Admin saves cost settings and daily costs.
- Admin saves default driver car.
- Logs appear after actions.

After deploying the frontend that removes hall planning, run
`db/migrations/remove_workforce_planning.sql` to remove the retired RPCs and stored plans.

## Phase 3: Revoke Direct Writes

Only after Phase 2 passes, run:

1. `db/migrations/revoke_direct_table_writes.sql`

Then repeat the smoke test.

## Phase 4: Later Read Hardening

Direct table reads still exist and are intentionally not blocked yet. The next hardening phase should move reads behind session-token RPCs before revoking `select`.

First read-hardening migration:

1. `db/migrations/logs_read_rpc.sql`

Status: run in Supabase and smoke-tested.

After deploying the frontend that uses it, verify:

- Admin panel log list loads.
- Entry history change log opens.
- No frontend direct reads from `logs` remain.

Then run:

1. `db/migrations/revoke_logs_direct_reads.sql`

Repeat the same smoke test.

Status: run in Supabase and smoke-tested.

Next shared app-data read-hardening migration:

1. `db/migrations/app_data_read_rpc.sql`

After deploying the frontend that uses it, verify:

- Schedule loads current and next week.
- Map loads routes and client markers.
- Clients/routes view loads and reorder/edit flows still refresh data.
- Driver route view loads entries and route list.
- Laundry receipt list/links still appear where expected.

Do not revoke `select` on `clients`, `routes`, `entries`, or
`laundry_receipts` yet: other views still have direct reads that must be moved
behind RPCs first.

Next history read-hardening migration:

1. `db/migrations/history_entries_read_rpc.sql`

After deploying the frontend that uses it, verify:

- History loads recent entries.
- Admin can use client, route, driver and status filters.
- Driver accounts see only entries for assigned routes.
- A driver with no assigned routes does not see all history.
- Entry change log still opens through `get_entry_logs`.

Do not revoke `select` on `entries` yet: schedule, driver route and other
views still need their remaining direct reads migrated or covered by RPCs.

Next schedule driver-trip label migration:

1. `db/migrations/schedule_driver_trips_read_rpc.sql`

After deploying the frontend that uses it, verify:

- Schedule still shows trip assignment labels such as `Przywiezie`, `Wiezie`
  and `Przywiózł`.
- Labels update after starting/finishing/changing a driver trip.
- Realtime refresh still triggers without a page reload.

Do not revoke `select` on `driver_trips` yet: legacy route views were removed in favor of `DriverCourse` / `DispatchBoard`.
remaining direct reads that must be migrated first.

Final remaining read-hardening migration:

1. `db/migrations/remaining_read_rpc.sql`

After deploying the frontend that uses it, verify:

- Admin panel users load, edit, reset password and save default driver car.
- Admin panel groups load, create, edit and delete with employee-count guard.
- Admin panel employees load by month, add existing employees, save employees
  and remove employees from a month.
- Work schedule loads, saves cells, exports and prints.
- Timeline loads, paints cells and copies day assignments.
- Costs load current month, history and performance thresholds; admin saves
  costs, rates and thresholds.
- Clients/routes can still block deletion when a client has history.
- Driver route view loads active/planned/history trips, default car, KM
  resolved state and the blocking picked-laundry guard.
- The laundry view loads batches and trolley status.
- Schedule, map, clients/routes, history and logs still load through the
  earlier read RPCs.
- Realtime refreshes still work for schedule/driver route views, or the team
  accepts manual refresh as a fallback before revoking direct reads.

Then run:

1. `db/migrations/revoke_remaining_direct_reads.sql`

Repeat the same smoke test. If a realtime subscription stops firing after
`select` is revoked, keep the RPC data path and replace the affected realtime
trigger with a polling/manual refresh fallback.

## Phase 5: RODO/EU Operations

The operational compliance pack in `docs/compliance` is prepared (operational
drafts, not empty templates). Start from `docs/compliance/RODO_READINESS.md`
for current status, owners and operating cadence.

Before the pack can be treated as formally adopted, confirm the open items from
its "Must Confirm Before Treating As Adopted" section:

- controller identity and legal bases (`PRIVACY_NOTICE_TEMPLATE.md`,
  `RECORD_OF_PROCESSING.md`),
- provider DPA/processing terms (`PROCESSORS_AND_TRANSFERS.md`),
- approved retention periods (`RETENTION_POLICY.md`).

Then add database/app automation for the approved retention periods.

Ongoing controls already defined in the pack:

- monthly admin-access review (`ACCESS_CONTROL_CHECKLIST.md`),
- breach logging within 24h of a suspected incident
  (`DATA_BREACH_PROCEDURE.md`, `BREACH_REGISTER.md`).

## Phase 6: Privacy Notice Acknowledgement

Run:

1. `db/migrations/privacy_notice_ack.sql`

Then deploy the frontend and verify:

- users who have not acknowledged the current notice version see the RODO modal after login,
- clicking `Potwierdzam zapoznanie się` saves the acknowledgement,
- the modal does not return after refresh/login for the same version,
- Panel Admina shows the RODO acknowledgement status for each user.
