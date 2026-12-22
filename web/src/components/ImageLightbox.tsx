import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { translate } from '../i18n-core';

/**
 * Full-viewport illustration viewer. The image is scaled up or down to fit the
 * whole viewport while keeping its aspect ratio. Esc, a click anywhere on the
 * backdrop/image, or the close button dismisses it; focus then returns to the
 * thumbnail button that opened it.
 */
export function ImageLightbox({ src, alt = '', onClose }: { src: string; alt?: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [src]);

  return createPortal(
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt || translate('Иллюстрация')}
      onClick={onClose}
    >
      <button
        ref={closeRef}
        type="button"
        className="lightbox__close"
        aria-label={translate('Закрыть')}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        ×
      </button>
      <img className="lightbox__image" src={src} alt={alt} draggable={false} />
    </div>,
    document.body,
  );
}
