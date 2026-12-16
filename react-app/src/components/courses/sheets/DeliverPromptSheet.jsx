import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ShoppingCart } from 'lucide-react';
import { supabase } from '../../../lib/supabaseClient';
import { useLaundryWorkflow } from '../../../hooks/useLaundryWorkflow';
import { laundryActionErrorMessage } from '../../../lib/laundryRpc';
import { describeTrolleyActions } from '../../../lib/tripUiHelpers';
import { deliveryTrolleyChoices } from '../../../lib/deliveryTrolleyChoices';
import { formatTrolleyCode, parseTrolleyCode } from '../../../lib/trolleyCodes';
import { useBarcodeScanner } from '../../../hooks/useBarcodeScanner';
import { notifyScan } from '../../../lib/scanFeedback';
import { logTrolleyScan } from '../../../lib/trolleyScanLog';
import { toastError, toastSuccess } from '../../../lib/toast';
import CourseSheet from '../CourseSheet';
import '../../mockups/mockups.css';

export default function DeliverPromptSheet({ stop, pendingDelivery, sessionToken, onClose, onDone }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const { data: workflow, error: workflowError, refresh } = useLaundryWorkflow(sessionToken);
  const loadingTrolleys = !workflow && !workflowError;
  const trolleys = deliveryTrolleyChoices(pendingDelivery, workflow?.trolleys);
  const ids = [...new Set(pendingDelivery.map(task => task.entry_id).filter(Boolean))];
  const canConfirm = !busy && workflow && !workflowError && ids.length > 0;

  useBarcodeScanner({
    enabled: Boolean(canConfirm && trolleys.length),
    onScan: (scannedCode, event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const no = parseTrolleyCode(scannedCode);
      if (!no) {
        notifyScan({ kind: 'error', message: t('entry.trolleyScanUnknown', { code: scannedCode }) });
        return;
      }
      const title = formatTrolleyCode(no);
      if (!trolleys.some(trolley => trolley.trolleyNo === no)) {
        notifyScan({ kind: 'error', title, message: t('course.sheets.delivery.scanAssignedTrolleys') });
        return;
      }
      logTrolleyScan({ sessionToken, trolleyNo: no, source: 'delivery', clientName: stop.client_name });
      notifyScan({ kind: 'duplicate', title, message: t('scanFeedback.alreadyDelivering') });
    },
  });

  const confirm = async () => {
    if (!canConfirm) return;
    try {
      setBusy(true);
      const { data, error } = await supabase.rpc('driver_deliver_entries', {
        p_session_token: sessionToken,
        p_ids: ids,
        p_trolley_actions: trolleys.map(trolley => ({ cycle_id: trolley.cycleId, action: 'leave' })),
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const affected = data?.affected ?? 0;
      if (affected !== ids.length) {
        toastError(t(affected > 0 ? 'course.currentStop.partialAffected' : 'course.sheets.delivery.otherDriverError'));
        await onDone?.();
        return;
      }
      const details = describeTrolleyActions({ trolleys });
      toastSuccess(details ? t('course.sheets.delivery.savedDetails', { details }) : t('course.sheets.delivery.saved'));
      await onDone?.();
      onClose();
    } catch (error) {
      toastError(t('course.sheets.delivery.error', { message: laundryActionErrorMessage(error, t) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CourseSheet
      titleId="deliver-prompt-title"
      title={t(trolleys.length ? 'course.sheets.delivery.title' : 'course.sheets.delivery.confirm')}
      onClose={onClose}
      busy={busy}
    >
      <p className="live-sheet-copy">{stop.client_name}</p>
      {workflowError ? (
        <div className="ap-error" role="alert">
          <p>{t('entry.trolleyAvailabilityError')}</p>
          <button type="button" className="driver-tool-btn" onClick={refresh}>{t('common.refresh')}</button>
        </div>
      ) : loadingTrolleys ? (
        <p className="live-sheet-copy" role="status">{t('course.sheets.delivery.checkingTrolleys')}</p>
      ) : trolleys.length > 0 ? (
        <>
          <div className="delivery-trolley-notice">
            <CheckCircle2 size={18} aria-hidden="true" />
            <div>
              <strong>{t('course.sheets.delivery.allDeliveredTitle')}</strong>
              <span>{t('course.sheets.delivery.allDeliveredHint')}</span>
            </div>
          </div>
          <div className="delivery-trolley-summary" role="group" aria-label={t('course.sheets.delivery.deliveredTrolleys')}>
            {trolleys.map(trolley => (
              <span className="delivery-trolley-chip" key={trolley.cycleId}>
                <ShoppingCart size={15} aria-hidden="true" />
                {formatTrolleyCode(trolley.trolleyNo)}
              </span>
            ))}
          </div>
          <p className="delivery-trolley-pickup-hint">{t('course.sheets.delivery.pickupHint')}</p>
        </>
      ) : <p className="live-sheet-copy">{t('course.planning.noTrolley')}</p>}
      <div className="ap-btn-group delivery-main-actions">
        <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
        <button type="button" className="ap-btn ap-btn-primary" onClick={confirm} disabled={!canConfirm}>
          {t(busy ? 'common.saving' : 'course.sheets.delivery.confirm')}
        </button>
      </div>
    </CourseSheet>
  );
}
