import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

export interface SplitCompareOverlayProps {
  active: boolean;
  beforeDataUrl: string | null;
  initialPct?: number;
  labelBefore?: string;
  labelAfter?: string;
}

/**
 * Draggable vertical Before/After divider overlaid on the canvas viewport.
 * Left side clips the captured pre-adjustment snapshot ("Antes"); right side reveals
 * the live WebGL2 canvas ("Después").
 */
export const SplitCompareOverlay: React.FC<SplitCompareOverlayProps> = ({
  active,
  beforeDataUrl,
  initialPct = 50,
  labelBefore,
  labelAfter,
}) => {
  const { tr } = useI18n();
  const effectiveBefore = labelBefore ?? tr('Antes', 'Before');
  const effectiveAfter = labelAfter ?? tr('Después', 'After');
  const [pct, setPct] = useState(initialPct);
  const draggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (active) setPct(initialPct);
  }, [active, initialPct]);

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100));
    setPct(next);
  }, []);

  if (!active || !beforeDataUrl) return null;

  return (
    <div
      ref={containerRef}
      data-testid="split-compare-overlay"
      className="absolute inset-0 z-[18] pointer-events-none select-none overflow-hidden"
    >
      {/* Left side: captured pre-adjustment snapshot */}
      <img
        src={beforeDataUrl}
        alt={effectiveBefore}
        draggable={false}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}
      />

      {/* Labels */}
      <span
        className="absolute top-7 px-2 py-0.5 rounded bg-neutral-950/80 border border-neutral-700/80 text-[10px] font-semibold text-neutral-100 pointer-events-none"
        style={{ left: `max(12px, calc(${pct}% - 58px))` }}
      >
        {effectiveBefore}
      </span>
      <span
        className="absolute top-7 px-2 py-0.5 rounded bg-neutral-950/80 border border-[var(--camaleon-accent)]/60 text-[10px] font-semibold text-[var(--camaleon-accent)] pointer-events-none"
        style={{ left: `min(calc(100% - 68px), calc(${pct}% + 10px))` }}
      >
        {effectiveAfter}
      </span>

      {/* Vertical draggable handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={tr('Divisor de comparación antes y después', 'Before and after comparison divider')}
        aria-valuemin={2}
        aria-valuemax={98}
        aria-valuenow={Math.round(pct)}
        data-testid="split-compare-divider"
        onPointerDown={e => {
          e.preventDefault();
          e.stopPropagation();
          draggingRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={e => {
          if (!draggingRef.current) return;
          e.stopPropagation();
          updateFromClientX(e.clientX);
        }}
        onPointerUp={e => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setPct(v => Math.max(2, v - 2));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setPct(v => Math.min(98, v + 2));
          }
        }}
        className="absolute top-0 bottom-0 w-5 -ml-2.5 flex items-center justify-center cursor-ew-resize pointer-events-auto focus:outline-none group"
        style={{ left: `${pct}%` }}
      >
        <div className="w-0.5 h-full bg-[var(--camaleon-accent)] shadow-[0_0_8px_rgba(0,0,0,0.85)]" />
        <div className="absolute w-7 h-7 rounded-full bg-neutral-950/95 border border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
          <MoveHorizontal className="w-3.5 h-3.5" />
        </div>
      </div>
    </div>
  );
};
