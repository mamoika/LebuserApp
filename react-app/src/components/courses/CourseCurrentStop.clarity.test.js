import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const stopSource = await readFile(new URL('./CourseCurrentStop.jsx', import.meta.url), 'utf8');
const courseSource = await readFile(new URL('./DriverCourse.jsx', import.meta.url), 'utf8');
const entryModalsSource = await readFile(new URL('../modals/EntryModals.jsx', import.meta.url), 'utf8');

test('dirty pickup keeps the category code and always shows kilograms', () => {
  assert.match(stopSource, /live-dirty-entry-summary/);
  assert.match(stopSource, /\{typeCode\}/);
  assert.match(stopSource, /formatKg\(entry\.weight\).*kg/);
  assert.match(stopSource, /entry\.arrival_trolley_nos/);
  assert.doesNotMatch(stopSource, /laundryTypeLabel\(typeCode, t\)/);
  assert.doesNotMatch(stopSource, /live-dirty-entry-transport/);
});

test('dirty pickup heading does not repeat an arrival count or category code', () => {
  assert.doesNotMatch(stopSource, /course\.currentStop\.dirtyPickupCount/);
});

test('course stop numbers have an explicit progress label', () => {
  assert.match(courseSource, /course\.driver\.stopPickerLabel/);
  assert.match(courseSource, /course\.driver\.stopProgressSummary/);
});

test('course entry editing uses the route permission and closes directly on cancel', () => {
  assert.match(courseSource, /canEditEntries=\{canEditModule\('route'\)\}/);
  assert.match(stopSource, /canEditEntries && editingEntry && \([\s\S]*initiallyEditing\s+permissionModule="route"/);
  assert.match(entryModalsSource, /initiallyEditing && !canEdit\)\) return null/);
  assert.match(entryModalsSource, /const showEditForm = canEdit && \(editing \|\| initiallyEditing\)/);
  assert.match(entryModalsSource, /const cancelEdit = \(\) => \{\s*if \(initiallyEditing\) onClose\(\)/);
});

test('opening a delivery waits for confirmation even for a load without trolleys', () => {
  assert.match(stopSource, /className="live-task-action tone-delivery"\s+onClick=\{\(\) => setDeliverOpen\(true\)\}/);
  assert.match(stopSource, /deliverOpen && \(hasDeliveryTrolleys \? \([\s\S]*?<DeliverPromptSheet[\s\S]*?<CourseSheet titleId="confirm-clean-delivery-title"/);
  assert.match(stopSource, /onClick=\{confirmDelivery\} disabled=\{busy \|\| !canConfirmDelivery\}/);
  assert.match(stopSource, /const confirmDelivery = async \(\) => \{\s*if \(busy \|\| !canConfirmDelivery\) return;\s*setDeliverOpen\(false\);\s*await rpcEntries\('driver_deliver_entries'/);
});

test('a partially recorded delivery can be undone for the delivered entries', () => {
  assert.match(stopSource, /onUndo=\{clean\.completedDelivery\.length > 0 \? undoDeliver : null\}/);
  assert.match(stopSource, /rpcEntries\('driver_undo_deliver', entryIdsForTasks\(clean\.completedDelivery\)/);
  assert.match(stopSource, /undoLabel=\{t\('course\.currentStop\.undoDelivery'\)\}/);
});

test('the driver cannot open a dirty pickup form while the stop has pending clean deliveries', () => {
  assert.match(stopSource, /const canRegisterDirtyPickup = clean\.pendingDelivery\.length === 0/);
  assert.match(stopSource, /className="live-task-action is-secondary live-dirty-add-action"\s+onClick=\{\(\) => setAddEntryFor\(stop\.client_name\)\}\s+disabled=\{busy \|\| !canRegisterDirtyPickup\}/);
  assert.match(stopSource, /addEntryFor && canRegisterDirtyPickup && \(\s*<AddEntryModal/);
  assert.match(entryModalsSource, /case 'dirty_pickup_delivery_pending': toastError\(t\('entry\.dirtyPickupDeliveryPending'\)\)/);
});
