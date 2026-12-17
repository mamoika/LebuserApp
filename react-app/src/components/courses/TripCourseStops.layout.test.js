import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./TripCourseStops.jsx', import.meta.url), 'utf8');

test('trip stop laundry chip receives the frotte category flag', () => {
  assert.match(source, /<LaundryTypeChip[\s\S]*?hasF=\{meta\.hasF\}/);
});

test('finished courses expose an explicit admin correction mode', () => {
  assert.match(source, /const canCorrectFinished = isAdmin && !trip\.isVirtual && isFinished && isCorrectionEditing/);
  assert.match(source, /trip\.status === 'active' \|\| trip\.status === 'planned' \|\| canCorrectFinished/);
  assert.match(source, /course\.stops\.editFinished/);
  assert.match(source, /course\.stops\.finishedEditHint/);
});

test('course and stop trolley lists use recorded movements', () => {
  assert.match(source, /getTripCourseWithTrolleys\(sessionToken, tripId\)/);
  assert.match(source, /setTrolleyMovements\(data\.trolley_movements \?\? null\)/);
  assert.match(source, /<CourseTrolleyMovements overview movements=\{trolleyMovements\}/);
  assert.match(source, /const stopMovements = movementsByStop\.get\(stop\.id\)/);
  assert.match(source, /<CourseTrolleyMovements movements=\{stopMovements\}/);
});
