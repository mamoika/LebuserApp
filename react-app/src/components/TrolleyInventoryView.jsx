import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@holakirr/snow-ui';
import { Check, ChevronRight, History, ScanBarcode, ShieldAlert } from 'lucide-react';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { currentLocale } from '../lib/dateUtils';
import { finishTrolleyInventory, recordTrolleyInventoryObservation, startTrolleyInventory } from '../lib/laundryRpc';
import { formatTrolleyCode, parseTrolleyCode } from '../lib/trolleyCodes';
import { notifyScan } from '../lib/scanFeedback';
import { trolleyInventoryFoundCount, trolleyInventoryRoundStatus } from '../lib/trolleyOccupancy';
import './TrolleyInventoryView.css';

const INVENTORY_KEY = 'wash.fleet.inventory';
const FILTERS = {
  present: { label: 'seen', Icon: Check },
  review: { label: 'review', Icon: ScanBarcode },
  issues: { label: 'issues', Icon: ShieldAlert },
};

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
    case 'trolley_inventory_not_expected': return t(`${INVENTORY_KEY}.notExpected`);
    case 'trolley_inventory_invalid_number': return t(`${INVENTORY_KEY}.numberNotFound`);
    default: return t(`${INVENTORY_KEY}.error`);
  }
}

export default function TrolleyInventoryView({
  inventory,
  activeTrolleyByNo,
  sessionToken,
  canEdit,
  canCorrect,
  loading,
  loadError,
  historyOpen,
  onRefresh,
  onOpenHistory,
  renderHeader,
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('round');
  const [scan, setScan] = useState('');
  const [selectedNo, setSelectedNo] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const scanRef = useRef(null);
  const pendingScansRef = useRef([]);
  const actionRef = useRef(null);

  const round = Array.isArray(inventory?.expected_trolley_nos) ? inventory : null;
  const canRecord = Boolean(round && !round.completed_at && canEdit && !loadError);
  const rows = round?.trolley_nos.map(no => {
    const active = activeTrolleyByNo.get(no);
    const status = trolleyInventoryRoundStatus(no, active, round);
    return { no, active, status };
  }) ?? [];
  const matchesFilter = (row, key) => {
    if (key === 'present') return row.status === 'present' || row.status === 'conflict';
    if (key === 'issues') return row.status === 'missing' || row.status === 'conflict';
    return row.status === key;
  };
  const selected = rows.find(row => row.no === selectedNo);
  const foundCount = trolleyInventoryFoundCount(round);
  const visibleRows = rows.filter(row => (
    filter === 'all' || (filter === 'round' ? row.status !== 'outside' : matchesFilter(row, filter))
  ));
  const dateFormat = new Intl.DateTimeFormat(currentLocale(), {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw',
  });

  const focusScan = () => requestAnimationFrame(() => scanRef.current?.focus());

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
      if (action === 'start') focusScan();
    } catch (error) {
      setError(inventoryErrorMessage(error, t));
      if (error?.message === 'trolley_inventory_changed') await onRefresh();
    } finally {
      actionRef.current = null;
      setBusy(null);
    }
  };

  // fromScan: skan lub wpisany numer — wtedy dźwięk i komunikat na środku ekranu.
  const saveObservation = async (no, status, fromScan = false) => {
    if (!canRecord || actionRef.current === 'round') return;
    pendingScansRef.current.push({ no, status, inventoryId: round.id, fromScan });
    setSelectedNo(no);
    setScan('');
    setError('');
    if (actionRef.current) return;
    actionRef.current = 'observation';
    setBusy('observation');
    try {
      while (pendingScansRef.current.length) {
        const next = pendingScansRef.current.shift();
        try {
          await recordTrolleyInventoryObservation(sessionToken, next.inventoryId, next.no, next.status);
          setFeedback(next);
          if (next.fromScan) notifyScan({ kind: 'success', title: formatTrolleyCode(next.no), message: t('scanFeedback.verified') });
        } catch (error) {
          const message = inventoryErrorMessage(error, t);
          setError(message);
          if (next.fromScan) notifyScan({ kind: 'error', title: formatTrolleyCode(next.no), message });
          if (error?.message === 'trolley_inventory_changed') pendingScansRef.current = [];
        }
        if (!pendingScansRef.current.length) await onRefresh();
      }
    } finally {
      actionRef.current = null;
      setBusy(null);
    }
  };

  const readTrolleyNumber = input => {
    const no = parseTrolleyCode(input);
    if (no && round.trolley_nos.includes(no)) return no;
    const message = t(`${INVENTORY_KEY}.numberNotFound`);
    setError(message);
    notifyScan({ kind: 'error', title: no ? formatTrolleyCode(no) : String(input).trim(), message });
    return null;
  };

  const isAlreadyVerified = no => (
    round.observations[no]?.status === 'present' && !round.observations[no].movement_since_check
  );

  // Skan / wpisany numer w trakcie liczenia: już potwierdzony wózek nie jest
  // zapisywany drugi raz (jak wyszarzony przycisk „Jest”), tylko sygnalizowany.
  const recordScan = no => {
    if (isAlreadyVerified(no)) {
      setSelectedNo(no);
      setScan('');
      setError('');
      notifyScan({ kind: 'duplicate', title: formatTrolleyCode(no), message: t('scanFeedback.alreadyVerified') });
      return;
    }
    void saveObservation(no, 'present', true);
  };

  useBarcodeScanner({
    enabled: canRecord && busy !== 'round' && !historyOpen,
    onScan: (code, event) => {
      const no = readTrolleyNumber(code);
      if (!no) return;
      event.preventDefault();
      recordScan(no);
    },
  });

  const showRoundAction = canEdit && inventory !== undefined && !loadError;
  const headerControls = (round || showRoundAction) && (
    <div className="laundry-header-controls">
      {round && (
        <div className="laundry-header-stat" role="status">
          <strong>{t(`${INVENTORY_KEY}.foundCount`, { count: foundCount })}</strong>
          <span>{t(`${INVENTORY_KEY}.${round.completed_at ? 'finishedAt' : 'startedAt'}`, {
            date: dateFormat.format(new Date(round.completed_at || round.started_at)),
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
              <form className="trolley-inventory-scanner" onSubmit={event => {
                event.preventDefault();
                const no = readTrolleyNumber(scan);
                if (!no) return;
                if (canRecord) recordScan(no);
                else {
                  setSelectedNo(no);
                  setError('');
                  setScan('');
                }
              }}>
                <label htmlFor="inventory-scan">{t(`${INVENTORY_KEY}.${canRecord ? 'scan' : 'lookup'}`)}</label>
                <div>
                  <ScanBarcode size={20} aria-hidden="true" />
                  <input id="inventory-scan" ref={scanRef} type="search" value={scan} autoComplete="off"
                    onChange={event => setScan(event.target.value)} />
                  <button type="submit" className="trolley-inventory-button" disabled={!scan.trim() || busy === 'round'}>
                    {t(`${INVENTORY_KEY}.${canRecord ? 'isHere' : 'openTrolley'}`)}
                  </button>
                </div>
                <span role="status" className="trolley-inventory-ready" hidden={busy !== 'observation' && !feedback}>
                  {busy === 'observation' ? t('wash.fleet.actions.saving') : feedback && t(
                    `${INVENTORY_KEY}.${feedback.status === 'missing' ? 'markedMissing' : 'verified'}`,
                    { trolley: formatTrolleyCode(feedback.no) },
                  )}
                </span>
                {error && <p className="trolley-inventory-error" role="alert">{error}</p>}
              </form>
              {selected && (
                <div className="trolley-inventory-detail">
                  <div className="trolley-inventory-detail-heading">
                    <h3>{formatTrolleyCode(selected.no)}</h3>
                    <button className="trolley-inventory-history" type="button" onClick={() => onOpenHistory(selected.no)}>
                      <History size={16} aria-hidden="true" />
                      {t(selected.status === 'conflict' && canCorrect ? `${INVENTORY_KEY}.reviewAssignment` : 'wash.fleet.openHistory')}
                    </button>
                  </div>
                  <p className="trolley-inventory-recorded" data-group={selected.status}>
                    {t(`${INVENTORY_KEY}.recorded`, { status: recordedLabel(selected.active, t) })}
                  </p>
                  {round.last_seen_at[selected.no] && <p className="trolley-inventory-observed">
                    {t(`${INVENTORY_KEY}.lastSeen`, { date: dateFormat.format(new Date(round.last_seen_at[selected.no])) })}
                  </p>}
                  {selected.status === 'missing' && <p className="trolley-inventory-observed">
                    {t(`${INVENTORY_KEY}.missing`)} · {dateFormat.format(new Date(round.observations[selected.no].observed_at))}
                  </p>}
                  {canRecord && (
                    <div className="trolley-inventory-actions">
                      <button type="button" className="trolley-inventory-button is-primary"
                        disabled={Boolean(busy) || (round.observations[selected.no]?.status === 'present' && !round.observations[selected.no].movement_since_check)}
                        onClick={() => void saveObservation(selected.no, 'present')}>{t(`${INVENTORY_KEY}.isHere`)}</button>
                      {round.expected_trolley_nos.includes(selected.no) && (
                        <button type="button" className="trolley-inventory-button"
                          disabled={Boolean(busy) || (selected.status === 'missing' && round.packing_holds.includes(selected.no))}
                          onClick={() => void saveObservation(selected.no, 'missing')}>{t(`${INVENTORY_KEY}.missing`)}</button>
                      )}
                    </div>
                  )}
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
                  <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(filter === key ? 'round' : key)}>
                    <Icon size={15} aria-hidden="true" />
                    <strong>{rows.filter(row => matchesFilter(row, key)).length}</strong>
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
                        <span className="trolley-inventory-row-status" data-group={row.status}>{t(
                          `${INVENTORY_KEY}.${row.status === 'present' ? 'seenRow' : row.status === 'review' ? 'unconfirmed' : row.status}`,
                        )}</span>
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
