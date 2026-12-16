import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@holakirr/snow-ui';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { currentLocale } from '../lib/dateUtils';
import { buildLaundryHistoryDays } from '../lib/laundryHistory';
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

export default function LaundryHistoryView({ sessionToken, initialFrom, initialTo, scheduleByRoute, dailyServiceByClient, renderHeader }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ from: initialFrom, to: initialTo, client: '' });
  const [request, setRequest] = useState({ filters, cursors: [null] });
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    getLaundryHistory(sessionToken, { ...request.filters, before: request.cursors.at(-1) })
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
  const invalidRange = !filters.from || !filters.to || filters.from > filters.to;
  const hasDepartureNumbers = days.some(day => day.batches.some(batch => batch.departureTrolleyNos.length > 0));

  const search = event => {
    event.preventDefault();
    if (!invalidRange) setRequest({ filters, cursors: [null] });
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
      <div className="laundry-history-search-range">
        <input
          className="laundry-header-field tabular-nums"
          type="date"
          max={filters.to || undefined}
          value={filters.from}
          aria-label={t('wash.history.from')}
          title={t('wash.history.from')}
          onChange={event => setFilters({ ...filters, from: event.target.value })}
          required
        />
        <span aria-hidden="true">–</span>
        <input
          className="laundry-header-field tabular-nums"
          type="date"
          min={filters.from || undefined}
          value={filters.to}
          aria-label={t('wash.history.to')}
          title={t('wash.history.to')}
          onChange={event => setFilters({ ...filters, to: event.target.value })}
          required
        />
      </div>
      <div className="transport-page-actions laundry-header-actions">
        <Button
          type="submit"
          variant="filled"
          size="md"
          className="transport-page-primary laundry-icon-button"
          disabled={invalidRange}
          title={t('wash.history.search')}
        >
          <Search size={17} aria-hidden="true" />
          <span className="laundry-icon-button-label">{t('wash.history.search')}</span>
        </Button>
      </div>
    </form>
  );

  return (
    <>
      {renderHeader(searchControls)}
      <section className="laundry-history" aria-label={t('wash.history.title')}>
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
          {current?.data && !days.length && <p className="laundry-history-notice" role="status">{t('wash.history.empty')}</p>}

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

        {current?.data && (request.cursors.length > 1 || current.data.older_than) && (
          <nav className="laundry-history-pages" aria-label={t('wash.history.pagination')}>
            <button
              type="button"
              className="laundry-action-btn"
              disabled={request.cursors.length === 1}
              onClick={() => setRequest({ ...request, cursors: request.cursors.slice(0, -1) })}
            >
              <ChevronLeft size={16} aria-hidden="true" />
              {t('wash.history.newer')}
            </button>
            <button
              type="button"
              className="laundry-action-btn"
              disabled={!current.data.older_than}
              onClick={() => setRequest({ ...request, cursors: [...request.cursors, current.data.older_than] })}
            >
              {t('wash.history.older')}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </nav>
        )}
      </section>
    </>
  );
}
