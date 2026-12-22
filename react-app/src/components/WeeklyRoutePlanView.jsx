import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCopy, Clock3, Eye, EyeOff, ListChecks, Plus, Printer, Search, Settings2, Trash2, TriangleAlert, Truck, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { effectiveRouteServiceRules, isRuleScheduledOnDate } from '../lib/serviceSchedule';
import { VEHICLES, VEHICLE_LABELS, weeklyVehicleErrorMessage } from '../lib/vehicles';
import { getRouteColorByDisplay } from '../lib/visualSystem';
import { toastError, toastSuccess } from '../lib/toast';
import {
  copyWeeklyRoutePlan,
  getWeeklyRoutePlan,
  getWeeklyRoutePlanVisibility,
  removeWeeklyRouteAssignment,
  saveWeeklyRouteAssignment,
  saveWeeklyRoutePlanVisibility,
} from '../lib/weeklyRoutePlanRpc';
import { VisitPointEditor, VisitPointPreview } from './WeeklyRouteVisitPoints';

const DAYS = 7; // poniedziałek–niedziela (niedziela na wypadek wyjątkowego kursu)
const ASSIGNMENT_ERROR_KEYS = new Map([
  ['weekly_plan_duplicate_driver', 'weeklyPlan.duplicateDriver'],
  ['weekly_plan_invalid_co_driver', 'weeklyPlan.invalidCoDriver'],
  ['weekly_plan_invalid_visit_points', 'weeklyPlan.visitInvalid'],
]);

function mondayOf(date = new Date()) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}

function addDays(date, count) {
  const result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
}

