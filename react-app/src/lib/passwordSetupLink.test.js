import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPasswordSetupLink, PASSWORD_SETUP_PATH, readPasswordSetupLink } from './passwordSetupLink.js';

const code = 'a'.repeat(32);
const origin = 'https://lebuser.example';

test('a password setup link only sends credentials in its fragment', ({ mock }) => {
  const username = 'żaneta+pralnia';
  const url = new URL(createPasswordSetupLink(origin, username, code));
  const history = { state: { idx: 0 }, replaceState: mock.fn() };

  assert.equal(url.pathname, PASSWORD_SETUP_PATH);
  assert.equal(url.search, '');
  assert.deepEqual(readPasswordSetupLink(url, history), { username, code });
  assert.deepEqual(history.replaceState.mock.calls[0].arguments, [history.state, '', PASSWORD_SETUP_PATH]);
});

test('ordinary login keeps its fragment, while a malformed activation is discarded', ({ mock }) => {
  const history = { state: {}, replaceState: mock.fn() };

  assert.equal(readPasswordSetupLink(new URL(origin + '/login#caller'), history), null);
  assert.equal(history.replaceState.mock.callCount(), 0);
  assert.equal(readPasswordSetupLink(new URL(origin + PASSWORD_SETUP_PATH + '#login=jan&kod=bad'), history), null);
  assert.equal(history.replaceState.mock.callCount(), 1);
});
