import { laundryBatchKey, warsawCalendarDate } from './laundryDayPlan.js';
import { departureDateOf } from './laundryWashDates.js';
import { normalizeTrolleyNumbers } from './trolleyCodes.js';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function utcMonday(day) {
  const weekday = (day.getUTCDay() + 6) % 7;
  return day.getTime() - weekday * DAY_MS;
}

function firstIsoMonday(year) {
  const januaryFourth = new Date(0);
  januaryFourth.setUTCFullYear(year, 0, 4);
  return utcMonday(januaryFourth);
}

function historyWeekFromMonday(monday) {
  // The Thursday determines the ISO week-year, even across New Year.
  const year = new Date(monday + 3 * DAY_MS).getUTCFullYear();
  return {
    year,
    number: 1 + (monday - firstIsoMonday(year)) / WEEK_MS,
    from: new Date(monday).toISOString().slice(0, 10),
    to: new Date(monday + 6 * DAY_MS).toISOString().slice(0, 10),
  };
}

export function laundryHistoryWeek(date = new Date()) {
  const day = warsawCalendarDate(date);
  return historyWeekFromMonday(utcMonday(new Date(`${day}T00:00:00Z`)));
}

export function laundryHistoryWeeksInYear(year) {
  return (firstIsoMonday(year + 1) - firstIsoMonday(year)) / WEEK_MS;
}

export function laundryHistoryWeekByNumber(year, number) {
  return historyWeekFromMonday(firstIsoMonday(year) + (number - 1) * WEEK_MS);
}

export function shiftLaundryHistoryWeek(week, distance) {
  return historyWeekFromMonday(Date.parse(`${week.from}T00:00:00Z`) + distance * WEEK_MS);
}

function getEvents(entries, getTime, getPerson) {
  const events = new Map();
  for (const entry of entries) {
    const rawTime = getTime(entry);
    const person = getPerson(entry)?.trim() || null;
    const time = rawTime ? Date.parse(rawTime) : NaN;
    if (!person && !Number.isFinite(time)) continue;
    const key = JSON.stringify([Number.isFinite(time) ? time : null, person]);
    events.set(key, { key, time: Number.isFinite(time) ? time : null, person });
  }
  return [...events.values()].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
}

export function buildLaundryHistoryDays(entries, getPlannedWashDate) {
  const days = new Map();
  for (const entry of entries) {
    const date = warsawCalendarDate(entry.washed_at);
    if (!date || entry.deleted_at) continue;

    const clientName = entry.client_name;
    const washDate = getPlannedWashDate(entry);
    const departureDate = departureDateOf(entry);
    const key = laundryBatchKey({ clientName, routeId: entry.route_id, washDate, departureDate });
    if (!days.has(date)) days.set(date, new Map());
    const batches = days.get(date);
    if (!batches.has(key)) batches.set(key, { key, clientName, washDate, entries: [] });
    batches.get(key).entries.push(entry);
  }

  return [...days.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, batches]) => ({
    date,
    batches: [...batches.values()].map(({ key, clientName, washDate, entries }) => ({
      key,
      clientName,
      washDate,
      weight: entries.reduce((sum, entry) => sum + (Number.parseFloat(entry.weight) || 0), 0),
      hasUnknownWeight: entries.some(entry => !(Number.parseFloat(entry.weight) > 0)),
      collected: entries.every(entry => entry.picked_at || entry.picked_by || entry.done),
      arrivalTrolleyNos: normalizeTrolleyNumbers(entries.flatMap(entry => entry.arrival_trolley_nos?.split(/[,;]/) ?? [])),
      departureTrolleyNos: normalizeTrolleyNumbers(entries.flatMap(entry => entry.departure_trolley_nos ?? [])),
      washed: getEvents(entries, entry => entry.washed_at, entry => entry.washed_by),
      packed: getEvents(entries, entry => entry.laundry_packed_at || entry.laundry_ready_at, entry => entry.laundry_packed_by),
      picked: getEvents(entries, entry => entry.picked_at, entry => entry.picked_by),
    })),
  }));
}
