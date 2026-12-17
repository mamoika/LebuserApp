import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@holakirr/snow-ui';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { currentLocale } from '../lib/dateUtils';
import {
  buildLaundryHistoryDays, laundryHistoryWeek, laundryHistoryWeekByNumber, laundryHistoryWeeksInYear, shiftLaundryHistoryWeek,
} from '../lib/laundryHistory';
import { getLaundryHistory } from '../lib/laundryRpc';
import { plannedWashDateOf } from '../lib/laundryWashDates';
import './LaundryHistoryView.css';

function formatDate(date, locale) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(locale, {
    dateStyle: 'long',
    timeZone: 'Europe/Warsaw',
  });
}

function HistoryEvents({ label, events, dateTime, missing }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {events.length ? events.map(event => (
          <div className="laundry-history-event" key={event.key}>
            {event.time != null && (
              <time className="tabular-nums" dateTime={new Date(event.time).toISOString()}>
                {dateTime.format(event.time)}
              </time>
            )}
            {event.person && <span>{event.person}</span>}
          </div>
        )) : missing}
      </dd>
    </div>
  );
}

function HistoryTrolleys({ direction, label, shortLabel, numbers, arrivalNumbers, empty }) {
  const { t } = useTranslation();
  const chips = numbers.map(number => {
    const matchesArrival = arrivalNumbers?.includes(number);
    const description = matchesArrival === undefined ? null
      : t(matchesArrival ? 'wash.history.sameTrolley' : 'wash.history.differentTrolley');
    return { number, matchesArrival, description };
  });

  return (
    <span className={`laundry-history-trolleys laundry-history-trolleys--${direction}`}>
      <span className="sr-only">{label}</span>
      <span className="laundry-history-trolley-label" aria-hidden="true">{shortLabel}</span>
      {numbers.length ? (
        <span className="laundry-history-trolley-numbers tabular-nums">
          <span className="sr-only">{chips.map(({ number, description }) => description ? `${number} · ${description}` : number).join(', ')}</span>
          {chips.map(({ number, matchesArrival, description }) => (
            <span
              className="laundry-history-trolley-number"
              data-matches-arrival={matchesArrival}
              key={number}
              title={description || undefined}
              aria-hidden="true"
            >
              {number}
            </span>
          ))}
        </span>
      ) : <span className="laundry-history-trolley-empty">{empty}</span>}
    </span>
  );
}

