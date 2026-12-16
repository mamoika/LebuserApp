import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Search, X } from 'lucide-react';
import { useBarcodeScanner } from '../../../hooks/useBarcodeScanner';
import { useLaundryWorkflow } from '../../../hooks/useLaundryWorkflow';
import { notifyScan } from '../../../lib/scanFeedback';
import { buildTrolleyOccupancy, canUseFreeTrolley } from '../../../lib/trolleyOccupancy';
import { formatTrolleyCode, parseTrolleyCode } from '../../../lib/trolleyCodes';
import CourseSheet from '../CourseSheet';
import '../../modals/ArrivalTrolleyPicker.css';
import './PlannedPickupSheet.css';

function PickupTrolleys({ group, workflow, busy, onConfirm, refresh }) {
  const { t } = useTranslation();
  const searchRef = useRef(null);
  const gridRef = useRef(null);
  const currentPacked = useMemo(() => {
    const pending = new Set(group.pendingIds);
    return (workflow.trolleys || []).filter(cycle => !cycle.returned_at
      && ['packed', 'released'].includes(cycle.status)
      && cycle.load_kind !== 'empty_transfer' && /^\d+$/.test(cycle.trolley_no?.trim())
      && cycle.entry_ids?.some(id => pending.has(id)));
  }, [group.pendingIds, workflow.trolleys]);
  const [packed] = useState(currentPacked);
  const [selected, setSelected] = useState(() => packed.map(cycle => cycle.trolley_no.trim()));
  const [filter, setFilter] = useState('packed');
  const [query, setQuery] = useState('');
  const [scanError, setScanError] = useState('');

  const packedByNo = new Map(packed.map(cycle => [cycle.trolley_no.trim(), cycle]));
  const currentIds = new Set(currentPacked.map(cycle => cycle.id));
  const packedChanged = packed.length !== currentPacked.length || packed.some(cycle => !currentIds.has(cycle.id));
  const { numbers, occupancy } = useMemo(() => {
    const fleetSize = Number(workflow.trolley_count) || 25;
    const configured = Array.from({ length: fleetSize }, (_, index) => String(index + 1));
    const numbers = [...new Set([...configured, ...packed.map(cycle => cycle.trolley_no.trim())])]
      .sort((a, b) => Number(a) - Number(b));
    return { numbers, occupancy: buildTrolleyOccupancy(workflow.trolleys, workflow.arrival_reservations) };
  }, [packed, workflow]);

  const available = new Set(numbers.filter(no => packedByNo.has(no)
    || canUseFreeTrolley(no, occupancy.get(no), workflow.trolley_inventory)));
  const addedUnavailable = selected.some(no => !available.has(no));
  const left = packed.filter(cycle => !selected.includes(cycle.trolley_no.trim()));
  const search = query.trim().toLowerCase();
  const searchNo = parseTrolleyCode(search);
  const filterNumbers = filter === 'packed' ? numbers.filter(no => packedByNo.has(no)) : numbers;
  const visible = filterNumbers.filter(no => (
    !search || formatTrolleyCode(no).toLowerCase().includes(search) || (searchNo && no.includes(searchNo))
  ));

  const updateFilter = value => {
    setFilter(value);
    setScanError('');
    gridRef.current?.scrollTo(0, 0);
  };

  const unavailableMessage = no => {
    const trolley = formatTrolleyCode(no);
    const client = occupancy.get(no)?.client_name;
    return client
      ? t('entry.trolleyBusy', { no: trolley, client })
      : t('wash.fleet.inventory.unavailable', { trolley });
  };

  const toggle = no => {
    setScanError('');
    setSelected(current => current.includes(no) ? current.filter(item => item !== no) : [...current, no]);
  };

  const selectNumber = (code, fromScanner = false) => {
    const no = parseTrolleyCode(code);
    const trolley = no ? formatTrolleyCode(no) : undefined;
    let message;
    if (!no || !numbers.includes(no)) {
      message = t('entry.trolleyScanUnknown', { code });
    } else if (!available.has(no) && !selected.includes(no)) {
      message = unavailableMessage(no);
    } else if (!filterNumbers.includes(no)) {
      message = t('course.planning.pickupExtraTrolleyHint');
    }
    if (message) {
      setScanError(message);
      if (fromScanner) notifyScan({ kind: 'error', title: trolley, message });
      return;
    }
    const removing = selected.includes(no);
    toggle(no);
    setQuery('');
    if (fromScanner) notifyScan({
      kind: removing ? 'removed' : 'success',
      title: trolley,
      message: t(removing ? 'scanFeedback.removed' : 'scanFeedback.added'),
    });
  };

  useBarcodeScanner({
    enabled: !busy && !packedChanged,
    onScan: (code, event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      selectNumber(code, true);
    },
  });

  const tabs = [
    ['packed', t('course.planning.pickupPackedCount', { count: packed.length })],
    ['all', t('entry.trolleyAllCount', { count: numbers.length })],
  ];

  return (
    <>
      <div className="live-trolley-picker-toolbar">
        <div className="live-trolley-search-box">
          <Search size={16} className="live-trolley-search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className="live-trolley-search-input"
            placeholder={t('entry.trolleySearchPlaceholder')}
            aria-label={t('entry.trolleySearchPlaceholder')}
            value={query}
            disabled={busy}
            onChange={event => {
                setQuery(event.target.value);
              setScanError('');
                gridRef.current?.scrollTo(0, 0);
            }}
            onKeyDown={event => {
              if (!event.defaultPrevented && event.key === 'Enter' && search && !packedChanged) {
                event.preventDefault();
                selectNumber(search);
              }
            }}
          />
          {query && (
            <button type="button" className="live-trolley-search-clear" disabled={busy} aria-label={t('entry.trolleyClearSearch')} onClick={() => {
              setQuery('');
              setScanError('');
              searchRef.current?.focus();
            }}>
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="live-trolley-filter-chips" role="group" aria-label={t('entry.trolleyFilters')}>
          {tabs.map(([value, label]) => (
            <button key={value} type="button" className="live-trolley-chip" aria-pressed={filter === value} onClick={() => updateFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        {packedChanged ? (
          <div className="live-trolley-picker-error" role="alert">
            <p>{t('course.planning.pickupTrolleysChanged')}</p>
            <button type="button" className="live-trolley-picker-link" onClick={refresh} disabled={busy}>{t('common.refresh')}</button>
          </div>
        ) : (addedUnavailable || scanError) && (
          <p className="live-trolley-picker-error" role="alert">{addedUnavailable ? t('entry.trolleySelectionChanged') : scanError}</p>
        )}
      </div>
      <div className="live-trolley-picker-selection">
        <div className="live-trolley-selection-title" aria-live="polite">
          <span>{t('entry.trolleySelectedCount', { count: selected.length })}</span>
          {left.length > 0 && <span>{t('course.planning.pickupLeftCount', { count: left.length })}</span>}
        </div>
        {selected.length > 0 && (
          <div className="live-trolley-selection-list">
            {selected.map(no => {
              const code = formatTrolleyCode(no);
              return (
                <button key={no} type="button" className="live-trolley-selection-chip" disabled={busy || packedChanged} aria-label={t('entry.trolleyRemove', { no: code })} onClick={event => {
                  toggle(no);
                  if (event.detail === 0) searchRef.current?.focus();
                }}>
                  {code}
                  <X size={13} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="live-trolley-picker-content" ref={gridRef}>
        {visible.length > 0 ? (
          <div className="live-arrival-trolley-grid" role="group" aria-label={t('entry.trolleys')}>
            {visible.map(no => {
              const taking = selected.includes(no);
              const selectable = available.has(no);
              const state = !selectable ? 'busy' : taking ? 'selected' : 'free';
              const label = !selectable ? unavailableMessage(no)
                : t('course.planning.pickupTakeAria', { trolley: formatTrolleyCode(no) });
              return (
                <button key={no} type="button" className={`live-arrival-trolley-cell is-${state}`}
                  aria-pressed={taking} aria-label={label} title={label}
                  disabled={busy || packedChanged || (!selectable && !taking)} onClick={() => toggle(no)}>
                  {taking && <Check size={14} aria-hidden="true" />}
                  {no}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="live-trolley-picker-note" role="status">
            {t(filter === 'packed' && !packed.length ? 'course.planning.pickupNoPackedTrolleys' : 'entry.trolleyNoSearchResults')}
          </p>
        )}
      </div>
      <footer className="live-trolley-picker-footer">
        <button type="button" className="live-trolley-picker-clear-btn" disabled={busy || packedChanged || !selected.length} onClick={event => {
          setSelected([]);
          setScanError('');
          if (event.detail === 0) searchRef.current?.focus({ preventScroll: true });
        }}>
          {t('common.clear')}
        </button>
        <button type="button" className="live-trolley-picker-save-btn" disabled={busy || packedChanged || addedUnavailable} onClick={() => onConfirm({
          packedCycleIds: packed.map(cycle => cycle.id),
          leftCycleIds: left.map(cycle => cycle.id),
          addedTrolleyNos: selected.filter(no => !packedByNo.has(no)),
        })}>
          {t(busy ? 'common.saving' : selected.length ? 'course.planning.pickupConfirm' : 'course.planning.pickupConfirmWithoutTrolley')}
        </button>
      </footer>
    </>
  );
}

export default function PlannedPickupSheet({ group, sessionToken, busy, onClose, onConfirm }) {
  const { t } = useTranslation();
  const titleId = useId();
  const { data: workflow, error, refresh } = useLaundryWorkflow(sessionToken);
  const [revision, setRevision] = useState(0);
  const refreshSelection = async () => {
    await refresh();
    setRevision(current => current + 1);
  };

  return (
    <CourseSheet
      titleId={titleId}
      onClose={onClose}
      busy={busy}
      className="live-trolley-picker-sheet planned-pickup-sheet"
      overlayClassName="live-trolley-picker-overlay"
      header={(
        <header className="live-trolley-picker-header">
          <div>
            <h2 id={titleId} className="live-trolley-picker-title">{t('course.planning.pickupTitle')}</h2>
            <p className="live-trolley-picker-subtitle">{group.client_name}</p>
          </div>
          <button type="button" className="live-trolley-picker-close" disabled={busy} onClick={onClose} aria-label={t('common.close')}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
      )}
    >
      {workflow && !error ? (
        <PickupTrolleys key={revision} group={group} workflow={workflow} busy={busy} onConfirm={onConfirm} refresh={refreshSelection} />
      ) : (
        <div className="live-trolley-picker-content">
          {error ? (
            <div className="live-trolley-picker-error" role="alert">
              <p>{t('entry.trolleyAvailabilityError')}</p>
              <button type="button" className="live-trolley-picker-link" onClick={refreshSelection}>{t('common.refresh')}</button>
            </div>
          ) : <p className="live-trolley-picker-note" role="status">{t('entry.trolleyLoading')}</p>}
        </div>
      )}
    </CourseSheet>
  );
}
