import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { saveLaundryTrolleyCount } from '../lib/adminRpc';
import { resetTrolleyFleet, resetTrolleyInventoryConfirmations } from '../lib/laundryRpc';

function FleetResetCard({ translationKey, confirming, busy, saving, onOpen, onCancel, onConfirm }) {
  const { t } = useTranslation();
  const resetButtonRef = useRef(null);
  return (
    <section className="fleet-settings-card">
      <h3>{t(`${translationKey}.resetTitle`)}</h3>
      <p>{t(`${translationKey}.${confirming ? 'resetConfirm' : 'resetDescription'}`)}</p>
      <div className="fleet-settings-actions">
        {confirming ? (
          <>
            <button
              type="button"
              className="fleet-settings-button"
              disabled={busy}
              ref={button => { button?.focus(); }}
              onClick={() => {
                onCancel();
                requestAnimationFrame(() => resetButtonRef.current?.focus());
              }}
            >
              {t('common.cancel')}
            </button>
            <button type="button" className="fleet-settings-button" data-variant="danger" disabled={busy} onClick={onConfirm}>
              {t(`${translationKey}.${saving ? 'resetting' : 'confirmAction'}`)}
            </button>
          </>
        ) : (
          <button ref={resetButtonRef} type="button" className="fleet-settings-button" data-variant="danger" disabled={busy} onClick={onOpen}>
            {t(`${translationKey}.resetAction`)}
          </button>
        )}
      </div>
    </section>
  );
}

export default function TrolleyFleetSettings({ sessionToken, trolleyCount, activeTrolleyByNo, supportsInventoryReset, onRefresh }) {
  const { t } = useTranslation();
  const countId = useId();
  const [draft, setDraft] = useState(null);
  const [confirmReset, setConfirmReset] = useState(null);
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

  const reset = async (type, translationKey) => {
    if (busy || confirmReset !== type) return;
    setPending(type);
    setFeedback(null);
    try {
      const result = type === 'fleet'
        ? await resetTrolleyFleet(sessionToken)
        : await resetTrolleyInventoryConfirmations(sessionToken);
      setConfirmReset(null);
      setFeedback({ success: t(`${translationKey}.resetSuccess`, { count: result.trolleys_reset }) });
    } catch (error) {
      const key = type === 'fleet' && error.code === 'trolley_fleet_reset_busy' ? 'resetBusy' : 'resetError';
      setFeedback({ error: t(`${translationKey}.${key}`) });
      return;
    } finally {
      setPending(null);
    }
    await onRefresh?.();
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

      {(supportsInventoryReset ? ['fleet', 'inventory'] : ['fleet']).map(type => {
        const translationKey = type === 'fleet' ? 'wash.fleet.settings' : 'wash.fleet.settings.inventoryReset';
        return (
          <FleetResetCard
            key={type}
            translationKey={translationKey}
            confirming={confirmReset === type}
            busy={busy || (confirmReset !== null && confirmReset !== type)}
            saving={pending === type}
            onOpen={() => {
              setFeedback(null);
              setConfirmReset(type);
            }}
            onCancel={() => {
              setConfirmReset(null);
              setFeedback(null);
            }}
            onConfirm={() => reset(type, translationKey)}
          />
        );
      })}
      {feedback?.error && <p className="fleet-settings-feedback" role="alert">{feedback.error}</p>}
      {feedback?.success && <p className="fleet-settings-feedback" role="status">{feedback.success}</p>}
    </div>
  );
}
