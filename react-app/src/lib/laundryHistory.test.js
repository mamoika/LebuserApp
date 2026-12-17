import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLaundryHistoryDays, laundryHistoryWeek, laundryHistoryWeekByNumber, laundryHistoryWeeksInYear, shiftLaundryHistoryWeek,
} from './laundryHistory.js';

test('laundry history weeks follow the Warsaw calendar from Monday to Sunday', () => {
  assert.deepEqual(laundryHistoryWeek(new Date('2026-03-29T21:59:59Z')), {
    year: 2026, number: 13, from: '2026-03-23', to: '2026-03-29',
  });
  assert.deepEqual(laundryHistoryWeek(new Date('2026-03-29T22:00:00Z')), {
    year: 2026, number: 14, from: '2026-03-30', to: '2026-04-05',
  });
});

test('chooses weeks by ISO week-year and navigates to the adjacent calendar week', () => {
  const last = laundryHistoryWeekByNumber(2026, 53);
  assert.equal(laundryHistoryWeeksInYear(2026), 53);
  assert.equal(laundryHistoryWeeksInYear(2027), 52);
  assert.deepEqual(last, { year: 2026, number: 53, from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(laundryHistoryWeek(new Date('2027-01-01T10:00:00Z')), last);
  const next = shiftLaundryHistoryWeek(last, 1);
  assert.deepEqual(next, { year: 2027, number: 1, from: '2027-01-04', to: '2027-01-10' });
  assert.deepEqual(shiftLaundryHistoryWeek(next, -1), last);
});

test('groups by the actual Warsaw wash day and includes collected entries', () => {
  const radisson = {
    client_name: 'Radisson',
    route_id: 3,
    laundry_planned_date: '2026-11-20',
    washed_at: '2026-11-19T14:25:00Z',
    washed_by: 'Pracownik A',
    laundry_packed_at: '2026-11-20T08:56:00Z',
    laundry_packed_by: 'Pracownik B',
    picked_at: '2026-11-23T08:00:00Z',
    picked_by: 'Kierowca',
    done: true,
  };
  const history = buildLaundryHistoryDays([
    { ...radisson, id: 'sheets', weight: 490 },
    { ...radisson, id: 'towels', weight: 12 },
    { ...radisson, id: 'deleted', weight: 100, deleted_at: '2026-11-19T18:00:00Z' },
    { ...radisson, id: 'late-hour', washed_at: '2026-11-19T23:30:00Z', weight: 69, done: false, picked_at: null, picked_by: null },
    { ...radisson, id: 'unwashed', washed_at: null },
  ], entry => entry.laundry_planned_date);

  assert.deepEqual(history.map(day => day.date), ['2026-11-20', '2026-11-19']);
  const [batch] = history[1].batches;
  assert.equal(batch.weight, 502);
  assert.equal(batch.washDate, '2026-11-20');
  assert.equal(batch.collected, true);
  assert.deepEqual(batch.washed.map(event => event.person), ['Pracownik A']);
  assert.deepEqual(batch.packed.map(event => event.person), ['Pracownik B']);
  assert.deepEqual(batch.picked.map(event => event.person), ['Kierowca']);
  assert.equal(history[0].batches[0].collected, false);
});

test('keeps batches with different departures separate and preserves partial weight information', () => {
  const entry = {
    client_name: 'LAT Hotel',
    route_id: 3,
    washed_at: '2026-11-20T08:55:00Z',
    laundry_planned_date: '2026-11-23',
    pick_week_key: '2026-11-23',
    pick_day: 2,
  };
  const [day] = buildLaundryHistoryDays([
    { ...entry, id: 'weighted', weight: 69 },
    { ...entry, id: 'unknown', weight: null },
    { ...entry, id: 'other-departure', weight: 40, pick_day: 3 },
  ], item => item.laundry_planned_date);

  assert.equal(day.batches.length, 2);
  assert.equal(day.batches[0].weight, 69);
  assert.equal(day.batches[0].hasUnknownWeight, true);
  assert.equal(day.batches[1].hasUnknownWeight, false);
  assert.deepEqual(day.batches[0].arrivalTrolleyNos, []);
  assert.deepEqual(day.batches[0].departureTrolleyNos, []);
});

test('lists distinct arrival and departure trolleys for each batch', () => {
  const entry = {
    client_name: 'Hotel Green',
    route_id: 3,
    washed_at: '2026-12-14T08:55:00Z',
    laundry_planned_date: '2026-12-14',
    pick_week_key: '2026-12-14',
    pick_day: 2,
  };
  const [day] = buildLaundryHistoryDays([
    { ...entry, arrival_trolley_nos: ' 12, 2; 2 ', departure_trolley_nos: ['8', '3'] },
    { ...entry, arrival_trolley_nos: 'LEB-#02, 4', departure_trolley_nos: ['3', '11'] },
    { ...entry, arrival_trolley_nos: '9', departure_trolley_nos: ['7'], deleted_at: '2026-12-14T10:00:00Z' },
    { ...entry, arrival_trolley_nos: ' 6 ', departure_trolley_nos: ['brak'], pick_day: 3 },
  ], item => item.laundry_planned_date);

  const [first, second] = day.batches;
  assert.deepEqual(first.arrivalTrolleyNos, ['2', '4', '12']);
  assert.deepEqual(first.departureTrolleyNos, ['3', '8', '11']);
  assert.deepEqual(second.arrivalTrolleyNos, ['6']);
  assert.deepEqual(second.departureTrolleyNos, []);
});
