import React, {useCallback, useEffect, useRef, useState} from 'react';

interface Offset {
  x: number;
  y: number;
}

const INTERACTIVE_SELECTOR =
  'button, input, textarea, select, option, a, label, [role="button"], [role="switch"], [contenteditable="true"], [data-no-window-drag="true"]';

function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const minDim = Math.min(window.innerWidth, window.innerHeight);
  return coarse || minDim < 640 || window.innerWidth < 768;
}

export function useDraggableFloating(
  resetKey?: string | number | boolean | null,
  options?: {rotated?: boolean}
) {
  const rotated = Boolean(options?.rotated);
  const rotatedRef = useRef(rotated);
  rotatedRef.current = rotated;

  const [isMobile, setIsMobile] = useState<boolean>(detectIsMobile);
  const [offset, setOffset] = useState<Offset>({x: 0, y: 0});
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef<{
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const offsetRef = useRef<Offset>(offset);
  offsetRef.current = offset;

  useEffect(() => {
    const update = () => setIsMobile(detectIsMobile());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    if (!isMobile) return;
    setOffset({x: 0, y: 0});
    setIsDragging(false);
    dragStartRef.current = null;
  }, [isMobile]);

  useEffect(() => {
    setOffset({x: 0, y: 0});
    setIsDragging(false);
    dragStartRef.current = null;
  }, [resetKey]);

  useEffect(() => {
    if (!isDragging || isMobile) return;

    const handlePointerMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const rawDx = e.clientX - start.startClientX;
      const rawDy = e.clientY - start.startClientY;
      const dx = rotatedRef.current ? rawDy : rawDx;
      const dy = rotatedRef.current ? -rawDx : rawDy;
      setOffset({
        x: start.originX + dx,
        y: start.originY + dy,
      });
    };

    const handlePointerUp = () => {
      dragStartRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isDragging, isMobile]);

  const onDragHandlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (isMobile || e.pointerType === 'touch' || detectIsMobile()) return;
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }
      e.stopPropagation();
      dragStartRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: offsetRef.current.x,
        originY: offsetRef.current.y,
      };
      setIsDragging(true);
    },
    [isMobile]
  );

  const dragStyle: React.CSSProperties =
    !isMobile && (offset.x !== 0 || offset.y !== 0)
      ? {transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`}
      : {};

  const resetOffset = useCallback(() => setOffset({x: 0, y: 0}), []);

  return {
    offset,
    isDragging,
    isDragDisabled: isMobile,
    onDragHandlePointerDown,
    dragStyle,
    resetOffset,
  };
}
