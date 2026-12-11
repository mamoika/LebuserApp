import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const viewSource = await readFile(new URL('./ControlPanelView.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../index.css', import.meta.url), 'utf8');
const backlogMigration = await readFile(
  new URL('../../db/migrations/20261116150000_control_panel_approval_backlog.sql', import.meta.url),
  'utf8',
);
const pl = JSON.parse(await readFile(new URL('../i18n/locales/pl.json', import.meta.url), 'utf8'));
const de = JSON.parse(await readFile(new URL('../i18n/locales/de.json', import.meta.url), 'utf8'));

test('team badges distinguish NN from NU like the work schedule', () => {
  assert.ok(/\.cp-status\.status-nn\s*\{[^}]*background:\s*var\(--cp-red\)/.test(styles), 'NN should have a red badge');
  assert.ok(/\.cp-status\.status-nu\s*\{[^}]*color:\s*var\(--cp-amber\)/.test(styles), 'NU should have an amber badge');
});

test('team cards distinguish planned employees from employees in work', () => {
  assert.match(
    viewSource,
    /plannedProgress=\{team \? percent\(team\.day\.planned, team\.day\.total\) : undefined\}/,
    'the KPI should render planned employees separately from working employees',
  );
  assert.match(
    viewSource,
    /controlPanel\.team\.groupSummary[\s\S]*planned=\{percent\(group\.planned, group\.total\)\}/,
    'every team group should expose its planned count and planned progress segment',
  );
  assert.match(pl.controlPanel.kpi.teamDetail, /zaplanowani: \{\{planned\}\}/);
  assert.match(de.controlPanel.kpi.teamDetail, /geplant: \{\{planned\}\}/);
  assert.ok(pl.controlPanel.team.groupSummary);
  assert.ok(de.controlPanel.team.groupSummary);
});

test('approval inbox loads unresolved items from earlier days', () => {
  assert.match(viewSource, /getControlPanelApprovalBacklog\(sessionToken\)/);
  assert.match(viewSource, /boardTrips:\s*remote\.approvalBacklog\?\.trips \|\| \[\]/);
  assert.match(viewSource, /workTimeReports:\s*remote\.approvalBacklog\?\.work_time_reports \|\| \[\]/);
  assert.match(backlogMigration, /trip\.status = 'finished'[\s\S]*?trip\.km_approval_status[\s\S]*?report\.status <> 'approved'/);
  assert.match(backlogMigration, /where report\.status = 'pending'/);
  assert.doesNotMatch(backlogMigration, /report\.work_date\s*(?:=|>=)\s*public\.lebuser_operational_date/);
});

test('laundry card shows washing and packing progress side by side', () => {
  assert.match(viewSource, /key: 'washed'[\s\S]*?percent\(laundry\.washedKg, laundry\.plannedKg\)/);
  assert.match(viewSource, /key: 'packed'[\s\S]*?percent\(laundry\.packedKg, laundry\.plannedKg\)/);
  for (const locale of [pl, de]) {
    assert.ok(locale.controlPanel.kpi.laundryWashed);
    assert.ok(locale.controlPanel.kpi.laundryPacked);
    assert.match(locale.controlPanel.kpi.laundryStageValue, /\{\{done\}\} \/ \{\{total\}\}/);
    assert.match(locale.controlPanel.kpi.laundryDetail, /\{\{toPack\}\}/);
    assert.doesNotMatch(locale.controlPanel.kpi.laundryDetail, /\{\{washed\}\}/);
  }
});
