import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronRight, Clock3, History, ScanBarcode } from 'lucide-react';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { currentLocale } from '../lib/dateUtils';
import { recordTrolleyScan } from '../lib/laundryRpc';
import { formatTrolleyCode, parseTrolleyCode } from '../lib/trolleyCodes';
import { notifyScan } from '../lib/scanFeedback';
import { TROLLEY_STALE_DAYS, trolleyInventoryFoundCount, trolleyInventoryScanStatus } from '../lib/trolleyOccupancy';
import './TrolleyInventoryView.css';

const INVENTORY_KEY = 'wash.fleet.inventory';
// Spis opiera się wyłącznie na skanach: Widziane / Niepotwierdzone / Do wyjaśnienia.
const FILTERS = {
  present: { label: 'seen', Icon: Check },
  review: { label: 'review', Icon: ScanBarcode },
  stale: { label: 'issues', Icon: Clock3 },
};
const ROW_LABELS = { present: 'seenRow', review: 'unconfirmed', stale: 'staleRow' };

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
  const [filter, setFilter] = useState('all');
  const [lookup, setLookup] = useState('');
  const [selectedNo, setSelectedNo] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const pendingScansRef = useRef([]);
  const savingScans = useRef(false);

  const continuous = inventory?.mode === 'continuous';
  const canRecord = continuous && canEdit && !loadError;
  const now = Date.now();
  const rows = continuous ? inventory.trolley_nos.map(no => ({
    no,
    active: activeTrolleyByNo.get(no),
    status: trolleyInventoryScanStatus(no, inventory, now),
  })) : [];
  const selected = rows.find(row => row.no === selectedNo);
  const foundCount = trolleyInventoryFoundCount(inventory, now);
  const visibleRows = filter === 'all' ? rows : rows.filter(row => row.status === filter);
  const dateFormat = new Intl.DateTimeFormat(currentLocale(), {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw',
  });
  const formatDate = value => dateFormat.format(new Date(value));

  const saveScan = async no => {
    pendingScansRef.current.push(no);
    setSelectedNo(no);
    setError('');
    if (savingScans.current) return;
    savingScans.current = true;
    setScanning(true);
    try {
      while (pendingScansRef.current.length) {
        const next = pendingScansRef.current.shift();
        try {
          await recordTrolleyScan(sessionToken, next, 'inventory');
          setFeedback(next);
          notifyScan({ kind: 'success', title: formatTrolleyCode(next), message: t('scanFeedback.verified') });
        } catch (error) {
          const key = error.message === 'trolley_inventory_invalid_number' ? 'numberNotFound' : 'error';
          const message = t(`${INVENTORY_KEY}.${key}`);
          setError(message);
          notifyScan({ kind: 'error', title: formatTrolleyCode(next), message });
        }
        if (!pendingScansRef.current.length) await onRefresh();
      }
    } finally {
      savingScans.current = false;
      setScanning(false);
    }
  };

  useBarcodeScanner({
    enabled: canRecord && !historyOpen,
    onScan: (code, event) => {
      event.preventDefault();
      const no = parseTrolleyCode(code);
      if (!no || !inventory.trolley_nos.includes(no)) {
        const message = t(`${INVENTORY_KEY}.numberNotFound`);
        setError(message);
        notifyScan({ kind: 'error', title: no ? formatTrolleyCode(no) : String(code).trim(), message });
        return;
      }
      void saveScan(no);
    },
  });

  // Wpisany ręcznie numer tylko otwiera kartę wózka — nie liczy się do spisu.
  const openTrolley = event => {
    event.preventDefault();
    const no = parseTrolleyCode(lookup);
    if (!no || !inventory.trolley_nos.includes(no)) {
      setError(t(`${INVENTORY_KEY}.numberNotFound`));
      return;
    }
    setSelectedNo(no);
    setError('');
    setLookup('');
  };

  const headerControls = continuous && (
    <div className="laundry-header-controls">
      <div className="laundry-header-stat" role="status">
        <strong>{t(`${INVENTORY_KEY}.foundCount`, { count: foundCount })}</strong>
        <span>{inventory.confirmation_since
          ? t(`${INVENTORY_KEY}.sinceReset`, { date: formatDate(inventory.confirmation_since) })
          : t(`${INVENTORY_KEY}.continuous`)}</span>
      </div>
    </div>
  );

  const detailLines = () => {
    const laundryScan = inventory.last_laundry_scans?.[selected.no];
    const clientScan = inventory.last_client_scans?.[selected.no];
    const lastActivity = inventory.last_activity_at?.[selected.no];
    const lastSeen = inventory.last_seen_at?.[selected.no];
    const lines = [];
    if (laundryScan) {
      lines.push({
        key: 'laundry-scan',
        text: [
          t(`${INVENTORY_KEY}.lastLaundryScanAt`, { date: formatDate(laundryScan.scanned_at) }),
          laundryScan.actor_name,
          t(`${INVENTORY_KEY}.scanSources.${laundryScan.source}`),
        ].filter(Boolean).join(' · '),
      });
    } else if (lastSeen) {
      lines.push({ key: 'last-seen', text: t(`${INVENTORY_KEY}.lastSeen`, { date: formatDate(lastSeen) }) });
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
    if (inventory.packing_holds?.includes(selected.no)) {
      lines.push({ key: 'missing', warning: true, text: t(`${INVENTORY_KEY}.missingHold`) });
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
        {(loadError || !continuous) && (
          <div className="trolley-inventory-summary">
            {loadError && (
              <div className="trolley-inventory-notice" role="alert">
                <p>{t(`${INVENTORY_KEY}.loadError`)}</p>
                <button type="button" className="trolley-inventory-button" onClick={onRefresh}>{t('common.refresh')}</button>
              </div>
            )}
            {!continuous && !loadError && (
              <p className="trolley-inventory-notice" role="status">
                {t(loading ? 'common.loading' : `${INVENTORY_KEY}.setupMissing`)}
              </p>
            )}
          </div>
        )}

        {continuous && (
          <div className="trolley-inventory-workspace">
            <div className="trolley-inventory-station">
              <form className="trolley-inventory-scanner" onSubmit={openTrolley}>
                <label htmlFor="inventory-lookup">{t(`${INVENTORY_KEY}.lookup`)}</label>
                <div>
                  <ScanBarcode size={20} aria-hidden="true" />
                  <input id="inventory-lookup" type="search" value={lookup} autoComplete="off"
                    onChange={event => setLookup(event.target.value)} />
                  <button type="submit" className="trolley-inventory-button" disabled={!lookup.trim()}>
                    {t(`${INVENTORY_KEY}.openTrolley`)}
                  </button>
                </div>
                {canRecord && <p className="trolley-inventory-hint">{t(`${INVENTORY_KEY}.scanOnlyHint`)}</p>}
                <span role="status" className="trolley-inventory-ready" hidden={!scanning && !feedback}>
                  {scanning
                    ? t('wash.fleet.actions.saving')
                    : feedback && t(`${INVENTORY_KEY}.verified`, { trolley: formatTrolleyCode(feedback) })}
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
                {filter !== 'all' && (
                  <button type="button" className="trolley-inventory-button" onClick={() => setFilter('all')}>{t('wash.fleet.showAll')}</button>
                )}
              </header>
              <div className="trolley-inventory-filters" role="group" aria-label={t('wash.fleet.filterLabel')}>
                {Object.entries(FILTERS).map(([key, { Icon, label }]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={filter === key}
                    title={key === 'stale' ? t(`${INVENTORY_KEY}.staleHint`, { days: TROLLEY_STALE_DAYS }) : undefined}
                    onClick={() => setFilter(filter === key ? 'all' : key)}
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
