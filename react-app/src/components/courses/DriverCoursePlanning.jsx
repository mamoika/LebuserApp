import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock, CheckCircle2, ChevronDown, Clock3, LoaderCircle, MapPin, Navigation2, Package, PlayCircle,
  RotateCcw, Truck, UserCheck, X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAppData } from '../../hooks/useAppData';
import {
  addDirtyPlannedStop, callExistingTripRpc, courseCancellationErrorMessage, pickupPlannedClean,
  removeDirtyPlannedStop, setPlannedCourseVehicle, skipPlannedStop, startFinalizedDriverTrip, undoPlannedCleanPickup,
} from '../../lib/courseRpc';
import { getDriverTripsData } from '../../lib/readRpc';
import { laundryActionErrorMessage } from '../../lib/laundryRpc';
import {
  buildDirtyOnlyCandidates, buildReadyCleanGroups, summarizeStopTasks,
} from '../../lib/courseTaskHelpers';
import { buildCourseStopComparator } from '../../lib/courseStopOrder';
import { operationalYmd } from '../../lib/dateUtils';
import { parseRouteIds, routeNamesForTrip } from '../../lib/tripUiHelpers';
import { routeBadgeStyle } from '../../lib/visualSystem';
import { toastError, toastSuccess } from '../../lib/toast';
import { activeTripsByVehicle, courseVehicleErrorMessage, VEHICLES, VEHICLE_LABELS } from '../../lib/vehicles';
import { RouteChip, mapsUrlForStop } from './CourseUiBits';
import PlannedPickupSheet from './sheets/PlannedPickupSheet';
import '../mockups/mockups.css';

function formatPlanningDate(value, language) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(language?.startsWith('de') ? 'de-DE' : 'pl-PL', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatPackedAt(value, language) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(language === 'de' ? 'de-DE' : 'pl-PL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ReadyCleanCard({ group, busy, readOnly, language, onPickup, onUndo, t }) {
  const hasLoaded = group.loadedIds.length > 0;
  const packedBy = group.packedBy.length ? group.packedBy.join(', ') : t('course.planning.packerUnknown');
  const trolleyLabel = group.trolleyNos.length
    ? t('course.planning.trolleyNumbers', { list: group.trolleyNos.join(', ') })
    : t('course.planning.noTrolley');

  return (
    <article className={`live-load-card${hasLoaded ? ' is-loaded' : ''}`}>
      <div className="live-load-card-main">
        <div className="live-load-card-title">
          <strong>{group.client_name}</strong>
          {group.isUrgent && <span className="live-load-urgent">{t('course.driver.urgentShort')}</span>}
        </div>
        {group.departureDates.length > 0 && (
          <div className="live-load-departure">
            <CalendarClock size={14} aria-hidden="true" />
            <span>{t('course.planning.laundryDeparture', {
              date: group.departureDates.map(date => formatPlanningDate(date, language)).join(' · '),
            })}</span>
          </div>
        )}
        <div className="live-load-card-meta">
          <span><Package size={14} aria-hidden="true" /> {group.kg ? `${group.kg} kg` : t('entry.noWeight')}</span>
          <span>{trolleyLabel}</span>
        </div>
        <div className="live-load-packed-meta">
          <span>{t('course.planning.packedBy', { name: packedBy })}</span>
          <span><Clock3 size={13} aria-hidden="true" /> {formatPackedAt(group.packedAt, language)}</span>
        </div>
      </div>

      {group.isUpcoming && <p className="live-load-upcoming">{t('course.planning.upcomingLaundry')}</p>}

      {hasLoaded && (
        <div className="live-load-loaded-row">
          <div className="live-load-status">
            <CheckCircle2 size={17} aria-hidden="true" />
            {t('course.planning.onVehicle')}
          </div>
          {!readOnly && (
            <button type="button" className="live-load-undo" onClick={() => onUndo(group)} disabled={busy}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('course.planning.undoPickup')}
            </button>
          )}
        </div>
      )}

      {!readOnly && group.pendingIds.length > 0 && (
        <button type="button" className="live-start-claim-btn" onClick={() => onPickup(group)} disabled={busy}>
          {t('course.planning.pickup')}
        </button>
      )}
    </article>
  );
}

