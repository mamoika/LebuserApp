import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@holakirr/snow-ui';
import { Check, ChevronRight, Clock3, History, ScanBarcode } from 'lucide-react';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { currentLocale } from '../lib/dateUtils';
import {
  finishTrolleyInventory,
  isMissingRpcError,
  recordTrolleyInventoryObservation,
  recordTrolleyScan,
  startTrolleyInventory,
} from '../lib/laundryRpc';
import { formatTrolleyCode, parseTrolleyCode } from '../lib/trolleyCodes';
import { notifyScan } from '../lib/scanFeedback';
import { logTrolleyScan } from '../lib/trolleyScanLog';
import { TROLLEY_STALE_DAYS, trolleyInventoryFoundCount, trolleyInventoryScanStatus } from '../lib/trolleyOccupancy';
import './TrolleyInventoryView.css';

const INVENTORY_KEY = 'wash.fleet.inventory';
// Spis opiera się wyłącznie na skanach: Widziane / Niepotwierdzone / Do wyjaśnienia.
const FILTERS = {
  present: { label: 'seen', Icon: Check },
  review: { label: 'review', Icon: ScanBarcode },
  stale: { label: 'issues', Icon: Clock3 },
};
const ROW_LABELS = { present: 'seenRow', review: 'unconfirmed', stale: 'staleRow', outside: 'outside' };

function recordedLabel(active, t) {
  let label = 'inventory.noAssignment';
  if (active) {
    if (active.status === 'returning_to_laundry') label = 'returningToLaundry';
    else if (active.occupancy_source === 'arrival') label = 'dirtyAtLaundry';
    else if (active.status === 'at_client') label = 'left';
    else if (active.released_at || active.status === 'released') label = 'inventory.inTransit';
    else label = 'inUse';
  }
  return [t(`wash.fleet.${label}`), active?.client_name].filter(Boolean).join(' · ');
}

function inventoryErrorMessage(error, t) {
  switch (error?.message) {
    case 'trolley_inventory_changed': return t(`${INVENTORY_KEY}.changed`);
    case 'trolley_inventory_invalid_number': return t(`${INVENTORY_KEY}.numberNotFound`);
    default: return t(`${INVENTORY_KEY}.error`);
  }
}

