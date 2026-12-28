import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReadyCleanGroups } from './courseTaskHelpers.js';

const trip = { id: 'course', routes: '12', trip_date: '2026-12-22', driver_name: 'Driver' };

function packedEntry(id, overrides = {}) {
  return {
    id,
    client_name: 'Radisson',
    route_id: 12,
    week_key: '2026-12-21',
    pick_week_key: '2026-12-28',
    pick_day: 1,
    laundry_status: 'packed',
    laundry_trolley_no: '73, 78',
    ...overrides,
  };
}

test('packed Radisson shipment is visible on the earlier course and can be loaded on its departure date', () => {
  const entries = [554, 186, 33].map((weight, index) => packedEntry(`entry-${index}`, { weight }));

  const [upcoming] = buildReadyCleanGroups({ entries, trip });
  assert.equal(upcoming.client_name, 'Radisson');
  assert.equal(upcoming.kg, 773);
  assert.deepEqual(upcoming.trolleyNos, ['73', '78']);
  assert.deepEqual(upcoming.departureDates, ['2026-12-28']);
  assert.equal(upcoming.isUpcoming, true);
  assert.deepEqual(upcoming.pendingIds, []);
  assert.deepEqual(upcoming.loadedIds, []);

  const [available] = buildReadyCleanGroups({ entries, trip: { ...trip, trip_date: '2026-12-28' } });
  assert.deepEqual(available.departureDates, ['2026-12-28']);
  assert.equal(available.isUpcoming, false);
  assert.deepEqual(available.pendingIds, entries.map(entry => entry.id));
});

test('upcoming departures stay separate from the current pickup and from each other', () => {
  const entries = [
    packedEntry('later', { pick_day: 2 }),
    packedEntry('next'),
    packedEntry('due', { pick_week_key: '2026-12-21', pick_day: 2 }),
    packedEntry('overdue', { pick_week_key: '2026-12-21' }),
    packedEntry('other-route', { route_id: 13 }),
    packedEntry('delivered', { delivered: true }),
    packedEntry('deleted', { deleted_at: '2026-12-21' }),
    packedEntry('loaded-elsewhere', { done: true, driver_pickup_trip_id: 'other-course' }),
    packedEntry('not-packed', { laundry_status: 'washed' }),
  ];

  const [available, firstUpcoming, secondUpcoming] = buildReadyCleanGroups({ entries, trip });
  assert.equal(new Set([available.key, firstUpcoming.key, secondUpcoming.key]).size, 3);
  assert.deepEqual(available.pendingIds, ['due', 'overdue']);
  assert.deepEqual(available.departureDates, ['2026-12-21', '2026-12-22']);
  assert.deepEqual(firstUpcoming.entryIds, ['next']);
  assert.deepEqual(secondUpcoming.entryIds, ['later']);
  assert.deepEqual(buildReadyCleanGroups({ entries, trip, scope: 'other' }).map(group => group.entryIds), [['other-route']]);
});
