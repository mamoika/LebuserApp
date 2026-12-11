import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleAlert, CircleCheck, CircleMinus, CircleX } from 'lucide-react';
import { installScanAudioUnlock, registerScanFeedbackHost } from '../lib/scanFeedback';
import './ScanFeedbackHost.css';

const ICONS = {
  success: CircleCheck,
  removed: CircleMinus,
  duplicate: CircleAlert,
  error: CircleX,
};

// Duży komunikat wyniku skanu na środku ekranu. Nie blokuje kliknięć
// i znika sam; kolejny skan zastępuje poprzedni komunikat.
export default function ScanFeedbackHost() {
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState(null);

  useEffect(() => registerScanFeedbackHost(setFeedback), []);
  useEffect(() => installScanAudioUnlock(), []);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = setTimeout(() => setFeedback(null), feedback.duration);
    return () => clearTimeout(timer);
  }, [feedback]);

  if (!feedback) return null;
  const Icon = ICONS[feedback.kind];

  return (
    <div className="scan-feedback-layer">
      <div
        key={feedback.id}
        className={`scan-feedback scan-feedback--${feedback.kind}`}
        role={feedback.kind === 'error' ? 'alert' : 'status'}
        aria-live={feedback.kind === 'error' ? 'assertive' : 'polite'}
      >
        <span className="scan-feedback-icon"><Icon size={44} strokeWidth={2.2} aria-hidden="true" /></span>
        <strong className="scan-feedback-title">{feedback.title || t(`scanFeedback.titles.${feedback.kind}`)}</strong>
        {feedback.message && <p className="scan-feedback-message">{feedback.message}</p>}
      </div>
    </div>
  );
}