export default function TrolleyInventoryView({
  inventory,
  activeTrolleyByNo,
  sessionToken,
  canEdit,
  loading,
  loadError,
  historyOpen,
  onRefresh,
  onOpenHistory,
  renderHeader,
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('round');
  const [lookup, setLookup] = useState('');
  const [selectedNo, setSelectedNo] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const lookupRef = useRef(null);
  const pendingScansRef = useRef([]);
  const actionRef = useRef(null);
  // Baza bez funkcji record_trolley_scan (migracja nie uruchomiona): zapis po staremu.
  const legacyRecordRef = useRef(false);

  const round = Array.isArray(inventory?.expected_trolley_nos) ? inventory : null;
  const canRecord = Boolean(round && !round.completed_at && canEdit && !loadError);
  const now = Date.now();
  const rows = round?.trolley_nos.map(no => ({
    no,
    active: activeTrolleyByNo.get(no),
    status: trolleyInventoryScanStatus(no, round, now),
  })) ?? [];
  const selected = rows.find(row => row.no === selectedNo);
  const foundCount = trolleyInventoryFoundCount(round);
  const visibleRows = rows.filter(row => (
    filter === 'all' || (filter === 'round' ? row.status !== 'outside' : row.status === filter)
  ));
  const dateFormat = new Intl.DateTimeFormat(currentLocale(), {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw',
  });
  const formatDate = value => dateFormat.format(new Date(value));

  const focusLookup = () => requestAnimationFrame(() => lookupRef.current?.focus());

  const runRoundAction = async (action) => {
    if (actionRef.current || loadError || !canEdit) return;
    actionRef.current = 'round';
    setBusy('round');
    setError('');
    try {
      if (action === 'start') {
        await startTrolleyInventory(sessionToken, inventory?.id);
        setFilter('round');
        setSelectedNo(null);
        setFeedback(null);
      } else {
        await finishTrolleyInventory(sessionToken, round.id);
      }
      await onRefresh();
      if (action === 'start') focusLookup();
    } catch (error) {
      setError(inventoryErrorMessage(error, t));
      if (error?.message === 'trolley_inventory_changed') await onRefresh();
    } finally {
      actionRef.current = null;
      setBusy(null);
    }
  };

  const recordScanOnServer = async next => {
    if (!legacyRecordRef.current) {
      try {
        const result = await recordTrolleyScan(sessionToken, next.no, 'inventory');
        if (!result?.counted) throw new Error('trolley_inventory_changed');
        return;
      } catch (error) {
        if (!isMissingRpcError(error)) throw error;
        legacyRecordRef.current = true;
      }
    }
    await recordTrolleyInventoryObservation(sessionToken, next.inventoryId, next.no, 'present');
  };

  // Tylko skan ze skanera zapisuje obecność; kolejne skany czekają w kolejce.
  const saveScan = async no => {
    if (!canRecord || actionRef.current === 'round') return;
    pendingScansRef.current.push({ no, inventoryId: round.id });
    setSelectedNo(no);
    setError('');
    if (actionRef.current) return;
    actionRef.current = 'observation';
    setBusy('observation');
    try {
      while (pendingScansRef.current.length) {
        const next = pendingScansRef.current.shift();
        try {
          await recordScanOnServer(next);
          setFeedback(next);
          notifyScan({ kind: 'success', title: formatTrolleyCode(next.no), message: t('scanFeedback.verified') });
        } catch (error) {
          const message = inventoryErrorMessage(error, t);
          setError(message);
          notifyScan({ kind: 'error', title: formatTrolleyCode(next.no), message });
          if (error?.message === 'trolley_inventory_changed') pendingScansRef.current = [];
        }
        if (!pendingScansRef.current.length) await onRefresh();
      }
    } finally {
      actionRef.current = null;
      setBusy(null);
    }
  };

  const isAlreadyVerified = no => (
    round.observations[no]?.status === 'present' && !round.observations[no].movement_since_check
  );

  useBarcodeScanner({
    enabled: canRecord && busy !== 'round' && !historyOpen,
    onScan: (code, event) => {
      event.preventDefault();
      const no = parseTrolleyCode(code);
      if (!no || !round.trolley_nos.includes(no)) {
        const message = t(`${INVENTORY_KEY}.numberNotFound`);
        setError(message);
        notifyScan({ kind: 'error', title: no ? formatTrolleyCode(no) : String(code).trim(), message });
        return;
      }
      if (isAlreadyVerified(no)) {
        setSelectedNo(no);
        setError('');
        // Ponowny skan nie zmienia spisu, ale zapisuje się jako aktywność wózka.
        logTrolleyScan({ sessionToken, trolleyNo: no, source: 'inventory' });
        notifyScan({ kind: 'duplicate', title: formatTrolleyCode(no), message: t('scanFeedback.alreadyVerified') });
        return;
      }
      void saveScan(no);
    },
  });

  // Wpisany ręcznie numer tylko otwiera kartę wózka — nie liczy się do spisu.
  const openTrolley = event => {
    event.preventDefault();
    const no = parseTrolleyCode(lookup);
    if (!no || !round.trolley_nos.includes(no)) {
      setError(t(`${INVENTORY_KEY}.numberNotFound`));
      return;
    }
    setSelectedNo(no);
    setError('');
    setLookup('');
  };

  const showRoundAction = canEdit && inventory !== undefined && !loadError;
  const headerControls = (round || showRoundAction) && (
    <div className="laundry-header-controls">
      {round && (
        <div className="laundry-header-stat" role="status">
          <strong>{t(`${INVENTORY_KEY}.foundCount`, { count: foundCount })}</strong>
          <span>{t(`${INVENTORY_KEY}.${round.completed_at ? 'finishedAt' : 'startedAt'}`, {
            date: formatDate(round.completed_at || round.started_at),
          })}</span>
        </div>
      )}
      {showRoundAction && (
        <div className="transport-page-actions laundry-header-actions">
          <Button
            variant="filled"
            size="md"
            className="transport-page-primary"
            disabled={Boolean(busy)}
            onClick={() => void runRoundAction(canRecord ? 'finish' : 'start')}
          >
            {t(`${INVENTORY_KEY}.${canRecord ? 'finish' : round ? 'newCount' : 'start'}`)}
          </Button>
        </div>
      )}
    </div>
  );

  const detailLines = () => {
    const observation = round.observations[selected.no];
    const clientScan = round.last_client_scans?.[selected.no];
    const lastActivity = round.last_activity_at?.[selected.no];
    const lines = [];
    if (observation?.status === 'present') {
      lines.push({
        key: 'seen',
        text: [
          t(`${INVENTORY_KEY}.seenAt`, { date: formatDate(observation.observed_at) }),
          observation.actor_name,
          t(`${INVENTORY_KEY}.scanSources.${observation.scan_source || 'manual'}`),
        ].filter(Boolean).join(' · '),
      });
    } else if (round.last_seen_at[selected.no]) {
      lines.push({ key: 'last-seen', text: t(`${INVENTORY_KEY}.lastSeen`, { date: formatDate(round.last_seen_at[selected.no]) }) });
    }
    if (clientScan) {
      lines.push({
        key: 'client-scan',
        text: [
          t(`${INVENTORY_KEY}.lastClientScanAt`, { date: formatDate(clientScan.scanned_at) }),
          clientScan.client_name,
          clientScan.actor_name,
          t(`${INVENTORY_KEY}.scanSources.${clientScan.source}`),
        ].filter(Boolean).join(' · '),
      });
    }
    if (selected.status === 'stale') {
      lines.push({
        key: 'stale',
        warning: true,
        text: lastActivity
          ? t(`${INVENTORY_KEY}.noActivitySince`, { date: formatDate(lastActivity) })
          : t(`${INVENTORY_KEY}.noActivityEver`),
      });
    }
    return lines;
  };

  return (
    <>
      {renderHeader(headerControls)}
      <section className="trolley-inventory" aria-label={t(`${INVENTORY_KEY}.pageTitle`)}>
        {(loadError || !round) && (
          <div className="trolley-inventory-summary">
            {loadError && (
              <div className="trolley-inventory-notice" role="alert">
                <p>{t(`${INVENTORY_KEY}.loadError`)}</p>
                <button type="button" className="trolley-inventory-button" onClick={onRefresh}>{t('common.refresh')}</button>
              </div>
            )}
            {!round && !loadError && (
              <p className="trolley-inventory-notice" role="status">
                {t(loading ? 'common.loading' : `${INVENTORY_KEY}.${inventory === undefined ? 'setupMissing' : 'notStarted'}`)}
              </p>
            )}
            {!round && error && <p className="trolley-inventory-error" role="alert">{error}</p>}
          </div>
        )}

        {round && (
          <div className="trolley-inventory-workspace">
            <div className="trolley-inventory-station">
              <form className="trolley-inventory-scanner" onSubmit={openTrolley}>
                <label htmlFor="inventory-lookup">{t(`${INVENTORY_KEY}.lookup`)}</label>
                <div>
                  <ScanBarcode size={20} aria-hidden="true" />
                  <input id="inventory-lookup" ref={lookupRef} type="search" value={lookup} autoComplete="off"
                    onChange={event => setLookup(event.target.value)} />
                  <button type="submit" className="trolley-inventory-button" disabled={!lookup.trim() || busy === 'round'}>
                    {t(`${INVENTORY_KEY}.openTrolley`)}
                  </button>
                </div>
                {canRecord && <p className="trolley-inventory-hint">{t(`${INVENTORY_KEY}.scanOnlyHint`)}</p>}
                <span role="status" className="trolley-inventory-ready" hidden={busy !== 'observation' && !feedback}>
                  {busy === 'observation'
                    ? t('wash.fleet.actions.saving')
                    : feedback && t(`${INVENTORY_KEY}.verified`, { trolley: formatTrolleyCode(feedback.no) })}
                </span>
                {error && <p className="trolley-inventory-error" role="alert">{error}</p>}
              </form>
              {selected && (
                <div className="trolley-inventory-detail">
                  <div className="trolley-inventory-detail-heading">
                    <h3>{formatTrolleyCode(selected.no)}</h3>
                    <button className="trolley-inventory-history" type="button" onClick={() => onOpenHistory(selected.no)}>
                      <History size={16} aria-hidden="true" />
                      {t('wash.fleet.openHistory')}
                    </button>
                  </div>
                  <p className="trolley-inventory-recorded" data-group={selected.status}>
                    {t(`${INVENTORY_KEY}.recorded`, { status: recordedLabel(selected.active, t) })}
                  </p>
                  {detailLines().map(line => (
                    <p key={line.key} className={`trolley-inventory-observed${line.warning ? ' is-warning' : ''}`}>{line.text}</p>
                  ))}
                </div>
              )}
            </div>

            <section className="trolley-inventory-queue" aria-labelledby="inventory-queue-title">
              <header>
                <h3 id="inventory-queue-title">{t(`${INVENTORY_KEY}.queue`)}</h3>
                <button type="button" className="trolley-inventory-button" aria-pressed={filter === 'all'}
                  onClick={() => setFilter(filter === 'all' ? 'round' : 'all')}>{t('wash.fleet.showAll')}</button>
              </header>
              <div className="trolley-inventory-filters" role="group" aria-label={t('wash.fleet.filterLabel')}>
                {Object.entries(FILTERS).map(([key, { Icon, label }]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={filter === key}
                    title={key === 'stale' ? t(`${INVENTORY_KEY}.staleHint`, { days: TROLLEY_STALE_DAYS }) : undefined}
                    onClick={() => setFilter(filter === key ? 'round' : key)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <strong>{rows.filter(row => row.status === key).length}</strong>
                    <span>{t(`${INVENTORY_KEY}.${label}`)}</span>
                  </button>
                ))}
              </div>
              {visibleRows.length ? (
                <ul className="trolley-inventory-list">
                  {visibleRows.map(row => (
                    <li key={row.no}>
                      <button type="button" aria-pressed={selectedNo === row.no} onClick={() => {
                        setSelectedNo(row.no);
                        setError('');
                      }}>
                        <strong>{formatTrolleyCode(row.no)}</strong>
                        <span className="trolley-inventory-list-location">{recordedLabel(row.active, t)}</span>
                        <span className="trolley-inventory-row-status" data-group={row.status}>{t(`${INVENTORY_KEY}.${ROW_LABELS[row.status]}`)}</span>
                        <ChevronRight className="trolley-inventory-row-arrow" size={16} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="trolley-inventory-ready">{t(`${INVENTORY_KEY}.noMatches`)}</p>}
            </section>
          </div>
        )}
      </section>
    </>
  );
}
