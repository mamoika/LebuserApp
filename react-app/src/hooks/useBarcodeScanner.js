import { useEffect, useRef } from 'react';

// Skaner „pisze” jak klawiatura, więc kod trafia też do pola, w którym akurat
// jest kursor (np. waga). Po rozpoznaniu skanu zdejmujemy go z tego pola.
function removeScannedText(code) {
  const element = document.activeElement;
  const isInput = typeof HTMLInputElement !== 'undefined' && element instanceof HTMLInputElement;
  const isTextArea = typeof HTMLTextAreaElement !== 'undefined' && element instanceof HTMLTextAreaElement;
  if (!isInput && !isTextArea) return;
  const value = element.value;
  if (!value || !value.endsWith(code)) return;
  const prototype = isTextArea ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // Natywny setter + zdarzenie input, żeby React zobaczył zmianę.
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value.slice(0, -code.length));
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

export function useBarcodeScanner({ onScan, enabled = true }) {
  const buffer = useRef('');
  const lastKeyTime = useRef(Date.now());

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e) => {
      // Ignore modifier keys
      if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        return;
      }

      const currentTime = Date.now();
      const elapsed = currentTime - lastKeyTime.current;
      lastKeyTime.current = currentTime;

      // If more than 100ms passed since the last key, it's a new sequence (likely human typing).
      // Scanners typically send characters with 5-30ms spacing.
      if (elapsed > 100) {
        buffer.current = '';
      }

      if (e.key === 'Enter') {
        if (buffer.current.length >= 3) {
          // It's a scan, prevent default (e.g. form submission) if the focus was on some input
          // Wait, preventDefault on capture phase can cause issues if someone types fast?
          // We only prevent default if we have a full barcode. But e.key === 'Enter' happens after the barcode.
          
          const scannedCode = buffer.current;
          buffer.current = '';
          removeScannedText(scannedCode);
          
          // Allow focus to continue unless we specifically want to stop it
          onScan(scannedCode, e);
        } else {
          buffer.current = '';
        }
      } else {
        if (e.key.length === 1) {
          buffer.current += e.key;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [enabled, onScan]);
}
