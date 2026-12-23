import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const washView = await readFile(new URL('./WashView.jsx', import.meta.url), 'utf8');
const pl = JSON.parse(await readFile(new URL('../i18n/locales/pl.json', import.meta.url), 'utf8'));
const de = JSON.parse(await readFile(new URL('../i18n/locales/de.json', import.meta.url), 'utf8'));

test('laundry overview presents the day as one operational flow', () => {
  assert.match(washView, /className="laundry-operations-overview[\s"]/);
  assert.match(washView, /wash\.flowOverview\.planned/);
  assert.match(washView, /wash\.flowOverview\.washed/);
  assert.match(washView, /wash\.flowOverview\.packed'\)\}\s+value=\{metrics\.packedKg\}/);
  assert.match(washView, /wash\.flowOverview\.departure/);
  assert.match(washView, /className="laundry-fleet-summary[\s"]/);
  // Kafelki: 4 w rzędzie na średnich ekranach, 2 × 2 w bocznej kolumnie (xl).
  assert.match(washView, /grid-cols-2[^"]*md:grid-cols-4[^"]*xl:grid-cols-2/);
});

test('new operational copy is complete in Polish and German', () => {
  for (const locale of [pl, de]) {
    assert.ok(locale.wash.flowOverview.title);
    assert.ok(locale.wash.flowOverview.packed);
    assert.ok(locale.wash.flowOverview.fleetOccupied);
    assert.ok(locale.wash.date.previous);
    assert.ok(locale.wash.date.next);
    assert.ok(locale.wash.date.choose);
    assert.ok(locale.wash.actions.washed);
    assert.ok(locale.wash.actions.waitingForUnload);
    assert.ok(locale.wash.locationStatus.inVehicle);
    assert.ok(locale.wash.locationStatus.atLaundry);
    assert.ok(locale.wash.messages.laundryStillInVehicle);
    assert.ok(locale.wash.trolleyNumber);
    assert.ok(locale.wash.stages.packing);
  }

  assert.equal(pl.wash.actions.washed, 'Oznacz jako wyprane');
  assert.equal(de.wash.actions.washed, 'Als gewaschen markieren');
  assert.doesNotMatch(washView, /title="(?:Poprzedni dzień|Następny dzień|Wybierz datę)"/);
});

test('washing is blocked until the dirty laundry has returned from the vehicle', () => {
  assert.match(washView, /arrivalEntryIds\.has\(entry\.id\) && !entry\.dirty_received_at/);
  assert.match(washView, /canMarkWashed = hasWashRole && group\.pendingIds\.length > 0 && !group\.hasInTransitLaundry/);
  assert.match(washView, /wash\.actions\.waitingForUnload/);
  assert.match(washView, /wash\.locationStatus\.inVehicle/);
  assert.match(washView, /wash\.locationStatus\.atLaundry/);
});

test('work rows count physical trolleys from arrivals and packing without counting loose issues', () => {
  assert.match(washView, /arrivalReservations\s*\.filter\(reservation => entryIdSet\.has\(reservation\.entry_id\) && isRealTrolley\(reservation\)\)/);
  assert.match(washView, /activeCycles\s*\.filter\(isRealTrolley\)/);
  assert.match(washView, /trolleyCount: packedTrolleySet\.size \+ arrivalOnlyTrolleyNos\.length/);
  assert.match(washView, /arrivalOnlyTrolleyNos\.map/);
  assert.doesNotMatch(washView, /wash\.trolleysAssigned/);
  assert.match(washView, /group\.trolleyCount > 0/);
});

test('laundry list is at the top and operational plan with weights and trolleys is at the bottom', () => {
  assert.equal(pl.wash.title, 'Plan prania');
  assert.equal(de.wash.title, 'Wäscheplan');
  assert.ok(pl.wash.batchCount_one);
  assert.ok(de.wash.batchCount_one);
  assert.equal(pl.wash.operationsPlan, 'Plan operacyjny');
  assert.equal(de.wash.operationsPlan, 'Operativer Plan');
  assert.ok(
    washView.indexOf('className="laundry-work-list ')
      < washView.indexOf('className="laundry-operations-overview '),
    'laundry-work-list must be rendered before laundry-operations-overview (top of page)',
  );
  assert.doesNotMatch(washView, /laundry-operations-head/);
  assert.doesNotMatch(washView, /wash\.flowOverview\.eyebrow/);
  assert.doesNotMatch(washView, /wash\.flowOverview\.current/);
});

test('laundry history is a separate view and requires history access', () => {
  assert.match(washView, /canViewModule\('history'\)/);
  assert.match(washView, /if \(showingHistory\) \{[\s\S]*?<LaundryHistoryView/);
  assert.deepEqual(Object.keys(pl.wash.history).sort(), Object.keys(de.wash.history).sort());
});

test('one shipment card shows its batches and lets washed entries be packed together', () => {
  assert.match(washView, /groupLaundryShipments\(\[\.\.\.groups\.values\(\)\]\)/);
  assert.match(washView, /t\('wash\.batchCount', \{ count: group\.batches\.length \}\)/);
  assert.match(washView, /group\.batches\.map\(batch =>/);
  assert.match(washView, /onClick=\{\(\) => handleMarkWashed\(batch\)\}/);
  assert.match(washView, /return group\.packableIds\.length > 0/);
  for (const locale of [pl, de]) {
    assert.ok(locale.wash.shipmentCount_one);
    assert.ok(locale.wash.shipmentCount_other);
    assert.ok(locale.wash.messages.packingPartFinished);
  }
});
