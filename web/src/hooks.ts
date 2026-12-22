import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

/** Returns `value` only after it has stopped changing for `delay` ms. */
export function useDebounced<T>(value: T, delay = 320): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

/** Rows keep their own controls usable: a press on one of these is not a row press. */
function isInteractive(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest('input, textarea, select, button, a, label, [contenteditable="true"]');
}

const MOVE_TOLERANCE = 10;

export interface LongPressHandlers {
  onPointerDown: (event: ReactPointerEvent) => void;
  onPointerMove: (event: ReactPointerEvent) => void;
  onPointerUp: (event: ReactPointerEvent) => void;
  onPointerCancel: (event: ReactPointerEvent) => void;
  onContextMenu: (event: ReactMouseEvent) => void;
}

/**
 * Opens the row editor on a 1.5 s press (phone) or a right click (PC).
 *
 * A press that moves more than 10 px is treated as a scroll, and a press that
 * starts on a field, button or link keeps the browser's own behaviour so text
 * selection, the numeric steppers and the `?` tooltip still work.
 */
export function useLongPress(
  onTrigger: () => void,
  delay = 1500,
): LongPressHandlers {
  const timer = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const fired = useRef(false);
  const callback = useRef(onTrigger);
  callback.current = onTrigger;

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => clear, [clear]);

  return {
    onPointerDown: (event) => {
      if (event.pointerType === 'mouse' || event.button !== 0) return;
      if (isInteractive(event.target)) return;
      clear();
      fired.current = false;
      origin.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        timer.current = null;
        fired.current = true;
        if (typeof navigator.vibrate === 'function') navigator.vibrate(12);
        callback.current();
      }, delay);
    },
    onPointerMove: (event) => {
      if (timer.current === null) return;
      const dx = event.clientX - origin.current.x;
      const dy = event.clientY - origin.current.y;
      if (Math.hypot(dx, dy) > MOVE_TOLERANCE) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (event) => {
      if (isInteractive(event.target)) return;
      event.preventDefault();
      clear();
      callback.current();
    },
  };
}
