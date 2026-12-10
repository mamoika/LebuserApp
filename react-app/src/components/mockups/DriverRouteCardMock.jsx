import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, Navigation2,
  Package, Palette, ShoppingCart,
} from 'lucide-react';
import { toastSuccess, toastWarn } from '../../lib/toast';
import { routeBadgeStyle } from '../../lib/visualSystem';
import { VEHICLE_LABELS } from '../../lib/vehicles';
import { GlassActionButton } from '../liquid-glass/glass-action-button';
import { MOCK_DRIVER_COURSE, PROBLEM_OPTIONS } from './mockData';
import './mockups.css';
import './driverCourseFinish.css';

const TASK_ICON = { dostawa: Package, odbior: ShoppingCart };
const TASK_LABEL = { dostawa: 'Dostawa', odbior: 'Odbiór' };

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
  const sheetRef = useSheetDialog(onClose);
  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onPointerDown={onClose}>
      <div ref={sheetRef} className="ap-sheet" role="dialog" aria-modal="true" aria-labelledby="problem-title" tabIndex={-1} onPointerDown={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <h2 id="problem-title" className="ap-title">Problem lub zmiana</h2>
          <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', textAlign: 'center', marginBottom: '10px' }}>
            Wybierz, co się zmieniło na tym przystanku
          </div>
          {PROBLEM_OPTIONS.map(opt => (
            <button key={opt.key} className="driver-problem-option" onClick={() => onPick(opt)}>
              <span>
                <span className="driver-problem-option-label">{opt.label}</span>
                <div className="driver-problem-option-hint">{opt.hint}</div>
              </span>
              <ChevronRight size={16} color="var(--text-quaternary)" />
            </button>
          ))}
          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-secondary" onClick={onClose}>Zamknij</button>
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
            <button type="button" className="ap-btn ap-btn-secondary" onClick={close} disabled={saving}>
              {t(completed ? 'course.driver.finishedDone' : 'common.back')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DriverRouteCardMock() {
  const { t } = useTranslation();
  const course = MOCK_DRIVER_COURSE;
  const [stopIndex, setStopIndex] = useState(course.startStopIndex);
  const [problemOpen, setProblemOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [finished, setFinished] = useState(null);
  const finishedHeading = useRef(null);

  useEffect(() => {
    if (finished && !endOpen) finishedHeading.current?.focus();
  }, [finished, endOpen]);

  const stops = course.stops;
  const current = stops[stopIndex];
  const isLastStop = stopIndex === stops.length - 1;

  const handleFinishStop = () => {
    if (isLastStop) {
      setEndOpen(true);
      return;
    }
    toastSuccess(t('course.driver.stopCompleted', { name: current.name }));
    setStopIndex(i => i + 1);
  };

  const handlePickProblem = (opt) => {
    setProblemOpen(false);
    toastWarn(`Zgłoszono: ${opt.label} (makieta — brak zapisu w bazie)`);
  };

  if (finished && !endOpen) {
    return (
      <div className="driver-phone">
        <Link to="/mock" className="mock-back-link"><ArrowLeft size={14} /> {t('course.driver.mockFinish.backToMocks')}</Link>
        <div className="driver-focus-card driver-finished-screen">
          <CheckCircle2 size={56} color="var(--accent-green)" style={{ marginBottom: '16px' }} />
          <h1 ref={finishedHeading} tabIndex={-1} style={{ fontSize: '20px', fontWeight: 800, marginBottom: '6px' }}>{t('course.driver.finishedTitle')}</h1>
          <div style={{ fontSize: '14px', color: 'var(--text-tertiary)', marginBottom: '18px' }}>
            {course.routeName} · {t('course.driver.allStopsDone', { count: stops.length })}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.7, fontVariantNumeric: 'tabular-nums' }}>
            {t('course.driver.counterLabel')}: <strong>{finished.km} km</strong><br />
            {t('workTime.workHours')}: <strong>{finished.start}–{finished.end}</strong><br />
            <span style={{ color: 'var(--text-tertiary)' }}>{t('course.driver.finishedHint')}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="driver-phone">
      <Link to="/mock" className="mock-back-link"><ArrowLeft size={14} /> {t('course.driver.mockFinish.backToMocks')}</Link>

      <div className="mock-banner">
        <Palette size={16} aria-hidden="true" /> Makieta „Karta kursu kierowcy" — dane przykładowe, przyciski nie zapisują niczego w bazie.
      </div>

      <div className="driver-top-bar">
        <span className="driver-route-pill">
          <span className="kurs-route-badge" style={{ ...routeBadgeStyle(course.routeDisplay), marginRight: '6px' }}>T{course.routeDisplay}</span>
          {course.routeName} · {VEHICLE_LABELS[course.car]}
        </span>
        <span className="driver-status-pill">W trasie</span>
      </div>

      <div className="driver-progress-track" role="progressbar" aria-label="Postęp kursu" aria-valuemin="1" aria-valuemax={stops.length} aria-valuenow={stopIndex + 1}>
        <div className="driver-progress-fill" style={{ width: `${((stopIndex + 1) / stops.length) * 100}%` }} />
      </div>
      <div className="driver-progress-label">Przystanek {stopIndex + 1} z {stops.length}</div>

      <div className="driver-focus-card">
        <h1 className="driver-client-name">{current.name}</h1>
        <div className="driver-address-row">
          <span className="driver-address-text">{current.address}</span>
          <a
            className="driver-nav-btn"
            href={`https://maps.google.com/?q=${encodeURIComponent(current.address)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Navigation2 size={14} /> Nawiguj
          </a>
        </div>

        <div className="driver-task-list">
          {current.tasks.length === 0 && (
            <div style={{ fontSize: '13px', color: 'var(--text-tertiary)' }}>Brak zadań — tylko potwierdzenie przystanku.</div>
          )}
          {current.tasks.map((task, i) => {
            const Icon = TASK_ICON[task.type];
            return (
              <div className="driver-task-row" key={i}>
                <span className={`driver-task-icon ${task.type}`}><Icon size={16} /></span>
                {TASK_LABEL[task.type]}: {task.qty} {task.unit}
              </div>
            );
          })}
        </div>

        {current.note && (
          <div className="driver-note"><AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '1px' }} /> {current.note}</div>
        )}
      </div>

      <button className="driver-primary-btn" onClick={handleFinishStop}>
        <CheckCircle2 size={19} /> {t(isLastStop ? 'course.driver.finishCourse' : 'course.driver.completeStop')}
      </button>
      <button className="driver-secondary-btn" onClick={() => setProblemOpen(true)}>
        <AlertTriangle size={14} /> Problem lub zmiana
      </button>

      <div className="driver-upcoming">
        <div className="driver-upcoming-title">Pozostałe przystanki</div>
        {stops.slice(stopIndex + 1).map((s, i) => (
          <div className="driver-upcoming-row" key={s.id}>
            <span className="driver-upcoming-index">{stopIndex + i + 2}</span>
            {s.name}
          </div>
        ))}
        {stopIndex === stops.length - 1 && (
          <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', padding: '10px 4px' }}>To ostatni przystanek.</div>
        )}
      </div>

      {problemOpen && <ProblemSheet onClose={() => setProblemOpen(false)} onPick={handlePickProblem} />}
      {endOpen && <EndCourseSheet completed={!!finished} onClose={() => setEndOpen(false)} onConfirm={setFinished} />}
    </div>
  );
}
