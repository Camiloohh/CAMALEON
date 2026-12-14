import React, { useCallback, useMemo, useRef } from 'react';
import {
  Check,
  Component,
  Eye,
  Grid,
  Hand,
  Maximize2,
  Minimize2,
  RotateCcw,
  Shield,
  ShieldOff,
  Sparkles,
  Split,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import {
  LiquifyFieldState,
  LiquifyToolMode,
  sampleLiquifyDisplacement,
} from '../../filters/liquifyField';
import { LiquifyData } from '../../filters/types';
import { Layer } from '../../types/editor';
import { computeHandleInverseScale } from '../../state/canvasInteractionMachine';
import { RangeSlider } from '../Common/RangeSlider';

export interface ActiveLiquifySession {
  layerId: string;
  layerName: string;
  layerType: Layer['type'];
  filterId?: string;
  isSmartObject: boolean;
  data: LiquifyData;
  field: LiquifyFieldState;
  fieldVersion: number;
  undoStack: Array<{ dx: Float32Array; dy: Float32Array; freeze: Float32Array }>;
  activeTool: LiquifyToolMode;
  brushSize: number;
  brushStrength: number;
  brushHardness: number;
  brushSpeed: number;
  showMeshGrid: boolean;
  compareOriginal: boolean;
}

interface LiquifyWorkspaceOverlayProps {
  docWidth: number;
  docHeight: number;
  zoom: number;
  session: ActiveLiquifySession;
  clientToDoc: (clientX: number, clientY: number) => { x: number; y: number };
  onBrushStrokeStart: () => void;
  onBrushDab: (
    docX: number,
    docY: number,
    prevDocX: number,
    prevDocY: number,
    isFinal?: boolean
  ) => void;
  onBrushStrokeEnd: () => void;
  onChangeTool: (tool: LiquifyToolMode) => void;
  onUpdateBrush: (updates: Partial<{
    brushSize: number;
    brushStrength: number;
    brushHardness: number;
    brushSpeed: number;
  }>) => void;
  onUpdateData: (updates: Partial<LiquifyData>) => void;
  onToggleMeshGrid: () => void;
  onToggleCompareOriginal: (val?: boolean) => void;
  onUndoStroke: () => void;
  onResetDistortion: () => void;
  onClearFreeze: () => void;
  onApply: (mode: 'smart-object' | 'destructive') => void;
  onCancel: () => void;
}

const LIQUIFY_TOOLS: Array<{
  id: LiquifyToolMode;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'push', label: 'Empujar', icon: Hand },
  { id: 'bloat', label: 'Inflar', icon: Maximize2 },
  { id: 'pucker', label: 'Contraer', icon: Minimize2 },
  { id: 'twirl', label: 'Girar', icon: RotateCcw },
  { id: 'reconstruct', label: 'Reconstruir', icon: Waves },
  { id: 'freeze', label: 'Congelar', icon: Shield },
  { id: 'thaw', label: 'Descongelar', icon: ShieldOff },
];

