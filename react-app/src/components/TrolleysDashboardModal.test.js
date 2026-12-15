import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const component = await readFile(new URL('./TrolleysDashboardModal.jsx', import.meta.url), 'utf8');
const settings = await readFile(new URL('./TrolleyFleetSettings.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../index.css', import.meta.url), 'utf8');
const polish = JSON.parse(await readFile(new URL('../i18n/locales/pl.json', import.meta.url), 'utf8'));
const german = JSON.parse(await readFile(new URL('../i18n/locales/de.json', import.meta.url), 'utf8'));

test('clicking a trolley opens an immediate history drawer instead of appending history below the fleet', () => {
  assert.match(component, /aria-haspopup="dialog"/);
  assert.match(component, /className="fleet-history-backdrop"/);
  assert.match(component, /className="fleet-history-panel"/);
  assert.match(component, /className="fleet-history-timeline"/);
  assert.match(styles, /\.fleet-history-panel\s*\{[\s\S]*?height:\s*100%/);
  assert.equal(polish.wash.fleet.currentStatus, 'Aktualny stan');
});

test('the history drawer supports keyboard dismissal and restores focus to its trolley row', () => {
  assert.match(component, /event\.key === 'Escape'/);
  assert.match(component, /historyCloseRef\.current\?\.focus\(\)/);
  assert.match(component, /historyTriggerRef\.current\?\.focus\(\)/);
  assert.match(component, /event\.key !== 'Tab'/);
  assert.match(component, /const panel = selectedTrolley \? historyPanelRef\.current : fleetContentRef\.current/);
  assert.match(component, /panel\?\.querySelectorAll/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test('emergency correction offers only force empty and manual assignment', () => {
  const footer = component.slice(component.indexOf('<footer className="fleet-history-actions">'));
  const choices = [...footer.matchAll(/setPendingAction\('([^']+)'\)/g)].map(([, action]) => action);
  assert.deepEqual(choices, ['force_empty', 'assign_client']);
  assert.match(component, /forceReleaseTrolley\(sessionToken, selectedTrolley, 'force_empty', actorName\)/);
  assert.match(footer, /setPendingAction\('force_empty'\)\} disabled=\{!selectedActive\}/);
  assert.match(component, /wash\.fleet\.actions\.\$\{pendingAction\}ConfirmTitle/);
  assert.match(component, /canForceReset && \(/);
  assert.equal(polish.wash.fleet.actions.forceEmpty, 'Wymuś pusty wózek');
});

test('admins can manually assign a free trolley to an active client', () => {
  assert.match(component, /assignTrolleyToClient/);
  assert.match(component, /setPendingAction\('assign_client'\)\} disabled=\{Boolean\(selectedActive\)\}/);
  assert.match(component, /<TrolleyClientPicker\s+clients=\{activeClients\}/);
  assert.match(component, /pendingAction === 'assign_client' && !selectedClientId/);
  assert.equal(polish.wash.fleet.actions.assignClient, 'Przypisz do klienta');
  assert.equal(german.wash.fleet.actions.assignClient, 'Kunden zuordnen');
  assert.equal(polish.wash.fleet.actions.clientLabel, 'Klient');
});

test('the client picker filters by name and commits a client selection separately from typing', () => {
  assert.match(component, /clients\.filter\(client => normalizeSearch\(client\.name\)\.includes\(search\)\)/);
  assert.match(component, /role="combobox"[\s\S]*?aria-activedescendant=/);
  assert.match(component, /onSelect\(''\);\s*setQuery\(event\.target\.value\)/);
  assert.match(component, /onSelect\(client\.id\)/);
  assert.match(component, /event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'/);
  assert.match(component, /event\.key === 'Enter' && expanded/);
  assert.equal(polish.wash.fleet.actions.searchClientPlaceholder, 'Szukaj klienta…');
  assert.equal(german.wash.fleet.actions.searchClientPlaceholder, 'Kunden suchen…');
});

test('both reset operations require separate confirmations in administrator settings', () => {
  assert.match(component, /showSettings = canForceReset && !historyOnly && settingsOpen/);
  assert.match(component, /showSettings && \(\s*<TrolleyFleetSettings/);
  assert.match(settings, /if \(busy \|\| confirmReset !== type\) return;[\s\S]*await resetTrolleyFleet\(sessionToken\)[\s\S]*await resetTrolleyInventoryConfirmations\(sessionToken\)/);
  assert.match(settings, /confirming \? \([\s\S]*onClick=\{onConfirm\}[\s\S]*onClick=\{onOpen\}/);
  assert.deepEqual(Object.keys(polish.wash.fleet.settings.inventoryReset), Object.keys(german.wash.fleet.settings.inventoryReset));
  assert.deepEqual(Object.keys(polish.wash.fleet.settings).filter(key => !key.startsWith('resetSuccess')), Object.keys(german.wash.fleet.settings).filter(key => !key.startsWith('resetSuccess')));
});
