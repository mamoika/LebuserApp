import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Gauge, Navigation2, Package, Pencil, Plus, RotateCcw, ShoppingCart, Trash2, Truck, WashingMachine } from 'lucide-react';
import { supabase } from '../../lib/supabaseClient';
import { laundryActionErrorMessage } from '../../lib/laundryRpc';
import { logAction } from '../../lib/logger';
import { formatPackInfoLabel } from '../../lib/courseLocale';
import {
  canManagePickupTasks, completedEntryIdsForTasks, dirtyEntriesForStop, entryIdsForTasks, fmtTime, getPackInfo,
  isTripDriver, splitCleanTasks, sumTaskWeight, tasksDeliveredByUser, trolleyNumbersFromEntry,
} from '../../lib/courseTaskHelpers';
import { formatKg, stopDisplayOrder, tripDateInfo } from '../../lib/tripUiHelpers';
import { toastError, toastSuccess } from '../../lib/toast';
import { AddEntryModal, ViewEditEntryModal } from '../modals/EntryModals';
import CourseSheet from './CourseSheet';
import { mapsUrlForStop, stopHasNavLocation } from './CourseUiBits';
import DeliverPromptSheet from './sheets/DeliverPromptSheet';
import PartialPickupSheet from './sheets/PartialPickupSheet';

