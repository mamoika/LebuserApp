import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, ShoppingCart, X } from 'lucide-react';
import { useLaundryWorkflow } from '../../../hooks/useLaundryWorkflow';
import { buildTrolleyOccupancy, canUseFreeTrolley } from '../../../lib/trolleyOccupancy';
import { formatTrolleyCode } from '../../../lib/trolleyCodes';
import CourseSheet from '../CourseSheet';
import './PlannedPickupSheet.css';

function PickupTrolleys({ group, workflow, busy, onClose, onConfirm, refresh }) {
  const { t } = useTranslation();
  const selectId = useId();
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
      <p className="live-sheet-copy">{t('course.planning.pickupSelectionHint')}</p>
      {packedTrolleys.length > 0 && (
        <div className="planned-pickup-trolleys" role="group" aria-label={t('course.planning.pickupPackedTrolleys')}>
          {packedTrolleys.map(cycle => (
            <label key={cycle.id} className="planned-pickup-trolley">
              <ShoppingCart size={18} aria-hidden="true" />
              <span>{formatTrolleyCode(cycle.trolley_no)}</span>
              <input
                type="checkbox"
                checked={!left.includes(cycle.id)}
                disabled={busy || packedChanged}
                onChange={event => {
                  const take = event.target.checked;
                  setLeft(current => take ? current.filter(id => id !== cycle.id) : [...current, cycle.id]);
                }}
              />
            </label>
          ))}
        </div>
      )}
      <div className="planned-pickup-add">
        <label htmlFor={selectId}><Plus size={18} aria-hidden="true" />{t('course.planning.pickupAddTrolley')}</label>
        <select id={selectId} className="ap-input" value="" disabled={busy || packedChanged || !choices.length} onChange={event => {
          const number = event.target.value;
          if (number) setAdded(current => [...current, number]);
        }}>
          <option value="">{t(choices.length ? 'course.planning.pickupSelectFree' : 'course.planning.pickupNoFree')}</option>
          {choices.map(number => <option key={number} value={number}>{formatTrolleyCode(number)}</option>)}
        </select>
      </div>
      {added.length > 0 && (
        <div className="delivery-selected-trolleys" aria-label={t('course.planning.pickupAddedTrolleys')}>
          {added.map(number => (
            <span className="delivery-selected-trolley" key={number}>
              {formatTrolleyCode(number)}
              <button
                type="button"
                disabled={busy}
                onClick={() => setAdded(current => current.filter(item => item !== number))}
                aria-label={t('course.planning.pickupRemoveTrolley', { trolley: formatTrolleyCode(number) })}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      {packedChanged && (
        <div className="ap-error" role="alert">
          <p>{t('course.planning.pickupTrolleysChanged')}</p>
          <button type="button" className="driver-tool-btn" onClick={refresh} disabled={busy}>{t('common.refresh')}</button>
        </div>
      )}
      {addedUnavailable && <p className="ap-error" role="alert">{t('entry.trolleySelectionChanged')}</p>}
      <p className="live-sheet-copy" aria-live="polite">
        {t(travelCount ? 'course.planning.pickupTravelCount' : 'course.planning.noTrolley', { count: travelCount })}
      </p>
      <div className="ap-btn-group">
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
      {error ? (
        <div className="ap-error" role="alert">
          <p>{t('entry.trolleyAvailabilityError')}</p>
          <button type="button" className="driver-tool-btn" onClick={refreshSelection} disabled={busy}>{t('common.refresh')}</button>
        </div>
      ) : workflow ? (
        <PickupTrolleys
          key={revision}
          group={group}
          workflow={workflow}
          busy={busy}
          onClose={onClose}
          onConfirm={onConfirm}
          refresh={refreshSelection}
        />
      ) : <p className="live-sheet-copy" role="status">{t('course.sheets.delivery.checkingTrolleys')}</p>}
      {(!workflow || error) && (
        <div className="ap-btn-group">
          <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
        </div>
      )}
    </CourseSheet>
  );
}
