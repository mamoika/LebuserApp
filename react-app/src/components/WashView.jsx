import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Chip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Progress,
  Tabs,
  TabsList,
  TabsTrigger,
  Typography,
} from '@holakirr/snow-ui';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Maximize2,
  MoreHorizontal,
  Package,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Truck,
  WashingMachine,
} from 'lucide-react';
import { useLaundryWorkflow } from '../hooks/useLaundryWorkflow';
import { useAuth } from '../context/AuthContext';
import { useAppData } from '../hooks/useAppData';
import TrolleysDashboardModal from './TrolleysDashboardModal';
import TrolleyInventoryView from './TrolleyInventoryView';
import {
  cancelLaundryTrolley,
  finishLaundryPacking,
  markLaundryWashed,
  repackLooseLaundry,
  saveLaundryTrolleys,
  undoReturnLaundryTrolley,
  unmarkLaundryWashed,
} from '../lib/laundryRpc';
import { toastError, toastSuccess } from '../lib/toast';
import DataError from './DataError';
import LaundryHistoryView from './LaundryHistoryView';
import PackingModal from './modals/PackingModal';
import { AddEntryModal, ViewEditEntryModal } from './modals/EntryModals';
import { currentLocale, operationalYmd } from '../lib/dateUtils';
import { effectiveServiceRules, isEveryWorkdayService } from '../lib/serviceSchedule';
import { activePhysicalTrolleyCycles, buildTrolleyOccupancy, canUseFreeTrolley, trolleyInventoryFoundCount } from '../lib/trolleyOccupancy';
import { formatTrolleyCode } from '../lib/trolleyCodes';
import { calculateLaundryDayMetrics, isLaundryWashed, isReadyForDriver, laundryBatchKey } from '../lib/laundryDayPlan';
import { arrivalDateOf, departureDateOf, plannedWashDateOf } from '../lib/laundryWashDates';
import { routeBadgeStyle } from '../lib/visualSystem';
const EMPTY_WORKFLOW_ROWS = [];
const DEFAULT_TROLLEY_COUNT = 25;
const INVENTORY_VIEW = '?view=inventory';

