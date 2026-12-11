// Informacja zwrotna przy skanowaniu: dźwięk + wibracja + duży komunikat na
// środku ekranu. Dźwięki są syntetyzowane (Web Audio), więc nie ma plików do
// ładowania, działają offline i od razu po naciśnięciu „Enter” przez skaner.
//
// Rodzaje (każdy brzmi inaczej, żeby dało się je rozróżnić bez patrzenia):
//   success   — krótkie, jasne „di-ding” w górę: dodano / zapisano.
//   removed   — miękkie „ding-di” w dół: zeskanowano ponownie i zdjęto z listy.
//   duplicate — dwa jednakowe, średnie piknięcia: już zeskanowany, nic się nie zmieniło.
//   error     — niski, podwójny brzęczyk: błąd, trzeba zareagować.

export const SCAN_FEEDBACK_KINDS = ['success', 'removed', 'duplicate', 'error'];

const DURATION_MS = { success: 1100, removed: 1100, duplicate: 1800, error: 2800 };
const VIBRATION = { success: 40, removed: 30, duplicate: [60, 60, 60], error: [180, 80, 180] };

// [częstotliwość Hz, start s, długość s, kształt fali, głośność, opcjonalnie częstotliwość końcowa]
const TONES = {
  success: [
    [1046.5, 0, 0.07, 'triangle', 0.22],
    [1568, 0.075, 0.11, 'triangle', 0.22],
  ],
  removed: [
    [784, 0, 0.08, 'sine', 0.2],
    [523.25, 0.09, 0.12, 'sine', 0.2],
  ],
  duplicate: [
    [659.25, 0, 0.07, 'triangle', 0.2],
    [659.25, 0.14, 0.07, 'triangle', 0.2],
  ],
  error: [
    [220, 0, 0.16, 'square', 0.13, 180],
    [196, 0.22, 0.24, 'square', 0.13, 140],
  ],
};

let audioContext = null;
let showFeedback = null;
let nextId = 0;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext) audioContext = new AudioContextClass();
  if (audioContext.state === 'suspended') void audioContext.resume();
  return audioContext;
}

export function playScanSound(kind) {
  const tones = TONES[kind];
  const ctx = tones && getAudioContext();
  if (!ctx) return;
  const start = ctx.currentTime + 0.01;
  // Filtr łagodzi ostre harmoniczne fali prostokątnej (brzęczyk błędu).
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2400;
  filter.connect(ctx.destination);
  for (const [frequency, offset, length, type, volume, endFrequency] of tones) {
    const at = start + offset;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain);
    gain.connect(filter);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  }
}

export function registerScanFeedbackHost(setter) {
  showFeedback = setter;
  return () => {
    if (showFeedback === setter) showFeedback = null;
  };
}

/**
 * Pokazuje wynik skanu: dźwięk, wibracja (telefon) i komunikat na środku ekranu.
 * Kolejny skan od razu zastępuje poprzedni komunikat.
 */
export function notifyScan({ kind = 'success', title, message } = {}) {
  const safeKind = SCAN_FEEDBACK_KINDS.includes(kind) ? kind : 'success';
  try {
    playScanSound(safeKind);
  } catch {
    // Brak dźwięku nie może blokować skanowania.
  }
  try {
    // Przeglądarka pozwala wibrować dopiero po geście użytkownika (skan = klawisz).
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRATION[safeKind]);
  } catch {
    // Przeglądarka bez wibracji.
  }
  showFeedback?.({ id: ++nextId, kind: safeKind, title, message, duration: DURATION_MS[safeKind] });
}
