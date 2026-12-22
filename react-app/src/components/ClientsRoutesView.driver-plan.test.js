import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const clientsRoutesSource = await readFile(
  new URL('./ClientsRoutesView.jsx', import.meta.url),
  'utf8',
);
const weeklyPlanSource = await readFile(
  new URL('./WeeklyRoutePlanView.jsx', import.meta.url),
  'utf8',
);
const stylesSource = await readFile(
  new URL('../index.css', import.meta.url),
  'utf8',
);
const migrationSource = await readFile(
  new URL('../../db/migrations/driver_weekly_plan_route_directory.sql', import.meta.url),
  'utf8',
);
const vehicleGuardMigrationSource = await readFile(
  new URL('../../db/migrations/weekly_route_plan_vehicle_guard.sql', import.meta.url),
  'utf8',
);
const visibilityMigrationSource = await readFile(
  new URL('../../db/migrations/weekly_route_plan_visibility.sql', import.meta.url),
  'utf8',
);
const driverChangeFixMigrationSource = await readFile(
  new URL('../../db/migrations/zzzzzzzzzzzz_weekly_route_plan_driver_change.sql', import.meta.url),
  'utf8',
);
const sharedVehicleMigrationSource = await readFile(
  new URL('../../db/migrations/20261127140000_shared_route_plan_vehicles.sql', import.meta.url),
  'utf8',
);

