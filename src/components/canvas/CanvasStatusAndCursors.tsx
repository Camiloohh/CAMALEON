import React from 'react';
import {
  AlertTriangle,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import { Layer } from '../../types/editor';
import { LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import { useEditorUiSelector } from '../../state/editorUiStore';

const RotateViewHud: React.FC = () => {
  const angle = useEditorUiSelector(s => s.viewport.rotateHudAngle);
  if (angle === null) return null;
  return (
    <div
      data-testid="rotate-view-hud"
      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[70] pointer-events-none px-4 py-2 rounded-xl bg-neutral-950/90 border border-[var(--camaleon-accent)]/60 shadow-2xl backdrop-blur-md flex items-center gap-2 text-sm font-mono font-bold text-white"
    >
      <RotateCw className="w-4 h-4 text-[var(--camaleon-accent)]" />
      <span>{angle > 0 ? `+${angle}°` : `${angle}°`}</span>
    </div>
  );
};

export interface CanvasStatusAndCursorsProps {
  aiProcessingStatus: string | null;
  aiNotice: { type: 'info' | 'error'; message: string } | null;
  onDismissAiNotice?: () => void;
  isViewTransformed: boolean;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV?: boolean;
  onToggleFlipView?: () => void;
  onToggleFlipViewVertical?: () => void;
  onResetViewTransform?: () => void;
  maskViewMode: MaskViewMode;
  activeEditTarget?: LayerEditTarget;
  activeLayer?: Layer;
  onExitMaskPreview?: () => void;
  isBrushCircleActive: boolean;
  brushCursorRef: React.RefObject<HTMLDivElement | null>;
  mouseScreenPosRef: React.MutableRefObject<{ x: number; y: number } | null>;
  brushSvgW: number;
  brushSvgH: number;
  brushCircleSize: number;
  brushCircleH: number;
  eyedropperCursorMode: string;
  eyedropperCursorRef: React.RefObject<HTMLDivElement | null>;
  eyedropperLivePreviewRef: React.RefObject<HTMLDivElement | null>;
  eyedropperRingRef: React.RefObject<SVGCircleElement | null>;
  eyedropperSwatchRef: React.RefObject<HTMLSpanElement | null>;
  eyedropperHexRef: React.RefObject<HTMLSpanElement | null>;
  eyedropperBarrelFillRef: React.RefObject<SVGPathElement | null>;
  brushColor: string;
}

export const CanvasStatusAndCursors: React.FC<CanvasStatusAndCursorsProps> = React.memo(({
  aiProcessingStatus,
  aiNotice,
  onDismissAiNotice,
  isViewTransformed,
  viewRotation,
  viewFlipH,
  viewFlipV = false,
  onToggleFlipView,
  onToggleFlipViewVertical,
  onResetViewTransform,
  maskViewMode,
  activeEditTarget = 'layer',
  activeLayer,
  onExitMaskPreview,
  isBrushCircleActive,
  brushCursorRef,
  mouseScreenPosRef,
  brushSvgW,
  brushSvgH,
  brushCircleSize,
  brushCircleH,
  eyedropperCursorMode,
  eyedropperCursorRef,
  eyedropperLivePreviewRef,
  eyedropperRingRef,
  eyedropperSwatchRef,
  eyedropperHexRef,
  eyedropperBarrelFillRef,
  brushColor,
}) => {
  return (
    <>
      {/* AI PROCESSING STATUS PILL */}
      {aiProcessingStatus && (
        <div
          data-testid="ai-processing-pill"
          className="absolute top-3 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-neutral-950/95 border border-[var(--camaleon-accent)]/60 shadow-2xl backdrop-blur-md text-xs font-medium text-neutral-100 pointer-events-none select-none"
        >
          <Loader2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)] animate-spin" />
          <span>{aiProcessingStatus}</span>
        </div>
      )}

      {/* AI INFO / ERROR TOAST BANNER */}
      {!aiProcessingStatus && aiNotice && (
        <div
          data-testid="ai-notice-banner"
          role={aiNotice.type === 'error' ? 'alert' : 'status'}
          onPointerDown={e => e.stopPropagation()}
          className={`absolute top-3 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 px-3.5 py-1.5 rounded-full shadow-2xl backdrop-blur-md text-xs font-medium max-w-[90%] select-none border ${
            aiNotice.type === 'error'
              ? 'bg-red-950/95 border-red-500/70 text-red-100'
              : 'bg-neutral-950/95 border-sky-400/60 text-neutral-100'
          }`}
        >
          {aiNotice.type === 'error' ? (
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
          )}
          <span className="truncate">{aiNotice.message}</span>
          {onDismissAiNotice && (
            <button
              type="button"
              onClick={onDismissAiNotice}
              aria-label="Cerrar aviso"
              className="p-0.5 rounded hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* LIVE ROTATE-VIEW COMPASS HUD */}
      <RotateViewHud />

      {/* TEMPORARY VIEW TRANSFORM STATUS PILL */}
      {isViewTransformed && (
        <div
          data-testid="view-transform-pill"
          onPointerDown={e => e.stopPropagation()}
          className="absolute top-3 right-3 z-[60] flex items-center gap-2 px-2.5 py-1 rounded-lg bg-neutral-950/90 border border-neutral-700/80 shadow-xl backdrop-blur-md text-[11px] text-neutral-200 select-none"
        >
          {Math.abs(viewRotation) >= 0.01 && (
            <span className="flex items-center gap-1 font-mono text-[var(--camaleon-accent)] font-semibold">
              <RotateCw className="w-3 h-3" />
              <span>{Math.round(viewRotation) > 0 ? `+${Math.round(viewRotation)}°` : `${Math.round(viewRotation)}°`}</span>
            </span>
          )}
          {viewFlipH && (
            <button
              type="button"
              onClick={() => onToggleFlipView?.()}
              className="flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
              title="Desactivar volteo horizontal temporal"
            >
              <FlipHorizontal className="w-3 h-3" />
              <span>Flipeado H</span>
            </button>
          )}
          {viewFlipV && (
            <button
              type="button"
              onClick={() => onToggleFlipViewVertical?.()}
              className="flex items-center gap-1 text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
              title="Desactivar volteo vertical temporal"
            >
              <FlipVertical className="w-3 h-3" />
              <span>Flipeado V</span>
            </button>
          )}
          <button
            type="button"
            data-testid="pill-reset-view-btn"
            onClick={() => onResetViewTransform?.()}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition cursor-pointer"
            title="Restaurar vista (0)"
          >
            <RotateCcw className="w-3 h-3" />
            <span>0°</span>
          </button>
        </div>
      )}

      {/* GRAYSCALE MASK PREVIEW BANNER */}
      {maskViewMode === 'grayscale-preview' &&
        activeLayer &&
        ((activeEditTarget === 'filter-mask' && activeLayer.smartFiltersMask) ||
          (activeEditTarget !== 'filter-mask' && activeLayer.mask)) && (
          <div
            data-testid="mask-preview-banner"
            className="absolute top-7 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-3 px-3.5 py-1.5 rounded-full bg-neutral-950/95 border border-[var(--camaleon-accent)]/50 shadow-xl backdrop-blur-md text-xs text-neutral-100 pointer-events-auto select-none"
            onPointerDown={e => e.stopPropagation()}
          >
            <span className="w-2 h-2 rounded-full bg-[var(--camaleon-accent)]" />
            <span className="font-medium">
              {activeEditTarget === 'filter-mask'
                ? `Vista de máscara de filtros (${activeLayer.name}) · Escala de grises`
                : `Vista de máscara (${activeLayer.name}) · Escala de grises`}
            </span>
            <button
              type="button"
              data-testid="exit-mask-preview-btn"
              onClick={() => onExitMaskPreview?.()}
              className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] transition cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
              <span>Volver (Esc)</span>
            </button>
          </div>
        )}

      {/* BRUSH / ERASER CIRCLE CURSOR */}
      {isBrushCircleActive && (
        <div
          ref={brushCursorRef}
          data-testid="brush-cursor-circle"
          data-cursor-mode="circle"
          className="pointer-events-none fixed z-[90]"
          style={{
            display: mouseScreenPosRef.current ? 'block' : 'none',
            left: 0,
            top: 0,
            width: brushSvgW,
            height: brushSvgH,
            willChange: 'transform',
            contain: 'strict',
          }}
        >
          <svg width={brushSvgW} height={brushSvgH} className="block overflow-visible">
            <ellipse
              cx={brushSvgW / 2}
              cy={brushSvgH / 2}
              rx={brushCircleSize / 2}
              ry={brushCircleH / 2}
              fill="none"
              stroke="rgba(0, 0, 0, 0.72)"
              strokeWidth={2}
            />
            <ellipse
              cx={brushSvgW / 2}
              cy={brushSvgH / 2}
              rx={brushCircleSize / 2}
              ry={brushCircleH / 2}
              fill="none"
              stroke="rgba(255, 255, 255, 0.94)"
              strokeWidth={1}
            />
            {brushCircleSize >= 16 && (
              <>
                <circle cx={brushSvgW / 2} cy={brushSvgH / 2} r={2} fill="rgba(0, 0, 0, 0.75)" />
                <circle cx={brushSvgW / 2} cy={brushSvgH / 2} r={1.2} fill="rgba(255, 255, 255, 0.92)" />
              </>
            )}
          </svg>
        </div>
      )}

      {/* CUSTOM EYEDROPPER CURSOR */}
      {eyedropperCursorMode !== 'none' && (
        <div
          ref={eyedropperCursorRef}
          data-testid="eyedropper-cursor"
          data-cursor-mode={eyedropperCursorMode}
          className="pointer-events-none fixed z-[95]"
          style={{
            display: mouseScreenPosRef.current ? 'block' : 'none',
            left: 0,
            top: 0,
            willChange: 'transform',
            contain: 'layout style',
          }}
        >
          <div ref={eyedropperLivePreviewRef} style={{ display: 'none' }}>
            <svg
              width={56}
              height={56}
              viewBox="-28 -28 56 56"
              className="block overflow-visible absolute"
              style={{ left: -28, top: -28 }}
            >
              <circle cx={0} cy={0} r={21} fill="none" stroke="rgba(0,0,0,0.65)" strokeWidth={8} />
              <circle
                ref={eyedropperRingRef}
                cx={0}
                cy={0}
                r={21}
                fill="none"
                stroke={brushColor}
                strokeWidth={5.5}
              />
              <circle cx={0} cy={0} r={18.2} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth={1} />
            </svg>
            <div
              data-testid="eyedropper-live-preview"
              className="absolute left-5 top-5 flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-neutral-950/90 border border-neutral-700 shadow-xl"
            >
              <span
                ref={eyedropperSwatchRef}
                className="w-3 h-3 rounded-sm border border-white/40 shrink-0"
                style={{ backgroundColor: brushColor }}
              />
              <span
                ref={eyedropperHexRef}
                className="font-mono text-[11px] font-semibold text-neutral-100 uppercase tracking-tight"
              >
                {brushColor}
              </span>
            </div>
          </div>

          {eyedropperCursorMode === 'pipette' ? (
            <svg
              width={24}
              height={24}
              viewBox="0 0 24 24"
              className="block overflow-visible"
              style={{ transform: 'translate(-2px, -22px)' }}
            >
              <path
                d="M2 22 L4.9 15.1 L14.4 5.6 L18.4 9.6 L8.9 19.1 Z"
                fill="rgba(255,255,255,0.92)"
                stroke="#09090b"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
              <path
                d="M13.6 4.8 L15.9 2.5 C17.1 1.3 19.1 1.3 20.3 2.5 L21.5 3.7 C22.7 4.9 22.7 6.9 21.5 8.1 L19.2 10.4 Z"
                fill="#18181b"
                stroke="#ffffff"
                strokeWidth={1.2}
                strokeLinejoin="round"
              />
              <line x1={12.5} y1={4.5} x2={19.5} y2={11.5} stroke="#09090b" strokeWidth={2.4} strokeLinecap="round" />
              <line x1={12.5} y1={4.5} x2={19.5} y2={11.5} stroke="#ffffff" strokeWidth={1.1} strokeLinecap="round" />
              <path ref={eyedropperBarrelFillRef} d="M5.7 15.6 L8.4 18.3 L4.0 20.0 Z" fill={brushColor} />
            </svg>
          ) : (
            <svg
              width={28}
              height={28}
              viewBox="-14 -14 28 28"
              className="block overflow-visible"
              style={{ transform: 'translate(-14px, -14px)' }}
            >
              <circle cx={0} cy={0} r={8.5} fill="none" stroke="rgba(0,0,0,0.75)" strokeWidth={2.4} />
              <line x1={0} y1={-13} x2={0} y2={-4} stroke="rgba(0,0,0,0.75)" strokeWidth={2.4} strokeLinecap="round" />
              <line x1={0} y1={4} x2={0} y2={13} stroke="rgba(0,0,0,0.75)" strokeWidth={2.4} strokeLinecap="round" />
              <line x1={-13} y1={0} x2={-4} y2={0} stroke="rgba(0,0,0,0.75)" strokeWidth={2.4} strokeLinecap="round" />
              <line x1={4} y1={0} x2={13} y2={0} stroke="rgba(0,0,0,0.75)" strokeWidth={2.4} strokeLinecap="round" />
              <circle cx={0} cy={0} r={8.5} fill="none" stroke="rgba(255,255,255,0.96)" strokeWidth={1.2} />
              <line x1={0} y1={-13} x2={0} y2={-4} stroke="rgba(255,255,255,0.96)" strokeWidth={1.2} strokeLinecap="round" />
              <line x1={0} y1={4} x2={0} y2={13} stroke="rgba(255,255,255,0.96)" strokeWidth={1.2} strokeLinecap="round" />
              <line x1={-13} y1={0} x2={-4} y2={0} stroke="rgba(255,255,255,0.96)" strokeWidth={1.2} strokeLinecap="round" />
              <line x1={4} y1={0} x2={13} y2={0} stroke="rgba(255,255,255,0.96)" strokeWidth={1.2} strokeLinecap="round" />
              <circle cx={0} cy={0} r={1.1} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth={0.75} />
            </svg>
          )}
        </div>
      )}
    </>
  );
});
