import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleSessionExpiry } from './sessionExpiry.js';

test('a session longer than a day stays active until its actual expiry', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const day = 86_400_000;
  const expire = mock.fn();
  scheduleSessionExpiry(new Date(30 * day).toISOString(), expire);
  mock.timers.tick(day);
  assert.equal(expire.mock.callCount(), 0);
  mock.timers.tick(29 * day);
  assert.equal(expire.mock.callCount(), 1);
});

test('expired sessions clear immediately and cancelled timers cannot clear the new session', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const expire = mock.fn();
  scheduleSessionExpiry(new Date(0).toISOString(), expire);
  const cancel = scheduleSessionExpiry(new Date(10_000).toISOString(), expire);
  cancel();
  mock.timers.tick(10_000);
  assert.equal(expire.mock.callCount(), 1);
});
