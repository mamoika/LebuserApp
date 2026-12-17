import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Chip, Input } from '@holakirr/snow-ui';
import { Gauge } from 'lucide-react';
import { parseMeterReading } from '../../lib/costEngine';

export default function CourseMileagePanel({ trip, isAdmin, busy, locale, onApprove }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(null);
  const meterPanelRef = useRef(null);
  const titleId = useId();
  const inputId = useId();
  const errorId = useId();
  const approved = trip.km_approval_status === 'approved';
  const recordedMeter = parseMeterReading(trip.end_km).value;
  const canApprove = isAdmin && recordedMeter !== null && !approved;
  const reading = draft ?? String(trip.end_km ?? '');
  const value = parseMeterReading(reading).value;
  const invalid = draft !== null && value === null;

  const approve = async writeCosts => {
    if (busy || value === null) return;
    if (await onApprove(trip.id, reading, writeCosts)) {
      meterPanelRef.current?.focus({ preventScroll: true });
    }
  };

  return (
    <section ref={meterPanelRef} tabIndex={-1} aria-labelledby={titleId} className="live-course-card live-course-meter">
      <header className="live-course-card-header">
        <h3 id={titleId}><Gauge size={17} aria-hidden="true" /> {t('course.km.sectionTitle')}</h3>
        {recordedMeter !== null && (
          <Chip color={approved ? 'green' : 'orange'}>
            {t(approved ? 'course.board.kmApproved' : 'workTime.toApprove')}
          </Chip>
        )}
      </header>
      {canApprove ? (
        <div className="live-course-meter-form" aria-busy={busy}>
          <label htmlFor={inputId}>{t('course.km.endReading')}</label>
          <Input
            id={inputId}
            inputMode="decimal"
            autoComplete="off"
            value={reading}
            onChange={event => setDraft(event.target.value)}
            disabled={busy}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            endContent={<span aria-hidden="true">km</span>}
            className="live-course-meter-input"
          />
          {invalid && <p id={errorId} className="live-course-meter-error">{t('course.board.invalidKm')}</p>}
          <div className="live-course-meter-actions">
            <Button type="button" variant="filled" size="md" disabled={busy || value === null} onClick={() => approve(true)}>
              {t('course.km.approveWithCosts')}
            </Button>
            <Button type="button" variant="outline" size="md" disabled={busy || value === null} onClick={() => approve(false)}>
              {t('course.km.approveNoCosts')}
            </Button>
          </div>
        </div>
      ) : recordedMeter !== null ? (
        <dl className="live-course-meter-reading">
          <dt>{t('course.km.endReading')}</dt>
          <dd>{new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilometer' }).format(recordedMeter)}</dd>
        </dl>
      ) : (
        <p className="live-course-meter-empty">{t('course.km.noReading')}</p>
      )}
    </section>
  );
}
