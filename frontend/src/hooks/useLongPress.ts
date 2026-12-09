import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

export interface UseLongPressOptions {
  /** Milisegundos necesarios para disparar la pulsación larga. Por defecto: 420ms. */
  delay?: number;
  /** Píxeles máximos de movimiento antes de cancelar (para no interferir con el scroll). */
  moveTolerance?: number;
  /** Desactivar completamente el gesto. */
  disabled?: boolean;
  /** Emitir vibración háptica suave al activarse. */
  haptic?: boolean;
  /** Permitir también clic derecho en escritorio para disparar el menú. */
  allowContextMenu?: boolean;
}

export function triggerHaptic(ms = 14) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignorar si el navegador bloquea la vibración
    }
  }
}

/**
 * Hook reutilizable para pulsación larga (touch y ratón) + menú contextual opcional.
 * Incluye protección contra scroll, vibración háptica y `consumeClick` para evitar
 * que se dispare el clic o navegación subyacente al soltar tras un long-press.
 */
export function useLongPress(
  onLongPress: (coords: { x: number; y: number }) => void,
  options: UseLongPressOptions = {}
) {
  const {
    delay = 420,
    moveTolerance = 10,
    disabled = false,
    haptic = true,
    allowContextMenu = true,
  } = options;

  const [pressing, setPressing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
    setPressing(false);
  }, []);

  useEffect(() => clear, [clear]);

  const onPointerDown = useCallback(
    (e: PointerEvent) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      longPressedRef.current = false;
      clear();
      const pos = { x: e.clientX, y: e.clientY };
      startPosRef.current = pos;
      setPressing(true);
      timerRef.current = window.setTimeout(() => {
        longPressedRef.current = true;
        timerRef.current = null;
        setPressing(false);
        if (haptic) triggerHaptic(14);
        callbackRef.current(pos);
      }, delay);
    },
    [clear, delay, disabled, haptic]
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      if (!startPosRef.current || timerRef.current === null) return;
      const dx = Math.abs(e.clientX - startPosRef.current.x);
      const dy = Math.abs(e.clientY - startPosRef.current.y);
      if (dx > moveTolerance || dy > moveTolerance) {
        clear();
      }
    },
    [clear, moveTolerance]
  );

  const onContextMenu = useCallback(
    (e: MouseEvent) => {
      if (disabled || !allowContextMenu) return;
      e.preventDefault();
      e.stopPropagation();
      // Si el temporizador táctil ya disparó el long-press, no volver a ejecutar el callback
      if (longPressedRef.current) return;
      longPressedRef.current = true;
      clear();
      if (haptic) triggerHaptic(12);
      callbackRef.current({ x: e.clientX, y: e.clientY });
    },
    [allowContextMenu, clear, disabled, haptic]
  );

  /** Llamar al inicio de `onClick`; devuelve `true` si el clic pertenecía al long-press y debe ignorarse. */
  const consumeClick = useCallback((e: MouseEvent): boolean => {
    if (longPressedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      longPressedRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    pressing,
    longPressedRef,
    consumeClick,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onContextMenu,
    },
  };
}