function ymd(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateOnly(value) {
  if (!value) return null;
  return ymd(new Date(value));
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const str = new Date(`${dateStr}T00:00:00`).toLocaleDateString(currentLocale(), {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  });
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function fmtTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(currentLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Sama godzina, gdy zdarzenie miało miejsce w oglądanym dniu — data + godzina,
// gdy jest z innego dnia (np. wyprane wcześniej, a dziś tylko wisi jako gotowe).
function fmtTimeForDay(iso, selectedDate) {
  if (!iso) return '—';
  return dateOnly(iso) === selectedDate ? fmtTime(iso) : fmtDateTime(iso);
}

function addDays(dateStr, days) {
  const dt = new Date(`${dateStr}T00:00:00`);
  dt.setDate(dt.getDate() + days);
  return ymd(dt);
}

function dateToWeekSlot(dateStr) {
  const date = new Date(`${dateStr}T00:00:00`);
  const day = ((date.getDay() + 6) % 7) + 1;
  const monday = new Date(date);
  monday.setDate(date.getDate() - (day - 1));
  return { day, weekKey: ymd(monday) };
}

function stageConfig(stage, t) {
  const map = {
    pending: { label: t('wash.stages.pending'), tone: 'pending', Icon: Clock3 },
    partial: { label: t('wash.stages.partial'), tone: 'partial', Icon: WashingMachine },
    packing: { label: t('wash.stages.packing'), tone: 'partial', Icon: Package },
    washed: { label: t('wash.stages.washed'), tone: 'washed', Icon: CheckCircle2 },
    ready: { label: t('wash.stages.ready'), tone: 'ready', Icon: PackageCheck },
  };
  return map[stage] || map.pending;
}

const WORK_FILTERS = [
  { key: 'all', labelKey: 'wash.filters.all' },
  { key: 'pending', labelKey: 'wash.filters.pending' },
  { key: 'washed', labelKey: 'wash.filters.washed' },
  { key: 'ready', labelKey: 'wash.filters.ready' },
];

function filterGroup(group, filterKey) {
  if (filterKey === 'all') return true;
  if (filterKey === 'pending') return ['pending', 'partial'].includes(group.stage) && group.pendingIds.length > 0;
  if (filterKey === 'washed') return isPackCandidate(group);
  if (filterKey === 'ready') return group.stage === 'ready';
  return true;
}

function isPackCandidate(group) {
  return group.stage !== 'ready'
    && group.pendingIds.length === 0
    && group.washedIds.length > 0;
}

function isEntryCollectedByDriver(entry) {
  return Boolean(
    entry?.picked_at
    || entry?.delivered_at
    || entry?.delivered
    || entry?.done
    || ['released', 'at_client', 'returned'].includes(entry?.laundry_status)
  );
}

const isRealTrolley = (cycle) => Boolean(cycle?.trolley_no && String(cycle.trolley_no).trim().toLowerCase() !== 'brak');

const getTrolleyStatus = (cycle, entryById, t) => {
  if (cycle.status === 'canceled') return { key: 'canceled', label: t('wash.statuses.canceled'), tone: 'neutral' };

  const linked = (cycle.entry_ids || []).map(id => entryById.get(id)).filter(Boolean);
  const delivered = cycle.is_delivered ?? Boolean(
    linked.length > 0 && linked.length === (cycle.entry_ids || []).length
    && linked.every(entry => entry.delivered ?? Boolean(entry.delivered_at)),
  );
  const picked = Boolean(cycle.is_issued_to_driver || linked.some(e => e.picked_at));

  // "Bez wózka" (paczka / worek)
  if (!isRealTrolley(cycle)) {
    if (delivered) {
      return { key: 'delivered', label: t('wash.statuses.deliveredLoose'), tone: 'delivered' };
    }
    if (picked) return { key: 'picked', label: t('wash.statuses.picked'), tone: 'picked' };
    return { key: 'packed', label: t('wash.statuses.packedLoose'), tone: 'packed' };
  }

  if (cycle.returned_at) return { key: 'returned', label: t('wash.statuses.returned'), tone: 'returned' };
  if (cycle.status === 'at_client') return { key: 'at_client', label: t('wash.statuses.atClient'), tone: 'client' };
  if (delivered) return { key: 'delivered', label: t('wash.statuses.delivered'), tone: 'delivered' };
  if (picked) return { key: 'picked', label: t('wash.statuses.picked'), tone: 'picked' };
  return { key: 'packed', label: t('wash.statuses.packed'), tone: 'packed' };
};

function getCycleTransportState(cycle, entryById, t) {
  const status = getTrolleyStatus(cycle, entryById, t);
  const linked = (cycle.entry_ids || []).map(id => entryById.get(id)).filter(Boolean);
  const driver = cycle.driver_name || [...new Set(linked.map(entry => entry.picked_by).filter(Boolean))].join(', ');
  const deliveredAt = cycle.entry_delivered_at || linked.map(entry => entry.delivered_at).filter(Boolean).sort().at(-1);
  const pickedAt = cycle.entry_picked_at || linked.map(entry => entry.picked_at).filter(Boolean).sort().at(-1);
  const isOldCycle = cycle.packed_at && (Date.now() - new Date(cycle.packed_at).getTime() > 7 * 86400000);
  const isIssuedToDriver = Boolean(
    cycle.is_issued_to_driver
    || cycle.is_delivered
    || pickedAt
    || deliveredAt
    || (!isRealTrolley(cycle) && (cycle.status === 'returned' || cycle.returned_at || isOldCycle))
    || status.key === 'picked'
    || status.key === 'delivered'
    || status.key === 'at_client'
  );

  return { status, linked, driver, deliveredAt, pickedAt, isIssuedToDriver };
}

function routeBadge(routeId, routeMap) {
  const route = routeMap.get(routeId);
  if (!route) return null;
  // Ten sam kolor trasy co w Harmonogramie, Historii i na mapie.
  return { label: `T${route.num}`, style: routeBadgeStyle(route.num) };
}

// Kolory etapów i kafelków planu operacyjnego. Paleta SnowUI jest nadpisana
// kolorami aplikacji (tailwind.css); tekst i ikony dostają lekko przyciemniony
// odcień, żeby trzymać kontrast na jasnym tle.
const INK = {
  green: 'text-[color-mix(in_srgb,var(--color-green),var(--color-black)_30%)]',
  blue: 'text-[color-mix(in_srgb,var(--color-blue),var(--color-black)_30%)]',
  orange: 'text-[color-mix(in_srgb,var(--color-orange),var(--color-black)_30%)]',
  indigo: 'text-[color-mix(in_srgb,var(--color-indigo),var(--color-black)_30%)]',
};

const STAGE_CHIP_COLOR = {
  pending: 'orange',
  partial: 'blue',
  washed: 'indigo',
  ready: 'green',
};


const METRIC_TONE = {
  planned: { icon: 'bg-black-4 text-black', bar: '' },
  washed: { icon: `bg-green/15 ${INK.green}`, bar: '[--progress-fill:var(--color-green)]' },
  packed: { icon: `bg-blue/15 ${INK.blue}`, bar: '[--progress-fill:var(--color-blue)]' },
  departure: { icon: `bg-indigo/15 ${INK.indigo}`, bar: '' },
};

function FlowMetric({ icon: Icon, label, value, subtitle, tone, progress }) {
  const toneClasses = METRIC_TONE[tone] || METRIC_TONE.planned;
  const hasProgress = progress !== null && progress !== undefined;
  return (
    <div className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-8 ${toneClasses.icon}`}>
          <Icon size={15} aria-hidden="true" />
        </span>
        <Typography size={12} className="truncate text-text-secondary">{label}</Typography>
      </div>
      <div className="flex items-baseline gap-1">
        <Typography size={24} semibold className="tabular-nums">{value}</Typography>
        <Typography size={12} className="text-black-40">kg</Typography>
      </div>
      <div className="flex items-start justify-between gap-2">
        <Typography size={12} className="text-black-40">{subtitle}</Typography>
        {hasProgress && (
          <Typography size={12} semibold className="tabular-nums">{progress}%</Typography>
        )}
      </div>
      {hasProgress && (
        <Progress value={progress} thickness={4} aria-label={label} className={toneClasses.bar} />
      )}
    </div>
  );
}

function StagePill({ stage }) {
  const { t } = useTranslation();
  const conf = stageConfig(stage, t);
  const Icon = conf.Icon;
  return (
    <Chip color={STAGE_CHIP_COLOR[conf.tone] || 'grey'} big className="gap-1.5 font-semibold max-sm:px-2.5 max-sm:py-0.5 max-sm:text-12">
      <Icon size={14} aria-hidden="true" />
      {conf.label}
    </Chip>
  );
}

// Zakładki SnowUI (Radix Tabs) po kliknięciu myszą dostają fokus, który
// przeglądarka traktuje jak klawiaturowy (:focus-visible) i rysuje obwódkę.
// Po kliknięciu myszą (detail > 0) zdejmujemy fokus; z klawiatury zostaje.
function blurAfterPointerClick(event) {
  if (event.detail > 0) event.currentTarget.blur();
}

// Kontrolka segmentowa w stylu iOS (wariant `pill` z SnowUI): szara szyna,
// wybrana opcja jako biała, uniesiona pigułka. Wspólna dla zakładek, filtrów
// i wyboru daty, żeby wszystkie wyglądały tak samo.
const SEGMENTED_TRACK = 'rounded-full bg-black/6 p-1';
const SEGMENTED_ITEMS = '[&>*]:rounded-full [&>*]:font-semibold [&>[data-state=active]]:bg-background-1 [&>[data-state=active]]:shadow-2';

function MetaItem({ icon: Icon, tone = 'muted', children }) {
  const toneClass = {
    muted: 'text-text-secondary',
    success: INK.green,
    warning: INK.orange,
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] max-sm:gap-1 max-sm:text-12 ${toneClass}`}>
      {Icon && <Icon size={14} aria-hidden="true" className="shrink-0" />}
      {children}
    </span>
  );
}

function LaundryEntryPicker({ group, onSelect, onClose }) {
  const { t } = useTranslation();

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onPointerDown={onClose}>
      <section
        className="ap-sheet laundry-entry-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="laundry-entry-picker-title"
        onPointerDown={event => event.stopPropagation()}
      >
        <div className="ap-handle" />
        <div className="ap-content">
          <div className="laundry-entry-picker-head">
            <span className="laundry-entry-picker-icon"><Pencil size={18} aria-hidden="true" /></span>
            <div>
              <span>{t('wash.editEntriesKicker')}</span>
              <h2 id="laundry-entry-picker-title">{group.clientName}</h2>
              <p>{t('wash.editEntriesDescription')}</p>
            </div>
          </div>

          <div className="laundry-entry-picker-list">
            {group.entries.map(entry => (
              <button key={entry.id} type="button" onClick={() => onSelect(entry)}>
                <span className="laundry-entry-type">{entry.type || '—'}</span>
                <span className="laundry-entry-picker-copy">
                  <strong>{entry.weight ? `${entry.weight} kg` : t('wash.unknownWeight')}</strong>
                  <small>
                    {t('entry.arrival')}: {formatDate(arrivalDateOf(entry))}
                    {' · '}
                    {t('entry.pickup')}: {formatDate(departureDateOf(entry))}
                  </small>
                </span>
                <span className="laundry-entry-picker-action">{t('common.edit')}</span>
              </button>
            ))}
          </div>

          <button type="button" className="ap-btn ap-btn-secondary laundry-entry-picker-close" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function WashView() {
  const { t } = useTranslation();
  const { sessionToken, user, isAdmin, isTunnel, isPacker, isDriver, canEditModule, canViewModule } = useAuth();
  const [searchParams] = useSearchParams();
  const canViewHistory = canViewModule('history');
  const showingHistory = canViewHistory && searchParams.get('view') === 'history';
  const showingInventory = searchParams.get('view') === 'inventory';
  const showingPlan = !showingHistory && !showingInventory;
  const { entries, routes, clients, loading, error, refetch } = useAppData();
  const [selectedDate, setSelectedDate] = useState(() => operationalYmd());
  const { data: workflow, error: workflowError, loading: workflowLoading, refresh: fetchWorkflow } = useLaundryWorkflow(sessionToken, !showingHistory);
  const trolleys = workflow?.trolleys || EMPTY_WORKFLOW_ROWS;
  const arrivalReservations = workflow?.arrival_reservations || EMPTY_WORKFLOW_ROWS;
  const trolleyCount = Math.max(1, Math.min(99, Number(workflow?.trolley_count) || DEFAULT_TROLLEY_COUNT));
  const trolleyInventory = workflow?.trolley_inventory;
  const [busyKey, setBusyKey] = useState('');
  const [packingGroup, setPackingGroup] = useState(null);
  const addingEmptyTrolleys = packingGroup?.packingMode === 'empty';
  const repackingLoose = packingGroup?.packingMode === 'repack';
  const [trolleysModalOpen, setTrolleysModalOpen] = useState(false);
  const [historyTrolley, setHistoryTrolley] = useState(null);
  const [workFilter, setWorkFilter] = useState('all');
  const [entryPickerGroup, setEntryPickerGroup] = useState(null);
  const [editingEntry, setEditingEntry] = useState(null);
  const [manualPlanOpen, setManualPlanOpen] = useState(false);
  const manualPlanSlot = useMemo(() => dateToWeekSlot(selectedDate), [selectedDate]);
  const canAddOnSelectedDate = manualPlanSlot.day <= 6;

  const canEditWash = canEditModule('wash');
  const hasWashRole = canEditWash && (isAdmin || user?.role === 'admin_viewer_driver' || isTunnel || isPacker);
  const hasPackRole = canEditWash && (isAdmin || user?.role === 'admin_viewer_driver' || isPacker);
  const isReadOnly = !canEditWash || (isDriver && !isAdmin && user?.role !== 'admin_viewer_driver');
  const canEditEntryDetails = canEditWash && (isAdmin || user?.role === 'admin_viewer_driver');

  const openEntryEditor = (group) => {
    if (group.entries.length === 1) {
      setEditingEntry(group.entries[0]);
      return;
    }
    setEntryPickerGroup(group);
  };

  const scheduleByRoute = useMemo(
    () => new Map(routes.map(route => [route.id, route.schedule || 'other'])),
    [routes]
  );
  const dailyServiceByClient = useMemo(
    () => new Map(clients.map(client => [
      client.name,
      isEveryWorkdayService(effectiveServiceRules(client, routes)),
    ])),
    [clients, routes]
  );

  const routeMap = useMemo(
    () => new Map(routes.map((route, index) => [route.id, { ...route, num: index + 1 }])),
    [routes]
  );

  const clientByName = useMemo(
    () => new Map(clients.map(client => [client.name, client])),
    [clients]
  );

  const entryById = useMemo(
    () => new Map(entries.map(entry => [entry.id, entry])),
    [entries]
  );

  const laundryGroups = useMemo(() => {
    const groups = new Map();

    entries.forEach(entry => {
      // Waga jest opcjonalna przy dodawaniu przyjazdu (patrz EntryModals) — brak kg
      // nie znaczy, że nie ma prania. Nie filtrujemy po wadze, inaczej hotel bez
      // wpisanego kg znika z Pralni i nikt się nim nie zajmie.
      if (!entry?.id || entry.deleted_at || entry.done) return;
      const washDate = plannedWashDateOf(entry, scheduleByRoute, dailyServiceByClient);
      const departureDate = departureDateOf(entry);
      const touchedToday = [
        dateOnly(entry.washed_at),
        dateOnly(entry.laundry_packed_at),
        dateOnly(entry.laundry_ready_at),
      ].includes(selectedDate);

      // Wpis jest "na dziś" od dnia prania aż do dnia wyjazdu włącznie (to wtedy
      // kierowca po niego przyjeżdża) — nie wiecznie, żeby przełączanie dni w
      // kalendarzyku pokazywało pranie tego dnia, a nie ciągnęło stare, gotowe
      // wpisy z poprzednich dni.
      const inWindow = washDate === selectedDate
        || (washDate && departureDate && selectedDate > washDate && selectedDate <= departureDate);

      if (!inWindow && !touchedToday) return;

      const client = clientByName.get(entry.client_name);
      const routeId = client?.route_id || entry.route_id || 0;
      const key = laundryBatchKey({
        clientName: entry.client_name,
        routeId,
        washDate,
        departureDate,
      });
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          clientName: entry.client_name || '—',
          routeId,
          entries: [],
          washDate,
          departureDate,
        });
      }
      groups.get(key).entries.push(entry);
    });

    return [...groups.values()].map(group => {
      const totalKg = group.entries.reduce((sum, entry) => sum + (parseFloat(entry.weight) || 0), 0);
      const pending = group.entries.filter(entry => !isLaundryWashed(entry));
      const washed = group.entries.filter(isLaundryWashed);
      const ready = group.entries.filter(isReadyForDriver);
      const entryIds = group.entries.map(entry => entry.id);
      const entryIdSet = new Set(entryIds);
      const groupCycles = trolleys.filter(cycle => (
        cycle.client_name === group.clientName
        && (cycle.entry_ids || []).some(id => entryIdSet.has(id))
      ));
      const activeCycles = groupCycles.filter(cycle => cycle.status !== 'canceled' && (!cycle.returned_at || cycle.trolley_no === 'brak'));
      const looseCycles = activeCycles.filter(cycle => cycle.trolley_no === 'brak');
      const canRepackLoose = looseCycles.length > 0 && looseCycles.every(cycle => (
        ['packed', 'returned'].includes(cycle.status) && cycle.load_kind !== 'empty_transfer'
        && !cycle.is_issued_to_driver && !cycle.is_delivered && !cycle.released_at && !cycle.delivered_at
        && cycle.entry_ids.every(id => entryIdSet.has(id))
      ));
      const packedKg = ready.reduce((sum, entry) => sum + (parseFloat(entry.weight) || 0), 0);
      const hasKnownWeight = totalKg > 0;
      // O gotowości decydują flagi gotowości/spakowania na wpisach (laundry_ready_at / laundry_packed_at)
      // ustawiane po zakończeniu pakowania („Zakończ pakowanie”).
      const groupReady = ready.length === group.entries.length;
      const stage = groupReady
        ? 'ready'
        : pending.length > 0 && washed.length > 0
          ? 'partial'
          : pending.length > 0
            ? 'pending'
            : activeCycles.length > 0 || ready.length > 0
              ? 'packing'
              : 'washed';
      const packedTrolleyNos = activeCycles
        .filter(isRealTrolley)
        .map(cycle => String(cycle.trolley_no).trim());
      const arrivalTrolleyNos = arrivalReservations
        .filter(reservation => entryIdSet.has(reservation.entry_id) && isRealTrolley(reservation))
        .map(reservation => String(reservation.trolley_no).trim());
      const arrivalEntryIds = new Set(
        arrivalReservations
          .filter(reservation => entryIdSet.has(reservation.entry_id) && isRealTrolley(reservation) && !reservation.dirty_received_at)
          .map(reservation => reservation.entry_id),
      );
      const hasInTransitLaundry = group.entries.some(entry => (
        arrivalEntryIds.has(entry.id) && !entry.dirty_received_at
      ));
      const packedTrolleySet = new Set(packedTrolleyNos);
      const arrivalOnlyTrolleyNos = [...new Set(arrivalTrolleyNos)].filter(no => !packedTrolleySet.has(no))
        .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b, 'pl'));

      return {
        ...group,
        kg: Number(totalKg.toFixed(1)),
        hasKnownWeight,
        packedKg: Number(Math.min(totalKg, packedKg).toFixed(1)),
        stage,
        pendingIds: pending.map(entry => entry.id),
        washedIds: washed.filter(entry => !isReadyForDriver(entry)).map(entry => entry.id),
        readyIds: groupReady ? entryIds : ready.map(entry => entry.id),
        cycles: activeCycles,
        allCycles: groupCycles,
        looseCycleIds: canRepackLoose ? looseCycles.map(cycle => cycle.id) : [],
        issuedToDriver: group.entries.some(isEntryCollectedByDriver),
        trolleyCount: packedTrolleySet.size + arrivalOnlyTrolleyNos.length,
        arrivalOnlyTrolleyNos,
        hasArrivalTrolleys: arrivalTrolleyNos.length > 0,
        hasInTransitLaundry,
        washedAt: group.entries.map(entry => entry.washed_at).filter(Boolean).sort().at(-1),
        packedAt: groupReady
          ? group.entries.map(entry => entry.laundry_packed_at || entry.laundry_ready_at).filter(Boolean).sort().at(-1)
          : null,
      };
    }).sort((a, b) => {
      // Keep the list stable while operators mark items as washed/packed.
      // Status changes should update the row in place, not move the client away.
      const routeDiff = (routeMap.get(a.routeId)?.num || 9999) - (routeMap.get(b.routeId)?.num || 9999);
      if (routeDiff) return routeDiff;
      return a.clientName.localeCompare(b.clientName, currentLocale());
    });
  }, [arrivalReservations, clientByName, dailyServiceByClient, entries, routeMap, scheduleByRoute, selectedDate, trolleys]);

  // Tylko realne fizyczne wózki 1–40 (wykluczamy 'brak' pakowany bez wózka)
  const activeTrolleys = useMemo(
    () => activePhysicalTrolleyCycles(trolleys),
    [trolleys]
  );

  const trolleyNumbers = useMemo(
    () => Array.from({ length: trolleyCount }, (_, index) => String(index + 1)),
    [trolleyCount]
  );

  const activeTrolleyByNo = useMemo(() => {
    const enrichedArrivals = arrivalReservations.map(reservation => {
      const entry = entryById.get(reservation.entry_id);
      const receivedAt = reservation.dirty_received_at || entry?.dirty_received_at || null;
      return {
        ...reservation,
        dirty_received_at: receivedAt,
        picked_up_at: entry?.added_at || null,
        laundry_origin_date: arrivalDateOf(entry) || dateOnly(receivedAt) || dateOnly(entry?.added_at),
        wash_date: entry ? plannedWashDateOf(entry, scheduleByRoute, dailyServiceByClient) : null,
        departure_date: entry ? departureDateOf(entry) : null,
      };
    });
    return buildTrolleyOccupancy(activeTrolleys, enrichedArrivals);
  }, [activeTrolleys, arrivalReservations, dailyServiceByClient, entryById, scheduleByRoute]);

  const freeTrolleyCount = trolleyNumbers.filter(no => canUseFreeTrolley(no, activeTrolleyByNo.get(no), trolleyInventory)).length;

  const metrics = useMemo(() => ({
    ...calculateLaundryDayMetrics(
      entries,
      selectedDate,
      entry => plannedWashDateOf(entry, scheduleByRoute, dailyServiceByClient),
      departureDateOf,
    ),
    activeTrolleys: activeTrolleyByNo.size,
  }), [activeTrolleyByNo.size, dailyServiceByClient, entries, scheduleByRoute, selectedDate]);

  const washedProgress = metrics.plannedKg > 0
    ? Math.min(100, Math.round((metrics.washedKg / metrics.plannedKg) * 100))
    : 0;
  const packedProgress = metrics.plannedKg > 0
    ? Math.min(100, Math.round((metrics.packedKg / metrics.plannedKg) * 100))
    : 0;

  const filterCounts = useMemo(() => (
    WORK_FILTERS.reduce((acc, filter) => {
      acc[filter.key] = laundryGroups.filter(group => filterGroup(group, filter.key)).length;
      return acc;
    }, {})
  ), [laundryGroups]);

  const filteredLaundryGroups = useMemo(
    () => laundryGroups.filter(group => filterGroup(group, workFilter)),
    [laundryGroups, workFilter]
  );

  const getCycleCorrection = (cycle) => {
    const { status, isIssuedToDriver } = getCycleTransportState(cycle, entryById, t);
    const isNoTrolley = cycle.trolley_no === 'brak';

    if (hasPackRole && isNoTrolley && status.key === 'packed' && !isIssuedToDriver) {
      return {
        key: `cancel-no-trolley:${cycle.id}`,
        label: busyKey === `cancel:${cycle.id}` ? t('wash.actions.undoing') : t('wash.actions.undoPackNamed', { trolley: cycle.trolley_no }),
        disabled: busyKey === `cancel:${cycle.id}`,
        onClick: () => handleUndoPackNoTrolley(cycle),
      };
    }

    if (hasPackRole && !cycle.returned_at && status.key === 'packed' && !isIssuedToDriver) {
      return {
        key: `cancel:${cycle.id}`,
        label: busyKey === `cancel:${cycle.id}` ? t('wash.actions.undoing') : t('wash.actions.undoPackTrolley', { trolley: cycle.trolley_no }),
        disabled: busyKey === `cancel:${cycle.id}`,
        onClick: () => handleCancelTrolley(cycle),
      };
    }

    return null;
  };

  const runAction = async (key, action) => {
    try {
      setBusyKey(key);
      await action();
      await Promise.all([refetch(), fetchWorkflow()]);
    } catch (err) {
      toastError(err.code === 'laundry_not_at_laundry'
        ? t('wash.messages.laundryStillInVehicle')
        : err.message || t('wash.operationFailed'));
    } finally {
      setBusyKey('');
    }
  };

  const handleMarkWashed = (group) => {
    if (!group.pendingIds.length) return;
    runAction(`washed:${group.key}`, async () => {
      await markLaundryWashed(sessionToken, group.pendingIds, user?.name);
      toastSuccess(t('wash.messages.markedWashed', { client: group.clientName }));
    });
  };

  const handleUnmarkWashed = (group) => {
    const ids = group.entries.map(entry => entry.id).filter(Boolean);
    if (!ids.length) return;
    runAction(`unwashed:${group.key}`, async () => {
      await unmarkLaundryWashed(sessionToken, ids, user?.name);
      toastSuccess(t('wash.messages.unmarkedWashed', { client: group.clientName }));
    });
  };

  const handlePackMulti = async (group, trolleyNos, finish) => {
    if (!trolleyNos || trolleyNos.length === 0) {
      throw new Error(t('wash.validation.noTrolleys'));
    }

    // Validate all trolleys first (skip for 'brak' which is a virtual non-trolley option)
    for (const trolleyNo of trolleyNos) {
      if (trolleyNo === 'brak') continue;
      if (!trolleyNumbers.includes(trolleyNo)) {
        throw new Error(t('wash.validation.missingTrolley', { trolley: trolleyNo }));
      }
      const activeCycle = activeTrolleyByNo.get(trolleyNo.toLowerCase());
      if (activeCycle) {
        throw new Error(t('wash.validation.occupiedBy', { trolley: trolleyNo, client: activeCycle.client_name }));
      }
      if (!canUseFreeTrolley(trolleyNo, activeCycle, trolleyInventory)) {
        throw new Error(t('wash.fleet.inventory.unavailable', { trolley: formatTrolleyCode(trolleyNo) }));
      }
    }

    try {
      setBusyKey(`pack:${group.key}`);
      if (repackingLoose) {
        await repackLooseLaundry(sessionToken, packingGroup.looseCycleIds, trolleyNos);
        toastSuccess(t('wash.messages.looseLaundryRepacked', { client: group.clientName }));
      } else {
        await saveLaundryTrolleys(sessionToken, addingEmptyTrolleys ? group.readyIds : group.washedIds, trolleyNos, finish, addingEmptyTrolleys);
        const messageKey = addingEmptyTrolleys
          ? 'wash.messages.emptyTrolleysAdded'
          : finish ? 'wash.messages.packingFinished' : 'wash.messages.packingSavedInProgress';
        toastSuccess(t(messageKey, { client: group.clientName, count: trolleyNos.length }));
      }
      await Promise.all([refetch(), fetchWorkflow()]);
      setPackingGroup(null);
    } catch (err) {
      await Promise.all([refetch(), fetchWorkflow()]);
      throw err;
    } finally {
      setBusyKey('');
    }
  };

  const handleFinishPacking = async (group) => {
    setBusyKey(`pack:${group.key}`);
    try {
      const entryIds = group.washedIds;
      await finishLaundryPacking(sessionToken, entryIds, user?.name);
      toastSuccess(t('wash.messages.packingFinished', { client: group.clientName }));
      await Promise.all([refetch(), fetchWorkflow()]);
      setPackingGroup(null);
    } catch (err) {
      await Promise.all([refetch(), fetchWorkflow()]);
      throw err;
    } finally {
      setBusyKey('');
    }
  };

  const handleCancelTrolley = (cycle) => {
    runAction(`cancel:${cycle.id}`, async () => {
      await cancelLaundryTrolley(sessionToken, cycle.id, user?.name);
      toastSuccess(t('wash.messages.packingUndone', { trolley: cycle.trolley_no }));
    });
  };

  // "Bez wózka" (brak) jest od razu oznaczane jako "wróciło" — bo nie zajmuje realnego
  // wózka w pralni — więc dla klienta nie ma tu sensownego "powrotu" do cofnięcia
  // osobno. Jeden przycisk robi oba kroki wymagane przez backend (cofnij powrót, potem
  // anuluj pakowanie), żeby cały cykl dało się cofnąć jednym kliknięciem.
  const handleUndoPackNoTrolley = (cycle) => {
    runAction(`cancel:${cycle.id}`, async () => {
      await undoReturnLaundryTrolley(sessionToken, cycle.id, user?.name);
      await cancelLaundryTrolley(sessionToken, cycle.id, user?.name);
      toastSuccess(t('wash.messages.packingUndoneClient', { client: cycle.client_name }));
    });
  };

  const refreshAll = () => Promise.all([refetch(), fetchWorkflow()]);

  if (loading) return <div className="loader">{t('wash.loading')}</div>;
  if (error) return <DataError onRetry={refetch} />;

  const currentView = showingHistory ? 'history' : showingInventory ? 'inventory' : 'plan';

  const toolbar = (
      <div className="snow flex flex-wrap items-center justify-between gap-4 max-sm:gap-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-5 gap-y-3 max-sm:w-full">
          <div className="flex min-w-0 items-center justify-between gap-2 max-sm:w-full">
            <Typography asChild size={32} semibold className="tracking-tight max-sm:text-24">
              <h1>{t('wash.kicker')}</h1>
            </Typography>
            {showingPlan && (
              // Telefon: akcje jako ikony w linii z tytułem, żeby nie zajmowały osobnego rzędu.
              <div className="flex items-center gap-2 sm:hidden">
                <Button
                  variant="outline"
                  size="md"
                  className="size-10 p-0 bg-background-1 inset-ring inset-ring-black-10"
                  onClick={refreshAll}
                  disabled={workflowLoading}
                  title={t('common.refresh')}
                  aria-label={t('common.refresh')}
                >
                  <RefreshCw size={18} aria-hidden="true" className={workflowLoading ? 'animate-spin' : ''} />
                </Button>
                {isAdmin && (
                  <Button
                    variant="filled"
                    size="md"
                    className="size-10 p-0"
                    onClick={() => setManualPlanOpen(true)}
                    disabled={!canAddOnSelectedDate}
                    title={canAddOnSelectedDate ? t('wash.manualPlan.open') : t('wash.manualPlan.sundayUnavailable')}
                    aria-label={t('wash.manualPlan.open')}
                  >
                    <Plus size={18} aria-hidden="true" />
                  </Button>
                )}
              </div>
            )}
          </div>
          {(canViewHistory || hasWashRole || trolleyInventory || showingInventory) && (
            <Tabs value={currentView} className="min-w-0 max-w-full max-sm:w-full">
              <TabsList variant="pill" aria-label={t('wash.viewSelector')} className={`${SEGMENTED_TRACK} ${SEGMENTED_ITEMS} max-w-full max-sm:flex max-sm:w-full max-sm:[&>*]:flex-1 max-sm:[&>*]:px-2 max-sm:[&>*]:text-[13px]`}>
                <TabsTrigger value="plan" asChild>
                  <Link to="." className="no-underline" onClick={blurAfterPointerClick}>{t('wash.title')}</Link>
                </TabsTrigger>
                {canViewHistory && (
                  <TabsTrigger value="history" asChild>
                    <Link to="?view=history" className="no-underline" onClick={blurAfterPointerClick}>{t('wash.history.title')}</Link>
                  </TabsTrigger>
                )}
                {(hasWashRole || trolleyInventory || showingInventory) && (
                  <TabsTrigger value="inventory" asChild>
                    <Link to={INVENTORY_VIEW} className="no-underline" onClick={blurAfterPointerClick}>{t('wash.fleet.inventory.title')}</Link>
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          )}
        </div>
        {showingPlan && <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:flex-nowrap">
          <div className="flex h-11 w-[280px] items-center gap-1 rounded-full bg-black/6 p-1 max-sm:h-10 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <Button
              variant="borderless"
              size="md"
              className="h-full w-9 shrink-0 rounded-full p-0 hover:bg-background-1"
              onClick={() => setSelectedDate(addDays(selectedDate, -1))}
              title={t('wash.date.previous')}
              aria-label={t('wash.date.previous')}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <label
              className="relative flex h-full min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-background-1 px-3 text-14 font-semibold shadow-2 transition-colors focus-within:ring-4 focus-within:ring-primary/40"
              title={t('wash.date.choose')}
            >
              <Calendar size={15} aria-hidden="true" className="shrink-0 text-primary" />
              <span className="truncate select-none">{formatDate(selectedDate)}</span>
              <input
                type="date"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                aria-label={t('wash.date.choose')}
                value={selectedDate}
                onClick={event => {
                  try { event.currentTarget.showPicker?.(); } catch { /* przeglądarka bez showPicker */ }
                }}
                onChange={e => setSelectedDate(e.target.value || operationalYmd())}
              />
            </label>
            <Button
              variant="borderless"
              size="md"
              className="h-full w-9 shrink-0 rounded-full p-0 hover:bg-background-1"
              onClick={() => setSelectedDate(addDays(selectedDate, 1))}
              title={t('wash.date.next')}
              aria-label={t('wash.date.next')}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
          </div>
          {selectedDate !== operationalYmd() && (
            <Button variant="gray" size="md" className="h-11 max-sm:h-10 max-sm:px-3" onClick={() => setSelectedDate(operationalYmd())}>
              {t('common.today')}
            </Button>
          )}
          {isAdmin && (
            <Button
              variant="filled"
              size="md"
              className="h-11 font-semibold max-sm:hidden"
              onClick={() => setManualPlanOpen(true)}
              disabled={!canAddOnSelectedDate}
              title={!canAddOnSelectedDate ? t('wash.manualPlan.sundayUnavailable') : undefined}
              startContent={<Plus size={16} aria-hidden="true" />}
            >
              {t('wash.manualPlan.open')}
            </Button>
          )}
          <Button
            variant="outline"
            size="md"
            className="h-11 bg-background-1 inset-ring inset-ring-black-10 max-sm:hidden"
            onClick={refreshAll}
            disabled={workflowLoading}
            startContent={<RefreshCw size={16} aria-hidden="true" className={workflowLoading ? 'animate-spin' : ''} />}
          >
            {t('common.refresh')}
          </Button>
        </div>}
      </div>
  );

  const fleetModal = trolleysModalOpen && (
    <TrolleysDashboardModal
      onClose={() => {
        setTrolleysModalOpen(false);
        setHistoryTrolley(null);
      }}
      sessionToken={sessionToken}
      trolleyCount={trolleyCount}
      inventory={trolleyInventory}
      inventoryLink={hasWashRole || trolleyInventory ? INVENTORY_VIEW : undefined}
      activeTrolleyByNo={activeTrolleyByNo}
      clients={clients}
      initialTrolley={historyTrolley}
      historyOnly={showingInventory}
      canForceReset={isAdmin}
      actorName={user?.name}
      onRefresh={refreshAll}
    />
  );

  if (showingHistory) {
    return (
      <div className="laundry-shell">
        {toolbar}
        <LaundryHistoryView
          key={sessionToken}
          sessionToken={sessionToken}
          initialFrom={addDays(selectedDate, -13)}
          initialTo={selectedDate}
          scheduleByRoute={scheduleByRoute}
          dailyServiceByClient={dailyServiceByClient}
        />
      </div>
    );
  }

  if (showingInventory) {
    return (
      <div className="laundry-shell">
        {toolbar}
        <TrolleyInventoryView
          key={sessionToken}
          inventory={trolleyInventory}
          activeTrolleyByNo={activeTrolleyByNo}
          sessionToken={sessionToken}
          canEdit={hasWashRole}
          canCorrect={isAdmin}
          loading={workflowLoading}
          loadError={workflowError}
          historyOpen={trolleysModalOpen}
          onRefresh={fetchWorkflow}
          onOpenHistory={trolleyNo => {
            setHistoryTrolley(trolleyNo);
            setTrolleysModalOpen(true);
          }}
        />
        {fleetModal}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 px-1 pb-11 xl:grid-cols-[minmax(0,1fr)_clamp(320px,24vw,400px)] min-[1800px]:grid-cols-[minmax(0,1fr)_420px]">
      <div className="xl:col-span-full">{toolbar}</div>
      {workflowError && (
        <div className={`rounded-16 bg-orange/15 px-4 py-3 text-14 xl:col-span-full ${INK.orange}`} role="status">
          {t('wash.workflowWarning', { message: workflowError.message || t('wash.loadWorkflowError') })}
        </div>
      )}

      <section className="snow flex min-w-0 flex-col gap-4" aria-labelledby="laundry-plan-title">
        <h2 className="sr-only" id="laundry-plan-title">{t('wash.title')}</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Typography size={14} className="tabular-nums text-text-secondary max-sm:hidden">
            {t('wash.batchCount', { count: filteredLaundryGroups.length })}
          </Typography>
          <Tabs value={workFilter} onValueChange={setWorkFilter} className="min-w-0 max-w-full max-sm:w-full">
            <TabsList variant="pill" aria-label={t('wash.filterAria')} className={`${SEGMENTED_TRACK} ${SEGMENTED_ITEMS} max-w-full max-sm:flex max-sm:w-full max-sm:justify-start max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&>*]:shrink-0 max-sm:[&>*]:px-2.5 max-sm:[&>*]:text-[13px]`}>
              {WORK_FILTERS.map(filter => (
                <TabsTrigger key={filter.key} value={filter.key} onClick={blurAfterPointerClick}>
                  {t(filter.labelKey)}
                  <span className="ms-1 min-w-5 rounded-full bg-black-4 px-1.5 text-center text-12 tabular-nums">
                    {filterCounts[filter.key] || 0}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div className="laundry-work-list flex flex-col gap-3">
          {filteredLaundryGroups.length === 0 && (
            <div className="rounded-20 bg-background-1 px-6 py-10 text-center text-14 text-text-secondary inset-ring-[0.5px] inset-ring-black-10">
              {t(laundryGroups.length === 0 ? 'wash.noLaundry' : 'wash.noFilterResults')}
            </div>
          )}

          {filteredLaundryGroups.map(group => {
            const route = routeBadge(group.routeId, routeMap);
            const groupIssuedToDriver = group.issuedToDriver
              || group.allCycles.some(cycle => isRealTrolley(cycle) && (cycle.status === 'released' || getCycleTransportState(cycle, entryById, t).isIssuedToDriver));
            const canMarkWashed = hasWashRole && group.pendingIds.length > 0 && !group.hasInTransitLaundry;
            const canUnmarkWashed = hasWashRole && !groupIssuedToDriver && group.readyIds.length === 0 && group.entries.some(entry => entry.washed);
            const canPack = hasPackRole && !group.hasInTransitLaundry && isPackCandidate(group);
            const canAddEmptyTrolleys = hasPackRole && group.stage === 'ready' && !groupIssuedToDriver && !group.hasInTransitLaundry;
            const canRepackLoose = canAddEmptyTrolleys && group.looseCycleIds.length > 0;
            const busyWashed = busyKey === `washed:${group.key}`;
            const busyUnwashed = busyKey === `unwashed:${group.key}`;
            const busyPack = busyKey === `pack:${group.key}`;
            const cycleCorrections = group.cycles.map(getCycleCorrection).filter(Boolean);
            const hasCorrections = canUnmarkWashed || cycleCorrections.length > 0;
            const primaryAction = canMarkWashed
              ? {
                className: '',
                Icon: CheckCircle2,
                label: busyWashed ? t('wash.actions.savingShort') : t('wash.actions.washed'),
                onClick: () => handleMarkWashed(group),
                disabled: busyWashed,
              }
              : canPack
                ? {
                  className: '',
                  Icon: Package,
                  label: busyPack ? t('wash.actions.opening') : t(group.cycles.length > 0 ? 'wash.actions.packMore' : 'wash.actions.pack'),
                  onClick: () => setPackingGroup(group),
                  disabled: busyPack,
                }
                : canRepackLoose
                  ? {
                    className: '',
                    Icon: Package,
                    label: t('wash.actions.repackLoose'),
                    onClick: () => setPackingGroup({ ...group, packingMode: 'repack' }),
                    disabled: busyPack,
                  }
                  : null;
            return (
              <article
                key={group.key}
                className="flex flex-col gap-4 rounded-20 bg-background-1 p-4 inset-ring-[0.5px] inset-ring-black-20 max-sm:gap-3 max-sm:rounded-16 max-sm:p-3.5 md:flex-row md:items-center md:justify-between md:gap-6 md:p-5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-3 max-sm:gap-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:gap-x-2">
                    {route && (
                      <span
                        className="inline-flex shrink-0 items-center rounded-4 px-2 py-0.5 text-[13px] font-semibold tabular-nums"
                        style={route.style}
                      >
                        {route.label}
                      </span>
                    )}
                    <Typography asChild size={18} semibold className="min-w-0 break-words max-sm:text-16">
                      <h3>{group.clientName}</h3>
                    </Typography>
                    <span className="inline-flex items-center gap-1 text-14 font-semibold tabular-nums text-text-secondary max-sm:ms-auto max-sm:text-13">
                      <Scale size={13} aria-hidden="true" />
                      {group.hasKnownWeight ? t('wash.weightKg', { weight: group.kg.toLocaleString(currentLocale()) }) : t('wash.unknownWeight')}
                    </span>
                    {/* Telefon: etap zawsze w nowej linii, waga po prawej od nazwy. */}
                    <span aria-hidden="true" className="hidden max-sm:block max-sm:h-0 max-sm:basis-full" />
                    <StagePill stage={group.stage} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 max-sm:gap-x-3 max-sm:gap-y-1">
                    {group.hasArrivalTrolleys && (
                      <Chip color={group.hasInTransitLaundry ? 'orange' : 'grey'} className="gap-1.5 text-[13px] font-semibold max-sm:text-12">
                        {group.hasInTransitLaundry ? <Truck size={14} aria-hidden="true" /> : <WashingMachine size={14} aria-hidden="true" />}
                        {t(group.hasInTransitLaundry ? 'wash.locationStatus.inVehicle' : 'wash.locationStatus.atLaundry')}
                      </Chip>
                    )}
                    {group.washDate && (
                      <MetaItem icon={Calendar}>{t('wash.plannedWashDate', { date: formatDate(group.washDate) })}</MetaItem>
                    )}
                    {group.departureDate && (
                      <MetaItem icon={Truck}>{t('wash.plannedDepartureDate', { date: formatDate(group.departureDate) })}</MetaItem>
                    )}
                    {group.washedAt && (
                      <MetaItem icon={CheckCircle2}>{t('wash.washedAt', { time: fmtTimeForDay(group.washedAt, selectedDate) })}</MetaItem>
                    )}
                    {group.packedAt && (
                      <MetaItem icon={PackageCheck}>{t('wash.packedAt', { time: fmtTimeForDay(group.packedAt, selectedDate) })}</MetaItem>
                    )}
                  </div>

                  {(group.trolleyCount > 0 || group.cycles.length > 0) && (
                    <div className="flex flex-wrap gap-1.5">
                      {group.arrivalOnlyTrolleyNos.map(trolleyNo => (
                        <Chip color="grey" big className="h-9 px-3.5 tabular-nums max-sm:h-8 max-sm:px-3 max-sm:text-13" key={trolleyNo}>
                          {t('wash.trolleyNumber', { number: trolleyNo })}
                        </Chip>
                      ))}
                      {group.cycles.map(cycle => (
                        isRealTrolley(cycle) ? (
                          <Button
                            key={cycle.id}
                            variant="gray"
                            size="sm"
                            className={`h-9 rounded-80 bg-blue/10 px-3.5 text-14 font-semibold tabular-nums hover:bg-blue/20 max-sm:h-8 max-sm:px-3 max-sm:text-13 ${INK.blue}`}
                            onClick={() => {
                              setHistoryTrolley(String(cycle.trolley_no));
                              setTrolleysModalOpen(true);
                            }}
                            title={t('wash.fleet.openHistory')}
                          >
                            {t('wash.trolleyNumber', { number: cycle.trolley_no })}
                          </Button>
                        ) : (
                          <Chip color="grey" big className="h-9 px-3.5 max-sm:h-8 max-sm:px-3 max-sm:text-13" key={cycle.id}>{t('wash.packing.loose')}</Chip>
                        )
                      ))}
                    </div>
                  )}
                </div>

                {!isReadOnly && (
                  <div className="flex flex-wrap items-center gap-2 max-sm:-mx-3.5 max-sm:border-t max-sm:border-black-4 max-sm:px-3.5 max-sm:pt-3 md:shrink-0 md:justify-end">
                    {primaryAction ? (
                      <Button
                        variant="filled"
                        size="md"
                        className={`h-11 font-semibold max-sm:h-10 max-sm:flex-1 ${primaryAction.className}`}
                        onClick={primaryAction.onClick}
                        disabled={primaryAction.disabled}
                        startContent={<primaryAction.Icon size={16} aria-hidden="true" />}
                      >
                        {primaryAction.label}
                      </Button>
                    ) : group.hasInTransitLaundry && (
                      <Chip color="orange" big className="min-h-11 max-w-full gap-1.5 whitespace-normal font-semibold max-sm:min-h-10 max-sm:flex-1 max-sm:text-13">
                        <Truck size={14} aria-hidden="true" className="shrink-0" />
                        {t('wash.actions.waitingForUnload')}
                      </Chip>
                    )}

                    {canEditEntryDetails && (
                      <Button
                        variant="outline"
                        size="md"
                        className="h-11 bg-background-1 inset-ring inset-ring-black-10 max-sm:h-10"
                        onClick={() => openEntryEditor(group)}
                        startContent={<Pencil size={14} aria-hidden="true" />}
                        endContent={group.entries.length > 1 ? (
                          <span className="min-w-5 rounded-full bg-black-4 px-1.5 text-center text-12 tabular-nums">
                            {group.entries.length}
                          </span>
                        ) : undefined}
                      >
                        {t('wash.actions.editDetails')}
                      </Button>
                    )}

                    {/* modal={false}: bez blokady przewijania — tryb modalny zmieniał
                        style <body> (overflow, margines za pasek przewijania)
                        i strona robiła się szersza po otwarciu menu. */}
                    {(hasCorrections || canAddEmptyTrolleys) && (
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="outline"
                            size="md"
                            className="size-11 p-0 bg-background-1 inset-ring inset-ring-black-10 max-sm:size-10"
                            title={t('wash.actions.more')}
                            aria-label={t('wash.actions.more')}
                          >
                            <MoreHorizontal size={16} aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" collisionPadding={12}>
                          {canAddEmptyTrolleys && (
                            <DropdownMenuItem
                              disabled={busyPack}
                              onSelect={() => setPackingGroup({ ...group, packingMode: 'empty' })}
                            >
                              <Plus size={14} aria-hidden="true" />
                              {t('wash.actions.addEmptyTrolleys')}
                            </DropdownMenuItem>
                          )}
                          {canUnmarkWashed && (
                            <DropdownMenuItem
                              className="text-red-text"
                              disabled={busyUnwashed}
                              title={t('wash.actions.undoWashedTitle')}
                              onSelect={() => handleUnmarkWashed(group)}
                            >
                              <RotateCcw size={14} aria-hidden="true" />
                              {busyUnwashed ? t('wash.actions.undoing') : t('wash.actions.undoWashed')}
                            </DropdownMenuItem>
                          )}
                          {cycleCorrections.map(action => (
                            <DropdownMenuItem
                              key={action.key}
                              className="text-red-text"
                              disabled={action.disabled}
                              onSelect={action.onClick}
                            >
                              <RotateCcw size={14} aria-hidden="true" />
                              {action.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="snow flex min-w-0 flex-col gap-4 xl:sticky xl:top-4" aria-label={t('wash.operationsPlan')}>
        <div className="flex flex-col gap-0.5">
          <Typography asChild size={18} semibold>
            <h2>{t('wash.operationsPlan')}</h2>
          </Typography>
          <Typography size={12} className="text-text-secondary">{t('wash.operationsSubtitle')}</Typography>
        </div>

        <div className="laundry-operations-overview flex flex-col gap-2 rounded-20 bg-background-1 p-2 inset-ring-[0.5px] inset-ring-black-10" aria-label={t('wash.operationsPlan')}>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-16 bg-black-4 md:grid-cols-4 xl:grid-cols-2 [&>*]:bg-background-1">
            <FlowMetric
              icon={WashingMachine}
              label={t('wash.flowOverview.planned')}
              value={metrics.plannedKg}
              tone="planned"
              subtitle={t('wash.flowOverview.plannedHint')}
            />
            <FlowMetric
              icon={CheckCircle2}
              label={t('wash.flowOverview.washed')}
              value={metrics.washedKg}
              tone="washed"
              progress={washedProgress}
              subtitle={t('wash.flowOverview.washedHint')}
            />
            <FlowMetric
              icon={PackageCheck}
              label={t('wash.flowOverview.packed')}
              value={metrics.packedKg}
              tone="packed"
              progress={packedProgress}
              subtitle={t('wash.flowOverview.packedHint')}
            />
            <FlowMetric
              icon={Truck}
              label={t('wash.flowOverview.departure')}
              value={metrics.departureKg}
              tone="departure"
              subtitle={t('wash.flowOverview.departureHint')}
            />
          </div>

          <button
            type="button"
            className="laundry-fleet-summary flex w-full cursor-pointer items-center gap-3 rounded-16 bg-background-2 p-3 text-start transition-colors hover:bg-black-4 focus-ring"
            onClick={() => setTrolleysModalOpen(true)}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-12 bg-background-1 inset-ring-[0.5px] inset-ring-black-10">
              <Archive size={18} aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <Typography size={14} semibold>{t('wash.flowOverview.fleetTitle')}</Typography>
              <Typography size={12} className="text-text-secondary">
                {Array.isArray(trolleyInventory?.expected_trolley_nos) && !trolleyInventory.completed_at
                  ? t('wash.fleet.inventory.foundCount', { count: trolleyInventoryFoundCount(trolleyInventory) })
                  : t('wash.flowOverview.fleetOccupied', { count: metrics.activeTrolleys, total: trolleyCount })}
              </Typography>
            </span>
            <Typography size={14} semibold className={`shrink-0 tabular-nums ${INK.green}`}>
              {t('wash.flowOverview.fleetFree', { count: freeTrolleyCount })}
            </Typography>
            <Maximize2 size={16} aria-hidden="true" className="shrink-0 text-black-40" />
          </button>
        </div>
      </section>

      {packingGroup && (
        <PackingModal
          group={laundryGroups.find(g => g.key === packingGroup.key) || packingGroup}
          onClose={() => setPackingGroup(null)}
          addingEmptyTrolleys={addingEmptyTrolleys}
          repackingLoose={repackingLoose}
          onPackMulti={handlePackMulti}
          onFinishPacking={handleFinishPacking}
          workflowAvailable={Boolean(workflow) && !workflowError}
          workflowError={workflowError}
          onRefreshAvailability={fetchWorkflow}
          sessionToken={sessionToken}
          trolleyNumbers={trolleyNumbers}
          trolleyInventory={trolleyInventory}
          activeTrolleyByNo={activeTrolleyByNo}
        />
      )}

      {entryPickerGroup && (
        <LaundryEntryPicker
          group={entryPickerGroup}
          onClose={() => setEntryPickerGroup(null)}
          onSelect={entry => {
            setEntryPickerGroup(null);
            setEditingEntry(entry);
          }}
        />
      )}

      {manualPlanOpen && (
        <AddEntryModal
          isOpen
          defaultArrDay={manualPlanSlot.day}
          weekKey={manualPlanSlot.weekKey}
          laundryPlannedDate={selectedDate}
          clients={clients.filter(client => client.route_id && !client.archived_at)}
          routes={routes}
          onAdded={refreshAll}
          onClose={() => setManualPlanOpen(false)}
        />
      )}

      {editingEntry && (
        <ViewEditEntryModal
          isOpen
          entry={editingEntry}
          clients={clients}
          routes={routes}
          contextMode="arr"
          initiallyEditing
          source="wash"
          permissionModule="wash"
          allowDeleteInEditor
          packingTrolleyNos={trolleys.filter(cycle => (
            cycle.client_name === editingEntry.client_name && cycle.entry_ids?.includes(editingEntry.id)
            && cycle.status !== 'canceled' && cycle.load_kind !== 'empty_transfer'
            && (!cycle.returned_at || cycle.trolley_no === 'brak')
          )).map(cycle => cycle.trolley_no)}
          onClose={() => setEditingEntry(null)}
          onUpdated={refreshAll}
          onDeleted={refreshAll}
        />
      )}
      
      {fleetModal}
    </div>
  );
}
