import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCourseLocale, formatCourseDate } from '../../lib/courseLocale';
import { operationalYmd, formatWeekKey } from '../../lib/dateUtils';

function shiftDate(value, days) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return formatWeekKey(date);
}

export default function CourseDateControl({ id, value, onChange, disabled = false, label }) {
  const { t, locale } = useCourseLocale();
  const formattedDate = formatCourseDate(value, locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const previousDay = t('course.board.previousDay');
  const nextDay = t('course.board.nextDay');

  return (
    <div className="live-date-control" role="group" aria-label={label}>
      <button
        type="button"
        className="live-date-step"
        aria-label={previousDay}
        title={previousDay}
        disabled={disabled}
        onClick={() => onChange(shiftDate(value, -1))}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <label className="live-date-picker" title={label}>
        <CalendarDays size={16} aria-hidden="true" />
        <span aria-hidden="true">{formattedDate.charAt(0).toLocaleUpperCase(locale) + formattedDate.slice(1)}</span>
        <input
          id={id}
          type="date"
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={event => onChange(event.target.value || operationalYmd())}
        />
      </label>
      <button
        type="button"
        className="live-date-step"
        aria-label={nextDay}
        title={nextDay}
        disabled={disabled}
        onClick={() => onChange(shiftDate(value, 1))}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
