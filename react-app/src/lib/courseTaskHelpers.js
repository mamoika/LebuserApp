import { VEHICLE_LABELS } from './vehicles.js';
import { laundryTypeFlags } from './laundryCategories.js';
import { parseExtraClients, parseRouteIds, pickupDateStr, arrivalDateStr } from './tripUiHelpers.js';
import { operationalCourseStops } from './courseStopVisibility.js';

export { buildDirtyOnlyCandidates } from './dirtyOnlyCandidates.js';

export function tripContainsEntryClient(sourceTrip, entry) {
  if (!sourceTrip || !entry) return false;
  const routeIds = parseRouteIds(sourceTrip.routes);
  const extras = new Set(parseExtraClients(sourceTrip.extra_clients));
  return routeIds.size === 0 || routeIds.has(entry.route_id) || extras.has(entry.client_name);
}

export function assignedTripForEntry(entry, { allTrips = [], trip = null, focusTrip = null } = {}) {
  if (!entry) return null;
  const date = arrivalDateStr(entry);
  const candidates = [
    focusTrip,
    trip,
    ...allTrips
      .filter(item => item.trip_date === date && item.status !== 'finished')
      .sort((a, b) => (a.status === 'active' ? -1 : 0) - (b.status === 'active' ? -1 : 0)),
    ...allTrips.filter(item => item.trip_date === date && item.status === 'finished'),
  ].filter(Boolean);
  const assignedTrip = entry.dirty_pickup_trip_id
    ? candidates.find(item => String(item.id) === String(entry.dirty_pickup_trip_id))
      || allTrips.find(item => String(item.id) === String(entry.dirty_pickup_trip_id))
    : candidates.find(item => tripContainsEntryClient(item, entry));
  if (!assignedTrip) return null;
  const driver = assignedTrip.driver_name || 'nieprzypisane';
  const car = assignedTrip.car ? ` · ${VEHICLE_LABELS[assignedTrip.car] || assignedTrip.car}` : '';
  const statusKey = assignedTrip.status === 'planned' ? 'planned' : assignedTrip.status === 'active' ? 'active' : 'finished';
  return { trip: assignedTrip, label: `${driver}${car}`, statusKey };
}

export function entryAssignmentCaption(assigned) {
  if (!assigned) return null;
  const status = assigned.trip?.status;
  if (status === 'finished') return 'brought';
  if (status === 'active') return 'carrying';
  return 'willBring';
}

export function entryIdsForTasks(tasks = []) {
  return [...new Set(tasks.map(task => task.entry_id).filter(Boolean))];
}

export function completedEntryIdsForTasks(tasks = []) {
  return [...new Set(
    tasks
      .filter(task => task.done || task.status === 'completed')
      .map(task => task.entry_id)
      .filter(Boolean),
  )];
}

export function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function sumTaskWeight(tasks = []) {
  return Number(tasks.reduce((sum, task) => sum + (Number(task.quantity) || 0), 0).toFixed(1));
}

export function cleanLaundryReadyForTask(task) {
  if (task?.done) return true;
  return Boolean(
    task?.laundry_ready_at
    || task?.laundry_packed_at
    || ['packed', 'released', 'at_client', 'returned'].includes(task?.metadata?.laundry_status)
  );
}

export function getPackInfo(tasks = []) {
  const packedAt = tasks.map(task => task.laundry_packed_at).find(Boolean);
  const trolleyNos = [...new Set(tasks.map(task => task.laundry_trolley_no).filter(value => value && value !== 'brak'))];
  if (!packedAt && !tasks.some(task => cleanLaundryReadyForTask(task))) {
    return { kind: 'not_packed', isReady: false, packedAt: null, trolleyNos };
  }
  if (!packedAt && tasks.some(task => cleanLaundryReadyForTask(task))) {
    return { kind: 'ready', isReady: true, packedAt: null, trolleyNos };
  }
  return { kind: 'packed', isReady: true, packedAt, trolleyNos };
}

export function isTripDriver(user, trip) {
  return Boolean(user?.id && trip?.driver_id && String(user.id) === String(trip.driver_id));
}

export function driverActingNames(user, trip) {
  return new Set([user?.name, trip?.driver_name].filter(Boolean));
}