export default function DriverCoursePlanning({ trip, stops = [], adminMode = false, readOnly = false, onUpdated, onStopAdded, onCancelled, onSwitchRoute = null }) {
  const { t, i18n } = useTranslation();
  const { sessionToken } = useAuth();
  const { entries, clients, allRoutes, refetch } = useAppData();
  const [busy, setBusy] = useState(false);
  const [pickupPrompt, setPickupPrompt] = useState(null);
  const [otherReadyOpen, setOtherReadyOpen] = useState(false);
  const [liveTrips, setLiveTrips] = useState([]);
  const workDate = operationalYmd();
  const tripDate = trip?.trip_date;
  const isDifferentDay = !adminMode && Boolean(tripDate) && tripDate !== workDate;
  const isEarlierPlan = isDifferentDay && tripDate < workDate;
  const showEarlierPlanAction = isEarlierPlan && !readOnly;
  const courseDateLabel = tripDate && t('course.planning.courseDate', { date: formatPlanningDate(tripDate, i18n.language) });
  const selectedVehicle = trip?.car?.trim().toLowerCase() || '';
  const vehiclesInUse = useMemo(() => activeTripsByVehicle(liveTrips, trip?.id), [liveTrips, trip?.id]);
  const occupiedVehicle = vehiclesInUse.get(selectedVehicle);

  useEffect(() => {
    if (readOnly || !sessionToken) return undefined;
    let latestRequest = 0;
    const refreshVehicles = async () => {
      if (document.hidden) return;
      const request = ++latestRequest;
      try {
        const data = await getDriverTripsData(sessionToken);
        if (request === latestRequest) setLiveTrips(data?.trips || []);
      } catch {
        // Start is still validated against current vehicle use by the database.
      }
    };
    refreshVehicles();
    const interval = window.setInterval(refreshVehicles, 10_000);
    window.addEventListener('focus', refreshVehicles);
    return () => {
      latestRequest += 1;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshVehicles);
    };
  }, [readOnly, sessionToken]);

  const routeMap = useMemo(
    () => Object.fromEntries(allRoutes.map((route, index) => [route.id, { num: index + 1, name: route.name }])),
    [allRoutes],
  );
  const tripRouteIds = useMemo(
    () => parseRouteIds(trip?.routes),
    [trip?.routes],
  );

  const compareStops = useMemo(
    () => buildCourseStopComparator(clients, allRoutes),
    [clients, allRoutes],
  );

  const orderedStops = useMemo(
    () => [...stops].sort(compareStops),
    [stops, compareStops],
  );

  const ownReady = useMemo(
    () => buildReadyCleanGroups({ entries, trip, scope: 'own' }),
    [entries, trip],
  );
  const otherReady = useMemo(
    () => buildReadyCleanGroups({ entries, trip, scope: 'other' }),
    [entries, trip],
  );
  const otherReadyClientCount = new Set(otherReady.map(group => group.client_name)).size;

  const cleanClients = useMemo(
    () => [...ownReady, ...otherReady].filter(group => !group.isUpcoming).map(group => ({
      client_name: group.client_name,
      route_id: group.route_id,
    })),
    [ownReady, otherReady],
  );

  const dirtyStops = useMemo(
    () => orderedStops.filter(stop =>
      stop.status === 'pending'
      && (
        stop.stop_kind === 'dirty_only'
        || summarizeStopTasks(stop).hasDirty
      )
    ),
    [orderedStops],
  );
  const isDispatcherPlanned = trip?.planning_source === 'dispatcher';
  const scheduledStops = useMemo(
    () => orderedStops.filter(stop => stop.status === 'pending' && (stop.is_weekly_visit || stop.stop_kind === 'scheduled')),
    [orderedStops],
  );

  const dirtyCandidates = useMemo(
    () => buildDirtyOnlyCandidates({ clients, stops, trip, cleanClients }),
    [clients, stops, trip, cleanClients],
  );
  const dirtyCandidateGroups = useMemo(
    () => ({
      own: dirtyCandidates.filter(candidate => !candidate.is_other_route),
      other: dirtyCandidates.filter(candidate => candidate.is_other_route),
    }),
    [dirtyCandidates],
  );
  const loadedGroups = useMemo(
    () => [...ownReady, ...otherReady].filter(group => group.loadedIds.length > 0),
    [ownReady, otherReady],
  );
  const plannedClientNames = useMemo(
    () => new Set([
      ...loadedGroups.map(group => group.client_name),
      ...dirtyStops.map(stop => stop.client_name),
      ...scheduledStops.map(stop => stop.client_name),
    ]),
    [loadedGroups, dirtyStops, scheduledStops],
  );

  const routeDisplay = useMemo(() => {
    const firstRouteId = [...tripRouteIds][0];
    return routeMap[firstRouteId]?.num || firstRouteId || null;
  }, [tripRouteIds, routeMap]);

  const reload = async () => {
    await Promise.all([onUpdated?.(), refetch?.()]);
  };

  const pickupClean = async selection => {
    if (busy || readOnly || !pickupPrompt) return;
    const { group, addOtherRoute } = pickupPrompt;
    try {
      setBusy(true);
      await pickupPlannedClean(sessionToken, trip.id, group.pendingIds, selection, {
        adminMode,
        includeClient: addOtherRoute ? group.client_name : null,
      });
      setPickupPrompt(null);
      toastSuccess(t('course.planning.pickupSuccess', { name: group.client_name }));
      await reload();
    } catch (error) {
      if (error.message === 'delivery_trolley_state_changed') {
        toastError(t('course.planning.pickupTrolleysChanged'));
      } else if (error.message === 'pickup_trolley_unavailable') {
        toastError(t('entry.trolleySelectionChanged'));
      } else {
        toastError(t('course.planning.pickupError'));
      }
    } finally {
      setBusy(false);
    }
  };

  const undoPickup = async group => {
    if (!group.loadedIds.length) return;
    try {
      setBusy(true);
      if (adminMode) {
        await callExistingTripRpc('admin_undo_planned_clean', sessionToken, {
          p_trip_id: trip.id,
          p_ids: group.loadedIds,
        });
      } else {
        await undoPlannedCleanPickup(sessionToken, trip.id, group.loadedIds);
      }
      toastSuccess(t('course.planning.undoPickupSuccess', { name: group.client_name }));
      await reload();
    } catch (error) {
      toastError(laundryActionErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  const addDirtyStop = async candidate => {
    if (!candidate || busy) return;
    try {
      setBusy(true);
      const result = adminMode
        ? await callExistingTripRpc('admin_add_dirty_planned_stop', sessionToken, {
          p_trip_id: trip.id,
          p_client_id: candidate.client_id,
        })
        : await addDirtyPlannedStop(sessionToken, trip.id, candidate.client_id);

      if (result?.stop) onStopAdded?.(result.stop);
      toastSuccess(t('course.planning.dirtyAdded', { name: candidate.client_name }));
    } catch (error) {
      toastError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDirtyClientChange = event => {
    const candidate = dirtyCandidates.find(
      item => String(item.client_id) === event.target.value,
    );
    if (candidate) void addDirtyStop(candidate);
  };

  const removeDirtyStop = async stop => {
    if (stop.stop_kind !== 'dirty_only') return;
    try {
      setBusy(true);
      if (adminMode) {
        await callExistingTripRpc('admin_remove_dirty_planned_stop', sessionToken, {
          p_trip_id: trip.id,
          p_client_name: stop.client_name,
        });
      } else {
        await removeDirtyPlannedStop(sessionToken, trip.id, stop.client_name);
      }
      toastSuccess(t('course.planning.dirtyRemoved', { name: stop.client_name }));
      await reload();
    } catch (error) {
      toastError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const removeScheduledStop = async stop => {
    if (stop.stop_kind !== 'scheduled') return;
    try {
      setBusy(true);
      await skipPlannedStop(sessionToken, stop.id, 'not_today');
      toastSuccess(t('course.planning.removedStop', { name: stop.client_name }));
      await reload();
    } catch (error) {
      toastError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const startDrive = async () => {
    if (!trip || !selectedVehicle || occupiedVehicle) return;
    try {
      setBusy(true);
      if (adminMode) {
        await callExistingTripRpc('admin_start_planned_course', sessionToken, { p_trip_id: trip.id });
      } else {
        await startFinalizedDriverTrip(sessionToken, trip.id);
      }
      toastSuccess(t('course.planning.driveStarted'));
      await onUpdated?.();
    } catch (error) {
      toastError(courseVehicleErrorMessage(error, t, selectedVehicle));
    } finally {
      setBusy(false);
    }
  };

  const changePlannedVehicle = async car => {
    if (busy || !car || car === selectedVehicle || vehiclesInUse.has(car)) return;
    try {
      setBusy(true);
      await setPlannedCourseVehicle(sessionToken, trip.id, car);
      await onUpdated?.();
    } catch (error) {
      toastError(courseVehicleErrorMessage(error, t, car));
    } finally {
      setBusy(false);
    }
  };

  const cancelPlanning = async () => {
    const confirmKey = showEarlierPlanAction ? 'course.planning.cancelEarlierPlanConfirm' : 'course.planning.cancelConfirm';
    if (busy || readOnly || !window.confirm(t(confirmKey))) return;
    try {
      setBusy(true);
      await callExistingTripRpc(adminMode ? 'admin_cancel_planned_course' : 'driver_cancel_trip', sessionToken, { p_trip_id: trip.id });
      toastSuccess(t('course.planning.cancelled'));
      await onCancelled?.();
      if (!onCancelled) await onUpdated?.();
    } catch (error) {
      toastError(courseCancellationErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="driver-phone live-driver-planning" aria-labelledby="driver-planning-title">
      <header className="live-start-header">
        <p className="live-start-kicker">{t('course.planning.kicker')}</p>
        <h1 id="driver-planning-title" className="live-start-title">{t('course.planning.prepareTitle')}</h1>
        {!isDifferentDay && <p className="live-start-subtitle">{t('course.planning.prepareSubtitle')}</p>}
      </header>

      {isDifferentDay && (
        <div className={`live-start-banner live-planning-day-banner${isEarlierPlan ? ' is-past' : ''}`}>
          <CalendarClock size={20} aria-hidden="true" />
          <div>
            <h2>{t(isEarlierPlan ? 'course.planning.earlierPlanTitle' : 'course.planning.futurePlanTitle')}</h2>
            <span>{courseDateLabel}</span>
            <span>{t('course.planning.workDate', { date: formatPlanningDate(workDate, i18n.language) })}</span>
            {showEarlierPlanAction && (
              <div className="live-planning-day-action">
                <p>{t('course.planning.earlierPlanHint')}</p>
                <button type="button" className="driver-secondary-btn" onClick={cancelPlanning} disabled={busy}>
                  {t('course.planning.cancelEarlierPlan')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="live-course-context-card live-planning-summary">
        <div className="driver-top-bar live-course-context-bar">
          <div className="live-course-context-col">
            <span className="live-course-context-label">{t('course.driver.courseLabel')}</span>
            <span className="driver-route-pill">
              {routeDisplay != null && (
                <span className="kurs-route-badge" style={{ ...routeBadgeStyle(routeDisplay), marginRight: '6px' }}>T{routeDisplay}</span>
              )}
              {routeNamesForTrip(trip, routeMap)} · {VEHICLE_LABELS[selectedVehicle] || selectedVehicle || t('weeklyPlan.vehicleToConfirm')}
            </span>
          </div>
          <div className="live-course-context-col is-right">
            <span className="live-course-context-label">{t('course.driver.statusLabel')}</span>
            <span className="driver-status-pill is-planning">{t('course.planning.status')}</span>
          </div>
        </div>
        {!isDifferentDay && courseDateLabel && (
          <p className="live-planning-date">
            <CalendarClock size={15} aria-hidden="true" />
            {courseDateLabel}
          </p>
        )}
        <p className="live-planning-count">
          {t('course.planning.stopCount', { count: plannedClientNames.size })}
        </p>
        {!readOnly && (
          <div className="live-planning-vehicle">
            <label className="live-field-label">
              {t('weeklyPlan.vehicle')}
              <select className="ap-input" value={selectedVehicle} disabled={busy} onChange={event => changePlannedVehicle(event.target.value)}>
                <option value="" disabled>{t('weeklyPlan.vehicleToConfirm')}</option>
                {VEHICLES.map(vehicle => {
                  const occupied = vehiclesInUse.get(vehicle.key);
                  return (
                    <option key={vehicle.key} value={vehicle.key} disabled={Boolean(occupied)}>
                      {vehicle.label}{occupied ? ` · ${t('course.start.onRouteWithDriver', {
                        driver: occupied.driver_name || t('course.start.otherDriver'),
                      })}` : ''}
                    </option>
                  );
                })}
              </select>
            </label>
            {(!selectedVehicle || occupiedVehicle) && (
              <p className="live-planning-vehicle-status" role="status">
                {occupiedVehicle
                  ? t('course.start.carInUse', {
                    car: VEHICLE_LABELS[selectedVehicle] || selectedVehicle,
                    driver: occupiedVehicle.driver_name || t('course.start.otherDriver'),
                  })
                  : t('course.start.selectCar')}
              </p>
            )}
          </div>
        )}
      </div>

      {isDispatcherPlanned && (
        <div className="live-start-banner is-planned">
          <UserCheck size={20} aria-hidden="true" />
          <div>
            <strong>{t('course.start.adminPlanned')}</strong>
            <span>{t('course.start.adminPlannedHint')}</span>
          </div>
        </div>
      )}

      {scheduledStops.length > 0 && (
        <div className="driver-focus-card live-planning-section">
          <h2 className="live-planning-section-title">
            <CalendarClock size={16} aria-hidden="true" />
            {t('course.planning.scheduledTitle')}
          </h2>
          <p className="live-planning-section-hint">{t('course.planning.scheduledHint')}</p>
          <div className="live-dirty-plan-list">
            {scheduledStops.map(stop => (
              <div className="live-dirty-plan-item" key={stop.id}>
                <span className="live-dirty-plan-pin" aria-hidden="true"><CalendarClock size={16} /></span>
                <div className="live-dirty-plan-copy">
                  <strong>{stop.client_name}</strong>
                  <span>
                    <RouteChip routeId={stop.route_id} routeMap={routeMap} />
                    {tripRouteIds.size > 0 && !tripRouteIds.has(stop.route_id) && t('course.planning.otherRouteStop')}
                  </span>
                </div>
                {!readOnly && !stop.is_weekly_visit && (
                  <div className="live-dirty-plan-actions">
                    <button
                      type="button"
                      className="live-dirty-plan-remove"
                      onClick={() => removeScheduledStop(stop)}
                      disabled={busy}
                      aria-label={t('course.planning.removeScheduledAria', { name: stop.client_name })}
                      title={t('course.planning.remove')}
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="driver-focus-card live-planning-section">
        <h2 className="live-planning-section-title">
          <Package size={16} aria-hidden="true" />
          {t('course.planning.ownReadyTitle')}
        </h2>
        <p className="live-planning-section-hint">{t('course.planning.ownReadyHint')}</p>
        {ownReady.length === 0 ? (
          <div className="live-dirty-empty">{t('course.planning.noOwnReady')}</div>
        ) : (
          <div className="live-load-list">
            {ownReady.map(group => (
              <ReadyCleanCard
                key={group.key}
                group={group}
                busy={busy}
                readOnly={readOnly}
                language={i18n.language}
                onPickup={item => setPickupPrompt({ group: item, addOtherRoute: false })}
                onUndo={undoPickup}
                t={t}
              />
            ))}
          </div>
        )}
      </div>

      <div className="driver-focus-card live-planning-section">
        <h2 className="live-planning-section-title">
          <MapPin size={16} aria-hidden="true" />
          {t('course.planning.dirtyOnlyTitle')}
        </h2>
        <p className="live-planning-section-hint">{t('course.planning.dirtyOnlyHint')}</p>

        {!readOnly && dirtyCandidates.length > 0 && (
          <div className="live-dirty-plan-add">
            <select
              className="ap-input live-dirty-plan-select"
              value=""
              onChange={handleDirtyClientChange}
              disabled={busy}
              aria-label={t('course.planning.selectDirtyClient')}
            >
              <option value="">{t('course.planning.selectDirtyClient')}</option>
              {dirtyCandidateGroups.own.length > 0 && (
                <optgroup label={t('course.planning.ownRouteClients')}>
                  {dirtyCandidateGroups.own.map(candidate => (
                    <option key={candidate.client_id} value={candidate.client_id}>
                      {routeMap[candidate.route_id]
                        ? `T${routeMap[candidate.route_id].num} · ${routeMap[candidate.route_id].name} · `
                        : ''}{candidate.client_name}
                    </option>
                  ))}
                </optgroup>
              )}
              {dirtyCandidateGroups.other.length > 0 && (
                <optgroup label={t('course.planning.otherRouteClients')}>
                  {dirtyCandidateGroups.other.map(candidate => (
                    <option key={candidate.client_id} value={candidate.client_id}>
                      {routeMap[candidate.route_id]
                        ? `T${routeMap[candidate.route_id].num} · ${routeMap[candidate.route_id].name} · `
                        : ''}{candidate.client_name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        )}

        {dirtyStops.length === 0 ? (
          <div className="live-dirty-plan-empty">{t('course.planning.noDirtyStops')}</div>
        ) : (
          <div className="live-dirty-plan-list">
            {dirtyStops.map(stop => {
              const clientObj = clients.find(c => c.name === stop.client_name);
              const effectiveStop = {
                ...stop,
                lat: stop.lat || clientObj?.lat,
                lng: stop.lng || clientObj?.lng,
                address: stop.address || clientObj?.address,
              };
              const navUrl = mapsUrlForStop(effectiveStop);

              return (
                <div className="live-dirty-plan-item" key={stop.id}>
                  <span className="live-dirty-plan-pin" aria-hidden="true"><MapPin size={16} /></span>
                  <div className="live-dirty-plan-copy">
                    <strong>{stop.client_name}</strong>
                    <span>
                      <RouteChip routeId={stop.route_id} routeMap={routeMap} />
                      {tripRouteIds.size > 0 && !tripRouteIds.has(stop.route_id) && t('course.planning.otherRouteStop')}
                      {stop.stop_kind !== 'dirty_only' && t('course.planning.dirtyReported')}
                    </span>
                  </div>
                  {(navUrl || (!readOnly && stop.stop_kind === 'dirty_only')) && (
                    <div className="live-dirty-plan-actions">
                      {navUrl && (
                        <a
                          href={navUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="driver-nav-btn live-stop-nav"
                          aria-label={t('clients.navigateToClient', 'Nawiguj do klienta w Google Maps')}
                          title={t('clients.navigateToClient', 'Nawiguj do klienta w Google Maps')}
                        >
                          <Navigation2 size={18} aria-hidden="true" />
                        </a>
                      )}
                      {!readOnly && stop.stop_kind === 'dirty_only' && (
                        <button
                          type="button"
                          className="live-dirty-plan-remove"
                          onClick={() => removeDirtyStop(stop)}
                          disabled={busy}
                          aria-label={t('course.planning.removeDirtyAria', { name: stop.client_name })}
                        >
                          <X size={18} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className={`live-other-ready${otherReadyOpen ? ' is-open' : ''}`}>
        <button
          type="button"
          className="live-other-ready-trigger"
          onClick={() => setOtherReadyOpen(value => !value)}
          aria-expanded={otherReadyOpen}
        >
          <span className="live-other-ready-icon"><Truck size={18} aria-hidden="true" /></span>
          <span className="live-other-ready-copy">
            <strong>{t('course.planning.otherReadyTitle')}</strong>
            <small>
              {otherReady.length > 0
                ? t('course.planning.otherReadyCount', { count: otherReadyClientCount })
                : t('course.planning.noOtherReady')}
            </small>
          </span>
          <span className="live-other-ready-count">{otherReadyClientCount}</span>
          <ChevronDown className="live-other-ready-chevron" size={18} aria-hidden="true" />
        </button>

        {otherReadyOpen && otherReady.length > 0 && (
          <div className="live-other-ready-body">
            <p className="live-planning-section-hint">{t('course.planning.otherReadyHint')}</p>
            <div className="live-load-list">
              {otherReady.map(group => (
                <ReadyCleanCard
                  key={group.key}
                  group={group}
                  busy={busy}
                  readOnly={readOnly}
                  language={i18n.language}
                  onPickup={item => setPickupPrompt({ group: item, addOtherRoute: item.loadedIds.length === 0 })}
                  onUndo={undoPickup}
                  t={t}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {!readOnly && pickupPrompt && (
        <PlannedPickupSheet
          group={pickupPrompt.group}
          sessionToken={sessionToken}
          busy={busy}
          onClose={() => setPickupPrompt(null)}
          onConfirm={pickupClean}
        />
      )}

      {!readOnly && (
        <div className="live-planning-footer">
          <button type="button" className="driver-primary-btn live-planning-start-btn" onClick={startDrive}
            disabled={busy || plannedClientNames.size === 0 || !selectedVehicle || Boolean(occupiedVehicle)}>
            {busy ? <LoaderCircle className="is-spinning" size={20} aria-hidden="true" /> : <PlayCircle size={20} aria-hidden="true" />}
            {t('course.planning.startDrive')}
          </button>
          {onSwitchRoute && (
            <button type="button" className="driver-secondary-btn" onClick={onSwitchRoute} disabled={busy}>
              {t('course.planning.changeRoute')}
            </button>
          )}
          {!showEarlierPlanAction && (
            <button type="button" className="driver-secondary-btn" onClick={cancelPlanning} disabled={busy}>
              {t('course.planning.cancelPlanning')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
