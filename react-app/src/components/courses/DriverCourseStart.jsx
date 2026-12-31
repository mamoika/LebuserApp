import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, History, IdCard, Info, LoaderCircle, PlayCircle, Star, Truck, UserCheck } from 'lucide-react';
import { Button, Typography } from '@holakirr/snow-ui';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../context/AuthContext';
import { useAppData } from '../../hooks/useAppData';
import { callExistingTripRpc } from '../../lib/courseRpc';
import { getDriverAppSettings, getDriverCardReminders, getDriverTripsData, getMyDriverTripsOnDate } from '../../lib/readRpc';
import { getWeeklyRoutePlan } from '../../lib/weeklyRoutePlanRpc';
import { routeNamesForTrip } from '../../lib/tripUiHelpers';
import { assignedCarForDate, assignedRouteIdsForDate } from '../../lib/driverPlanAssignments';
import { driverCardBadgeText, getDriverCardReminder } from '../../lib/driverCardReminder';
import { formatCourseShortDate, useCourseLocale } from '../../lib/courseLocale';
import { getRouteColorByDisplay, routeBadgeStyle } from '../../lib/visualSystem';
import { toastError, toastSuccess } from '../../lib/toast';
import { activeTripsByVehicle, courseVehicleErrorMessage, VEHICLES, VEHICLE_LABELS } from '../../lib/vehicles';
import DriverCardDddDialog from './DriverCardDddDialog';
import CourseDateControl from './CourseDateControl';
import '../mockups/mockups.css';

function isSamePersonName(nameA, nameB) {
  if (!nameA || !nameB) return false;
  const a = nameA.toLowerCase().trim().split(/\s+/).sort().join(' ');
  const b = nameB.toLowerCase().trim().split(/\s+/).sort().join(' ');
  return a === b;
}

// Plakietka terminu karty kierowcy — kolor wg stanu z getDriverCardReminder.
// Paleta SnowUI jest nadpisana kolorami aplikacji (tailwind.css); tekst dostaje
// lekko przyciemniony odcień dla kontrastu. Klasy muszą być pełnymi napisami,
// żeby Tailwind je wykrył.
const DRIVER_CARD_TONE = {
  ok: 'bg-green/15 text-[color-mix(in_srgb,var(--color-green),var(--color-black)_30%)]',
  dueSoon: 'bg-orange/15 text-[color-mix(in_srgb,var(--color-orange),var(--color-black)_30%)]',
  overdue: 'bg-red/15 text-[color-mix(in_srgb,var(--color-red),var(--color-black)_30%)]',
  missing: 'bg-black-4 text-text-secondary',
};

function SelectedMark() {
  return (
    <span className="absolute end-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-white">
      <Check size={12} strokeWidth={3} aria-hidden="true" />
    </span>
  );
}

