import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./DeliverPromptSheet.jsx', import.meta.url), 'utf8');

test('clean delivery leaves every delivered trolley at the client', () => {
  assert.match(source, /p_trolley_actions: trolleys\.map\(trolley => \(\{ cycle_id: trolley\.cycleId, action: 'leave' \}\)\)/);
  assert.doesNotMatch(source, /toggleChoice/);
  assert.doesNotMatch(source, /course\.sheets\.delivery\.takeBack/);
});

test('delivery explains that dirty-return trolleys are selected separately', () => {
  assert.match(source, /course\.sheets\.delivery\.allDeliveredTitle/);
  assert.match(source, /course\.sheets\.delivery\.pickupHint/);
  assert.match(source, /delivery-trolley-summary/);
});

test('delivery saves the loaded trolley list and logs scans only for those trolleys', () => {
  assert.match(source, /supabase\.rpc\('driver_deliver_entries'/);
  assert.doesNotMatch(source, /with_empty_trolleys|p_empty_trolley_nos|course\.sheets\.delivery\.addTrolley/);
  assert.match(source, /if \(!trolleys\.some\(trolley => trolley\.trolleyNo === no\)\) \{[\s\S]*?return;\s*\}\s*logTrolleyScan/);
});
