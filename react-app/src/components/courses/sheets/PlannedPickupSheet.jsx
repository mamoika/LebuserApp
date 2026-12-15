import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Plus, Search, ShoppingCart, Truck, X } from 'lucide-react';
import { useLaundryWorkflow } from '../../../hooks/useLaundryWorkflow';
import { buildTrolleyOccupancy, canUseFreeTrolley } from '../../../lib/trolleyOccupancy';
import { formatTrolleyCode, parseTrolleyCode } from '../../../lib/trolleyCodes';
import CourseSheet from '../CourseSheet';
import './PlannedPickupSheet.css';

function FreeTrolleyPicker({ choices, disabled, onAdd, triggerRef }) {
  const { t } = useTranslation();
  const panelId = useId();
  const searchRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const numberQuery = parseTrolleyCode(search);
  const matches = choices.filter(number => (
    !search || formatTrolleyCode(number).toLowerCase().includes(search)
    || (numberQuery && number.includes(numberQuery))
  ));

  const closePicker = () => {
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  return (
    <div className="planned-pickup-picker" onKeyDown={event => {
      if (event.key === 'Escape' && open && !disabled) {
        event.stopPropagation();
        closePicker();
      }
    }}>
      <button
        ref={triggerRef}
        type="button"
        className="planned-pickup-add"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        disabled={disabled}
        aria-disabled={(!open && choices.length === 0) || undefined}
        onClick={() => {
          if (open) {
            closePicker();
          } else if (choices.length) {
            setOpen(true);
            requestAnimationFrame(() => searchRef.current?.focus());
          }
        }}
      >
        <Plus size={18} aria-hidden="true" />
        <span>{t(choices.length || open ? 'course.planning.pickupAddTrolley' : 'course.planning.pickupNoFree')}</span>
        {(open || choices.length > 0) && <ChevronDown size={16} aria-hidden="true" />}
      </button>
      {open && (
        <div id={panelId} className="planned-pickup-picker-panel">
          <div className="planned-pickup-search">
            <Search size={16} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              inputMode="numeric"
              autoComplete="off"
              aria-label={t('course.sheets.delivery.searchPlaceholder')}
              placeholder={t('course.sheets.delivery.searchPlaceholder')}
              value={query}
              disabled={disabled}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
          {matches.length > 0 ? (
            <ul className="planned-pickup-picker-list" aria-label={t('course.planning.pickupSelectFree')}>
              {matches.map(number => (
                <li key={number}>
                  <button type="button" disabled={disabled} onClick={() => {
                    onAdd(number);
                    closePicker();
                  }}>
                    {formatTrolleyCode(number)}
                    <Plus size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="planned-pickup-empty" role="status">
              {t(choices.length ? 'course.sheets.delivery.noSearchResults' : 'course.planning.pickupNoFree')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function PickupTrolleys({ group, workflow, busy, onClose, onConfirm, refresh }) {
  const { t } = useTranslation();
  const listId = useId();
  const addButtonRef = useRef(null);
  const pendingIds = useMemo(() => new Set(group.pendingIds), [group.pendingIds]);
  const currentTrolleys = useMemo(() => (workflow.trolleys || [])
    .filter(cycle => !cycle.returned_at && ['packed', 'released'].includes(cycle.status)
      && cycle.load_kind !== 'empty_transfer' && /^\d+$/.test(cycle.trolley_no?.trim())
      && cycle.entry_ids?.some(id => pendingIds.has(id)))
    .sort((a, b) => Number(a.trolley_no) - Number(b.trolley_no)), [pendingIds, workflow.trolleys]);
  const [packedTrolleys] = useState(currentTrolleys);
  const [left, setLeft] = useState([]);
  const [added, setAdded] = useState([]);
  const available = useMemo(() => {
    const occupied = buildTrolleyOccupancy(workflow.trolleys, workflow.arrival_reservations);
    return Array.from({ length: Number(workflow.trolley_count) || 25 }, (_, i) => String(i + 1))
      .filter(no => canUseFreeTrolley(no, occupied.get(no), workflow.trolley_inventory));
  }, [workflow]);
  const packedChanged = packedTrolleys.length !== currentTrolleys.length
    || packedTrolleys.some((cycle, i) => cycle.id !== currentTrolleys[i]?.id);
  const addedUnavailable = added.some(number => !available.includes(number));
  const choices = available.filter(number => !added.includes(number));
  const travelCount = packedTrolleys.length - left.length + added.length;

  return (
    <>
      <div className="planned-pickup-body">
        <section aria-labelledby={listId} className="planned-pickup-selection">
          <h3 id={listId}>{t('course.planning.pickupTrolleysTitle')}</h3>
          <FreeTrolleyPicker
            choices={choices}
            disabled={busy || packedChanged}
            onAdd={number => setAdded(current => [...current, number])}
            triggerRef={addButtonRef}
          />
          {packedTrolleys.length + added.length > 0 ? (
            <ul className="planned-pickup-trolleys">
              {packedTrolleys.map(cycle => {
                const code = formatTrolleyCode(cycle.trolley_no);
                const taking = !left.includes(cycle.id);
                return (
                  <li key={cycle.id}>
                    <label className="planned-pickup-trolley" data-taking={taking}>
                      <span className="planned-pickup-cart-icon"><ShoppingCart size={18} aria-hidden="true" /></span>
                      <span className="planned-pickup-cart-copy">
                        <strong>{code}</strong>
                        <small>{t(taking ? 'course.planning.pickupTake' : 'course.planning.pickupKeepAtLaundry')}</small>
                      </span>
                      <input
                        className="sr-only"
                        type="checkbox"
                        aria-label={t('course.planning.pickupTakeAria', { trolley: code })}
                        checked={taking}
                        disabled={busy || packedChanged}
                        onChange={event => {
                          const take = event.target.checked;
                          setLeft(current => take ? current.filter(id => id !== cycle.id) : [...current, cycle.id]);
                        }}
                      />
                      <span className="planned-pickup-check" aria-hidden="true">{taking && <Check size={14} strokeWidth={2.75} />}</span>
                    </label>
                  </li>
                );
              })}
              {added.map(number => {
                const code = formatTrolleyCode(number);
                return (
                  <li key={number} className="planned-pickup-trolley" data-taking="true">
                    <span className="planned-pickup-cart-icon"><ShoppingCart size={18} aria-hidden="true" /></span>
                    <span className="planned-pickup-cart-copy">
                      <strong>{code}</strong>
                      <small>{t(available.includes(number) ? 'course.planning.pickupExtraTrolley' : 'course.planning.pickupUnavailableTrolley')}</small>
                    </span>
                    <button
                      type="button"
                      className="planned-pickup-remove"
                      disabled={busy}
                      onClick={() => {
                        setAdded(current => current.filter(item => item !== number));
                        addButtonRef.current?.focus();
                      }}
                      aria-label={t('course.planning.pickupRemoveTrolley', { trolley: code })}
                    >
                      <X size={17} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="planned-pickup-empty">{t('course.planning.noTrolley')}</p>}
        </section>

        {packedChanged && (
          <div className="planned-pickup-warning" role="alert">
            <p>{t('course.planning.pickupTrolleysChanged')}</p>
            <button type="button" className="driver-tool-btn" onClick={refresh} disabled={busy}>{t('common.refresh')}</button>
          </div>
        )}
        {addedUnavailable && <p className="planned-pickup-warning" role="alert">{t('entry.trolleySelectionChanged')}</p>}
      </div>
      <footer className="planned-pickup-footer">
        <div className="planned-pickup-summary" aria-live="polite">
          <Truck size={17} aria-hidden="true" />
          <strong>{t('course.planning.pickupTravelCount', { count: travelCount })}</strong>
          {left.length > 0 && <span>{t('course.planning.pickupLeftCount', { count: left.length })}</span>}
        </div>
        <div className="planned-pickup-actions">
          <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button
            type="button"
            className="ap-btn ap-btn-primary"
            disabled={busy || packedChanged || addedUnavailable}
            onClick={() => onConfirm({ packedCycleIds: packedTrolleys.map(cycle => cycle.id), leftCycleIds: left, addedTrolleyNos: added })}
          >
            {t(busy ? 'common.saving' : 'course.planning.pickupConfirm')}
          </button>
        </div>
      </footer>
    </>
  );
}

export default function PlannedPickupSheet({ group, sessionToken, busy, onClose, onConfirm }) {
  const { t } = useTranslation();
  const { data: workflow, error, refresh } = useLaundryWorkflow(sessionToken);
  const [revision, setRevision] = useState(0);
  const refreshSelection = async () => {
    await refresh();
    setRevision(current => current + 1);
  };
  return (
    <CourseSheet titleId="planned-pickup-title" title={t('course.planning.pickupTitle')} onClose={onClose} busy={busy} className="planned-pickup-sheet">
      <p className="planned-pickup-client">{group.client_name}</p>
      {workflow && !error ? (
        <PickupTrolleys
          key={revision}
          group={group}
          workflow={workflow}
          busy={busy}
          onClose={onClose}
          onConfirm={onConfirm}
          refresh={refreshSelection}
        />
      ) : (
        <>
          <div className="planned-pickup-body">
            {error ? (
              <div className="planned-pickup-warning" role="alert">
                <p>{t('entry.trolleyAvailabilityError')}</p>
                <button type="button" className="driver-tool-btn" onClick={refreshSelection} disabled={busy}>{t('common.refresh')}</button>
              </div>
            ) : <p className="planned-pickup-empty" role="status">{t('course.sheets.delivery.checkingTrolleys')}</p>}
          </div>
          <footer className="planned-pickup-footer">
            <div className="planned-pickup-actions">
              <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
            </div>
          </footer>
        </>
      )}
    </CourseSheet>
  );
}
