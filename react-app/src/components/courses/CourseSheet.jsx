import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function CourseSheet({ titleId, title, header, onClose, busy = false, className = '', overlayClassName = '', children }) {
  const sheetRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement;
    sheetRef.current?.focus({ preventScroll: true });
    return () => { previous?.focus?.({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    const keydown = event => {
      if (event.key === 'Escape' && !busy) onCloseRef.current();
      if (event.key === 'Tab' && sheetRef.current) {
        const focusable = [...sheetRef.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')];
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && [first, sheetRef.current].includes(document.activeElement)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); };
  }, [busy]);

  const node = (
    <div className={`ap-overlay ${overlayClassName}`.trim()} style={{ display: 'flex' }} onPointerDown={() => !busy && onClose()}>
      <div
        ref={sheetRef}
        className={`ap-sheet ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onPointerDown={event => event.stopPropagation()}
      >
        <div className="ap-handle" />
        <div className="ap-content">
          {header ?? <h2 id={titleId} className="ap-title">{title}</h2>}
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return node;
  return createPortal(node, document.body);
}
