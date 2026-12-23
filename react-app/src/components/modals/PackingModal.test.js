import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const packingModal = await readFile(new URL('./PackingModal.jsx', import.meta.url), 'utf8');
const washView = await readFile(new URL('../WashView.jsx', import.meta.url), 'utf8');
const entryModals = await readFile(new URL('./EntryModals.jsx', import.meta.url), 'utf8');
const trolleyPicker = await readFile(new URL('./ArrivalTrolleyPicker.jsx', import.meta.url), 'utf8');
const trolleyPickerCss = await readFile(new URL('./ArrivalTrolleyPicker.css', import.meta.url), 'utf8');
const pl = JSON.parse(await readFile(new URL('../../i18n/locales/pl.json', import.meta.url), 'utf8'));
const de = JSON.parse(await readFile(new URL('../../i18n/locales/de.json', import.meta.url), 'utf8'));

test('PackingModal automatically enables barcode scanner on open with live indicator', () => {
  assert.match(packingModal, /useBarcodeScanner\(\{\s*enabled:\s*packMode === 'trolley'/);
  assert.match(packingModal, /wash\.packing\.scannerReady/);
  assert.match(packingModal, /wash\.packing\.scannerLive/);
  assert.match(packingModal, /wash\.packing\.scannerInstruction/);
});

test('PackingModal offers visual trolley selection via fleet grid for users without a scanner and has no text input', () => {
  assert.doesNotMatch(packingModal, /handleAddManual/);
  assert.doesNotMatch(packingModal, /wash\.packing\.manualTrolleyAdd/);
  assert.doesNotMatch(packingModal, /wash\.packing\.addTrolleyBtn/);
  assert.match(packingModal, /<ArrivalTrolleyPicker/);
  assert.match(packingModal, /wash\.packing\.batchWeight/);
  assert.doesNotMatch(packingModal, /kgByTrolley|total_kg|inputMode="decimal"/);
});

test('ArrivalTrolleyPicker uses createPortal to prevent modal clipping and includes trigger styles', () => {
  assert.match(trolleyPicker, /createPortal\(/);
  assert.match(trolleyPickerCss, /\.live-arrival-trolley-trigger\s*\{/);
  assert.match(trolleyPickerCss, /\.live-arrival-trolley-trigger-icon\s*\{/);
  assert.match(trolleyPickerCss, /\.live-arrival-trolley-trigger-copy\s*\{/);
});

test('ready loose laundry can be repacked independently of arrival trolley edits', () => {
  assert.match(washView, /canRepackLoose = canAddTrolleys && getPackingSelection\(group, 'repack'\)\.entryIds\.length > 0/);
  assert.match(washView, /cycle\.entry_ids\.every\(id => appendableIdSet\.has\(id\)\)/);
  assert.match(washView, /repackLooseLaundry\(sessionToken, packingGroup\.looseCycleIds, trolleyNos\)/);
  assert.match(packingModal, /trolleySelectionOnly = addingTrolleys \|\| repackingLoose/);
  assert.match(entryModals, /trolleyLabelKey=\{isLaundryEditor \? 'entry\.arrivalTrolleys'/);
  assert.match(entryModals, /no === 'brak' \? t\('wash\.packing\.loose'\)/);

  for (const locale of [pl, de]) {
    assert.ok(locale.entry.arrivalTrolleys);
    assert.ok(locale.wash.actions.repackLoose);
    assert.ok(locale.wash.packing.currentPacking);
    assert.ok(locale.wash.messages.looseLaundryRepacked);
  }
});

test('packing translations are complete in Polish and German simultaneously', () => {
  const keys = [
    'scannerReady',
    'scannerLive',
    'scannerInstruction',
    'manualTrolleyAdd',
    'addTrolleyBtn',
    'batchEmpty',
    'scannedTrolleyTag',
    'chooseTrolleysButton',
    'chooseTrolleysSubtitle',
    'continuePacking',
    'continueHint',
    'finishPacking',
    'finishHint',
    'finishSelectedHint',
    'batchWeight',
    'appendTrolleysHint',
  ];

  for (const key of keys) {
    assert.ok(pl.wash.packing[key], `Missing pl.json key: wash.packing.${key}`);
    assert.ok(de.wash.packing[key], `Missing de.json key: wash.packing.${key}`);
  }
});

test('adding a trolley appends its number to the ready batch', () => {
  assert.match(washView, /const entryIds = addingTrolleys \? group\.readyIds : group\.washedIds/);
  assert.match(washView, /saveLaundryTrolleys\(sessionToken, entryIds, trolleyNos, finish, addingTrolleys\)/);
  assert.match(packingModal, /'wash\.actions\.addTrolleys'/);
  assert.equal(pl.wash.actions.addTrolleys, 'Dodaj wózki');
  assert.equal(de.wash.actions.addTrolleys, 'Wagen hinzufügen');
});

test('packing keeps its selected entries when the shipment changes', () => {
  assert.match(washView, /packingGroup\.selectionIds\.every\(id => currentSelection\.entryIds\.includes\(id\)\)/);
  assert.match(washView, /selectLaundryPackingGroup\(currentPackingGroup, packingGroup\.selectionIds\)/);
  assert.match(washView, /workflowAvailable=\{Boolean\(livePackingGroup\) && Boolean\(workflow\) && !workflowError\}/);
  assert.match(packingModal, /batchChanged && [\s\S]*?wash\.messages\.packingBatchChanged/);
});