export default function LaundryHistoryView({ sessionToken, scheduleByRoute, dailyServiceByClient, renderHeader }) {
  const { t } = useTranslation();
  const [thisWeek] = useState(() => laundryHistoryWeek());
  const [filters, setFilters] = useState(() => ({ year: String(thisWeek.year), number: thisWeek.number, client: '' }));
  const [request, setRequest] = useState({ week: thisWeek, client: '' });
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    const { from, to } = request.week;
    getLaundryHistory(sessionToken, { from, to, client: request.client })
      .then(data => { if (active) setResult({ request, data }); })
      .catch(() => { if (active) setResult({ request, error: true }); });
    return () => { active = false; };
  }, [request, sessionToken]);

  const current = result?.request === request ? result : null;
  const days = useMemo(() => buildLaundryHistoryDays(
    current?.data?.entries || [],
    entry => plannedWashDateOf(entry, scheduleByRoute, dailyServiceByClient),
  ), [current, dailyServiceByClient, scheduleByRoute]);
  const locale = currentLocale();
  const dateTime = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Warsaw',
  });
  const weight = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const arrivalLabel = t('wash.history.arrivalTrolleys');
  const departureLabel = t('wash.history.departureTrolleys');
  const arrivalShortLabel = t('wash.history.arrivalTrolleysShort');
  const departureShortLabel = t('wash.history.departureTrolleysShort');
  const missingNumbers = t('wash.history.missingTrolleyNumbers');
  const year = Number(filters.year);
  const validYear = Number.isInteger(year) && year >= 1 && year <= thisWeek.year;
  const weekLimit = year === thisWeek.year ? thisWeek.number
    : laundryHistoryWeeksInYear(validYear ? year : request.week.year);
  const chosenWeekNumber = Math.min(filters.number, weekLimit);
  const weekRange = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).formatRange(
    new Date(`${request.week.from}T00:00:00Z`),
    new Date(`${request.week.to}T00:00:00Z`),
  );
  const hasDepartureNumbers = days.some(day => day.batches.some(batch => batch.departureTrolleyNos.length > 0));

  const showWeek = week => {
    setFilters({ ...filters, year: String(week.year), number: week.number });
    setRequest({ week, client: filters.client.trim() });
  };

  const search = event => {
    event.preventDefault();
    if (validYear) showWeek(laundryHistoryWeekByNumber(year, chosenWeekNumber));
  };

  const searchControls = (
    <form className="laundry-header-controls laundry-history-search" onSubmit={search}>
      <label className="laundry-header-field laundry-history-search-client">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={filters.client}
          placeholder={t('wash.history.client')}
          aria-label={t('wash.history.client')}
          autoComplete="off"
          onChange={event => setFilters({ ...filters, client: event.target.value })}
        />
      </label>
      <div className="laundry-history-week-fields">
        <select
          className="laundry-header-field tabular-nums"
          value={chosenWeekNumber}
          aria-label={t('wash.history.week')}
          onChange={event => setFilters({ ...filters, number: Number(event.target.value) })}
        >
          {Array.from({ length: weekLimit }, (_, index) => index + 1).map(week => (
            <option key={week} value={week}>{t('wash.history.weekNumber', { week })}</option>
          ))}
        </select>
        <input
          className="laundry-header-field tabular-nums"
          type="number"
          inputMode="numeric"
          min={1}
          max={thisWeek.year}
          value={filters.year}
          aria-label={t('wash.history.year')}
          onChange={event => setFilters({ ...filters, year: event.target.value })}
          required
        />
      </div>
      <div className="transport-page-actions laundry-header-actions">
        <Button
          type="submit"
          variant="filled"
          size="md"
          className="transport-page-primary laundry-icon-button"
          disabled={!validYear}
          aria-label={t('wash.history.search')}
          title={t('wash.history.search')}
        >
          <Search size={17} aria-hidden="true" />
        </Button>
      </div>
    </form>
  );

  return (
    <>
      {renderHeader(searchControls)}
      <section className="laundry-history" aria-label={t('wash.history.title')}>
        <nav className="laundry-history-week-nav snow" aria-label={t('wash.history.pagination')}>
          <Button
            type="button"
            variant="outline"
            size="md"
            startContent={<ChevronLeft size={17} aria-hidden="true" />}
            aria-label={t('wash.history.previousWeek')}
            title={t('wash.history.previousWeek')}
            disabled={request.week.year === 1 && request.week.number === 1}
            onClick={() => showWeek(shiftLaundryHistoryWeek(request.week, -1))}
          />
          <div className="laundry-history-week-label tabular-nums" aria-live="polite">
            <h2>{t('wash.history.weekNumber', { week: request.week.number })}</h2>
            <p>{weekRange}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="md"
            startContent={<ChevronRight size={17} aria-hidden="true" />}
            aria-label={t('wash.history.nextWeek')}
            title={t('wash.history.nextWeek')}
            disabled={request.week.from >= thisWeek.from}
            onClick={() => showWeek(shiftLaundryHistoryWeek(request.week, 1))}
          />
        </nav>
        {hasDepartureNumbers && (
          <div className="laundry-history-trolley-legend">
            <span><i data-matches-arrival="true" aria-hidden="true" />{t('wash.history.sameTrolley')}</span>
            <span><i data-matches-arrival="false" aria-hidden="true" />{t('wash.history.differentTrolley')}</span>
          </div>
        )}
        <div className="laundry-history-results" aria-busy={!current}>
          {!current && <p className="laundry-history-notice" role="status">{t('wash.history.loading')}</p>}
          {current?.error && (
            <div className="laundry-history-notice" role="alert">
              <p>{t('wash.history.error')}</p>
              <button className="laundry-action-btn" type="button" onClick={() => setRequest({ ...request })}>
                {t('common.refresh')}
              </button>
            </div>
          )}
          {current?.data && !days.length && (
            <p className="laundry-history-notice" role="status">{t(request.client ? 'wash.history.emptyClient' : 'wash.history.empty')}</p>
          )}

          {days.map(day => (
            <section key={day.date} className="laundry-history-day">
              <h2><time className="tabular-nums" dateTime={day.date}>{formatDate(day.date, locale)}</time></h2>
              <div className="laundry-history-batches">
                <div className="laundry-history-columns" aria-hidden="true">
                  <span>{t('wash.history.client')}</span>
                  <span>{arrivalLabel}</span>
                  <span>{departureLabel}</span>
                  <span className="laundry-history-weight-heading">{t('wash.history.weight')}</span>
                  <span>{t('wash.history.status')}</span>
                </div>
                {day.batches.map(batch => (
                  <details className="laundry-history-batch" key={batch.key}>
                    <summary>
                      <span className="laundry-history-identity">
                        <span className="laundry-history-client">{batch.clientName || '—'}</span>
                        <span className={`laundry-history-status${batch.collected ? ' is-collected' : ''}`}>
                          {t(batch.collected ? 'wash.history.collected' : 'wash.history.awaitingPickup')}
                        </span>
                      </span>
                      <HistoryTrolleys
                        direction="arrival"
                        label={arrivalLabel}
                        shortLabel={arrivalShortLabel}
                        numbers={batch.arrivalTrolleyNos}
                        empty={missingNumbers}
                      />
                      <HistoryTrolleys
                        direction="departure"
                        label={departureLabel}
                        shortLabel={departureShortLabel}
                        numbers={batch.departureTrolleyNos}
                        arrivalNumbers={batch.arrivalTrolleyNos}
                        empty={batch.collected ? missingNumbers : '—'}
                      />
                      <span className="laundry-history-row-end">
                        <span className="laundry-history-weight tabular-nums">
                          {batch.weight > 0
                            ? t(batch.hasUnknownWeight ? 'wash.history.knownWeight' : 'wash.weightKg', { weight: weight.format(batch.weight) })
                            : t('wash.unknownWeight')}
                        </span>
                        <ChevronDown className="laundry-history-chevron" size={16} aria-hidden="true" />
                      </span>
                    </summary>
                    <dl className="laundry-history-timeline">
                      <div>
                        <dt>{t('wash.history.planned')}</dt>
                        <dd>{batch.washDate ? (
                          <time className="tabular-nums" dateTime={batch.washDate}>{formatDate(batch.washDate, locale)}</time>
                        ) : '—'}</dd>
                      </div>
                      <HistoryEvents label={t('wash.history.washed')} events={batch.washed} dateTime={dateTime} missing="—" />
                      <HistoryEvents label={t('wash.history.packed')} events={batch.packed} dateTime={dateTime} missing="—" />
                      <HistoryEvents label={t('wash.history.picked')} events={batch.picked} dateTime={dateTime} missing="—" />
                    </dl>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
