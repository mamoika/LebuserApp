import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle, Input } from '@holakirr/snow-ui';
import { approveWorkTime } from '../lib/adminRpc';
import { toastSuccess } from '../lib/toast';
import { formatWorkDuration, minutesBetweenClocks, timeForInput } from '../lib/workTime';

export default function ControlPanelWorkTimeDialog({ report, sessionToken, locale, onApproved, onClose, onRestoreFocus }) {
  const { t } = useTranslation();
  const [start, setStart] = useState(timeForInput(report.reported_start));
  const [end, setEnd] = useState(timeForInput(report.reported_end));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const duration = minutesBetweenClocks(start, end);
  const date = report.work_date
    ? new Date(`${report.work_date}T00:00:00`).toLocaleDateString(locale, { dateStyle: 'long' })
    : null;

  const approve = async event => {
    event.preventDefault();
    if (busy || !duration) return;
    setBusy(true);
    setError(null);
    try {
      await approveWorkTime(sessionToken, report.id, start, end);
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
      return;
    }
    toastSuccess(t('workTime.approvalSuccess'));
    await onApproved();
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent
        className="snow w-[calc(100%_-_2rem)] max-w-[28rem]"
        onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
        onPointerDownOutside={event => { if (busy) event.preventDefault(); }}
        onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}
      >
        <DialogBody className="max-h-[calc(100dvh_-_2rem)] min-w-0 overflow-y-auto p-5 sm:p-6">
          <DialogTitle className="m-0 text-left text-24">{t('course.board.hoursApproveTitle')}</DialogTitle>
          <p className="mt-1 mb-0 text-14 font-semibold tabular-nums">
            {[report.employee_name, date].filter(Boolean).join(' · ')}
          </p>
          <DialogDescription className="mt-2 mb-4 text-left">{t('workTime.checkHint')}</DialogDescription>
          <form onSubmit={approve} className="grid gap-4" aria-busy={busy}>
            <div className="grid grid-cols-2 gap-3 max-[360px]:grid-cols-1">
              <Input type="time" title={t('workTime.start')} value={start} onChange={event => setStart(event.target.value)} disabled={busy} className="min-w-0 tabular-nums" />
              <Input type="time" title={t('workTime.end')} value={end} onChange={event => setEnd(event.target.value)} disabled={busy} className="min-w-0 tabular-nums" />
            </div>
            <p className="m-0 text-14 font-semibold tabular-nums" aria-live="polite">
              {duration ? `${t('workTime.hoursWorked')} · ${formatWorkDuration(duration)}` : t('workTime.invalid')}
            </p>
            {error && <p role="alert" className="m-0 text-14 text-[var(--accent-red)]">{t('workTime.approvalError')} {error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="gray" size="md" label={t('common.cancel')} disabled={busy} onClick={onClose} />
              <Button type="submit" variant="filled" size="md" label={t('workTime.approveAction')} disabled={!duration} loading={busy} />
            </div>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