export function pickupOwnedByDriver(task, user, trip) {
  if (!task?.done) return false;
  if (isTripDriver(user, trip)) return true;
  return driverActingNames(user, trip).has(task.picked_by);
}

export function canManagePickupTasks(tasks = [], user, trip) {
  if (!tasks.length) return false;
  if (isTripDriver(user, trip)) return true;
  return tasksPickedByUser(tasks, user?.name);
}

export function stopHasPickedNotDelivered(stop, user, trip) {
  const { completedPickup, pendingDelivery } = splitCleanTasks(stop?.tasks || []);
  return pendingDelivery.length > 0 && completedPickup.some(task => pickupOwnedByDriver(task, user, trip));
}

export function pickedNotDeliveredStops(stops = [], user, trip) {
  return stops.filter(stop => stopHasPickedNotDelivered(stop, user, trip));
}

export function tasksPickedByUser(tasks = [], userName) {
  return tasks.length > 0 && tasks.every(task => !task.done || task.picked_by === userName);
}

export function tasksDeliveredByUser(tasks = [], userName) {
  return tasks.length > 0 && tasks.every(task => !task.delivered || task.delivered_by === userName);
}

export function splitCleanTasks(tasks = []) {
  const pickup = tasks.filter(task => task.task_type === 'pickup_clean' && task.status !== 'skipped');
  const delivery = tasks.filter(task => task.task_type === 'deliver_clean' && task.status !== 'skipped');
  const picked = task => task.done ?? task.status === 'completed';
  const delivered = task => task.delivered ?? task.status === 'completed';
  return {
    pickup,
    delivery,
    pendingPickup: pickup.filter(task => !picked(task)),
    completedPickup: pickup.filter(picked),
    pendingDelivery: delivery.filter(task => !delivered(task)),
    completedDelivery: delivery.filter(delivered),
  };
}

export function buildExtraCandidates({ entries = [], stops = [], trip }) {
  if (!trip) return [];
  const routeIds = parseRouteIds(trip.routes);
  const extras = new Set(parseExtraClients(trip.extra_clients));
  const shownClients = new Set(stops.map(stop => stop.client_name));
  const candMap = new Map();

  entries.forEach(entry => {
    const pDate = pickupDateStr(entry);
    const isToday = pDate === trip.trip_date;
    const isPastBacklog = pDate < trip.trip_date && !entry.delivered;
    const isFutureReady = pDate > trip.trip_date && !entry.delivered && extras.has(entry.client_name);
    const included = routeIds.size === 0 || routeIds.has(entry.route_id) || extras.has(entry.client_name);
    if (!included || entry.done || shownClients.has(entry.client_name)) return;
    if (!(isToday || isPastBacklog || isFutureReady)) return;
    if (!cleanLaundryReadyForEntry(entry)) return;
    if (!candMap.has(entry.client_name)) candMap.set(entry.client_name, { route_id: entry.route_id, entries: [] });
    candMap.get(entry.client_name).entries.push(entry);
  });

  return [...candMap.entries()].map(([client_name, value]) => ({
    client_name,
    route_id: value.route_id,
    kg: Number(value.entries.reduce((sum, entry) => sum + (Number(entry.weight) || 0), 0).toFixed(1)),
    isUrgent: value.entries.some(entry => entry.urgent),
  }));
}

export function trolleyNumbersFromEntry(entry) {
  return String(entry?.laundry_trolley_no || '')
    .split(/[,;]/)
    .map(value => value.trim())
    .filter(value => value && value !== 'brak');
}

function entryWasPickedByTripDriver(entry, trip) {
  return Boolean(
    entry?.done
    && entry?.picked_by
    && entry.picked_by === trip?.driver_name
    && entry.driver_pickup_trip_id === trip?.id
  );
}

function cleanLaundryPackedForPickup(entry) {
  return Boolean(
    entry?.laundry_ready_at
    || entry?.laundry_packed_at
    || ['packed', 'released'].includes(entry?.laundry_status)
  );
}

