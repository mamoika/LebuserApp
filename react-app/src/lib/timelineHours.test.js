import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getIntervalUnionHours,
  getProductiveTimelineHours,
  getShiftHourOverlap,
  getShiftHourSegment,
  getShiftHours,
} from './timelineHours.js';

test('counts only the part of an hourly station cell inside the current shift', () => {
  assert.equal(getShiftHourOverlap(5, 6.5, 14.5), 0);
  assert.equal(getShiftHourOverlap(6, 6.5, 14.5), 0.5);
  assert.equal(getShiftHourOverlap(7, 6.5, 14.5), 1);
  assert.equal(getShiftHourOverlap(14, 6.5, 14.5), 0.5);
  assert.equal(getShiftHourOverlap(15, 6.5, 14.5), 0);
});

test('matches early clock hours to the next day for an overnight shift', () => {
  assert.deepEqual(getShiftHourSegment(0, 22, 30), { start: 24, end: 25 });
  assert.equal(getShiftHourOverlap(5, 22, 30), 1);
  assert.equal(getShiftHourOverlap(6, 22, 30), 0);
});

test('whole-shift painting includes both partial hours of a 07:20–15:20 shift', () => {
  const start = 7 + 20 / 60;
  const end = start + 8;
  assert.deepEqual(getShiftHours(start, end), [7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(getShiftHours(start, end).reduce((sum, hour) => sum + getShiftHourOverlap(hour, start, end), 0), 8);
  assert.deepEqual(getShiftHours(7, 15), [7, 8, 9, 10, 11, 12, 13, 14]);
});

test('whole-shift painting keeps overnight hours on the shift clock and omits empty shifts', () => {
  assert.deepEqual(getShiftHours(21.5, 5.5), [0, 1, 2, 3, 4, 5, 21, 22, 23]);
  assert.deepEqual(getShiftHours(7, 31), Array.from({ length: 24 }, (_, hour) => hour));
  assert.deepEqual(getShiftHours(7, 7), []);
});

test('deducts 15 minute breaks only from the actually overlapped station interval', () => {
  assert.equal(getProductiveTimelineHours(6, 6.5, 14.5), 0.5);
  assert.equal(getProductiveTimelineHours(9, 6.5, 14.5), 0.75);
  assert.equal(getProductiveTimelineHours(12, 6.5, 14.5), 0.75);
});

test('production clock time is the exact union instead of a sum of employees', () => {
  assert.equal(getIntervalUnionHours([
    { start: 6, end: 6.5 },
    { start: 6.5, end: 7 },
    { start: 6.75, end: 7 },
  ]), 1);
});