export const LiquifyCanvasOverlay: React.FC<{
  docWidth: number;
  docHeight: number;
  zoom: number;
  session: ActiveLiquifySession;
  clientToDoc: (clientX: number, clientY: number) => { x: number; y: number };
  onBrushStrokeStart: () => void;
  onBrushDab: (
    docX: number,
    docY: number,
    prevDocX: number,
    prevDocY: number
  ) => void;
  onBrushStrokeEnd: () => void;
}> = ({
  docWidth,
  docHeight,
  zoom,
  session,
  clientToDoc,
  onBrushStrokeStart,
  onBrushDab,
  onBrushStrokeEnd,
}) => {
  const cursorGroupRef = useRef<SVGGElement>(null);
  const isPaintingRef = useRef(false);
  const lastDocRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const invScale = computeHandleInverseScale(zoom);

  // Build lightweight SVG warped wireframe mesh + frozen cell highlights
  const { meshPaths, freezeCells } = useMemo(() => {
    const paths: string[] = [];
    const frozen: Array<{ x: number; y: number; w: number; h: number; op: number }> = [];
    const { field, showMeshGrid, data } = session;
    const meshInt = Math.max(0, Math.min(1, data.meshIntensity / 100));

    if (showMeshGrid) {
      const cols = 18;
      const rows = 14;
      for (let r = 0; r <= rows; r++) {
        let d = '';
        for (let c = 0; c <= cols; c++) {
          const u = c / cols;
          const v = r / rows;
          const disp = sampleLiquifyDisplacement(field, u, v);
          const x = u * docWidth + disp.dx * meshInt;
          const y = v * docHeight + disp.dy * meshInt;
          d += c === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        paths.push(d);
      }
      for (let c = 0; c <= cols; c++) {
        let d = '';
        for (let r = 0; r <= rows; r++) {
          const u = c / cols;
          const v = r / rows;
          const disp = sampleLiquifyDisplacement(field, u, v);
          const x = u * docWidth + disp.dx * meshInt;
          const y = v * docHeight + disp.dy * meshInt;
          d += r === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        paths.push(d);
      }
    }

    // Subsample freeze mask for subtle translucent red overlay
    const step = 2;
    const cellW = (docWidth / Math.max(1, field.gridWidth - 1)) * step;
    const cellH = (docHeight / Math.max(1, field.gridHeight - 1)) * step;
    for (let gy = 0; gy < field.gridHeight; gy += step) {
      for (let gx = 0; gx < field.gridWidth; gx += step) {
        const f = field.freeze[gy * field.gridWidth + gx];
        if (f > 0.05) {
          frozen.push({
            x: (gx / Math.max(1, field.gridWidth - 1)) * docWidth - cellW * 0.5,
            y: (gy / Math.max(1, field.gridHeight - 1)) * docHeight - cellH * 0.5,
            w: cellW,
            h: cellH,
            op: Math.min(0.42, f * 0.38),
          });
        }
      }
    }

    return { meshPaths: paths, freezeCells: frozen };
  }, [session, docWidth, docHeight]);

  const syncLiquifyCursorDom = useCallback((pt: { x: number; y: number } | null) => {
    const g = cursorGroupRef.current;
    if (!g) return;
    if (!pt) {
      if (g.style.display !== 'none') g.style.display = 'none';
      return;
    }
    if (g.style.display !== '') g.style.display = '';
    g.setAttribute('transform', `translate(${pt.x} ${pt.y})`);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore NotFoundError on synthetic/inactive pointer ids
      }
      const pt = clientToDoc(e.clientX, e.clientY);
      syncLiquifyCursorDom(pt);
      isPaintingRef.current = true;
      lastDocRef.current = pt;
      onBrushStrokeStart();
      onBrushDab(pt.x, pt.y, pt.x, pt.y);
    },
    [clientToDoc, onBrushDab, onBrushStrokeStart, syncLiquifyCursorDom]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const pt = clientToDoc(e.clientX, e.clientY);
      syncLiquifyCursorDom(pt);
      if (!isPaintingRef.current) return;
      e.stopPropagation();
      const prev = lastDocRef.current;
      onBrushDab(pt.x, pt.y, prev.x, prev.y);
      lastDocRef.current = pt;
    },
    [clientToDoc, onBrushDab, syncLiquifyCursorDom]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!isPaintingRef.current) return;
      e.stopPropagation();
      isPaintingRef.current = false;
      onBrushStrokeEnd();
    },
    [onBrushStrokeEnd]
  );

  const brushR = Math.max(2, session.brushSize * 0.5);

  return (
    <svg
      data-testid="liquify-canvas-overlay"
      viewBox={`0 0 ${docWidth} ${docHeight}`}
      className="absolute inset-0 w-full h-full z-50 cursor-none overflow-visible pointer-events-auto"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        if (!isPaintingRef.current) syncLiquifyCursorDom(null);
      }}
    >
      {/* Frozen area visual tint */}
      {freezeCells.map((cell, i) => (
        <rect
          key={i}
          x={cell.x}
          y={cell.y}
          width={cell.w}
          height={cell.h}
          fill="#ef4444"
          fillOpacity={cell.op}
          className="pointer-events-none"
        />
      ))}

      {/* Optional warped wireframe grid */}
      {session.showMeshGrid &&
        meshPaths.map((d, idx) => (
          <path
            key={idx}
            d={d}
            fill="none"
            stroke="#38bdf8"
            strokeOpacity={0.35}
            strokeWidth={Math.max(0.75, 1 * invScale)}
            className="pointer-events-none"
          />
        ))}

      {/* Brush circle cursor (updated directly on DOM without React re-renders) */}
      <g ref={cursorGroupRef} style={{ display: 'none' }} className="pointer-events-none">
        <circle
          cx={0}
          cy={0}
          r={brushR}
          fill="none"
          stroke="#09090b"
          strokeWidth={Math.max(1.2, 2.2 * invScale)}
        />
        <circle
          cx={0}
          cy={0}
          r={brushR}
          fill="none"
          stroke={session.activeTool === 'freeze' ? '#f87171' : 'var(--camaleon-accent)'}
          strokeWidth={Math.max(0.8, 1.2 * invScale)}
        />
        <circle cx={0} cy={0} r={Math.max(1.5, 2 * invScale)} fill="#ffffff" />
      </g>
    </svg>
  );
};