function StopTaskCard({
  icon: Icon,
  tone,
  title,
  status,
  statusTone = 'pending',
  doneMeta,
  children,
  onUndo,
  undoDisabled,
  undoHint,
  undoLabel,
}) {
  return (
    <section className={`live-stop-task-card tone-${tone} ${statusTone === 'done' ? 'is-done' : statusTone === 'waiting' ? 'is-waiting' : 'is-active'}`}>
      <header className="live-stop-task-head">
        <span className={`live-stop-task-icon tone-${tone}`} aria-hidden="true"><Icon size={18} /></span>
        <div className="live-stop-task-title">
          <strong>{title}</strong>
          {status && <span className={`live-stop-task-status is-${statusTone}`}>{status}</span>}
        </div>
        {doneMeta && <span className="live-stop-task-done-meta">{doneMeta}</span>}
      </header>
      {(children || onUndo) && (
        <div className="live-stop-task-body">
          {children}
          {onUndo && (
            <button
              type="button"
              className="driver-undo-btn is-prominent"
              onClick={onUndo}
              disabled={undoDisabled}
              title={undoHint || undoLabel}
            >
              <RotateCcw size={14} aria-hidden="true" /> {undoLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default function CourseCurrentStop({
  stop,
  trip,
  user,
  sessionToken,
  entries,
  clients,
  allRoutes,
  busy,
  setBusy,
  onReload,
  onComplete,
  canComplete,
  canEditEntries,
  stopViewStatus = 'pending',
  onPrevStop,
  onNextStop,
  canPrevStop = false,
  canNextStop = false,
  isLastStop = false,
  onFinishCourse,
  canFinishCourse = true,
  partialOpen: partialOpenExternal = false,
  onPartialOpenChange,
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('de') ? 'de-DE' : 'pl-PL';
  const [partialOpenLocal, setPartialOpenLocal] = useState(false);
  const partialOpen = partialOpenExternal || partialOpenLocal;
  const setPartialOpen = value => {
    if (onPartialOpenChange) onPartialOpenChange(Boolean(value));
    else setPartialOpenLocal(Boolean(value));
  };
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [addEntryFor, setAddEntryFor] = useState(null);
  const [editingEntry, setEditingEntry] = useState(null);
  const [noteEdit, setNoteEdit] = useState(null);

  const clean = useMemo(() => splitCleanTasks(stop?.tasks || []), [stop]);
  const packInfo = useMemo(() => getPackInfo(clean.pickup), [clean.pickup]);
  const packLabel = useMemo(() => formatPackInfoLabel(packInfo, t, locale), [packInfo, t, locale]);
  const pickupKg = sumTaskWeight(clean.pendingPickup.length ? clean.pendingPickup : clean.pickup);
  const physicalTrolleys = new Set(clean.pendingPickup.flatMap(trolleyNumbersFromEntry));
  const hasPhysicalTrolley = physicalTrolleys.size > 0;
  const hasDeliveryTrolleys = clean.pendingDelivery.some(task => task.laundry_trolley_cycle_id);
  const dirtyToday = useMemo(() => dirtyEntriesForStop(entries, stop.client_name, trip.trip_date, trip.id), [entries, stop.client_name, trip.trip_date, trip.id]);
  const entryDateInfo = useMemo(() => tripDateInfo(trip.trip_date), [trip.trip_date]);
  const pickupOwner = clean.pickup.map(task => task.picked_by).find(Boolean) || t('course.currentStop.otherDriver');
  const deliveryOwner = clean.delivery.map(task => task.delivered_by).find(Boolean) || t('course.currentStop.otherDriver');
  const canManagePickup = canManagePickupTasks(clean.pickup, user, trip);
  const canManageDelivery = canManagePickup && clean.completedPickup.length > 0;
  const canConfirmDelivery = canManageDelivery && clean.pendingDelivery.length > 0;
  const canRegisterDirtyPickup = clean.pendingDelivery.length === 0;
  const deliveredByMe = tasksDeliveredByUser(clean.delivery, user?.name) || isTripDriver(user, trip);
  const pickupReady = clean.pendingPickup.length === 0 || clean.pendingPickup.every(() => packInfo.isReady);

  const pickupDone = clean.pendingPickup.length === 0 && clean.completedPickup.length > 0;
  const deliveryDone = clean.pendingDelivery.length === 0 && clean.completedDelivery.length > 0;
  const showDelivery = clean.delivery.length > 0 && clean.pendingPickup.length === 0;

  const completeHint = useMemo(() => {
    if (stopViewStatus !== 'pending') return t('course.driver.stopViewDone');
    if (canComplete) return '';
    if (clean.pendingPickup.length > 0) return t('course.currentStop.completeHintPickup');
    if (clean.pendingDelivery.length > 0) return t('course.currentStop.completeHintDelivery');
    return t('course.driver.completeStopFirst');
  }, [canComplete, clean.pendingDelivery.length, clean.pendingPickup.length, stopViewStatus, t]);

  const rpcEntries = async (fn, ids, success, logDetails) => {
    if (!ids.length) {
      toastError(t('course.currentStop.noEntries'));
      return;
    }
    try {
      setBusy(true);
      const { data, error } = await supabase.rpc(fn, { p_session_token: sessionToken, p_ids: ids });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const affected = data?.affected ?? 0;
      if (affected === 0) {
        throw new Error(t('course.currentStop.nothingAffected'));
      }
      if (affected < ids.length) {
        toastError(t('course.currentStop.partialAffected'));
      } else if (success) {
        toastSuccess(success);
      }
      if (logDetails) {
        await logAction({ sessionToken, action: logDetails.action, clientName: stop.client_name, entryId: ids[0], details: logDetails.details });
      }
      await onReload();
    } catch (error) {
      toastError(laundryActionErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  const pickupLaundry = async (leaveTrolley = false) => {
    const ids = entryIdsForTasks(clean.pendingPickup);
    try {
      setBusy(true);
      const { data, error } = await supabase.rpc('driver_pickup_entries', {
        p_session_token: sessionToken,
        p_ids: ids,
        p_baskets: physicalTrolleys.size || 1,
        p_leave_trolley: hasPhysicalTrolley ? leaveTrolley : true,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.affected) throw new Error(t('course.currentStop.nothingAffected'));
      if (data.affected < ids.length) toastError(t('course.currentStop.partialAffected'));
      else toastSuccess(t('course.currentStop.pickupDone'));
      await onReload();
    } catch (error) {
      toastError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const undoPickup = async () => {
    if (clean.delivery.some(task => task.delivered)) {
      toastError(t('course.currentStop.undoDeliverBeforePickup'));
      return;
    }
    if (!canManagePickup) {
      toastError(t('course.currentStop.undoPickupOnly', { name: pickupOwner }));
      return;
    }
    await rpcEntries('driver_undo_pickup', completedEntryIdsForTasks(clean.completedPickup), t('course.currentStop.undoPickupDone'), { action: 'undone', details: 'cofnięto odbiór z pralni' });
  };

  const undoDeliver = async () => {
    if (!deliveredByMe) {
      toastError(t('course.currentStop.undoDeliverOnly', { name: deliveryOwner }));
      return;
    }
    await rpcEntries('driver_undo_deliver', entryIdsForTasks(clean.completedDelivery), t('course.currentStop.undoDeliverDone'), { action: 'undone', details: 'cofnięto dostawę' });
  };

  const confirmDelivery = async () => {
    if (busy || !canConfirmDelivery) return;
    setDeliverOpen(false);
    await rpcEntries('driver_deliver_entries', entryIdsForTasks(clean.pendingDelivery), t('course.currentStop.deliverDone'), { action: 'delivered', details: 'dostawa do klienta' });
  };

  const saveClientNote = async value => {
    const { data, error } = await supabase.rpc('driver_set_client_note', {
      p_session_token: sessionToken,
      p_name: stop.client_name,
      p_note: value || null,
    });
    if (error) { toastError(t('course.currentStop.noteSaveError', { message: error.message })); return; }
    if (data?.error) { toastError(t('course.currentStop.noteSaveError', { message: data.error })); return; }
    setNoteEdit(null);
    await onReload();
  };

  const deleteDirty = async entry => {
    if (!window.confirm(t('course.currentStop.deleteConfirm', { name: stop.client_name }))) return;
    try {
      setBusy(true);
      const { data, error } = await supabase.rpc('driver_soft_delete_entry', { p_session_token: sessionToken, p_id: entry.id });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toastSuccess(t('course.currentStop.deleteDone'));
      await onReload();
    } catch (error) {
      toastError(error.code === '55P03' ? t('entry.deleteTrolleyBusy') : error.message);
    } finally {
      setBusy(false);
    }
  };

  const pickupAt = clean.pickup.find(task => task.completed_at)?.completed_at;
  const deliveryAt = clean.delivery.find(task => task.completed_at)?.completed_at;
  const canNavigate = stopHasNavLocation(stop);
  const displayNo = stopDisplayOrder(stop, clients);
  const isScheduledVisit = stop.stop_kind === 'scheduled' && (stop.tasks || []).length === 0;

  return (
    <>
      <article className="driver-focus-card live-stop-focus">
        <header className="live-stop-header">
          <div className="live-stop-title-row">
            <h1 id="current-stop-title" className="driver-client-name">
              {displayNo != null && <span className="live-stop-order-no">{displayNo}.</span>}
              {stop.client_name}
            </h1>
            {canNavigate ? (
              <a className="driver-nav-btn" href={mapsUrlForStop(stop)} target="_blank" rel="noopener noreferrer">
                <Navigation2 size={15} aria-hidden="true" /> {t('course.currentStop.navigate')}
              </a>
            ) : (
              <span className="driver-nav-btn is-disabled" aria-disabled="true" title={t('course.currentStop.noNavLocation')}>
                <Navigation2 size={15} aria-hidden="true" /> {t('course.currentStop.navigate')}
              </span>
            )}
          </div>
          <div className="driver-note-block">
            {noteEdit !== null ? (
              <textarea
                autoFocus
                rows={2}
                value={noteEdit}
                onChange={event => setNoteEdit(event.target.value)}
                onBlur={event => saveClientNote(event.target.value)}
                placeholder={t('course.currentStop.notePlaceholder')}
                className="live-note-input"
              />
            ) : stop.note ? (
              <button type="button" className="driver-note" onClick={() => setNoteEdit(stop.note || '')}>
                <AlertTriangle size={14} aria-hidden="true" /> {stop.note}
              </button>
            ) : (
              <button type="button" className="live-stop-note-add" onClick={() => setNoteEdit('')}>
                {t('course.currentStop.addNote')}
              </button>
            )}
          </div>
        </header>

        {isScheduledVisit && (
          <div className="live-start-banner is-planned">
            <CalendarClock size={20} aria-hidden="true" />
            <div>
              <strong>{t('course.currentStop.scheduledVisit')}</strong>
              <span>{t('course.currentStop.scheduledVisitHint')}</span>
            </div>
          </div>
        )}

        <div className="live-stop-tasks">
          {stop.stop_kind !== 'dirty_only' && clean.pendingPickup.length > 0 && (
            <StopTaskCard
              icon={Package}
              tone="pickup"
              title={t('course.currentStop.pickupSection')}
              status={pickupDone ? t('course.currentStop.statusDone') : t('course.currentStop.statusPending')}
              statusTone={pickupDone ? 'done' : packInfo.isReady ? 'active' : 'waiting'}
              doneMeta={pickupDone ? `✓ ${fmtTime(pickupAt)}` : null}
              onUndo={pickupDone ? undoPickup : null}
              undoDisabled={clean.delivery.some(task => task.delivered) || !canManagePickup}
              undoHint={clean.delivery.some(task => task.delivered) ? t('course.currentStop.undoDeliverFirst') : t('course.currentStop.pickupBy', { name: pickupOwner })}
              undoLabel={t('course.currentStop.undo')}
            >
              {!pickupDone && (
                <>
                  <div className={`live-pack-badge ${packInfo.isReady ? 'is-ready' : 'is-waiting'}`}>{packLabel}</div>
                  {pickupKg > 0 && (
                    <button
                      type="button"
                      className="live-kg-chip"
                      onClick={() => setPartialOpen(true)}
                      disabled={busy || !pickupReady}
                      title={t('course.currentStop.kgPartialHint')}
                    >
                      <strong>{formatKg(pickupKg)}</strong>
                      <span>kg</span>
                    </button>
                  )}
                  {hasPhysicalTrolley ? (
                    <div className="live-delivery-actions">
                      <button type="button" className="live-task-action" onClick={() => pickupLaundry(false)} disabled={busy || !pickupReady}>
                        <Package size={17} aria-hidden="true" /> {t('course.currentStop.pickupWithTrolley')}
                      </button>
                      <button type="button" className="live-task-action is-secondary" onClick={() => pickupLaundry(true)} disabled={busy || !pickupReady}>
                        {t('course.currentStop.leaveTrolley')}
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="live-task-action" onClick={() => pickupLaundry(true)} disabled={busy || !pickupReady}>
                      <Package size={17} aria-hidden="true" /> {pickupReady ? t('course.currentStop.pickupClean') : t('course.currentStop.pickupNotReady')}
                    </button>
                  )}
                </>
              )}
            </StopTaskCard>
          )}

          {showDelivery && (
            <StopTaskCard
              icon={Truck}
              tone="delivery"
              title={t('course.currentStop.deliverySection')}
              status={deliveryDone ? t('course.currentStop.statusDone') : t('course.currentStop.statusPending')}
              statusTone={deliveryDone ? 'done' : 'active'}
              doneMeta={deliveryDone ? `✓ ${fmtTime(deliveryAt)}` : null}
              onUndo={clean.completedDelivery.length > 0 ? undoDeliver : null}
              undoDisabled={busy || !deliveredByMe}
              undoHint={t('course.currentStop.deliverBy', { name: deliveryOwner })}
              undoLabel={t('course.currentStop.undoDelivery')}
            >
              {!deliveryDone && (
                <button
                  type="button"
                  className="live-task-action tone-delivery"
                  onClick={() => setDeliverOpen(true)}
                  aria-haspopup="dialog"
                  disabled={busy || !canConfirmDelivery}
                >
                  <Truck size={17} aria-hidden="true" /> {hasDeliveryTrolleys ? t('course.currentStop.deliverWithTrolleys') : t('course.currentStop.deliverClean')}
                </button>
              )}
            </StopTaskCard>
          )}

          {stop.stop_kind !== 'dirty_only' && clean.delivery.length > 0 && clean.pendingPickup.length > 0 && (
            <StopTaskCard
              icon={Truck}
              tone="delivery"
              title={t('course.currentStop.deliverySection')}
              status={t('course.currentStop.statusWaitingPickup')}
              statusTone="waiting"
            />
          )}

          <section className="live-stop-task-card tone-dirty is-dirty">
            <header className="live-stop-task-head">
              <span className="live-stop-task-icon tone-dirty" aria-hidden="true"><WashingMachine size={18} /></span>
              <div className="live-stop-task-title">
                <strong>{t('course.currentStop.dirtySection')}</strong>
              </div>
            </header>
            <div className="live-stop-task-body">
              {dirtyToday.length === 0 ? (
                <div className="live-dirty-empty">{t('course.currentStop.noDirtyArrivals')}</div>
              ) : (
                <div className="live-dirty-list">
                  {dirtyToday.map(entry => {
                    const typeCode = entry.type || 'P';
                    const typeClass = `type-${typeCode}`;
                    const trolleyText = entry.arrival_trolley_nos
                      ? t('course.currentStop.trolleyNumbers', { numbers: entry.arrival_trolley_nos })
                      : Number(entry.trolleys) > 0
                        ? t('course.currentStop.trolleyCount', { count: Number(entry.trolleys) })
                        : t('course.currentStop.noTrolley');
                    return (
                      <article className={`driver-arrival-chip live-dirty-entry-card ${typeClass}`} key={entry.id}>
                        <div className="live-dirty-entry-main">
                          <div className="live-dirty-entry-summary">
                            <strong>{typeCode}</strong>
                            <span aria-hidden="true">·</span>
                            <span>{formatKg(entry.weight)} kg</span>
                          </div>
                          <div className="live-dirty-entry-meta">
                            <span><ShoppingCart size={13} aria-hidden="true" /> {trolleyText}</span>
                          </div>
                        </div>
                        <div className="live-dirty-entry-actions">
                          {canEditEntries && (
                            <button type="button" className="live-dirty-entry-action" onClick={() => setEditingEntry(entry)} disabled={busy}>
                              <Pencil size={14} aria-hidden="true" /> {t('course.edit')}
                            </button>
                          )}
                          <button type="button" className="live-dirty-entry-action is-delete" onClick={() => deleteDirty(entry)} disabled={busy}>
                            <Trash2 size={14} aria-hidden="true" /> {t('course.currentStop.delete')}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              {!canRegisterDirtyPickup && (
                <p id="dirty-pickup-delivery-hint" className="live-stop-complete-hint" role="status">{t('entry.dirtyPickupDeliveryPending')}</p>
              )}
              <button
                type="button"
                className="live-task-action is-secondary live-dirty-add-action"
                onClick={() => setAddEntryFor(stop.client_name)}
                disabled={busy || !canRegisterDirtyPickup}
                aria-describedby={canRegisterDirtyPickup ? undefined : 'dirty-pickup-delivery-hint'}
              >
                <Plus size={16} aria-hidden="true" /> {dirtyToday.length > 0 ? t('course.currentStop.addAnotherDirtyPickup') : t('course.currentStop.addDirtyArrival')}
              </button>
            </div>
          </section>
        </div>
      </article>

      {!canComplete && completeHint && (
        <p className={`live-stop-complete-hint${stopViewStatus !== 'pending' ? ' is-review' : ''}`} role="status">
          {stopViewStatus !== 'pending' && <CheckCircle2 size={17} aria-hidden="true" />}
          <span>{completeHint}</span>
        </p>
      )}
      <div className="live-stop-nav-row">
        <button type="button" className="live-stop-nav-btn" onClick={onPrevStop} disabled={busy || !canPrevStop}>
          <ChevronLeft size={18} aria-hidden="true" /> {t('course.driver.prevStop')}
        </button>
        <button type="button" className="live-stop-nav-btn" onClick={onNextStop} disabled={busy || !canNextStop}>
          {t('course.driver.nextStop')} <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
      {isLastStop && stopViewStatus !== 'pending' && (
        <button className="driver-primary-btn" onClick={onFinishCourse} disabled={busy || !canFinishCourse}>
          <Gauge size={20} aria-hidden="true" /> {t('course.driver.finishCourse')}
        </button>
      )}
      {isLastStop && stopViewStatus === 'pending' && (
        <button className="driver-primary-btn" onClick={onComplete} disabled={busy || !canComplete}>
          <Gauge size={20} aria-hidden="true" /> {t('course.driver.finishCourse')}
        </button>
      )}
      {!isLastStop && stopViewStatus === 'pending' && (
        <button className="driver-primary-btn" onClick={onComplete} disabled={busy || !canComplete}>
          <CheckCircle2 size={20} aria-hidden="true" /> {t('course.driver.completeStop')}
        </button>
      )}

      {partialOpen && (
        <PartialPickupSheet stop={stop} sessionToken={sessionToken} contextDate={trip.trip_date} onClose={() => setPartialOpen(false)} onDone={onReload} />
      )}
      {deliverOpen && (hasDeliveryTrolleys ? (
        <DeliverPromptSheet stop={stop} pendingDelivery={clean.pendingDelivery} sessionToken={sessionToken} onClose={() => setDeliverOpen(false)} onDone={onReload} />
      ) : (
        <CourseSheet titleId="confirm-clean-delivery-title" title={t('course.currentStop.deliverySection')} onClose={() => setDeliverOpen(false)} busy={busy}>
          <p className="live-sheet-copy">{t('course.currentStop.confirmDeliveryTo', { name: stop.client_name })}</p>
          <div className="ap-btn-group">
            <button type="button" className="ap-btn ap-btn-secondary" onClick={() => setDeliverOpen(false)} disabled={busy}>{t('common.cancel')}</button>
            <button type="button" className="ap-btn ap-btn-primary" onClick={confirmDelivery} disabled={busy || !canConfirmDelivery}>{t('course.sheets.delivery.confirm')}</button>
          </div>
        </CourseSheet>
      ))}
      {addEntryFor && canRegisterDirtyPickup && (
        <AddEntryModal
          isOpen
          onClose={() => setAddEntryFor(null)}
          courseTripId={trip.id}
          defaultArrDay={entryDateInfo.arrDay}
          defaultClientName={addEntryFor}
          weekKey={entryDateInfo.weekKey}
          clients={clients.filter(client => client.route_id)}
          routes={allRoutes}
          onAdded={async () => { setAddEntryFor(null); await onReload(); }}
        />
      )}
      {canEditEntries && editingEntry && (
        <ViewEditEntryModal
          isOpen
          entry={editingEntry}
          routes={allRoutes}
          clients={clients}
          onClose={() => setEditingEntry(null)}
          onUpdated={onReload}
          initiallyEditing
          permissionModule="route"
        />
      )}
    </>
  );
}
