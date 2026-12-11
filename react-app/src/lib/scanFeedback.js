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
    [1046.5, 0, 0.08, 'triangle', 0.45],
    [1568, 0.085, 0.13, 'triangle', 0.45],
  ],
  removed: [
    [784, 0, 0.09, 'sine', 0.42],
    [523.25, 0.1, 0.14, 'sine', 0.42],
  ],
  duplicate: [
    [659.25, 0, 0.08, 'triangle', 0.42],
    [659.25, 0.15, 0.08, 'triangle', 0.42],
  ],
  error: [
    [220, 0, 0.17, 'square', 0.28, 180],
    [196, 0.23, 0.26, 'square', 0.28, 140],
  ],
};

let audioContext = null;
let showFeedback = null;
let nextId = 0;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext) {
    // iPhone: bez tego przełącznik wyciszenia ucisza dźwięki z Web Audio.
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {
      // Starsza przeglądarka.
    }
    audioContext = new AudioContextClass();
  }
  return audioContext;
}

/** Planuje dźwięk danego rodzaju w podanym kontekście (też OfflineAudioContext). */
export function scheduleScanTones(ctx, kind, startAt = ctx.currentTime + 0.01) {
  const tones = TONES[kind];
  if (!tones) return;
  // Filtr łagodzi ostre harmoniczne fali prostokątnej (brzęczyk błędu).
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2600;
  filter.connect(ctx.destination);
  for (const [frequency, offset, length, type, volume, endFrequency] of tones) {
    const at = startAt + offset;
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

/**
 * Przeglądarki pozwalają włączyć dźwięk tylko w trakcie gestu użytkownika.
 * Wynik skanu bywa po odpowiedzi serwera (już po geście), więc dźwięk
 * odblokowujemy wcześniej: przy pierwszym kliknięciu, dotyku albo klawiszu
 * (skaner też wysyła klawisze). Krótki, cichy bufor „budzi” Safari/iOS.
 */
export function unlockScanAudio() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  try {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Bez znaczenia — następny gest spróbuje ponownie.
  }
}

const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'keydown', 'click'];

/** Nasłuchuje pierwszego gestu i odblokowuje dźwięk; zwraca funkcję sprzątającą. */
export function installScanAudioUnlock() {
  if (typeof window === 'undefined') return () => {};
  const remove = () => UNLOCK_EVENTS.forEach(type => window.removeEventListener(type, handler, true));
  function handler() {
    unlockScanAudio();
    if (audioContext?.state === 'running') remove();
  }
  UNLOCK_EVENTS.forEach(type => window.addEventListener(type, handler, true));
  return remove;
}

export function playScanSound(kind) {
  const ctx = getAudioContext();
  if (!ctx || !TONES[kind]) return;
  if (ctx.state === 'running') {
    scheduleScanTones(ctx, kind);
    return;
  }
  // Zablokowany kontekst: najpierw wznowienie, dopiero potem dźwięk.
  ctx.resume().then(() => scheduleScanTones(ctx, kind)).catch(() => {});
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
