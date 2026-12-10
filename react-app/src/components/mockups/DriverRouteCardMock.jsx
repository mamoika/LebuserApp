import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, CheckCircle2, Navigation2, Package, Palette, ShoppingCart,
} from 'lucide-react';
import { toastSuccess, toastWarn } from '../../lib/toast';
import { routeBadgeStyle } from '../../lib/visualSystem';
import { VEHICLE_LABELS } from '../../lib/vehicles';
import { GlassActionButton } from '../liquid-glass/glass-action-button';
import DriverCourseStartMock, { DriverMockButton, mockRouteName } from './DriverCourseStartMock';
import { MOCK_DRIVER_COURSE } from './mockData';
import './mockups.css';
import './driverCourseFinish.css';
import './driverCourseMock.css';

const TASK_ICON = { dostawa: Package, odbior: ShoppingCart };
const PROBLEMS = ['partial', 'closed', 'extra', 'car', 'handoff'];

function useSheetDialog(onClose) {
  const ref = useRef(null);
  const dismiss = useEffectEvent(onClose);
  useEffect(() => {
    const previousFocus = document.activeElement;
    ref.current?.focus();
    const onKeyDown = event => {
      if (event.key === 'Escape') dismiss();
      if (event.key === 'Tab' && ref.current) {
        const focusable = [...ref.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus?.();
    };
  }, []);
  return ref;
}

function ProblemSheet({ onClose, onPick }) {
  const { t } = useTranslation();
  const sheetRef = useSheetDialog(onClose);
  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onPointerDown={onClose}>
      <div ref={sheetRef} className="ap-sheet mock-driver-finish-sheet" role="dialog" aria-modal="true" aria-labelledby="problem-title" tabIndex={-1} onPointerDown={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <h2 id="problem-title" className="ap-title">{t('course.driver.problemTitle')}</h2>
          <p className="mock-driver-finish-hint">{t('course.driver.problemHint')}</p>
          <div className="mock-driver-run-actions">
            {PROBLEMS.map(problem => (
              <DriverMockButton key={problem} className="mock-driver-problem-choice" onClick={() => onPick(problem)}>
                {t(`course.driver.problems.${problem}.label`)}
              </DriverMockButton>
            ))}
            <DriverMockButton onClick={onClose}>{t('common.close')}</DriverMockButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function EndCourseSheet({ completed, onClose, onConfirm }) {
  const { t } = useTranslation();
  const [km, setKm] = useState('');
  const [start, setStart] = useState('06:32');
  const [end, setEnd] = useState('14:10');
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef(null);
  const close = () => {
    if (!saving) onClose();
  };
  const sheetRef = useSheetDialog(close);

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const save = () => {
    setSaving(true);
    return new Promise(resolve => {
      // Simulate a save so the prototype can show both button states.
      saveTimer.current = window.setTimeout(() => {
        onConfirm({ km, start, end });
        setSaving(false);
        resolve();
      }, 500);
    });
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onPointerDown={close}>
      <div ref={sheetRef} className="ap-sheet mock-driver-finish-sheet" role="dialog" aria-modal="true" aria-labelledby="end-course-title" tabIndex={-1} onPointerDown={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <h2 id="end-course-title" className="ap-title">{t('course.driver.finishTitle')}</h2>
          <p className="mock-driver-finish-hint">{t('course.driver.allDoneHint')}</p>

          <fieldset className="mock-driver-finish-fields" disabled={saving || completed}>
            <label htmlFor="end-course-km">{t('course.driver.mockFinish.odometer')}</label>
            <input id="end-course-km" type="number" inputMode="numeric" min="0" value={km} onChange={e => setKm(e.target.value)} />
            <div className="mock-driver-finish-hours">
              <div>
                <label htmlFor="end-course-start">{t('workTime.start')}</label>
                <input id="end-course-start" type="time" value={start} onChange={e => setStart(e.target.value)} />
              </div>
              <div>
                <label htmlFor="end-course-end">{t('workTime.end')}</label>
                <input id="end-course-end" type="time" value={end} onChange={e => setEnd(e.target.value)} />
              </div>
            </div>
          </fieldset>

          <div className="ap-btn-group mock-driver-finish-actions">
            <GlassActionButton
              material="tinted"
              size="lg"
              className="mock-driver-finish-button"
              onAction={save}
              disabled={!km || !Number.isSafeInteger(Number(km)) || Number(km) < 0 || !start || !end}
              pendingLabel={t('common.saving')}
              successLabel={t('course.driver.finishedTitle')}
            >
              {t('course.driver.finishCourse')}
            </GlassActionButton>
            <DriverMockButton onClick={close} disabled={saving}>
              {t(completed ? 'course.driver.finishedDone' : 'common.back')}
            </DriverMockButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function DriverCourseRunMock({ selection, onComplete, onRestart }) {
  const { t } = useTranslation();
  const { car, routes } = selection;
  const routeNames = routes.map(route => mockRouteName(t, route)).join(', ');
  const [stopIndex, setStopIndex] = useState(0);
  const [problemOpen, setProblemOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [finished, setFinished] = useState(null);
  const currentHeading = useRef(null);

  useEffect(() => {
    if (!endOpen) currentHeading.current?.focus();
  }, [finished, endOpen]);

  const stops = MOCK_DRIVER_COURSE.stops;
  const current = stops[stopIndex];
  const stopName = stop => stop.nameKey ? t(`course.driver.mockRun.${stop.nameKey}`) : stop.name;
  const isLastStop = stopIndex === stops.length - 1;

  const handleFinishStop = () => {
    if (isLastStop) {
      setEndOpen(true);
      return;
    }
    toastSuccess(t('course.driver.stopCompleted', { name: stopName(current) }));
    setStopIndex(index => index + 1);
  };

  const handlePickProblem = problem => {
    setProblemOpen(false);
    toastWarn(t('course.driver.mockRun.problemReported', { problem: t(`course.driver.problems.${problem}.label`) }));
  };

  const handleComplete = report => {
    setFinished(report);
    onComplete(report);
  };

  if (finished && !endOpen) {
    return (
      <div className="driver-phone">
        <div className="driver-focus-card driver-finished-screen">
          <CheckCircle2 size={56} color="var(--accent-green)" style={{ marginBottom: '16px' }} aria-hidden="true" />
          <h1 ref={currentHeading} tabIndex={-1} style={{ fontSize: '20px', fontWeight: 800, marginBottom: '6px' }}>{t('course.driver.finishedTitle')}</h1>
          <div style={{ fontSize: '14px', color: 'var(--text-tertiary)', marginBottom: '18px' }}>
            {routeNames} · {t('course.driver.allStopsDone', { count: stops.length })}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.7, fontVariantNumeric: 'tabular-nums' }}>
            {t('course.driver.counterLabel')}: <strong>{finished.km} km</strong><br />
            {t('workTime.workHours')}: <strong>{finished.start}–{finished.end}</strong>
          </div>
        </div>
        <DriverMockButton className="mock-driver-start-submit" onClick={onRestart}>{t('course.start.beginCourse')}</DriverMockButton>
      </div>
    );
  }

  return (
    <div className="driver-phone mock-driver-run">
      <div className="mock-banner">
        <Palette size={16} aria-hidden="true" /> {t('course.driver.mockRun.sampleData')}
      </div>

      <div className="driver-top-bar">
        <span className="driver-route-pill">
          {routes.map(route => (
            <span key={route} className="kurs-route-badge" style={{ ...routeBadgeStyle(route), marginRight: '6px' }}>T{route}</span>
          ))}
          {routeNames} · {VEHICLE_LABELS[car]}
        </span>
        <span className="driver-status-pill">{t('course.driver.inRoute')}</span>
      </div>

      <div className="driver-progress-track" role="progressbar" aria-label={t('course.driver.progress')} aria-valuemin="1" aria-valuemax={stops.length} aria-valuenow={stopIndex + 1}>
        <div className="driver-progress-fill" style={{ width: `${((stopIndex + 1) / stops.length) * 100}%` }} />
      </div>
      <div className="driver-progress-label">{t('course.driver.stopOf', { current: stopIndex + 1, total: stops.length })}</div>

      <div className="driver-focus-card">
        <h1 className="driver-client-name" ref={currentHeading} tabIndex={-1}>{stopName(current)}</h1>
        <div className="driver-address-row">
          <span className="driver-address-text">{current.address}</span>
          <DriverMockButton asChild icon={<Navigation2 aria-hidden="true" />} iconPosition="start">
            <a href={`https://maps.google.com/?q=${encodeURIComponent(current.address)}`} target="_blank" rel="noopener noreferrer">
              {t('course.navigate')}
            </a>
          </DriverMockButton>
        </div>

        <div className="driver-task-list">
          {current.tasks.length === 0 && (
            <div style={{ fontSize: '13px', color: 'var(--text-tertiary)' }}>{t('course.driver.mockRun.noTasks')}</div>
          )}
          {current.tasks.map((task, index) => {
            const Icon = TASK_ICON[task.type];
            return (
              <div className="driver-task-row" key={index}>
                <span className={`driver-task-icon ${task.type}`}><Icon size={16} aria-hidden="true" /></span>
                {t(`course.driver.mockRun.tasks.${task.type}`)}: {t(`course.driver.mockRun.units.${task.unit}`, { count: task.qty })}
              </div>
            );
          })}
        </div>

        {current.note && <div className="driver-note"><AlertTriangle size={14} aria-hidden="true" /> {t(`course.driver.mockRun.${current.note}`)}</div>}
      </div>

      <div className="mock-driver-run-actions">
        <DriverMockButton className="mock-driver-run-primary" icon={<CheckCircle2 aria-hidden="true" />} iconPosition="start" onClick={handleFinishStop}>
          {t(isLastStop ? 'course.driver.finishCourse' : 'course.driver.completeStop')}
        </DriverMockButton>
        <DriverMockButton icon={<AlertTriangle aria-hidden="true" />} iconPosition="start" onClick={() => setProblemOpen(true)}>
          {t('course.driver.problemTitle')}
        </DriverMockButton>
      </div>

      <div className="driver-upcoming">
        <div className="driver-upcoming-title">{t('course.driver.remainingStops')}</div>
        {stops.slice(stopIndex + 1).map((stop, index) => (
          <div className="driver-upcoming-row" key={stop.id}>
            <span className="driver-upcoming-index">{stopIndex + index + 2}</span>
            {stopName(stop)}
          </div>
        ))}
        {isLastStop && (
          <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', padding: '10px 4px' }}>{t('course.driver.lastStop')}</div>
        )}
      </div>

      {problemOpen && <ProblemSheet onClose={() => setProblemOpen(false)} onPick={handlePickProblem} />}
      {endOpen && <EndCourseSheet completed={!!finished} onClose={() => setEndOpen(false)} onConfirm={handleComplete} />}
    </div>
  );
}

export default function DriverRouteCardMock() {
  const [selection, setSelection] = useState(null);
  const [history, setHistory] = useState([]);

  return (
    <div className="mock-driver-glass">
      {selection ? (
        <DriverCourseRunMock
          selection={selection}
          onComplete={report => setHistory(current => [{ id: current.length + 1, ...selection, ...report }, ...current])}
          onRestart={() => setSelection(null)}
        />
      ) : <DriverCourseStartMock history={history} onStart={setSelection} />}
    </div>
  );
}
