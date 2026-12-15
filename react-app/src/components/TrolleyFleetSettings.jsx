import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { saveLaundryTrolleyCount } from '../lib/adminRpc';
import { resetTrolleyFleet } from '../lib/laundryRpc';

export default function TrolleyFleetSettings({ sessionToken, trolleyCount, activeTrolleyByNo, onRefresh }) {
  const { t } = useTranslation();
  const countId = useId();
  const resetButtonRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, setPending] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const value = draft ?? String(trolleyCount);
  const count = Number(value);
  const busy = pending !== null;

  const save = async event => {
    event.preventDefault();
    if (busy || confirmReset || count === trolleyCount) return;
    if (!Number.isInteger(count) || count < 1 || count > 99) {
      setFeedback({ error: t('admin.trolleyCountRange') });
      return;
    }

    const highestOccupied = Math.max(0, ...Array.from(activeTrolleyByNo.keys(), Number).filter(Number.isInteger));
    if (count < trolleyCount && count < highestOccupied) {
      setFeedback({ error: t('wash.fleet.settings.highestOccupied', { number: highestOccupied }) });
      return;
    }

    setPending('save');
    setFeedback(null);
    try {
      await saveLaundryTrolleyCount(sessionToken, count);
      await onRefresh?.();
      setDraft(null);
      setFeedback({ success: t('admin.trolleyCountSaved', { count }) });
    } catch {
      setFeedback({ error: t('admin.errSaveSettings') });
    } finally {
      setPending(null);
    }
  };

  const reset = async () => {
    if (busy || !confirmReset) return;
    setPending('reset');
    setFeedback(null);
    try {
      const result = await resetTrolleyFleet(sessionToken);
      setConfirmReset(false);
      setFeedback({ success: t('wash.fleet.settings.resetSuccess', { count: result.trolleys_reset }) });
      await onRefresh?.();
    } catch (error) {
      const key = error.code === 'trolley_fleet_reset_busy' ? 'resetBusy' : 'resetError';
      setFeedback({ error: t(`wash.fleet.settings.${key}`) });
    } finally {
      setPending(null);
    }
  };

  return (
    <div className="fleet-settings-view">
      <form className="fleet-settings-card fleet-settings-count" onSubmit={save} noValidate>
        <div>
          <label htmlFor={countId}>{t('admin.trolleyCount')}</label>
          <input
            id={countId}
            type="number"
            min="1"
            max="99"
            step="1"
            value={value}
            disabled={busy || confirmReset}
            onChange={event => {
              setDraft(event.target.value);
              setFeedback(null);
            }}
          />
        </div>
        <button type="submit" className="fleet-settings-button" data-variant="primary" disabled={busy || confirmReset || count === trolleyCount}>
          {t('common.save')}
        </button>
      </form>

      <section className="fleet-settings-card">
        <h3>{t('wash.fleet.settings.resetTitle')}</h3>
        <p>{t(confirmReset ? 'wash.fleet.settings.resetConfirm' : 'wash.fleet.settings.resetDescription')}</p>
        <div className="fleet-settings-actions">
          {confirmReset ? (
            <>
              <button
                type="button"
                className="fleet-settings-button"
                disabled={busy}
                ref={button => { button?.focus(); }}
                onClick={() => {
                  setConfirmReset(false);
                  setFeedback(null);
                  requestAnimationFrame(() => resetButtonRef.current?.focus());
                }}
              >
                {t('common.cancel')}
              </button>
              <button type="button" className="fleet-settings-button" data-variant="danger" disabled={busy} onClick={reset}>
                {t(pending === 'reset' ? 'wash.fleet.settings.resetting' : 'wash.fleet.settings.confirmAction')}
              </button>
            </>
          ) : (
            <button
              ref={resetButtonRef}
              type="button"
              className="fleet-settings-button"
              data-variant="danger"
              disabled={busy}
              onClick={() => {
                setFeedback(null);
                setConfirmReset(true);
              }}
            >
              {t('wash.fleet.settings.resetAction')}
            </button>
          )}
        </div>
      </section>
      {feedback?.error && <p className="fleet-settings-feedback" role="alert">{feedback.error}</p>}
      {feedback?.success && <p className="fleet-settings-feedback" role="status">{feedback.success}</p>}
    </div>
  );
}