export function buildReadyCleanGroups({ entries = [], trip, scope = 'own' }) {
  if (!trip) return [];
  const routeIds = parseRouteIds(trip.routes);
  const groups = new Map();

  entries.forEach(entry => {
    if (!entry || entry.deleted_at || entry.delivered) return;
    const isOwnRoute = routeIds.size === 0 || routeIds.has(entry.route_id);
    if (scope === 'own' ? !isOwnRoute : isOwnRoute) return;
    if (!cleanLaundryPackedForPickup(entry)) return;
    const departureDate = pickupDateStr(entry);
    const upcomingDate = departureDate > trip.trip_date ? departureDate : null;
    if (entry.done && (upcomingDate || !entryWasPickedByTripDriver(entry, trip))) return;

    // Keep eligible entries together for pickup, even when their planned dates differ.
    const key = upcomingDate
      ? JSON.stringify([entry.client_name, entry.route_id, upcomingDate])
      : JSON.stringify([entry.client_name]);
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        client_name: entry.client_name,
        route_id: entry.route_id,
        upcomingDate,
        departureDates: new Set(),
        entries: [],
      });
    }
    const group = groups.get(key);
    group.entries.push(entry);
    if (departureDate) group.departureDates.add(departureDate);
  });

  const sortedGroups = [...groups.values()].sort((a, b) => (a.upcomingDate || '').localeCompare(b.upcomingDate || ''));
  return sortedGroups.map(group => {
    const isUpcoming = Boolean(group.upcomingDate);
    const pending = isUpcoming ? [] : group.entries.filter(entry => !entry.done);
    const loaded = group.entries.filter(entry => entryWasPickedByTripDriver(entry, trip));
    const packedBy = [...new Set(group.entries.map(entry => entry.laundry_packed_by).filter(Boolean))];
    const packedAt = group.entries
      .map(entry => entry.laundry_packed_at || entry.laundry_ready_at)
      .filter(Boolean)
      .sort()
      .at(-1) || null;
    const trolleyNos = [...new Set(group.entries.flatMap(trolleyNumbersFromEntry))]
      .sort((a, b) => Number(a) - Number(b));

    return {
      key: group.key,
      client_name: group.client_name,
      route_id: group.route_id,
      departureDates: [...group.departureDates].sort(),
      isUpcoming,
      entryIds: group.entries.map(entry => entry.id),
      pendingIds: pending.map(entry => entry.id),
      loadedIds: loaded.map(entry => entry.id),
      kg: Number(group.entries.reduce((sum, entry) => sum + (Number(entry.weight) || 0), 0).toFixed(1)),
      isUrgent: group.entries.some(entry => entry.urgent),
      packedBy,
      packedAt,
      trolleyNos,
      hasPhysicalTrolley: trolleyNos.length > 0,
      isLoaded: pending.length === 0 && loaded.length > 0,
    };
  });
}

export function summarizeStopTasks(stop) {
  const tasks = stop?.tasks || [];
  return {
    hasDirty: tasks.some(task => task.task_type === 'pickup_dirty' && task.status === 'pending'),
    hasCleanPickup: tasks.some(task => task.task_type === 'pickup_clean' && task.status === 'pending'),
    hasDeliver: tasks.some(task => task.task_type === 'deliver_clean' && task.status === 'pending'),
  };
}

export function declinedCleanClientsFromEvents(events = []) {
  return new Set(
    (events || [])
      .filter(event => event.event_type === 'declined_pickup')
      .map(event => event.data?.client_name || event.details?.replace(/^.*:\s*/, ''))
      .filter(Boolean),
  );
}

export function buildOtherRouteCleanCandidates({ entries = [], stops = [], trip }) {
  if (!trip) return [];
  const routeIds = parseRouteIds(trip.routes);
  const extras = new Set(parseExtraClients(trip.extra_clients));
  const shownClients = new Set(stops.map(stop => stop.client_name));
  const candMap = new Map();

  entries.forEach(entry => {
    const pDate = pickupDateStr(entry);
    const isToday = pDate === trip.trip_date;
    const isPastBacklog = pDate < trip.trip_date && !entry.delivered;
    if (entry.done || entry.delivered) return;
    if (!isToday && !isPastBacklog) return;
    if (!cleanLaundryReadyForEntry(entry)) return;
    if (shownClients.has(entry.client_name) || extras.has(entry.client_name)) return;
    if (routeIds.size > 0 && routeIds.has(entry.route_id)) return;

    if (!candMap.has(entry.client_name)) candMap.set(entry.client_name, { route_id: entry.route_id, entries: [] });
    candMap.get(entry.client_name).entries.push(entry);
  });

  return [...candMap.entries()].map(([client_name, value]) => ({
    client_name,
    route_id: value.route_id,
    kg: Number(value.entries.reduce((sum, entry) => sum + (Number(entry.weight) || 0), 0).toFixed(1)),
    isUrgent: value.entries.some(entry => entry.urgent),
  }));
}

