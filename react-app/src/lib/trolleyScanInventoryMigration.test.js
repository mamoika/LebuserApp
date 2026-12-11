import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = await readFile(
  new URL('../../db/migrations/20261211130000_trolley_scan_inventory.sql', import.meta.url),
  'utf8',
);

test('trolley scans live in a private table closed to direct client access', () => {
  assert.match(migration, /create table if not exists private\.laundry_trolley_scans/);
  assert.match(migration, /alter table private\.laundry_trolley_scans enable row level security/);
  assert.match(migration, /revoke all on private\.laundry_trolley_scans from public, anon, authenticated/);
  assert.doesNotMatch(migration, /insert into public\.laundry_trolley_events/i);
});

test('the server derives location and permissions from the scan source, not from the browser', () => {
  assert.match(migration, /security definer\s+set search_path = ''/);
  assert.match(migration, /v_location := case when p_source in \('pickup', 'delivery'\) then 'client' else 'laundry' end/);
  assert.match(migration, /v_actor := private\.require_trolley_inventory_editor\(p_session_token\)/);
  assert.match(migration, /private\.user_module_access\(v_user\.id, 'route'\)/);
  assert.match(migration, /trolley\.trolley_no = v_no and trolley\.active/);
});

test('only laundry scans during an open count mark the trolley as seen, once per movement', () => {
  assert.match(migration, /if v_location = 'laundry' then\s+perform pg_catalog\.pg_advisory_xact_lock/);
  assert.match(migration, /v_inventory\.completed_at is null and v_no = any\(v_inventory\.trolley_nos\)/);
  assert.match(migration, /v_previous_movement is distinct from v_movement_id::text/);
  assert.match(migration, /'scan_source', p_source/);
});

test('the inventory snapshot exposes who scanned, the last client scan and the last activity', () => {
  assert.match(migration, /'scan_source', observation\.metadata->>'scan_source'/);
  assert.match(migration, /'last_client_scans'/);
  assert.match(migration, /'last_activity_at'/);
  assert.match(migration, /grant execute on function public\.record_trolley_scan\(text, text, text, text\) to anon, authenticated/);
});