export const LiquifyFloatingPalette: React.FC<LiquifyWorkspaceOverlayProps> = ({
  session,
  onChangeTool,
  onUpdateBrush,
  onUpdateData,
  onToggleMeshGrid,
  onToggleCompareOriginal,
  onUndoStroke,
  onResetDistortion,
  onClearFreeze,
  onApply,
  onCancel,
}) => {
  return (
    <div
      data-testid="liquify-workspace-hud"
      onPointerDown={e => e.stopPropagation()}
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[140] w-[min(92vw,840px)] bg-neutral-900/95 border border-neutral-700 rounded-xl shadow-2xl backdrop-blur-md p-3 text-xs text-neutral-200 space-y-2.5 select-none"
    >
      {/* Top Row: Tools + Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[11px] font-semibold text-purple-300 mr-1 flex items-center gap-1">
            <Waves className="w-3.5 h-3.5" />
            Licuar
          </span>
          {LIQUIFY_TOOLS.map(t => {
            const Icon = t.icon;
            const active = session.activeTool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`liquify-tool-${t.id}`}
                onClick={() => onChangeTool(t.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 transition cursor-pointer ${
                  active
                    ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] border-[var(--camaleon-accent)] font-semibold'
                    : 'bg-neutral-800 text-neutral-300 border-neutral-700 hover:bg-neutral-700 hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="liquify-mesh-toggle"
            onClick={onToggleMeshGrid}
            className={`px-2 py-1 rounded text-[11px] border flex items-center gap-1 cursor-pointer ${
              session.showMeshGrid
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
          >
            <Grid className="w-3 h-3" />
            <span>Rejilla</span>
          </button>

          <button
            type="button"
            data-testid="liquify-compare-btn"
            onClick={() => onToggleCompareOriginal(!session.compareOriginal)}
            className={`px-2 py-1 rounded text-[11px] border flex items-center gap-1 cursor-pointer ${
              session.compareOriginal
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
          >
            {session.compareOriginal ? <Eye className="w-3 h-3" /> : <Split className="w-3 h-3" />}
            <span>{session.compareOriginal ? 'Original' : 'Antes / Después'}</span>
          </button>
        </div>
      </div>

      {/* Middle Row: Brush Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-neutral-950/60 p-2 rounded-lg border border-neutral-800">
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Tamaño</span>
            <span className="font-mono tabular-nums text-white">{Math.round(session.brushSize)} px</span>
          </div>
          <RangeSlider
            aria-label="Tamaño de pincel Licuar"
            size="sm"
            min={10}
            max={400}
            unit=" px"
            value={session.brushSize}
            onValueChange={val => onUpdateBrush({ brushSize: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Intensidad</span>
            <span className="font-mono tabular-nums text-white">{Math.round(session.brushStrength)}%</span>
          </div>
          <RangeSlider
            aria-label="Intensidad de pincel Licuar"
            size="sm"
            min={5}
            max={100}
            unit="%"
            value={session.brushStrength}
            onValueChange={val => onUpdateBrush({ brushStrength: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Dureza</span>
            <span className="font-mono tabular-nums text-white">{Math.round(session.brushHardness)}%</span>
          </div>
          <RangeSlider
            aria-label="Dureza de pincel Licuar"
            size="sm"
            min={0}
            max={100}
            unit="%"
            value={session.brushHardness}
            onValueChange={val => onUpdateBrush({ brushHardness: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Velocidad</span>
            <span className="font-mono tabular-nums text-white">{Math.round(session.brushSpeed)}%</span>
          </div>
          <RangeSlider
            aria-label="Velocidad de pincel Licuar"
            size="sm"
            min={10}
            max={100}
            unit="%"
            value={session.brushSpeed}
            onValueChange={val => onUpdateBrush({ brushSpeed: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px] text-neutral-400">
            <span>Malla global</span>
            <span className="font-mono tabular-nums text-white">{Math.round(session.data.meshIntensity)}%</span>
          </div>
          <RangeSlider
            aria-label="Intensidad de malla global"
            size="sm"
            min={0}
            max={100}
            unit="%"
            accentColor="#c084fc"
            value={session.data.meshIntensity}
            onValueChange={val => onUpdateData({ meshIntensity: val })}
          />
        </div>
      </div>

      {/* Bottom Row: Stroke Undo / Reset / Apply / Cancel */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={session.undoStack.length === 0}
            onClick={onUndoStroke}
            className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-3 h-3" />
            <span>Deshacer trazo</span>
          </button>
          <button
            type="button"
            onClick={onResetDistortion}
            className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] cursor-pointer"
          >
            Restablecer malla
          </button>
          <button
            type="button"
            onClick={onClearFreeze}
            className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] cursor-pointer"
          >
            Limpiar congelado
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="liquify-cancel-btn"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancelar</span>
          </button>

          {!session.isSmartObject && (
            <button
              type="button"
              data-testid="liquify-apply-destructive-btn"
              onClick={() => onApply('destructive')}
              className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Aplicar destructivamente</span>
            </button>
          )}

          <button
            type="button"
            data-testid="liquify-apply-smart-btn"
            onClick={() => onApply('smart-object')}
            className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 shadow cursor-pointer"
          >
            {session.isSmartObject ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Aplicar Filtro Inteligente</span>
              </>
            ) : (
              <>
                <Component className="w-3.5 h-3.5" />
                <span>Convertir a Objeto Inteligente (No destructivo)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
