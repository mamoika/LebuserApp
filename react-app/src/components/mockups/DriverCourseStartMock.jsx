import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { ArrowLeft, History, Info, PlayCircle } from 'lucide-react';
import { VEHICLES, VEHICLE_LABELS } from '../../lib/vehicles';
import { Checkbox } from '../liquid-glass/controls/Checkbox';
import { GlassButton } from '../liquid-glass/glass-button';
import { GlassLens } from '../liquid-glass/glass-lens';

const ROUTES = Array.from({ length: 10 }, (_, index) => index + 1);

export const mockRouteName = (t, route) => t(`course.driver.mockStart.routes.${route}`);

export function DriverMockButton({ className = '', size = 'lg', ...props }) {
  return (
    <GlassButton {...props} material="tinted" size={size} pull={false} className={`rounded-xl mock-driver-control ${className}`} />
  );
}

function RouteTag({ route }) {
  return <span className="mock-driver-route-tag">T{route}</span>;
}

export default function DriverCourseStartMock({ history, onStart }) {
  const { t } = useTranslation();
  const [view, setView] = useState('start');
  const [car, setCar] = useState(null);
  const [routes, setRoutes] = useState([]);
  const start = useRef(null);
  const heading = useRef(null);
  const returnFocus = useRef(null);

  useEffect(() => {
    if (view === 'start' && returnFocus.current) {
      start.current?.querySelector(`[data-start-action="${returnFocus.current}"]`)?.focus();
    } else heading.current?.focus();
  }, [view]);

  const open = next => {
    returnFocus.current = next;
    setView(next);
  };

  const changeRoute = (route, checked) => {
    setRoutes(current => checked
      ? [...new Set([...current, route])].sort((a, b) => a - b)
      : current.filter(selected => selected !== route));
  };

  if (view !== 'start') {
    const planning = view === 'plan';
    return (
      <section className="mock-driver-start" aria-labelledby="mock-driver-next-heading">
        <header className="mock-driver-start-header">
          <h1 id="mock-driver-next-heading" className="mock-driver-start-title" ref={heading} tabIndex={-1}>
            {t(planning ? 'course.planning.title' : 'course.driver.courseHistory')}
          </h1>
          <DriverMockButton icon={<ArrowLeft aria-hidden="true" />} iconPosition="start" onClick={() => setView('start')}>
            {t('common.back')}
          </DriverMockButton>
        </header>
        {planning ? (
          <>
            <div className="mock-driver-start-panel mock-driver-start-plan">
              <section aria-labelledby="mock-driver-plan-car">
                <h2 id="mock-driver-plan-car">{t('course.start.carToday')}</h2>
                <p>{VEHICLE_LABELS[car]}</p>
              </section>
              <section aria-labelledby="mock-driver-plan-routes">
                <h2 id="mock-driver-plan-routes">{t('course.start.routesToday')}</h2>
                <ul className="mock-driver-plan-routes">
                  {routes.map(route => <li key={route}><RouteTag route={route} /> {mockRouteName(t, route)}</li>)}
                </ul>
              </section>
            </div>
            <DriverMockButton className="mock-driver-start-submit" icon={<PlayCircle aria-hidden="true" />} iconPosition="start" onClick={() => onStart({ car, routes })}>
              {t('course.start.beginCourse')}
            </DriverMockButton>
          </>
        ) : (
          <div className="mock-driver-start-panel mock-driver-history">
            {history.length === 0 ? <p>{t('course.driver.mockStart.historyEmpty')}</p> : (
              <ul>
                {history.map(trip => (
                  <li key={trip.id}>
                    <strong>{trip.routes.map(route => mockRouteName(t, route)).join(', ')}</strong>
                    <span>{VEHICLE_LABELS[trip.car]} · {trip.km} km · {trip.start}–{trip.end}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section ref={start} className="mock-driver-start" aria-labelledby="mock-driver-start-heading">
      <header className="mock-driver-start-header">
        <div>
          <p className="mock-driver-start-kicker">{t('course.start.dayStart')}</p>
          <h1 id="mock-driver-start-heading" className="mock-driver-start-title">{t('course.start.beginCourse')}</h1>
        </div>
        <button
          type="button"
          className="mock-driver-history-button"
          aria-label={t('course.driver.courseHistory')}
          data-start-action="history"
          onClick={() => open('history')}
        >
          <History size={17} aria-hidden="true" />
          <span className="mock-driver-history-label">{t('course.driver.courseHistory')}</span>
        </button>
      </header>

      <p className="mock-driver-start-note">
        <Info size={20} aria-hidden="true" />
        <span>{t('course.start.mustFollowAssigned')}</span>
      </p>

      <div className="mock-driver-start-panel">
        <section aria-labelledby="mock-driver-cars-heading">
          <h2 id="mock-driver-cars-heading">{t('course.start.carToday')}</h2>
          <SegmentedControl
            className="mock-driver-choices mock-driver-car-choices"
            aria-labelledby="mock-driver-cars-heading"
            value={car}
            onValueChange={setCar}
            data-glass-host=""
          >
            <GlassLens value={car} />
            {VEHICLES.map(vehicle => {
              const occupied = vehicle.key === 'iveco';
              return (
                <SegmentedControlItem key={vehicle.key} value={vehicle.key} disabled={occupied} className="mock-driver-car-option">
                  {car === vehicle.key && <span aria-hidden="true" data-glass-highlight="" />}
                  <span className="mock-driver-car-label">
                    <span>{vehicle.label}</span>
                    {occupied && <small>{t('course.start.onRouteWithDriver', { driver: 'Tomasz' })}</small>}
                  </span>
                </SegmentedControlItem>
              );
            })}
          </SegmentedControl>
          <p className="mock-driver-start-hint">{!car && t('course.start.selectCar')}</p>
        </section>

        <section aria-labelledby="mock-driver-routes-heading">
          <h2 id="mock-driver-routes-heading">{t('course.start.routesToday')}</h2>
          <div className="mock-driver-choices mock-driver-route-choices" role="group" aria-labelledby="mock-driver-routes-heading">
            {ROUTES.map(route => (
              <div key={route} className="mock-driver-route-choice">
                <span className="mock-driver-route-tag mock-driver-choice-tag" aria-hidden="true">T{route}</span>
                <Checkbox
                  label={mockRouteName(t, route)}
                  checked={routes.includes(route)}
                  onChange={checked => changeRoute(route, checked)}
                  size="sm"
                />
              </div>
            ))}
          </div>
          <p className="mock-driver-start-hint">{routes.length === 0 && t('course.start.selectRoute')}</p>
        </section>
      </div>

      <DriverMockButton
        className="mock-driver-start-submit"
        disabled={!car || routes.length === 0}
        icon={<PlayCircle aria-hidden="true" />}
        iconPosition="start"
        data-start-action="plan"
        onClick={() => open('plan')}
      >
        {t('course.start.beginRoute')}
      </DriverMockButton>
      <footer className="mock-driver-start-footer">
        <Link to="/mock"><ArrowLeft size={16} aria-hidden="true" /> {t('course.driver.mockFinish.backToMocks')}</Link>
      </footer>
    </section>
  );
}
