import { useTranslation } from 'react-i18next';
import { CalendarDays, MapPin, X } from 'lucide-react';
import { isClientScheduledOnDate } from '../lib/serviceSchedule';

function PointDetails({ point }) {
  return (
    <span className="weekly-plan-point-details">
      <strong>{point.name}</strong>
      {point.address && <small>{point.address}</small>}
    </span>
  );
}

export function VisitPointEditor({ route, date, points, selectedIds, onChange, disabled }) {
  const { t } = useTranslation();
  const automatic = selectedIds === null;

  const toggle = id => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  return (
    <fieldset id="weekly-plan-visit-editor" className="weekly-plan-visit-editor" disabled={disabled}>
      <legend>{t('weeklyPlan.visitPoints')}</legend>
      <p>{t('weeklyPlan.visitEditorHint')}</p>
      <div className="weekly-plan-visit-toolbar">
        <strong role="status">{t(automatic ? 'weeklyPlan.visitAutomatic' : 'weeklyPlan.visitSelected', { count: selectedIds?.length, total: points.length })}</strong>
        <div>
          <button type="button" onClick={() => onChange(points.filter(point => isClientScheduledOnDate(point, [route], date)).map(point => point.id))} disabled={!points.length}>
            {t('weeklyPlan.visitFromSchedule')}
          </button>
          <button type="button" onClick={() => onChange(points.map(point => point.id))} disabled={!points.length || selectedIds?.length === points.length}>
            {t('weeklyPlan.visitAll')}
          </button>
          <button type="button" onClick={() => onChange([])} disabled={selectedIds?.length === 0}>
            {t('weeklyPlan.visitClear')}
          </button>
          <button type="button" onClick={() => onChange(null)} disabled={automatic}>
            {t('weeklyPlan.visitReset')}
          </button>
        </div>
      </div>
      {points.length ? (
        <div className="weekly-plan-point-list">
          {points.map(point => (
            <label key={point.id} className="weekly-plan-point-row">
              <input type="checkbox" checked={selectedIds?.includes(point.id) ?? false} onChange={() => toggle(point.id)} />
              <PointDetails point={point} />
            </label>
          ))}
        </div>
      ) : <p>{t('weeklyPlan.visitNoRoutePoints')}</p>}
    </fieldset>
  );
}

export function VisitPointPreview({ route, date, points, onClose }) {
  const { t, i18n } = useTranslation();
  const dateLabel = new Date(`${date}T12:00:00`).toLocaleDateString(i18n.resolvedLanguage, { dateStyle: 'long' });

  return (
    <div className="ap-overlay weekly-plan-overlay" style={{ display: 'flex' }} onPointerDown={onClose}>
      <section className="ap-sheet weekly-plan-sheet" role="dialog" aria-modal="true" aria-labelledby="weekly-plan-visit-title"
        onPointerDown={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
        <div className="ap-handle" />
        <div className="ap-content weekly-plan-sheet-content">
          <div className="weekly-plan-sheet-heading">
            <div className="weekly-plan-sheet-heading-main">
              <span className="weekly-plan-sheet-icon" aria-hidden="true"><MapPin size={20} /></span>
              <div>
                <div className="weekly-plan-kicker"><CalendarDays size={13} aria-hidden="true" /><time dateTime={date}>{dateLabel}</time></div>
                <h2 id="weekly-plan-visit-title" className="ap-title">{route.name}</h2>
              </div>
            </div>
            <button type="button" className="weekly-plan-close" onClick={onClose} aria-label={t('common.close')} autoFocus><X size={20} /></button>
          </div>
          <div className="weekly-plan-visit-editor">
            <h3>{t('weeklyPlan.visitPoints')}</h3>
            {points.length ? (
              <ol className="weekly-plan-point-list">
                {points.map(point => <li key={point.id} className="weekly-plan-point-row"><MapPin size={16} aria-hidden="true" /><PointDetails point={point} /></li>)}
              </ol>
            ) : <p>{t('weeklyPlan.visitNone')}</p>}
            <p>{t('weeklyPlan.visitLaundryHint')}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