test('driver sees the weekly plan followed by the complete read-only route directory', () => {
  const planIndex = clientsRoutesSource.indexOf('<WeeklyRoutePlanView');
  const directoryIndex = clientsRoutesSource.indexOf('<section className="driver-route-directory"');

  assert.ok(planIndex >= 0);
  assert.ok(directoryIndex > planIndex);
  assert.match(clientsRoutesSource, /onPlanLoad=\{handlePlanLoad\}/);
  assert.match(clientsRoutesSource, /dataOverride=\{driverDirectory/);
  assert.match(migrationSource, /from public\.routes route/);
  assert.match(migrationSource, /from public\.clients client[\s\S]*?client\.archived_at is null/);
  assert.doesNotMatch(migrationSource, /update public\.|insert into public\.|delete from public\./);
});

test('clicking an assigned route scrolls to and highlights its directory card', () => {
  assert.match(weeklyPlanSource, /onRouteSelect\(route\)/);
  assert.match(clientsRoutesSource, /document\.getElementById\(routeCardId\(route\.id\)\)/);
  assert.match(clientsRoutesSource, /scrollIntoView\(\{ behavior: 'smooth'/);
  assert.match(clientsRoutesSource, /id=\{routeCardId\(route\.id\)\}/);
  assert.match(stylesSource, /\.clients-routes-view \.route-card\.is-plan-target/);
});

test('assignment sheet keeps the selected plan day fixed and edits only the start time', () => {
  assert.match(weeklyPlanSource, /id="weekly-plan-start" type="time"/);
  assert.doesNotMatch(weeklyPlanSource, /type="datetime-local"/);
  assert.match(weeklyPlanSource, /localTimeValue\(trip\?\.planned_start\) \|\| '07:00'/);
  assert.match(weeklyPlanSource, /plannedStartIso\(selection\.date, startTime\)/);
  assert.match(weeklyPlanSource, /new Date\(`\$\{date\}T\$\{time\}:00`\)/);
});

test('assignment sheet uses a compact responsive form and action hierarchy', () => {
  assert.match(weeklyPlanSource, /className="weekly-plan-form-grid"/);
  assert.match(weeklyPlanSource, /className="weekly-plan-primary-actions"/);
  assert.match(weeklyPlanSource, /<Trash2 size=\{16\}/);
  assert.doesNotMatch(weeklyPlanSource, /title=\{occupiedByOtherDriver/);
  assert.match(stylesSource, /\.weekly-plan-vehicle-options\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(stylesSource, /@media\(min-width:600px\)\s*\{[\s\S]*?\.weekly-plan-vehicle-options\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(weeklyPlanSource, /<footer className="ap-btn-group weekly-plan-sheet-actions">/);
  assert.match(stylesSource, /\.weekly-plan-assignment-body\s*\{[^}]*overflow:auto/);
});

test('the weekly plan lets users select reserved vehicles and explains start-time conflicts', () => {
  assert.match(weeklyPlanSource, /vehicleReservations\.get\(vehicle\.key\)/);
  assert.match(weeklyPlanSource, /reservations\.map\(/);
  assert.match(weeklyPlanSource, /isReserved = reservations\.some\(reservation => reservation\.driverId !== driverId\)/);
  assert.match(weeklyPlanSource, /isReserved \? ' is-reserved'/);
  assert.match(weeklyPlanSource, /onClick=\{\(\) => setCar\(vehicle\.key\)\}\s+aria-pressed=\{isSelected\}/);
  assert.match(weeklyPlanSource, /reservation\.startTime === startTime && reservation\.driverId !== driverId/);
  assert.match(weeklyPlanSource, /const canSave = Boolean\(driverId && \(!car \|\| plannedStart\) && !selectedConflict\)/);
  assert.match(weeklyPlanSource, /weeklyPlan\.vehicleResolveStartConflict/);
  assert.match(stylesSource, /\.weekly-plan-vehicle-options button\.is-reserved:not\(\.active\) \.weekly-plan-vehicle-time\{[^}]*--accent-orange-text/);
  assert.match(weeklyPlanSource, /aria-controls="weekly-plan-reservations"[\s\S]*?<dl className="weekly-plan-reservations"[^>]+hidden=\{!reservationsOpen\}/);
  assert.match(weeklyPlanSource, /onClick=\{\(\) => setCar\(''\)\}/);
});

test('the database prevents different drivers from booking the same vehicle and start time', () => {
  assert.match(sharedVehicleMigrationSource, /pg_advisory_xact_lock/);
  assert.match(sharedVehicleMigrationSource, /update of plan_date, route_id, car, driver_id, planned_start/);
  assert.match(sharedVehicleMigrationSource, /date_trunc\('minute', assignment\.planned_start\) = date_trunc\('minute', new\.planned_start\)/);
  assert.match(sharedVehicleMigrationSource, /assignment\.driver_id is distinct from new\.driver_id/);
});

test('assignment sheet lists working drivers even when they have another route that day', () => {
  assert.match(weeklyPlanSource, /driver\.id === currentDriverId \|\| \(!driver\.is_archived && availableDriverIds\.has\(driver\.id\)\)/);
  assert.match(weeklyPlanSource, /availableDriverIds=\{availableDriversByDate\.get\(selection\.date\)/);
  assert.doesNotMatch(weeklyPlanSource, /assignedDriverIds|isFreeForRoute/);
});

test('the weekly plan edits the second driver within the same assignment and shows both crew members', () => {
  assert.match(weeklyPlanSource, /onClick=\{\(\) => setCoDriverId\(''\)\}/);
  assert.match(weeklyPlanSource, /driver\.id !== driverId && \(driver\.id === currentCoDriverId/);
  assert.match(weeklyPlanSource, /if \(nextDriverId === coDriverId\) setCoDriverId\(''\)/);
  assert.match(weeklyPlanSource, /coDriverId: coDriverId \|\| null/);
  assert.match(weeklyPlanSource, /onClick=\{\(\) => setCoDriverId\(null\)\}/);
  assert.match(weeklyPlanSource, /crewNames = \[trip\?\.driver_name, trip\?\.co_driver_name\]/);
  assert.match(weeklyPlanSource, /const hasCoDriver = crewNames\.length > 1/);
  assert.match(weeklyPlanSource, /className="weekly-plan-card-head">\s*\{crewNames\.map\(\(name, index\) => \(\s*<span className="weekly-plan-card-driver"/);
  assert.match(weeklyPlanSource, /className="weekly-plan-avatar" aria-hidden="true">\{initialsOf\(name\)\}/);
  assert.match(weeklyPlanSource, /\{hasCoDriver \? name\.trim\(\)\.split\(\/\\s\+\/, 1\)\[0\] : name\}\s*\{index < crewNames\.length - 1 && ','\}/);
  assert.match(weeklyPlanSource, /trip\.driver_id, trip\.co_driver_id/);
});

test('changing the driver on an existing route keeps its vehicle assignment', () => {
  // INSERT ... ON CONFLICT runs BEFORE INSERT triggers before it resolves the
  // existing (plan_date, route_id) row, so the guard must ignore that route.
  for (const source of [vehicleGuardMigrationSource, driverChangeFixMigrationSource, sharedVehicleMigrationSource]) {
    const triggerBody = source.match(
      /create or replace function public\.enforce_weekly_route_plan_vehicle_owner\(\)[\s\S]*?\n\$\$;/,
    )?.[0] || '';
    assert.match(triggerBody, /assignment\.route_id is distinct from new\.route_id/);
  }
});

test('route schedule greys out non-service days but keeps them available as exceptions', () => {
  assert.match(weeklyPlanSource, /effectiveRouteServiceRules\(route\)/);
  assert.match(weeklyPlanSource, /isRuleScheduledOnDate\(rule, date\)/);
  assert.match(weeklyPlanSource, /!scheduledForDate \? 'is-off-schedule'/);
  assert.match(weeklyPlanSource, /weeklyPlan\.assignException/);
  assert.doesNotMatch(weeklyPlanSource, /disabled=\{[^}]*!scheduledForDate/);
  assert.match(weeklyPlanSource, /unassignedScheduledCount/);
  assert.match(stylesSource, /\.weekly-plan-table td\.is-off-schedule/);
});

test('admin route plan uses full-cell assignment and vacancy surfaces', () => {
  assert.match(
    stylesSource,
    /\.weekly-plan-table-wrap:not\(\.is-driver-view\) \.weekly-plan-table td \{\s*height: 68px;\s*padding: 0;\s*background: #fbfbfd;/,
  );
  assert.match(
    stylesSource,
    /\.weekly-plan-table-wrap:not\(\.is-driver-view\) \.weekly-plan-cell \{[^}]*min-height: 68px;[^}]*border: 0;[^}]*border-radius: 0;/,
  );
  assert.match(
    stylesSource,
    /\.weekly-plan-cell\.has-assignment \{[^}]*background: color-mix\([^}]*10%[^}]*#fbfbfd\);[^}]*box-shadow: none;/,
  );
  assert.match(
    stylesSource,
    /\.weekly-plan-cell\.is-empty:not\(\.is-off-schedule\) \{[^}]*border: 0;[^}]*border-radius: 0;[^}]*background: #fffaf0;/,
  );
});

test('admin route plan prints in landscape without the free drivers row', () => {
  const printStyles = stylesSource.slice(stylesSource.indexOf('@page weekly-route-plan'));
  assert.match(printStyles, /@page weekly-route-plan\s*\{[^}]*size: A4 landscape;/);
  assert.match(printStyles, /html:has\(\.weekly-route-plan:not\(\.is-driver-plan\)\)\s*\{[^}]*page: weekly-route-plan;/);
  assert.match(printStyles, /@media print\s*\{[\s\S]*?\.weekly-plan-free-row\s*\{\s*display: none !important;/);
  assert.match(weeklyPlanSource, /<tr className="weekly-plan-free-row">/);
});

test('driver keeps the weekly route table with a compact touch-friendly mobile layout', () => {
  assert.doesNotMatch(weeklyPlanSource, /DriverWeeklyAgenda/);
  assert.match(weeklyPlanSource, /weekly-plan-table-wrap \$\{!canManagePlan \? 'is-driver-view'/);
  assert.match(weeklyPlanSource, /weeklyPlan\.swipeTable/);
  assert.match(weeklyPlanSource, /className="weekly-plan-driver-time"/);
  assert.match(weeklyPlanSource, /getRouteColorByDisplay\(routeNumber\.get\(route\.id\)\)/);
  assert.match(weeklyPlanSource, /ymd\(date\) === today \? t\('weeklyPlan\.today'\)/);
  assert.match(stylesSource, /\.weekly-plan-table-wrap\.is-driver-view\{[^}]*overscroll-behavior-x:contain/);
  assert.match(stylesSource, /scroll-snap-type:x proximity/);
  assert.match(stylesSource, /\.weekly-plan-table-wrap\.is-driver-view \.weekly-plan-table\{min-width:580px\}/);
  assert.match(stylesSource, /\.weekly-plan-route-link\{min-height:44px/);
  assert.match(stylesSource, /\.weekly-plan-table-wrap\.is-driver-view \.weekly-plan-cell\{min-height:50px/);
  assert.match(stylesSource, /\.weekly-plan-table tbody th\{[^}]*--route-color/);
  assert.match(stylesSource, /\.weekly-plan-table th\.is-today\{[^}]*inset 0 3px 0 var\(--accent\)/);
  assert.match(stylesSource, /\.driver-clients-routes-view\{[^}]*width:100%;[^}]*min-width:0/);
  assert.match(stylesSource, /\.weekly-route-plan\{[^}]*width:100%;[^}]*min-width:0/);
  assert.match(stylesSource, /\.weekly-plan-table-wrap\{[^}]*width:100%;[^}]*min-width:0;[^}]*max-width:100%;[^}]*overflow-x:auto/);
});

test('admin can hide routes from the plan constructor without changing driver data', () => {
  assert.match(weeklyPlanSource, /getWeeklyRoutePlanVisibility/);
  assert.match(weeklyPlanSource, /saveWeeklyRoutePlanVisibility/);
  assert.match(weeklyPlanSource, /function RouteVisibilitySheet/);
  assert.match(weeklyPlanSource, /sortedRoutes\.filter\(route => !hiddenRouteIds\.has\(route\.id\)\)/);
  assert.match(weeklyPlanSource, /if \(canManagePlan\) return/);
  assert.match(visibilityMigrationSource, /weekly_route_plan_visibility/);
  assert.match(visibilityMigrationSource, /perform public\.require_admin\(p_session_token\)/);
  assert.match(visibilityMigrationSource, /p_expected_updated_at/);
  assert.doesNotMatch(visibilityMigrationSource, /delete from public\.routes/);
  assert.match(stylesSource, /\.weekly-plan-route-picker/);
});

test('administrators and managers see the clients board instead of the embedded driver plan', () => {
  assert.match(clientsRoutesSource, /user\?\.role === 'driver'/);
  assert.match(clientsRoutesSource, /if \(!isDriverOnly\) return <ClientsRoutesBoard/);
});
