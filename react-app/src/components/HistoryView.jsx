import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Chip, Input, Tabs, TabsContent, TabsList, TabsTrigger, Typography } from '@holakirr/snow-ui';
import { ChevronDown, ChevronLeft, ChevronRight, Flag, History, Printer, Search, ShoppingCart, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../hooks/useAppData';
import { routeBadgeStyle } from '../lib/visualSystem';
import { getEntryLogs } from '../lib/logsRpc';
import { getHistoryEntries } from '../lib/historyRpc';
import { dayNamesShort } from '../lib/dateUtils';
import { normalizeTrolleyNumbers } from '../lib/trolleyCodes';
import { printSavedLaundryReceipt } from './modals/EntryModals';

const PAGE_SIZE = 7;
const EMPTY_FILTERS = { client: '', route: '', driver: '', status: '' };
const PANEL = 'min-w-0 rounded-20 bg-background-1 inset-ring-[0.5px] inset-ring-black-20';
const SELECT = 'h-11 w-full min-w-0 rounded-16 bg-surface-1 px-3 text-14 text-text-primary inset-ring-[0.5px] inset-ring-control-border focus:ring-4 focus:ring-focus';
const LOG_COLORS = {
  added: 'green', edited: 'orange', done: 'blue', undone: 'red', deleted: 'red',
  delivered: 'green', washed: 'blue', unwashed: 'orange', trip_start: 'indigo', trip_end: 'indigo',
};

function arrivalDate(entry) {
  if (!entry.week_key) return null;
  const [year, month, day] = entry.week_key.split('-').map(Number);
  return new Date(year, month - 1, day + (entry.arr_day || 1) - 1);
}

function matchesSearch(value, query) {
  return !query || value?.toLowerCase().includes(query);
}

function statusOf(entry) {
  if (entry.deleted_at) return 'deleted';
  return entry.done ? 'done' : 'pending';
}

function HistoryMessage({ children, error = false }) {
  return (
    <div role={error ? 'alert' : 'status'} className={`${PANEL} p-6 text-center text-14 text-text-secondary`}>
      {children}
    </div>
  );
}

function EntryChangeLog({ entryId, sessionToken, dateTime }) {
  const { t } = useTranslation();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await getEntryLogs(sessionToken, entryId);
      setResult({ logs: data.logs || [] });
    } catch {
      setResult({ error: true });
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    setOpen(!open);
    if (!open && !result && !loading) load();
  };

  return (
    <div>
      <Button
        type="button"
        variant="bare"
        size="sm"
        startContent={<History size={15} aria-hidden="true" />}
        endContent={<ChevronDown size={14} className={open ? 'rotate-180' : ''} aria-hidden="true" />}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        label={t(open ? 'history.changeLogHide' : 'history.changeLogShow')}
      />
      {open && (
        <div id={panelId} className="mt-2 rounded-16 bg-surface-2 p-3 text-14 text-text-secondary" aria-busy={loading}>
          {loading && <p role="status">{t('common.loading')}</p>}
          {!loading && result?.error && (
            <div className="flex flex-wrap items-center gap-2">
              <span role="alert">{t('history.logError')}</span>
              <Button type="button" size="sm" variant="outline" onClick={load} label={t('common.retry')} />
            </div>
          )}
          {!loading && result?.logs?.length === 0 && <p>{t('history.noChanges')}</p>}
          {!loading && result?.logs?.length > 0 && (
            <ol className="grid list-none gap-3 p-0">
              {result.logs.map(log => (
                <li key={log.id} className="grid gap-1 break-words">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Chip color={LOG_COLORS[log.action] || 'grey'}>{t(`logActions.${log.action}`, { defaultValue: log.action })}</Chip>
                    {log.user_name && <span>{log.user_name}</span>}
                    {log.created_at && <time dateTime={log.created_at} className="tabular-nums">{dateTime.format(new Date(log.created_at))}</time>}
                  </div>
                  {log.details && <p>{log.details}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function TrolleyNumbers({ label, numbers, arrivals }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-14 font-medium text-text-secondary">
        <ShoppingCart size={15} className="shrink-0" aria-hidden="true" />
        {label}
      </dt>
      <dd className="mt-1.5 ml-0 flex flex-wrap gap-1.5 text-12 text-text-secondary">
        {numbers.length === 0 && t('wash.history.missingTrolleyNumbers')}
        {numbers.map(number => {
          const same = arrivals?.includes(number);
          const description = arrivals ? t(same ? 'wash.history.sameTrolley' : 'wash.history.differentTrolley') : null;
          return (
            <Chip color={arrivals ? (same ? 'green' : 'blue') : 'grey'} big className="font-semibold tabular-nums break-all" key={number} title={description || undefined}>
              {number}{description && <span className="sr-only"> · {description}</span>}
            </Chip>
          );
        })}
      </dd>
    </div>
  );
}

function HistoryEntry({ entry, route, shortDays, dateTime, formatWeight, sessionToken }) {
  const { t } = useTranslation();
  const status = statusOf(entry);
  const typeCode = ['P', 'O', 'F', 'R'].includes(entry.type) ? entry.type : 'P';
  const arrivals = normalizeTrolleyNumbers(entry.arrival_trolley_nos?.split(/[,;]/) ?? []);
  const departures = normalizeTrolleyNumbers(entry.departure_trolley_nos ?? []);

  return (
    <article className="grid min-w-0 gap-3 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <Typography asChild size={18} semibold className="break-words">
            <h3>{entry.client_name}</h3>
          </Typography>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-14 text-text-secondary">
            {route && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="rt-badge tabular-nums" style={routeBadgeStyle(route.number)}>T{route.number}</span>
                {route.name}
              </span>
            )}
            <span>{t('history.rowDelivery')} {shortDays[entry.arr_day - 1] || '—'} · {t('history.rowPickup')} {shortDays[entry.pick_day - 1] || '—'}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {entry.weight != null && entry.weight !== '' && (
            <span className="mr-1 text-14 font-semibold tabular-nums">{formatWeight(entry.weight)}</span>
          )}
          {entry.urgent && <Chip color="orange" className="gap-1"><Flag size={12} aria-hidden="true" />{t('schedule.urgent')}</Chip>}
          <span className={`laundry-type-badge type-${typeCode}`}>{typeCode}</span>
          <Chip color={status === 'deleted' ? 'red' : status === 'done' ? 'green' : 'grey'}>
            {t(status === 'deleted' ? 'history.deleted' : status === 'done' ? 'history.pickedUp' : 'history.waiting')}
          </Chip>
        </div>
      </div>

      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 rounded-16 bg-surface-2 px-3 py-2.5">
        <TrolleyNumbers label={t('wash.history.arrivalTrolleys')} numbers={arrivals} />
        <TrolleyNumbers label={t('wash.history.departureTrolleys')} numbers={departures} arrivals={arrivals} />
      </dl>

      {entry.comment && <p className="m-0 whitespace-pre-wrap break-words text-14">{entry.comment}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="m-0 flex flex-wrap gap-x-3 gap-y-1 break-words text-12 text-text-secondary">
          {(entry.added_at || entry.added_by) && (
            <span>
              {t('history.addedAt')}{entry.added_at && <> <time className="tabular-nums" dateTime={entry.added_at}>{dateTime.format(new Date(entry.added_at))}</time></>}
              {entry.added_by && ` · ${entry.added_by}`}
            </span>
          )}
          {entry.done && entry.picked_by && <span>{t('history.pickedBy', { name: entry.picked_by })}</span>}
          {entry.deleted_at && (
            <span>
              {t('history.deletedAt')} <time className="tabular-nums" dateTime={entry.deleted_at}>{dateTime.format(new Date(entry.deleted_at))}</time>
              {entry.deleted_by && ` · ${entry.deleted_by}`}
            </span>
          )}
        </p>
        <EntryChangeLog entryId={entry.id} sessionToken={sessionToken} dateTime={dateTime} />
      </div>
    </article>
  );
}

function ReceiptList({ receipts, userName, formatWeight }) {
  const { t } = useTranslation();
  if (!receipts.length) return <HistoryMessage>{t('history.noReceiptsForFilter')}</HistoryMessage>;

  return (
    <ul className={`${PANEL} m-0 list-none divide-y divide-black-10 p-0`}>
      {receipts.map(receipt => {
        const itemCount = Array.isArray(receipt.items) ? receipt.items.filter(item => item.accepted || item.issued).length : 0;
        return (
          <li key={receipt.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0 break-words">
              <Typography size={16} semibold>{receipt.client_name}</Typography>
              <p className="m-0 text-14 text-text-secondary tabular-nums">
                {t('history.receiptNumber', { number: receipt.doc_no })} · {receipt.arrival || '—'} → {receipt.pickup || '—'} · {t('history.receiptPositions', { count: itemCount })}
                {receipt.total_kg != null && ` · ${formatWeight(receipt.total_kg)}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Chip color={receipt.status === 'closed' ? 'green' : 'orange'}>
                {t(receipt.status === 'closed' ? 'history.receiptClosed' : 'history.receiptOpen')}
              </Chip>
              <Button
                type="button"
                size="sm"
                variant="outline"
                startContent={<Printer size={15} aria-hidden="true" />}
                onClick={() => printSavedLaundryReceipt(receipt, userName)}
                label={t('history.printReceipt')}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function HistoryView() {
  const { t, i18n } = useTranslation();
  const { allRoutes, receipts = [] } = useAppData();
  const { isAdmin, user, sessionToken } = useAuth();
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [view, setView] = useState('entries');
  const [page, setPage] = useState(0);

  useEffect(() => {
    let active = true;
    getHistoryEntries(sessionToken)
      .then(entries => { if (active) setResult({ sessionToken, retry, entries }); })
      .catch(() => { if (active) setResult({ sessionToken, retry, error: true }); });
    return () => { active = false; };
  }, [sessionToken, retry]);

  const current = result?.sessionToken === sessionToken && result?.retry === retry ? result : null;
  const entries = current?.entries ?? [];
  const clientQuery = filters.client.trim().toLowerCase();
  const driverQuery = isAdmin ? filters.driver.trim().toLowerCase() : '';
  const filtered = entries.filter(entry => matchesSearch(entry.client_name, clientQuery)
    && (!filters.route || String(entry.route_id) === filters.route)
    && matchesSearch(entry.added_by, driverQuery)
    && (!filters.status || filters.status === statusOf(entry)));
  const visibleReceipts = receipts.filter(receipt => matchesSearch(receipt.client_name, clientQuery));
  const routeMap = new Map(allRoutes.map((route, index) => [String(route.id), { name: route.name, number: index + 1 }]));
  const groups = new Map();
  for (const entry of filtered) {
    const date = arrivalDate(entry);
    const key = date?.getTime() ?? null;
    if (!groups.has(key)) groups.set(key, { date, entries: [], weight: 0 });
    const group = groups.get(key);
    group.entries.push(entry);
    group.weight += Number.parseFloat(entry.weight) || 0;
  }
  const days = [...groups.keys()].sort((a, b) => (b ?? -Infinity) - (a ?? -Infinity));
  const pages = Math.ceil(days.length / PAGE_SIZE);
  const today = new Date().setHours(0, 0, 0, 0);
  const locale = i18n.resolvedLanguage === 'de' ? 'de-DE' : 'pl-PL';
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const weight = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: 'unit', unit: 'kilogram' });
  const formatWeight = value => weight.format(value);
  const shortDays = dayNamesShort();

  const updateFilter = (key, value) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  };

  const clearFilters = () => {
    setFilters(previous => view === 'entries' ? EMPTY_FILTERS : { ...previous, client: '' });
    setPage(0);
  };

  return (
    <div className="snow grid min-w-0 gap-4 text-text-primary">
      <Tabs value={view} onValueChange={setView} className="grid min-w-0 gap-4">
        <header className={`${PANEL} grid gap-3 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Typography asChild size={32} semibold className="break-words max-sm:text-24"><h1>{t('nav.history')}</h1></Typography>
            <TabsList variant="pill" aria-label={t('nav.history')} className="max-w-full max-sm:grid max-sm:w-full max-sm:grid-cols-2">
              <TabsTrigger value="entries">{t('history.entriesTab')}</TabsTrigger>
              <TabsTrigger value="receipts">{t('history.documentsTab')}</TabsTrigger>
            </TabsList>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-[2_1_13rem]">
              <Input
                type="search"
                className="w-full"
                startContent={<Search size={16} aria-hidden="true" />}
                value={filters.client}
                onChange={event => updateFilter('client', event.target.value)}
                aria-label={t('history.searchClient')}
                placeholder={t('history.searchClient')}
              />
            </div>
            {view === 'entries' && (
              <>
                <div className="min-w-0 flex-[1_1_10rem]">
                  <select className={SELECT} value={filters.route} onChange={event => updateFilter('route', event.target.value)} aria-label={t('history.allRoutes')}>
                    <option value="">{t('history.allRoutes')}</option>
                    {allRoutes.map((route, index) => <option key={route.id} value={route.id}>T{index + 1} {route.name}</option>)}
                  </select>
                </div>
                {isAdmin && (
                  <div className="min-w-0 flex-[1_1_10rem]">
                    <Input
                      className="w-full"
                      value={filters.driver}
                      onChange={event => updateFilter('driver', event.target.value)}
                      aria-label={t('history.searchDriver')}
                      placeholder={t('history.searchDriver')}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-[1_1_9rem]">
                  <select className={SELECT} value={filters.status} onChange={event => updateFilter('status', event.target.value)} aria-label={t('history.statusFilter')}>
                    <option value="">{t('history.allStatuses')}</option>
                    <option value="done">{t('history.pickedUp')}</option>
                    <option value="pending">{t('history.pending')}</option>
                    <option value="deleted">{t('history.deleted')}</option>
                  </select>
                </div>
              </>
            )}
            {(filters.client || (view === 'entries' && (filters.route || driverQuery || filters.status))) && (
              <Button type="button" variant="bare" startContent={<X size={15} aria-hidden="true" />} onClick={clearFilters} label={t('history.clear')} />
            )}
          </div>
        </header>

        <TabsContent value="entries" className="m-0 min-w-0">
          {!current && <HistoryMessage>{t('history.loading')}</HistoryMessage>}
          {current?.error && (
            <HistoryMessage error>
              <span className="mr-2">{t('history.loadError')}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => setRetry(value => value + 1)} label={t('common.retry')} />
            </HistoryMessage>
          )}
          {current?.entries && (
            <div className="grid min-w-0 gap-4">
              {days.length === 0 ? <HistoryMessage>{t('history.noEntries')}</HistoryMessage> : (
                  <p className="m-0 px-1 text-14 text-text-secondary tabular-nums" aria-live="polite">
                  {t('history.entries', { count: filtered.length })} {filtered.length !== entries.length && t('history.ofTotal', { total: entries.length })} · {t('history.days', { count: days.length })}
                </p>
              )}
              {days.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(key => {
                const group = groups.get(key);
                return (
                  <section key={key ?? 'undated'} className={PANEL}>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black-10 px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Typography asChild size={16} semibold className="first-letter:uppercase tabular-nums">
                          <h2>{group.date ? dayFormat.format(group.date) : t('history.noDate')}</h2>
                        </Typography>
                        {key === today && <Chip color="blue">{t('schedule.today')}</Chip>}
                      </div>
                      <span className="text-14 text-text-secondary tabular-nums">
                        {t('history.entries', { count: group.entries.length })}{group.weight > 0 && ` · ${formatWeight(group.weight)}`}
                      </span>
                    </div>
                    <div className="divide-y divide-black-10">
                      {group.entries.map(entry => (
                        <HistoryEntry key={entry.id} entry={entry} route={routeMap.get(String(entry.route_id))} shortDays={shortDays} dateTime={dateTime} formatWeight={formatWeight} sessionToken={sessionToken} />
                      ))}
                    </div>
                  </section>
                );
              })}
              {pages > 1 && (
                <div className="flex items-center justify-center gap-3 pb-2">
                  <Button type="button" variant="outline" startContent={<ChevronLeft size={17} aria-hidden="true" />} aria-label={t('history.previousPage')} disabled={page === 0} onClick={() => setPage(value => value - 1)} />
                  <span aria-live="polite" className="text-14 text-text-secondary tabular-nums">{page + 1} / {pages}</span>
                  <Button type="button" variant="outline" startContent={<ChevronRight size={17} aria-hidden="true" />} aria-label={t('history.nextPage')} disabled={page >= pages - 1} onClick={() => setPage(value => value + 1)} />
                </div>
              )}
            </div>
          )}
        </TabsContent>

        <TabsContent value="receipts" className="m-0 min-w-0">
          <ReceiptList receipts={visibleReceipts} userName={user?.name} formatWeight={formatWeight} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