export function cleanLaundryReadyForEntry(entry) {
  if (entry?.done) return true;
  return Boolean(
    entry?.laundry_ready_at
    || entry?.laundry_packed_at
    || ['packed', 'released', 'at_client', 'returned'].includes(entry?.laundry_status)
    || entry?.washed
  );
}

export function dirtyEntriesForStop(entries = [], clientName, tripDate, tripId) {
  return entries.filter(entry => entry.client_name === clientName && !entry.deleted_at && (
    entry.dirty_pickup_trip_id
      ? String(entry.dirty_pickup_trip_id) === String(tripId)
      : arrivalDateStr(entry) === tripDate
  ));
}

export function findBlockingFromEntries(entries = [], trip) {
  if (!trip) return [];
  const routeIds = parseRouteIds(trip.routes);
  const extras = new Set(parseExtraClients(trip.extra_clients));
  return [...new Set(entries
    .filter(entry => entry.done && !entry.delivered && pickupDateStr(entry) === trip.trip_date)
    .filter(entry => routeIds.size === 0 || routeIds.has(entry.route_id) || extras.has(entry.client_name))
    .map(entry => entry.client_name)
    .filter(Boolean))];
}

export function canCompleteStop(stop) {
  if (stop?.stop_kind === 'dirty_only') return true;
  const clean = splitCleanTasks(stop?.tasks || []);
  return clean.pendingPickup.length === 0 && clean.pendingDelivery.length === 0;
}

export function stopLaundryMeta(tasks = [], dirtyEntries = []) {
  const types = new Set([
    ...tasks.map(task => task.metadata?.entry_type).filter(Boolean),
    ...dirtyEntries.map(entry => entry.type || 'P'),
  ]);
  const weighed = new Map();
  for (const task of tasks) {
    if ((task.unit && task.unit !== 'kg') || task.status === 'skipped') continue;
    const quantity = Number(task.quantity) || 0;
    const key = task.entry_id == null ? task : JSON.stringify([task.entry_id, task.task_type === 'pickup_dirty']);
    weighed.set(key, Math.max(weighed.get(key) || 0, quantity));
  }
  const kg = Number([...weighed.values()].reduce((sum, weight) => sum + weight, 0).toFixed(1));
  return {
    kg,
    ...laundryTypeFlags([...types]),
    isUrgent: tasks.some(task => task.metadata?.urgent) || dirtyEntries.some(entry => entry.urgent),
  };
}

export function statsFromCourseStops(stops = [], entries = [], tripDate, startedAt, tripId) {
  const visibleStops = operationalCourseStops(stops, startedAt);
  const deliveryStops = visibleStops.filter(stop =>
    stop.stop_kind !== 'dirty_only'
    && (stop.tasks || []).some(task =>
      task.task_type === 'pickup_clean' || task.task_type === 'deliver_clean'
    )
  );
  let picked = 0;
  let delivered = 0;
  let kg = 0;
  deliveryStops.forEach(stop => {
    const clean = splitCleanTasks(stop.tasks || []);
    if (clean.pendingPickup.length === 0 && clean.completedPickup.length > 0) picked += 1;
    if (clean.pendingDelivery.length === 0 && clean.completedDelivery.length > 0) delivered += 1;
    kg += stopLaundryMeta([...clean.pickup, ...clean.delivery]).kg;
  });
  const dirtyByStop = visibleStops.map(stop => dirtyEntriesForStop(entries, stop.client_name, tripDate, tripId)).filter(rows => rows.length > 0);
  const dirtyFlat = dirtyByStop.flat();
  return {
    totalStops: visibleStops.length,
    stops: deliveryStops.length,
    picked,
    delivered,
    kg: Number(kg.toFixed(1)),
    dirtyStops: dirtyByStop.length,
    dirtyPickups: dirtyFlat.length,
    dirtyTrolleys: dirtyFlat.reduce((sum, entry) => sum + (Number(entry.trolleys) || 1), 0),
  };
}