function StartSection({ label, children, hint, className = '' }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 ${className}`}>
      <h2 className="text-12 font-semibold uppercase tracking-[0.06em] text-black-40">{label}</h2>
      {children}
      {hint && (
        <p className="flex items-center gap-1.5 text-12 text-text-secondary">
          <Info size={13} aria-hidden="true" className="shrink-0" />
          {hint}
        </p>
      )}
    </section>
  );
}

export default function DriverCourseStart({ tripDate, onDateChange, onStarted, onHistory }) {
  const { t, locale } = useCourseLocale();
  const { user, sessionToken } = useAuth();
  const { allRoutes } = useAppData();
  const [allTrips, setAllTrips] = useState([]);
  const [defaultCar, setDefaultCar] = useState(null);
  const [carSelection, setCarSelection] = useState(null);
  const [selectedRoutes, setSelectedRoutes] = useState(() => new Set());
  const [driverCard, setDriverCard] = useState(null);
  const [driverCardOpen, setDriverCardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dayData, setDayData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const currentDay = dayData?.date === tripDate ? dayData : null;
  const currentError = loadError?.date === tripDate ? loadError.message : null;
  const selectedCar = carSelection ?? currentDay?.assignedCar ?? defaultCar ?? '';

  const routeMap = useMemo(
    () => Object.fromEntries(allRoutes.map((route, index) => [route.id, { num: index + 1, name: route.name }])),
    [allRoutes],
  );

  const loadTrips = useCallback(async () => {
    if (!sessionToken) return [];
    try { await supabase.rpc('auto_start_due_trips', { p_session_token: sessionToken }); } catch { /* noop */ }
    const data = await getDriverTripsData(sessionToken);
    return data?.trips || [];
  }, [sessionToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [trips, settings, cardReminders] = await Promise.all([
          loadTrips(),
          getDriverAppSettings(sessionToken),
          sessionToken ? getDriverCardReminders(sessionToken).catch(() => ({ cards: [] })) : Promise.resolve({ cards: [] }),
        ]);
        if (cancelled) return;
        setDefaultCar(settings?.driver_cars?.[user?.id] || null);
        const myCard = cardReminders?.my_card || (cardReminders?.cards || []).find(
          c => (user?.employee_id && c.employee_id === user.employee_id) || isSamePersonName(c.name, user?.name)
        ) || null;
        if (myCard) {
          setDriverCard(getDriverCardReminder(myCard));
        } else {
          setDriverCard(null);
        }
        setAllTrips(trips);
      } catch (error) {
        if (!cancelled) toastError(t('course.start.loadError', { message: error.message }));
      }
    })();
    return () => { cancelled = true; };
  }, [loadTrips, sessionToken, t, user?.employee_id, user?.id, user?.name]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [routePlan, myTrips] = await Promise.all([
          getWeeklyRoutePlan(sessionToken, tripDate),
          getMyDriverTripsOnDate(sessionToken, tripDate),
        ]);
        if (cancelled) return;
        const assignments = routePlan?.trips || [];
        setSelectedRoutes(assignedRouteIdsForDate(assignments, user?.id, user?.name, tripDate));
        setDayData({
          date: tripDate,
          assignedCar: assignedCarForDate(assignments, user?.id, user?.name, tripDate),
          trips: myTrips?.trips || [],
        });
        setLoadError(null);
      } catch (error) {
        if (!cancelled) setLoadError({ date: tripDate, message: error.message });
      }
    })();
    return () => { cancelled = true; };
  }, [sessionToken, tripDate, user?.id, user?.name]);

  const selectDate = date => {
    if (busy || date === tripDate) return;
    setDayData(null);
    setLoadError(null);
    setCarSelection(null);
    onDateChange(date);
  };

  const carsInUse = useMemo(() => activeTripsByVehicle(allTrips), [allTrips]);

  const handoverPool = useMemo(
    () => allTrips.filter(trip => trip.status === 'handover' && trip.trip_date === tripDate),
    [allTrips, tripDate],
  );

  const completedCount = currentDay?.trips.filter(trip => trip.status === 'finished').length || 0;
  const existingPlanned = currentDay?.trips.find(trip => trip.status === 'planned');

  const toggleRoute = routeId => {
    setSelectedRoutes(prev => {
      const next = new Set(prev);
      if (next.has(routeId)) next.delete(routeId);
      else next.add(routeId);
      return next;
    });
  };

  const startCourse = async () => {
    if (busy || !currentDay || currentError || !selectedCar) return;
    if (selectedRoutes.size === 0) {
      toastError(t('course.start.selectRoute'));
      return;
    }
    try {
      setBusy(true);
      const { trip } = await callExistingTripRpc('driver_start_trip', sessionToken, {
        p_trip_date: tripDate,
        p_car: selectedCar,
        p_routes: [...selectedRoutes].join(','),
      });
      if (trip?.trip_date !== tripDate) {
        toastError(t('course.start.dateMismatch'));
        return;
      }
      toastSuccess(t('course.start.planned'));
      await onStarted?.(trip.id);
    } catch (error) {
      toastError(t('course.start.startError', { message: courseVehicleErrorMessage(error, t, selectedCar) }));
    } finally {
      setBusy(false);
    }
  };

  const claimTrip = async poolTrip => {
    if (!poolTrip?.id) return;
    if (!window.confirm(t('course.start.claimConfirm', { name: routeNamesForTrip(poolTrip, routeMap) }))) return;
    try {
      setBusy(true);
      const { data, error } = await supabase.rpc('claim_loaded_trip', {
        p_session_token: sessionToken,
        p_trip_id: poolTrip.id,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toastSuccess(t('course.start.claimed'));
      await onStarted?.();
    } catch (error) {
      toastError(t('course.start.claimError', { message: error.message }));
    } finally {
      setBusy(false);
    }
  };

  const resumePlan = async () => {
    if (busy || !existingPlanned) return;
    try {
      setBusy(true);
      await onStarted?.(existingPlanned.id);
    } finally {
      setBusy(false);
    }
  };

  const selectedRouteBadges = allRoutes
    .map((route, index) => ({ id: route.id, display: index + 1, name: route.name }))
    .filter(route => selectedRoutes.has(route.id));
  const dateLabel = formatCourseShortDate(tripDate, locale);

  return (
    <section className="snow driver-phone live-driver-start flex flex-col gap-4" aria-labelledby="driver-start-title">
      <header className="transport-page-header">
        <div className="transport-page-toolbar driver-start-toolbar">
          <div className="min-w-0">
            <p className="transport-page-kicker">{t('course.start.dayStart')}</p>
            <h1 id="driver-start-title" className="transport-page-title">{t('course.start.beginCourse')}</h1>
            {completedCount > 0 && (
              <p className="transport-page-subtitle">{t('course.start.doneForDate', { count: completedCount })}</p>
            )}
          </div>
          <div className="transport-page-actions ms-auto flex flex-wrap items-center justify-end gap-2">
            {driverCard && (
              <Button
                variant="outline"
                size="md"
                className="gap-2 max-[430px]:px-3"
                onClick={() => setDriverCardOpen(true)}
                disabled={busy}
                title={t('course.driverCard.tooltip', { dueOn: driverCard.dueOn || '—' })}
              >
                <IdCard size={17} aria-hidden="true" />
                <span className="max-[430px]:sr-only">{t('course.driverCard.button')}</span>
                <span className={`rounded-8 px-1.5 py-0.5 text-12 font-semibold tabular-nums ${DRIVER_CARD_TONE[driverCard.state] || DRIVER_CARD_TONE.missing}`}>
                  {driverCardBadgeText(driverCard, t)}
                </span>
              </Button>
            )}
            <Button
              variant="outline"
              size="md"
              className="gap-2 max-[430px]:w-11 max-[430px]:p-0"
              onClick={() => onHistory?.(tripDate)}
              disabled={busy}
            >
              <History size={17} aria-hidden="true" />
              <span className="max-[430px]:sr-only">{t('course.driver.courseHistory')}</span>
            </Button>
          </div>
          <div className="driver-start-date">
            <CourseDateControl id="driver-course-date" value={tripDate} onChange={selectDate} disabled={busy} label={t('course.start.courseDate')} />
          </div>
        </div>
      </header>

      {currentError && <p className="driver-empty-row" role="alert">{t('course.start.loadError', { message: currentError })}</p>}
      {!currentDay && !currentError && (
        <div className="live-board-loading" role="status">
          <LoaderCircle className="is-spinning" aria-hidden="true" /> {t('course.start.loading')}
        </div>
      )}

      {existingPlanned && !currentError && (
        <div className="flex flex-col gap-3 rounded-20 bg-primary/8 p-4">
          <div className="flex items-start gap-3">
            <UserCheck size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
            <div className="min-w-0">
              <Typography size={14} semibold className="block">
                {t('course.start.assignedRouteBanner', { route: routeNamesForTrip(existingPlanned, routeMap) })}
              </Typography>
              <Typography size={14} className="mt-0.5 block text-text-secondary">{t('course.start.planningExists')}</Typography>
            </div>
          </div>
          <Button
            variant="filled"
            size="md"
            className="h-10 self-start font-semibold"
            onClick={resumePlan}
            disabled={busy}
            startContent={<PlayCircle size={16} aria-hidden="true" />}
          >
            {t('course.start.startAssigned')} ({routeNamesForTrip(existingPlanned, routeMap)})
          </Button>
        </div>
      )}

      {currentDay && !currentError && !existingPlanned && (
        <div className="flex items-start gap-2.5 rounded-12 bg-black/6 px-3.5 py-2.5 text-[13px] leading-snug text-text-secondary">
          <Info size={16} aria-hidden="true" className="mt-px shrink-0 text-black-40" />
          <span>{t('course.start.mustFollowAssigned')}</span>
        </div>
      )}

      {handoverPool.length > 0 && (
        <div className="flex flex-col rounded-20 bg-background-1 p-4 inset-ring-[0.5px] inset-ring-black-20">
          <h2 className="mb-2 text-12 font-semibold uppercase tracking-[0.06em] text-black-40">
            {t('course.start.handoverPool', { count: handoverPool.length })}
          </h2>
          {handoverPool.map(trip => (
            <div className="flex items-center justify-between gap-3 border-t border-black-4 py-2.5 first-of-type:border-t-0" key={trip.id}>
              <span className="inline-flex min-w-0 items-center gap-2 text-14 font-semibold text-text-secondary">
                <Truck size={15} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{VEHICLE_LABELS[trip.car] || trip.car} · {routeNamesForTrip(trip, routeMap)}</span>
              </span>
              <Button variant="filled" size="md" className="h-10 shrink-0 font-semibold" onClick={() => claimTrip(trip)} disabled={busy}>
                {t('course.start.claim')}
              </Button>
            </div>
          ))}
        </div>
      )}

      {currentDay && !currentError && !existingPlanned && (
        <div className="flex flex-col rounded-20 bg-background-1 inset-ring-[0.5px] inset-ring-black-20">
          <div className="grid gap-6 p-5 max-sm:gap-5 max-sm:p-4 sm:grid-cols-[minmax(0,.6fr)_minmax(0,1.4fr)] sm:gap-8">
            <StartSection
              label={t('course.start.carForDate')}
              hint={!selectedCar ? t('course.start.selectCar') : null}
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-1" role="group" aria-label={t('course.start.carForDate')}>
                {VEHICLES.map(vehicle => {
                  const active = selectedCar === vehicle.key;
                  const occupied = carsInUse.get(vehicle.key);
                  const isDefault = defaultCar === vehicle.key;
                  // Niewybrane: spokojne szare pole bez ramki; ramka tylko przy wyborze.
                  // Zajęte auto: przerywana ramka, bez wypełnienia.
                  const tone = active
                    ? 'border-primary bg-primary/8 text-primary'
                    : occupied
                      ? 'border-dashed border-black-10 bg-transparent text-black-40 hover:bg-black-4'
                      : 'border-transparent bg-black-4 text-black hover:bg-black-10';
                  return (
                    <button
                      key={vehicle.key}
                      type="button"
                      className={`relative flex min-h-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-16 border-2 px-2 py-2.5 text-center transition-colors focus-ring sm:min-h-12 ${tone}`}
                      aria-pressed={active}
                      onClick={() => setCarSelection(selectedCar === vehicle.key ? '' : vehicle.key)}
                    >
                      <span className="text-14 font-semibold leading-tight">{vehicle.label}</span>
                      {isDefault && (
                        <span className="absolute start-2 top-2 text-orange" title={t('course.start.defaultCar')}>
                          <Star size={11} aria-hidden="true" fill="currentColor" />
                        </span>
                      )}
                      {active && <SelectedMark />}
                      {occupied && (
                        <span className="max-w-full truncate text-[11px] text-black-40">
                          {t('course.start.onRouteWithDriver', {
                            driver: occupied.driver_name || t('course.start.otherDriver'),
                          })}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </StartSection>

            <StartSection
              className="max-sm:border-t max-sm:border-black-4 max-sm:pt-5"
              label={t('course.start.routesForDate')}
              hint={selectedRoutes.size === 0 ? t('course.start.selectRoute') : null}
            >
              <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('course.start.routesForDate')}>
                {allRoutes.map((route, index) => {
                  const active = selectedRoutes.has(route.id);
                  const display = index + 1;
                  const color = getRouteColorByDisplay(display);
                  return (
                    <button
                      key={route.id}
                      type="button"
                      className={`flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-16 border-2 px-2.5 py-2 text-start transition-colors focus-ring max-sm:gap-1.5 max-sm:px-2 ${active ? 'text-black' : 'border-transparent bg-black-4 text-black hover:bg-black-10'}`}
                      onClick={() => toggleRoute(route.id)}
                      aria-pressed={active}
                      style={active ? { borderColor: color, background: `${color}14` } : undefined}
                    >
                      <span
                        className="inline-flex min-w-8 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-12 font-semibold tabular-nums max-sm:min-w-7 max-sm:px-1"
                        style={routeBadgeStyle(display)}
                      >
                        T{display}
                      </span>
                      <span className={`min-w-0 flex-1 truncate text-14 max-sm:text-[13px] ${active ? 'font-semibold' : 'font-medium'}`}>{route.name}</span>
                      {active && <Check size={16} aria-hidden="true" className="shrink-0" style={{ color }} />}
                    </button>
                  );
                })}
              </div>
            </StartSection>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black-4 px-5 py-4 max-sm:px-4">
            <span className="whitespace-nowrap text-12 font-semibold tabular-nums text-text-secondary">
              {t('course.planning.courseDate', { date: dateLabel })}
            </span>
            {/* Podsumowanie wyboru (PC): auto + etykiety wybranych tras w kolorach tras. */}
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-sm:hidden" aria-hidden="true">
              {selectedCar && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black-4 px-2.5 py-1 text-[13px] font-semibold">
                  <Truck size={14} aria-hidden="true" />
                  {VEHICLE_LABELS[selectedCar] || selectedCar}
                </span>
              )}
              {selectedRouteBadges.map(({ id, display, name }) => (
                <span
                  key={id}
                  className="rounded-full px-2 py-1 text-12 font-semibold tabular-nums"
                  style={routeBadgeStyle(display)}
                  title={name}
                >
                  T{display}
                </span>
              ))}
            </div>
            <Button
              variant="filled"
              size="lg"
              className="h-11 shrink-0 px-6 text-[15px] font-semibold disabled:text-black-40 max-sm:h-12 max-sm:w-full"
              onClick={startCourse}
              disabled={busy || !selectedCar || selectedRoutes.size === 0}
              startContent={<PlayCircle size={20} aria-hidden="true" />}
            >
              {t('course.start.beginRoute')}
            </Button>
          </div>
        </div>
      )}

      {driverCard && (
        <DriverCardDddDialog
          canImportDdd={false}
          open={driverCardOpen}
          onClose={() => setDriverCardOpen(false)}
          presetDriver={driverCard}
          sessionToken={sessionToken}
        />
      )}
    </section>
  );
}
