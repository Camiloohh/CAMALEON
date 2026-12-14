import React, { useState, useRef, useEffect, useCallback } from 'react';
import { clampFloatingOffset, FloatingOffset } from '../../utils/floatingWindow';
import { Modal } from '../Common/Modal';

interface DraggableFloatingWindowProps {
  isOpen: boolean;
  zIndexClass?: string;
  maxWidthClass?: string;
  extraCardClass?: string;
  testId?: string;
  role?: 'dialog' | 'alertdialog';
  ariaModal?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  onClose?: () => void;
  onCardClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}

/**
 * Floating draggable dialog shell with ZERO background blur or dark backdrop overlay,
 * allowing full real-time visibility of the canvas behind tool adjustments.
 *
 * Dragging activates automatically on pointer-down over any child marked with
 * `data-floating-drag-handle` (ignoring buttons, inputs, links, and selects inside).
 */
export const DraggableFloatingWindow: React.FC<DraggableFloatingWindowProps> = ({
  isOpen,
  zIndexClass = 'z-[130]',
  maxWidthClass = 'max-w-md',
  extraCardClass = '',
  testId,
  role = 'dialog',
  ariaModal = true,
  ariaLabel,
  ariaLabelledBy,
  onClose,
  onCardClick,
  children,
}) => {
  const [offset, setOffset] = useState<FloatingOffset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragSessionRef = useRef<{
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
    cardWidth: number;
    cardHeight: number;
  } | null>(null);

  const dragCleanupRef = useRef<(() => void) | null>(null);

  const stopDragging = useCallback(() => {
    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
    dragSessionRef.current = null;
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setOffset({ x: 0, y: 0 });
      stopDragging();
    }
    return () => {
      stopDragging();
    };
  }, [isOpen, stopDragging]);

  const handleCardPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const handleEl = target.closest('[data-floating-drag-handle]');
      if (!handleEl) return;

      // Never intercept clicks on buttons/inputs/links inside the header bar
      if (target.closest('button, a, input, select, textarea, [data-no-drag]')) {
        return;
      }

      e.preventDefault();
      stopDragging();

      const rect = cardRef.current?.getBoundingClientRect();
      dragSessionRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: offset.x,
        origOffsetY: offset.y,
        cardWidth: rect?.width || 420,
        cardHeight: rect?.height || 320,
      };
      setIsDragging(true);

      const handleMove = (ev: PointerEvent) => {
        const s = dragSessionRef.current;
        if (!s) return;
        const next = clampFloatingOffset({
          x: s.origOffsetX + (ev.clientX - s.startClientX),
          y: s.origOffsetY + (ev.clientY - s.startClientY),
          dialogWidth: s.cardWidth,
          dialogHeight: s.cardHeight,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        });
        setOffset(next);
      };

      const handleUp = () => {
        stopDragging();
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleUp);
      dragCleanupRef.current = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleUp);
      };
    },
    [offset.x, offset.y, stopDragging]
  );

  const handleCardDoubleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target?.closest('[data-floating-drag-handle]')) return;
    if (target.closest('button, a, input, select, textarea, [data-no-drag]')) return;
    setOffset({ x: 0, y: 0 });
  }, []);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      backdropMode="transparent"
      zIndexClass={zIndexClass}
      role={role}
      ariaModal={ariaModal}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      testId={testId}
      dialogRef={cardRef}
      backdropDataAttributes={{ 'data-floating-backdrop': 'transparent' }}
      dialogDataAttributes={{
        'data-floating-window': 'true',
        'data-dragging': isDragging ? 'true' : 'false',
      }}
      onPointerDown={handleCardPointerDown}
      onDoubleClick={handleCardDoubleClick}
      onClick={onCardClick}
      dialogStyle={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
      }}
      dialogClassName={`pointer-events-auto w-full ${maxWidthClass} bg-neutral-900 border border-neutral-600/90 ring-1 ring-white/10 rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.48)] overflow-hidden text-neutral-100 ${extraCardClass}`}
    >
      {children}
    </Modal>
  );
};
