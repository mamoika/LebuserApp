const numericWeight = entry => Number.parseFloat(entry?.weight) || 0;

export function warsawCalendarDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function laundryBatchKey({ clientName, routeId, washDate, departureDate }) {
  return [clientName || '—', routeId || 0, washDate || 'no-wash-date', departureDate || 'no-departure-date'].join('|');
}

// Wspólna wysyłka operacyjna. Oryginalne partie (w tym daty prania) pozostają dostępne.
export function groupLaundryShipments(batches) {
  const shipments = new Map();
  for (const batch of batches) {
    const { clientName, routeId, departureDate } = batch;
    const key = departureDate && clientName && clientName !== '—'
      ? JSON.stringify(['shipment', clientName, routeId, departureDate])
      : JSON.stringify(['batch', batch.key]);
    if (!shipments.has(key)) {
      shipments.set(key, { key, clientName, routeId, departureDate, entries: [], batches: [] });
    }
    const shipment = shipments.get(key);
    shipment.batches.push(batch);
    shipment.entries.push(...batch.entries);
  }
  return [...shipments.values()].map(shipment => ({
    ...shipment,
    batches: shipment.batches.sort((a, b) => (a.washDate || '').localeCompare(b.washDate || '')),
  }));
}

export function effectiveLaundryWashDate(entry, getDerivedWashDate) {
  return entry?.laundry_planned_date || getDerivedWashDate(entry);
}

function hasWorkflowColumns(entry) {
  return Object.prototype.hasOwnProperty.call(entry, 'laundry_status')
    || Object.prototype.hasOwnProperty.call(entry, 'laundry_ready_at')
    || Object.prototype.hasOwnProperty.call(entry, 'laundry_packed_at')
    || Object.prototype.hasOwnProperty.call(entry, 'laundry_trolley_no');
}

export function isReadyForDriver(entry) {
  if (entry?.done) return true;
  if (hasWorkflowColumns(entry)) {
    return Boolean(
      entry.laundry_ready_at
      || entry.laundry_packed_at
      || ['packed', 'released', 'at_client', 'returned'].includes(entry.laundry_status)
    );
  }
  return Boolean(entry?.washed);
}

export function isLaundryWashed(entry) {
  return isReadyForDriver(entry) || (entry.washed ?? Boolean(warsawCalendarDate(entry.washed_at)));
}

export function isEntryCollectedByDriver(entry) {
  return Boolean(
    entry?.picked_at
    || entry?.delivered_at
    || entry?.delivered
    || entry?.done
    || ['released', 'at_client', 'returned'].includes(entry?.laundry_status)
  );
}

export function packableLaundryEntryIds(entries, inTransitIds) {
  return entries.filter(entry => (
    entry?.id && !entry.deleted_at && isLaundryWashed(entry) && !isReadyForDriver(entry)
    && !isEntryCollectedByDriver(entry) && !inTransitIds.has(entry.id)
  )).map(entry => entry.id);
}

// Dane okna pakowania obejmują tylko wpisy wybrane w chwili jego otwarcia.
export function selectLaundryPackingGroup(group, entryIds) {
  if (!group || !entryIds.length) return null;
  const selectedIds = new Set(entryIds);
  const entries = group.entries.filter(entry => selectedIds.has(entry.id));
  if (entries.length !== selectedIds.size) return null;

  const kg = Number(entries.reduce((sum, entry) => sum + numericWeight(entry), 0).toFixed(1));
  return {
    ...group,
    entries,
    selectionIds: entryIds,
    kg,
    hasKnownWeight: kg > 0,
    washedIds: group.packableIds.filter(id => selectedIds.has(id)),
    readyIds: group.readyIds.filter(id => selectedIds.has(id)),
    cycles: group.cycles.filter(cycle => cycle.entry_ids?.some(id => selectedIds.has(id))),
    hasRemainingLaundry: group.entries.some(entry => !selectedIds.has(entry.id) && !isReadyForDriver(entry)),
  };
}

export function calculateLaundryDayMetrics(entries, selectedDate, getWashDate, getDepartureDate) {
  // Metryki mają opisywać dokładnie ten sam aktywny plan, który operator widzi
  // na liście Pralni. Wpisy zakończone oraz miękko usunięte pozostają w historii,
  // ale nie mogą podbijać bieżących kilogramów po zniknięciu z listy pracy.
  const activeEntries = entries.filter(entry => entry?.id && !entry.deleted_at && !entry.done);
  const plannedEntries = activeEntries.filter(entry => getWashDate(entry) === selectedDate);
  const sumWeight = items => Number(items
    .reduce((sum, entry) => sum + numericWeight(entry), 0)
    .toFixed(1));

  return {
    plannedKg: sumWeight(plannedEntries),
    washedKg: sumWeight(plannedEntries.filter(isLaundryWashed)),
    // Postęp pakowania dotyczy partii z planu, również tych przygotowanych z wyprzedzeniem.
    packedKg: sumWeight(plannedEntries.filter(isReadyForDriver)),
    departureKg: sumWeight(activeEntries.filter(entry => getDepartureDate(entry) === selectedDate)),
  };
}
