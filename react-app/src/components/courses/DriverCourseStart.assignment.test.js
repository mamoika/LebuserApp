import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./DriverCourseStart.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../mockups/mockups.css', import.meta.url), 'utf8');
const driverCourse = await readFile(new URL('./DriverCourse.jsx', import.meta.url), 'utf8');
const migration = await readFile(new URL('../../../db/migrations/20261231051057_driver_course_date_selection.sql', import.meta.url), 'utf8');

test('selected day route-plan assignment is preselected and highlighted with route color', () => {
  assert.match(source, /<CourseDateControl id="driver-course-date" value=\{tripDate\} onChange=\{selectDate\}/);
  assert.match(source, /getWeeklyRoutePlan\(sessionToken, tripDate\)/);
  assert.match(source, /setSelectedRoutes\(assignedRouteIdsForDate\(assignments, user\?\.id, user\?\.name, tripDate\)\)/);
  assert.match(source, /style=\{active \? \{ borderColor: color, background: `\$\{color\}14` \}/);
  assert.doesNotMatch(source, /course\.start\.assignedBadge/);
  assert.doesNotMatch(styles, /\.live-start-assigned-badge/);
});

test('assignment matching does not depend on planned start time', () => {
  const matchingBlock = source.slice(
    source.indexOf('const assignments ='),
    source.indexOf('setLoadError(null)'),
  );
  assert.doesNotMatch(matchingBlock, /planned_start/);
});

test('vehicle is empty without an assignment and required before route planning', () => {
  assert.match(source, /const selectedCar = carSelection \?\? currentDay\?\.assignedCar \?\? defaultCar \?\? ''/);
  assert.match(source, /disabled=\{busy \|\| !selectedCar \|\| selectedRoutes\.size === 0\}/);
  assert.match(source, /hint=\{!selectedCar \? t\('course\.start\.selectCar'\) : null\}/);
});

test('preparing another day resumes only that day’s plan', () => {
  assert.match(source, /getMyDriverTripsOnDate\(sessionToken, tripDate\)/);
  assert.match(source, /p_trip_date: tripDate/);
  assert.match(source, /trip\?\.trip_date !== tripDate/);
  assert.match(source, /await onStarted\?\.\(trip\.id\)/);
  assert.match(driverCourse, /preferredPlanId\.current = plannedId;[\s\S]*?await loadCourse\(\)/);
  assert.match(migration, /where driver_id = v_user\.id and trip_date = v_trip_date and status = 'planned'/);
  assert.match(migration, /where trip\.driver_id = v_user\.id\s+and trip\.trip_date = p_trip_date/);
});