function ymd(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseRouteIds(value) {
  return String(value || '')
    .split(',')
    .map(part => Number(part.trim()))
    .filter(Number.isFinite);
}

function localTimeValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function plannedStartIso(date, time) {
  if (!date || !time) return null;
  const plannedStart = new Date(`${date}T${time}:00`);
  return Number.isNaN(plannedStart.getTime()) ? null : plannedStart.toISOString();
}

function initialsOf(name) {
  return String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || '?';
}

function formatPlanDate(value, locale) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function isWorkingScheduleValue(value) {
  return !['W', 'UW', 'L4', 'NU', 'NN', 'END'].includes(String(value || '').trim().toUpperCase());
}

function isRouteScheduledOnDate(route, date) {
  return effectiveRouteServiceRules(route).some(rule => isRuleScheduledOnDate(rule, date));
}

function AssignmentSheet({ selection, points, drivers, availableDriverIds, vehicleReservations, busy, onClose, onSave, onRemove, locale, t }) {
  const trip = selection.trip;
  const currentDriverId = trip?.driver_id || '';
  const currentCoDriverId = trip?.co_driver_id ?? null;
  const [driverId, setDriverId] = useState(currentDriverId);
  const [coDriverId, setCoDriverId] = useState(currentCoDriverId);
  const [car, setCar] = useState(trip?.car?.trim().toLowerCase() || '');
  const [startTime, setStartTime] = useState(localTimeValue(trip?.planned_start) || '07:00');
  const [pointsOpen, setPointsOpen] = useState(false);
  const [reservationsOpen, setReservationsOpen] = useState(false);
  const [visitPointDraft, setVisitPointDraft] = useState(undefined);
  const bodyRef = useRef(null);
  const savedOrDraftIds = visitPointDraft === undefined ? trip?.visit_client_ids : visitPointDraft;
  const selectedIds = savedOrDraftIds == null
    ? null
    : points.filter(point => savedOrDraftIds.includes(point.id)).map(point => point.id);

  const selectableDrivers = drivers.filter(driver => (
    driver.id === currentDriverId || (!driver.is_archived && availableDriverIds.has(driver.id))
  ));
  const coDrivers = drivers.filter(driver => (
    driver.id !== driverId && (driver.id === currentCoDriverId || (!driver.is_archived && availableDriverIds.has(driver.id)))
  ));
  const keepCurrentCoDriver = currentCoDriverId && currentCoDriverId !== driverId
    && !coDrivers.some(driver => driver.id === currentCoDriverId);

  const plannedStart = plannedStartIso(selection.date, startTime);
  const selectedConflict = driverId && startTime
    ? vehicleReservations.get(car)?.find(reservation => reservation.startTime === startTime && reservation.driverId !== driverId)
    : undefined;
  const canSave = Boolean(driverId && (!car || plannedStart) && !selectedConflict);

  const submit = () => {
    if (!canSave) return;
    onSave({
      routeId: selection.route.id,
      tripDate: selection.date,
      driverId,
      coDriverId: coDriverId || null,
      car,
      plannedStart,
      visitClientIds: visitPointDraft === undefined ? undefined : selectedIds,
    });
  };

  return (
    <div className="ap-overlay weekly-plan-overlay weekly-plan-assignment-overlay" onPointerDown={onClose}>
      <section className="ap-sheet weekly-plan-sheet weekly-plan-assignment-sheet" role="dialog" aria-modal="true"
        aria-labelledby="weekly-plan-assignment-title" aria-describedby="weekly-plan-assignment-date"
        onPointerDown={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
        <div className="ap-handle" />
        <header className="weekly-plan-sheet-heading">
          <div className="weekly-plan-sheet-heading-main">
            <span className="weekly-plan-sheet-icon" aria-hidden="true"><Truck size={20} /></span>
            <div className="weekly-plan-assignment-heading-copy">
              <h2 id="weekly-plan-assignment-title" className="ap-title">{selection.route.name}</h2>
              <time id="weekly-plan-assignment-date" dateTime={selection.date}>{formatPlanDate(selection.date, locale)}</time>
            </div>
          </div>
          <div className="weekly-plan-heading-actions">
            <button type="button" className="weekly-plan-points-toggle" aria-expanded={pointsOpen} aria-controls="weekly-plan-visit-panel"
              aria-label={t('weeklyPlan.visitPoints')} onClick={() => {
                setPointsOpen(open => !open);
                bodyRef.current?.scrollTo(0, 0);
              }} autoFocus>
              <ListChecks size={17} aria-hidden="true" />
              <span>{t('weeklyPlan.visitPointsShort')}</span>
              {selectedIds !== null && <small>{selectedIds.length}</small>}
            </button>
            <button type="button" className="weekly-plan-close" onClick={onClose} aria-label={t('common.close')}><X size={20} /></button>
          </div>
        </header>
        <div className="weekly-plan-assignment-body" ref={bodyRef}>
          <div id="weekly-plan-visit-panel" hidden={!pointsOpen}>
            <VisitPointEditor route={selection.route} date={selection.date} points={points}
              selectedIds={selectedIds} onChange={setVisitPointDraft} disabled={busy} />
          </div>
          <div className="weekly-plan-form-grid" hidden={pointsOpen}>
            <label className="weekly-plan-field" htmlFor="weekly-plan-driver">
              <span>{t('weeklyPlan.driver')}</span>
              <select id="weekly-plan-driver" value={driverId} onChange={event => {
                const nextDriverId = event.target.value;
                setDriverId(nextDriverId);
                if (nextDriverId === coDriverId) setCoDriverId('');
              }}>
                <option value="">{t('weeklyPlan.chooseDriver')}</option>
                {selectableDrivers.map(driver => (
                  <option value={driver.id} key={driver.id}>
                    {driver.name}
                    {driver.id === currentDriverId && !availableDriverIds.has(driver.id) ? ` (${t('weeklyPlan.currentlyAssigned')})` : ''}
                  </option>
                ))}
              </select>
              {selectableDrivers.length === 0 && (
                <small className="weekly-plan-driver-unavailable">{t('weeklyPlan.noAvailableDrivers')}</small>
              )}
            </label>
            <label className="weekly-plan-field" htmlFor="weekly-plan-start">
              <span>{t('weeklyPlan.startTime')}</span>
              <input id="weekly-plan-start" type="time" required={Boolean(car)} value={startTime}
                aria-describedby={selectedConflict ? 'weekly-plan-vehicle-conflict' : undefined}
                onChange={event => setStartTime(event.target.value)} />
            </label>
            <div className="weekly-plan-driver-fields">
              {coDriverId === null ? (
                <button type="button" className="weekly-plan-add-driver" onClick={() => setCoDriverId('')}>
                  <Plus size={16} aria-hidden="true" /> {t('weeklyPlan.addCoDriver')}
                </button>
              ) : (
                <div className="weekly-plan-co-driver">
                  <label className="weekly-plan-field" htmlFor="weekly-plan-co-driver">
                    <span>{t('weeklyPlan.coDriver')}</span>
                    <select id="weekly-plan-co-driver" value={coDriverId} autoFocus={coDriverId === ''} onChange={event => setCoDriverId(event.target.value)}>
                      <option value="">{t(coDrivers.length || keepCurrentCoDriver ? 'weeklyPlan.chooseDriver' : 'weeklyPlan.noAvailableCoDrivers')}</option>
                      {keepCurrentCoDriver && <option value={currentCoDriverId}>{trip.co_driver_name}</option>}
                      {coDrivers.map(driver => <option value={driver.id} key={driver.id}>{driver.name}</option>)}
                    </select>
                  </label>
                  <button type="button" className="weekly-plan-close weekly-plan-remove-driver" onClick={() => setCoDriverId(null)} aria-label={t('weeklyPlan.removeCoDriver')}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="weekly-plan-vehicle-section" hidden={pointsOpen}>
            <h3 id="weekly-plan-vehicle-label">{t('weeklyPlan.vehicle')}</h3>
            <div className="weekly-plan-vehicle-options" role="group" aria-labelledby="weekly-plan-vehicle-label">
              {VEHICLES.map(vehicle => {
                const reservations = vehicleReservations.get(vehicle.key) || [];
                const isReserved = reservations.some(reservation => reservation.driverId !== driverId);
                const isSelected = car === vehicle.key;
                return (
                  <button
                    key={vehicle.key}
                    type="button"
                    className={`${isSelected ? 'active' : ''}${isReserved ? ' is-reserved' : ''}`}
                    onClick={() => setCar(vehicle.key)}
                    aria-pressed={isSelected}
                  >
                    <span className="weekly-plan-vehicle-name">
                      {vehicle.label}
                      {isSelected && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
                    </span>
                    {reservations.length > 0 && (
                      <span className="weekly-plan-vehicle-time">
                        <Clock3 size={12} aria-hidden="true" />
                        <span>{reservations[0].startTime || t('weeklyPlan.vehicleStartUnknown')}</span>
                        {reservations.length > 1 && <small>{t('weeklyPlan.vehicleMoreReservations', { count: reservations.length - 1 })}</small>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {selectedConflict && (
              <div id="weekly-plan-vehicle-conflict" className="weekly-plan-vehicle-conflict" role="status">
                <TriangleAlert size={16} aria-hidden="true" />
                <p>
                  {t('weeklyPlan.vehicleStartConflict', { driver: selectedConflict.driverName || t('course.start.otherDriver') })}{' '}
                  {t('weeklyPlan.vehicleResolveStartConflict')}
                </p>
              </div>
            )}
            <div className="weekly-plan-vehicle-tools">
              <button type="button" className="weekly-plan-no-vehicle"
                aria-pressed={!car} onClick={() => setCar('')}>
                {!car && <Check size={15} aria-hidden="true" />}
                {t('weeklyPlan.vehicleToConfirm')}
              </button>
              {vehicleReservations.size > 0 && (
                <button type="button" className="weekly-plan-reservations-toggle" aria-controls="weekly-plan-reservations"
                  aria-expanded={reservationsOpen} onClick={() => setReservationsOpen(open => !open)}>
                  {t('weeklyPlan.vehicleReservations')} <ChevronDown size={15} aria-hidden="true" />
                </button>
              )}
            </div>
            {vehicleReservations.size > 0 && (
              <dl className="weekly-plan-reservations" id="weekly-plan-reservations" hidden={!reservationsOpen}>
                {VEHICLES.map(vehicle => {
                  const reservations = vehicleReservations.get(vehicle.key);
                  if (!reservations?.length) return null;
                  return (
                    <div key={vehicle.key}>
                      <dt>{vehicle.label}</dt>
                      {reservations.map(({ driverId: reservedDriverId, driverName, startTime: time }) => (
                        <dd key={`${reservedDriverId}|${time}`}>
                          {t('weeklyPlan.vehicleAssignment', {
                            driver: driverName || t('course.start.otherDriver'), time: time || t('weeklyPlan.vehicleStartUnknown'),
                          })}
                        </dd>
                      ))}
                    </div>
                  );
                })}
              </dl>
            )}
          </div>
        </div>
        <footer className="ap-btn-group weekly-plan-sheet-actions">
          {trip && (
            <button type="button" className="ap-btn weekly-plan-remove" onClick={onRemove} disabled={busy} aria-label={t('weeklyPlan.remove')}>
              <Trash2 size={16} aria-hidden="true" />
              <span>{t('weeklyPlan.remove')}</span>
            </button>
          )}
          <div className="weekly-plan-primary-actions">
            <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
            <button type="button" className="ap-btn ap-btn-primary" onClick={submit} disabled={busy || !canSave}>{busy ? t('common.saving') : t('common.save')}</button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function RouteVisibilitySheet({ routes, hiddenRouteIds, busy, onClose, onSave, t }) {
  const [draftHiddenRouteIds, setDraftHiddenRouteIds] = useState(() => new Set(hiddenRouteIds));
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchingRoutes = routes.filter(route => (
    !normalizedQuery || route.name.toLocaleLowerCase().includes(normalizedQuery)
  ));
  const routeNumber = new Map(routes.map((route, index) => [route.id, index + 1]));
  const visibleCount = routes.length - draftHiddenRouteIds.size;

  const toggleRoute = routeId => {
    setDraftHiddenRouteIds(current => {
      const next = new Set(current);
      if (next.has(routeId)) next.delete(routeId);
      else next.add(routeId);
      return next;
    });
  };

  return (
    <div className="ap-overlay weekly-plan-overlay" style={{ display: 'flex' }} onPointerDown={onClose}>
      <section className="ap-sheet weekly-plan-sheet weekly-plan-visibility-sheet" role="dialog" aria-modal="true" aria-labelledby="weekly-plan-visibility-title" onPointerDown={event => event.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div className="weekly-plan-sheet-heading">
            <div>
              <div className="weekly-plan-kicker"><Settings2 size={14} /> {t('weeklyPlan.visibilityKicker')}</div>
              <h2 id="weekly-plan-visibility-title" className="ap-title">{t('weeklyPlan.visibilityTitle')}</h2>
              <p className="weekly-plan-visibility-description">{t('weeklyPlan.visibilityDescription')}</p>
            </div>
            <button type="button" className="weekly-plan-close" onClick={onClose} aria-label={t('common.close')}><X size={18} /></button>
          </div>

          <label className="weekly-plan-route-search">
            <Search size={16} aria-hidden="true" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t('weeklyPlan.searchRoutes')} aria-label={t('weeklyPlan.searchRoutes')} autoFocus />
          </label>

          <div className="weekly-plan-visibility-controls">
            <strong>{t('weeklyPlan.routesVisible', { visible: visibleCount, total: routes.length })}</strong>
            <div>
              <button type="button" onClick={() => setDraftHiddenRouteIds(new Set())}>{t('weeklyPlan.showAll')}</button>
              <button type="button" onClick={() => setDraftHiddenRouteIds(new Set(routes.map(route => route.id)))}>{t('weeklyPlan.hideAll')}</button>
            </div>
          </div>

          <div className="weekly-plan-route-picker">
            {matchingRoutes.map(route => {
              const visible = !draftHiddenRouteIds.has(route.id);
              const displayNumber = routeNumber.get(route.id);
              return (
                <button
                  type="button"
                  className={visible ? 'is-visible' : 'is-hidden'}
                  key={route.id}
                  onClick={() => toggleRoute(route.id)}
                  aria-pressed={visible}
                >
                  <span className="weekly-plan-route-number" style={{ '--route-color': getRouteColorByDisplay(displayNumber) }}>T{displayNumber}</span>
                  <strong>{route.name}</strong>
                  <span>{visible ? <Eye size={17} /> : <EyeOff size={17} />}{t(visible ? 'weeklyPlan.visible' : 'weeklyPlan.hidden')}</span>
                </button>
              );
            })}
            {!matchingRoutes.length && <div className="weekly-plan-route-picker-empty">{t('weeklyPlan.noMatchingRoutes')}</div>}
          </div>

          <div className="ap-btn-group weekly-plan-sheet-actions weekly-plan-visibility-actions">
            <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
            <button type="button" className="ap-btn ap-btn-primary" onClick={() => onSave([...draftHiddenRouteIds])} disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function WeeklyRoutePlanView({ showBackLink = true, onRouteSelect = null, onPlanLoad = null }) {
  const { t, i18n } = useTranslation();
  const { user, canEditModule, sessionToken } = useAuth();
  const isDriverPlanView = user?.role === 'driver' || Boolean(onRouteSelect);
  const isAdminPlanView = !isDriverPlanView;
  const canManagePlan = canEditModule('route_plan') && !onRouteSelect;
  const [weekStart, setWeekStart] = useState(() => mondayOf());
  const [plan, setPlan] = useState({ trips: [], routes: [], clients: [], drivers: [], availability: [] });
  const [loading, setLoading] = useState(true);
  const [loadedWeek, setLoadedWeek] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState(null);
  const [visitPreview, setVisitPreview] = useState(null);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [hiddenRouteIds, setHiddenRouteIds] = useState(new Set());
  const [visibilityUpdatedAt, setVisibilityUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    if (!sessionToken) return;
    setLoading(true);
    setLoadedWeek(null);
    try {
      const [data, visibility] = await Promise.all([
        getWeeklyRoutePlan(sessionToken, ymd(weekStart)),
        isAdminPlanView ? getWeeklyRoutePlanVisibility(sessionToken) : Promise.resolve(null),
      ]);
      const nextPlan = {
        trips: data?.trips || [],
        routes: data?.routes || [],
        clients: data?.clients || [],
        drivers: data?.drivers || [],
        availability: data?.availability || [],
      };
      setPlan(nextPlan);
      setLoadedWeek(ymd(weekStart));
      if (visibility) {
        setHiddenRouteIds(new Set((visibility.hidden_route_ids || []).map(Number)));
        setVisibilityUpdatedAt(visibility.updated_at || null);
      }
      onPlanLoad?.(nextPlan);
    } catch (error) {
      toastError(`${t('weeklyPlan.loadError')}: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [isAdminPlanView, onPlanLoad, sessionToken, t, weekStart]);

  useEffect(() => { load(); }, [load]);

  const days = useMemo(() => Array.from({ length: DAYS }, (_, index) => addDays(weekStart, index)), [weekStart]);
  const sortedRoutes = useMemo(
    () => [...plan.routes].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    [plan.routes],
  );
  const routeNumber = useMemo(
    () => new Map(sortedRoutes.map((route, index) => [route.id, index + 1])),
    [sortedRoutes],
  );
  const pointsByRoute = useMemo(() => {
    const result = new Map();
    for (const point of plan.clients) {
      if (!result.has(point.route_id)) result.set(point.route_id, []);
      result.get(point.route_id).push(point);
    }
    return result;
  }, [plan.clients]);
  const tripsByCell = useMemo(() => {
    const result = new Map();
    plan.trips.forEach(trip => {
      parseRouteIds(trip.routes).forEach(routeId => result.set(`${trip.trip_date}|${routeId}`, trip));
    });
    return result;
  }, [plan.trips]);
  const assignmentFor = (date, routeId) => tripsByCell.get(`${ymd(date)}|${routeId}`) || null;
  const availableDriversByDate = useMemo(() => {
    const result = new Map();
    plan.availability.forEach(item => {
      if (!result.has(item.work_date)) result.set(item.work_date, new Set());
      if (isWorkingScheduleValue(item.value)) result.get(item.work_date).add(item.driver_id);
    });
    return result;
  }, [plan.availability]);
  const vehicleReservationsForSelection = useMemo(() => {
    const result = new Map();
    if (!selection) return result;
    plan.trips.forEach(trip => {
      if (
        trip.trip_date === selection.date
        && trip.car
        && !parseRouteIds(trip.routes).includes(selection.route.id)
      ) {
        const car = trip.car.trim().toLowerCase();
        const reservations = result.get(car) || [];
        const startTime = localTimeValue(trip.planned_start);
        if (!reservations.some(reservation => reservation.driverId === trip.driver_id && reservation.startTime === startTime)) {
          reservations.push({ driverId: trip.driver_id, driverName: trip.driver_name, startTime });
        }
        result.set(car, reservations);
      }
    });
    for (const reservations of result.values()) {
      reservations.sort((a, b) => (a.startTime || '24:00').localeCompare(b.startTime || '24:00'));
    }
    return result;
  }, [plan.trips, selection]);
  const visibleRoutes = useMemo(() => {
    if (canManagePlan) return sortedRoutes.filter(route => !hiddenRouteIds.has(route.id));
    if (isAdminPlanView) return sortedRoutes.filter(route => !hiddenRouteIds.has(route.id));
    const assigned = new Set([...tripsByCell.keys()].map(key => Number(key.split('|')[1])));
    return sortedRoutes.filter(route => assigned.has(route.id));
  }, [canManagePlan, hiddenRouteIds, isAdminPlanView, sortedRoutes, tripsByCell]);
  const locale = i18n.language?.startsWith('de') ? 'de-DE' : 'pl-PL';
  const weekLabel = `${days[0].toLocaleDateString(locale, { day: '2-digit', month: 'short' })} – ${days[days.length - 1].toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' })}`;
  const visibleRouteIdSet = useMemo(() => new Set(visibleRoutes.map(route => route.id)), [visibleRoutes]);
  const assignedCount = plan.trips.reduce((count, trip) => (
    count + parseRouteIds(trip.routes).filter(routeId => visibleRouteIdSet.has(routeId)).length
  ), 0);
  const unassignedScheduledCount = visibleRoutes.reduce((count, route) => (
    count + days.filter(date => (
      isRouteScheduledOnDate(route, ymd(date)) && !assignmentFor(date, route.id)
    )).length
  ), 0);

  // Obsada trasy w tygodniu: ile dni z harmonogramu ma przypisanego kierowcę.
  const coverageByRoute = new Map(visibleRoutes.map(route => {
    const scheduledDays = days.filter(date => isRouteScheduledOnDate(route, ymd(date)));
    const assigned = scheduledDays.filter(date => assignmentFor(date, route.id)).length;
    return [route.id, { assigned, scheduled: scheduledDays.length }];
  }));

  const mutate = async (action, successMessage) => {
    try {
      setBusy(true);
      await action();
      await load();
      setSelection(null);
      toastSuccess(successMessage);
    } catch (error) {
      const errorKey = ASSIGNMENT_ERROR_KEYS.get(error.message);
      toastError(errorKey ? t(errorKey) : weeklyVehicleErrorMessage(error, t));
      if (['weekly_plan_vehicle_start_conflict', 'weekly_plan_invalid_visit_points'].includes(error.message)) await load();
    } finally {
      setBusy(false);
    }
  };

  const copyPreviousWeek = async () => {
    if (!window.confirm(t('weeklyPlan.copyConfirm'))) return;
    await mutate(
      async () => {
        await copyWeeklyRoutePlan(sessionToken, ymd(addDays(weekStart, -7)), ymd(weekStart));
      },
      t('weeklyPlan.copySuccess'),
    );
  };

  const saveVisibility = async nextHiddenRouteIds => {
    try {
      setBusy(true);
      const result = await saveWeeklyRoutePlanVisibility(
        sessionToken,
        nextHiddenRouteIds,
        visibilityUpdatedAt,
      );
      setHiddenRouteIds(new Set((result.hidden_route_ids || []).map(Number)));
      setVisibilityUpdatedAt(result.updated_at || null);
      setVisibilityOpen(false);
      toastSuccess(t('weeklyPlan.visibilitySaveSuccess'));
    } catch (error) {
      toastError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const today = ymd(new Date());

  return (
    <section className={`weekly-route-plan ${isDriverPlanView ? 'is-driver-plan' : ''}`} aria-labelledby="weekly-plan-title">
      <header className="transport-page-header weekly-plan-header">
        <div className="transport-page-toolbar weekly-plan-toolbar">
          <div className="weekly-plan-heading">
            <p className="transport-page-kicker">{isAdminPlanView ? t('weeklyPlan.adminKicker') : t('weeklyPlan.driverKicker')}</p>
            <h1 id="weekly-plan-title" className="transport-page-title">{isAdminPlanView ? t('weeklyPlan.adminTitle') : t('weeklyPlan.driverTitle')}</h1>
            <p className="transport-page-subtitle">{isAdminPlanView ? t('weeklyPlan.adminDescription') : t('weeklyPlan.driverDescription')}</p>
          </div>
          <div className="weekly-plan-controls">
            <div className="weekly-plan-navigation">
              <button type="button" className="week-nav-btn" aria-label={t('weeklyPlan.previousWeek')} onClick={() => setWeekStart(value => addDays(value, -7))}><ChevronLeft size={19} aria-hidden="true" /></button>
              <div className="weekly-plan-week-label"><strong>{t('weeklyPlan.week')}</strong><span>{weekLabel}</span></div>
              <button type="button" className="week-nav-btn" aria-label={t('weeklyPlan.nextWeek')} onClick={() => setWeekStart(value => addDays(value, 7))}><ChevronRight size={19} aria-hidden="true" /></button>
              <button type="button" className="week-today-btn" onClick={() => setWeekStart(mondayOf())}>{t('weeklyPlan.currentWeek')}</button>
            </div>
            {(canManagePlan || isAdminPlanView || showBackLink) && (
              <div className="transport-page-actions weekly-plan-actions">
                {canManagePlan && (
                  <>
                    <button type="button" onClick={() => setVisibilityOpen(true)} disabled={busy}>
                      <Settings2 size={15} aria-hidden="true" /> {t('weeklyPlan.chooseRoutes')}
                      {hiddenRouteIds.size > 0 && <span className="weekly-plan-hidden-count">{hiddenRouteIds.size}</span>}
                    </button>
                    <button type="button" onClick={copyPreviousWeek} disabled={busy}><ClipboardCopy size={15} aria-hidden="true" /> {t('weeklyPlan.copyPrevious')}</button>
                  </>
                )}
                {isAdminPlanView && (
                  <button type="button" onClick={() => window.print()} disabled={loading || busy || loadedWeek !== ymd(weekStart)}>
                    <Printer size={15} aria-hidden="true" /> {t('weeklyPlan.printPlan')}
                  </button>
                )}
                {showBackLink && <Link to="/clients">{t('weeklyPlan.backToRoutes')}</Link>}
              </div>
            )}
          </div>
        </div>
      </header>

      {isAdminPlanView && (
        <div className="weekly-plan-summary" aria-label={t('weeklyPlan.summary')}>
          <span><Truck size={14} /> {t('weeklyPlan.assigned', { count: assignedCount })}</span>
          <span><Users size={14} /> {t('weeklyPlan.visibleToDrivers')}</span>
          {hiddenRouteIds.size > 0 && <span><EyeOff size={14} /> {t('weeklyPlan.hiddenRoutes', { count: hiddenRouteIds.size })}</span>}
          <span className={unassignedScheduledCount > 0 ? 'is-warning' : ''}>{t('weeklyPlan.unassigned', { count: unassignedScheduledCount })}</span>
        </div>
      )}

      {loading ? <div className="loader">{t('common.loading')}</div> : (<>
        {!canManagePlan && <div className="weekly-plan-mobile-hint"><ChevronRight size={15} aria-hidden="true" /> {t('weeklyPlan.swipeTable')}</div>}
        <div className={`weekly-plan-table-wrap ${!canManagePlan ? 'is-driver-view' : ''}`}>
          <table className="weekly-plan-table">
            <thead>
              <tr>
                <th>{t('weeklyPlan.route')}</th>
                {days.map(date => (
                  <th key={ymd(date)} className={ymd(date) === today ? 'is-today' : ''}>
                    <span className={ymd(date) === today && isAdminPlanView ? 'weekly-plan-screen-only' : undefined}>{ymd(date) === today ? t('weeklyPlan.today') : date.toLocaleDateString(locale, { weekday: 'short' })}</span>
                    {isAdminPlanView && ymd(date) === today && <span className="weekly-plan-print-only">{date.toLocaleDateString(locale, { weekday: 'short' })}</span>}
                    <strong>{date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}</strong>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRoutes.map(route => (
                <tr key={route.id} style={{ '--route-color': getRouteColorByDisplay(routeNumber.get(route.id)) }}>
                  <th scope="row">
                    {!canManagePlan && onRouteSelect ? (
                      <button
                        type="button"
                        className="weekly-plan-route-link"
                        onClick={() => onRouteSelect(route)}
                        aria-label={t('weeklyPlan.openRoute', { route: route.name })}
                      >
                        <span className="weekly-plan-route-number">T{routeNumber.get(route.id)}</span>
                        <span>{route.name}</span>
                      </button>
                    ) : (() => {
                      const coverage = coverageByRoute.get(route.id);
                      const full = coverage && coverage.assigned >= coverage.scheduled;
                      return (
                        <div className="weekly-plan-route-head">
                          <span className="weekly-plan-route-number">T{routeNumber.get(route.id)}</span>
                          <span className="weekly-plan-route-copy">
                            <span className="weekly-plan-route-name">{route.name}</span>
                            {isAdminPlanView && coverage?.scheduled > 0 && (
                              <small className={`weekly-plan-route-coverage ${full ? 'is-full' : 'is-partial'}`}>
                                <i aria-hidden="true"><b style={{ width: `${Math.round((coverage.assigned / coverage.scheduled) * 100)}%` }} /></i>
                                {t('weeklyPlan.coverage', { assigned: coverage.assigned, scheduled: coverage.scheduled })}
                              </small>
                            )}
                          </span>
                        </div>
                      );
                    })()}
                  </th>
                  {days.map(date => {
                    const trip = assignmentFor(date, route.id);
                    const startTime = localTimeValue(trip?.planned_start);
                    const scheduledForDate = isRouteScheduledOnDate(route, ymd(date));
                    const crewNames = [trip?.driver_name, trip?.co_driver_name].filter(Boolean);
                    const hasCoDriver = crewNames.length > 1;
                    const partnerName = !isAdminPlanView && trip?.co_driver_id
                      ? (user?.id === trip.co_driver_id ? trip.driver_name : trip.co_driver_name)
                      : null;
                    const partnerLabel = partnerName ? t('weeklyPlan.withDriver', { driver: partnerName }) : null;
                    const selectedPoints = Array.isArray(trip?.visit_client_ids)
                      ? (pointsByRoute.get(route.id) || []).filter(point => trip.visit_client_ids.includes(point.id))
                      : null;
                    const visitLabel = selectedPoints && t('weeklyPlan.visitCount', { count: selectedPoints.length });
                    const opensPoints = !canManagePlan && isDriverPlanView && selectedPoints !== null;
                    return (
                      <td key={ymd(date)} className={`${ymd(date) === today ? 'is-today' : ''} ${!scheduledForDate ? 'is-off-schedule' : ''}`}>
                        <button
                          type="button"
                          className={`weekly-plan-cell ${trip ? 'has-assignment' : 'is-empty'} ${!scheduledForDate ? 'is-off-schedule' : ''} ${!canManagePlan && (opensPoints || (trip && onRouteSelect)) ? 'is-route-link' : ''}`}
                          disabled={!canManagePlan && !opensPoints && !(trip && onRouteSelect)}
                          onClick={event => {
                            if (canManagePlan) setSelection({ route, date: ymd(date), trip, trigger: event.currentTarget });
                            else if (opensPoints) setVisitPreview({ route, date: ymd(date), points: selectedPoints, trigger: event.currentTarget });
                            else if (trip && onRouteSelect) onRouteSelect(route);
                          }}
                          aria-label={trip
                            ? (opensPoints
                              ? [route.name, visitLabel, partnerLabel].filter(Boolean).join('. ')
                              : !canManagePlan && onRouteSelect
                              ? [t('weeklyPlan.openRoute', { route: route.name }), partnerLabel].filter(Boolean).join('. ')
                              : [route.name, crewNames.join(', '), visitLabel].filter(Boolean).join('. '))
                            : `${route.name}: ${scheduledForDate ? t('weeklyPlan.unassignedShort' ) : t('weeklyPlan.outsideSchedule')}`}
                        >
                          {trip ? <>
                            {isAdminPlanView ? (
                              <span className="weekly-plan-card-head">
                                {crewNames.map((name, index) => (
                                  <span className="weekly-plan-card-driver" key={index === 0 ? trip.driver_id : trip.co_driver_id}>
                                    <span className="weekly-plan-avatar" aria-hidden="true">{initialsOf(name)}</span>
                                    <strong className={hasCoDriver ? 'weekly-plan-screen-only' : undefined}>
                                      {hasCoDriver ? name.trim().split(/\s+/, 1)[0] : name}
                                      {index < crewNames.length - 1 && ','}
                                    </strong>
                                    {hasCoDriver && <strong className="weekly-plan-print-only">{name}</strong>}
                                  </span>
                                ))}
                              </span>
                            ) : <strong className="weekly-plan-driver-time">{startTime || '—'}</strong>}
                            <span className="weekly-plan-card-meta">
                              {trip.car ? VEHICLE_LABELS[trip.car] || trip.car : t('weeklyPlan.vehicleToConfirm')}
                              {isAdminPlanView && startTime ? ` · ${startTime}` : ''}
                            </span>
                            {!isAdminPlanView && partnerLabel && <span className="weekly-plan-partner">{partnerLabel}</span>}
                            {visitLabel && <span className="weekly-plan-visit-count"><ListChecks size={13} aria-hidden="true" />{visitLabel}</span>}
                            {/* Status pokazujemy tylko, gdy coś mówi: wyjątek poza harmonogramem. */}
                            {!scheduledForDate && <em>{t('weeklyPlan.exceptionShort')}</em>}
                          </> : <>
                            <span className="weekly-plan-empty weekly-plan-screen-only">{canManagePlan ? <>{scheduledForDate && <Plus size={13} aria-hidden="true" />}{t(scheduledForDate ? 'weeklyPlan.assign' : 'weeklyPlan.assignException')}</> : '—'}</span>
                            {isAdminPlanView && scheduledForDate && <span className="weekly-plan-print-only">{t('weeklyPlan.unassignedShort')}</span>}
                          </>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {isAdminPlanView && (
                <tr className="weekly-plan-free-row">
                  <th scope="row">{t('weeklyPlan.freeDrivers')}</th>
                  {days.map(date => {
                    const assignedIds = new Set(plan.trips.filter(trip => trip.trip_date === ymd(date)).flatMap(trip => [trip.driver_id, trip.co_driver_id]));
                    const available = availableDriversByDate.get(ymd(date)) || new Set(plan.drivers.map(driver => driver.id));
                    const free = plan.drivers.filter(driver => !driver.is_archived && available.has(driver.id) && !assignedIds.has(driver.id));
                    return <td key={ymd(date)}>{free.length ? free.map(driver => <span key={driver.id} className="weekly-plan-free-chip"><i aria-hidden="true">{initialsOf(driver.name)}</i>{driver.name}</span>) : '—'}</td>;
                  })}
                </tr>
              )}
            </tbody>
          </table>
          {!visibleRoutes.length && <div className="weekly-plan-empty-state">{t('weeklyPlan.noTrips')}</div>}
        </div>
      </>)}

      {selection && <AssignmentSheet
        selection={selection}
        points={pointsByRoute.get(selection.route.id) || []}
        drivers={plan.drivers}
        availableDriverIds={availableDriversByDate.get(selection.date) || new Set(plan.drivers.map(driver => driver.id))}
        vehicleReservations={vehicleReservationsForSelection}
        locale={locale}
        busy={busy}
        t={t}
        onClose={() => {
          if (busy) return;
          setSelection(null);
          selection.trigger.focus();
        }}
        onSave={assignment => mutate(async () => {
          await saveWeeklyRouteAssignment(sessionToken, assignment);
        }, t('weeklyPlan.saveSuccess'))}
        onRemove={() => mutate(() => removeWeeklyRouteAssignment(sessionToken, selection.route.id, selection.date), t('weeklyPlan.removeSuccess'))}
      />}
      {visitPreview && <VisitPointPreview
        route={visitPreview.route}
        date={visitPreview.date}
        points={visitPreview.points}
        onClose={() => {
          setVisitPreview(null);
          visitPreview.trigger.focus();
        }}
      />}
      {visibilityOpen && <RouteVisibilitySheet
        routes={sortedRoutes}
        hiddenRouteIds={hiddenRouteIds}
        busy={busy}
        t={t}
        onClose={() => !busy && setVisibilityOpen(false)}
        onSave={saveVisibility}
      />}
    </section>
  );
}
