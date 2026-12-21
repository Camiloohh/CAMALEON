import React, { useState, useRef, useEffect } from 'react';
import { CurvePoint } from '../../types/editor';
import { createCurveLookupTable } from '../../utils/filters';
import { Sliders, RotateCcw, Check, X, GripHorizontal, Trash2 } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import {
  clampDraggedCurvePoint,
  insertOrSelectCurvePoint,
  mapPointerToCurvePoint,
} from '../RightPanel/AdjustmentControls/curvesInteraction';
import { useI18n } from '../../i18n/useI18n';

interface CurvesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (lut: Uint8Array) => void;
}

const DEFAULT_LINEAR_POINTS: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 255, y: 255 },
];

export const CurvesModal: React.FC<CurvesModalProps> = ({ isOpen, onClose, onApply }) => {
  const { tr } = useI18n();
  const [points, setPoints] = useState<CurvePoint[]>(DEFAULT_LINEAR_POINTS);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPoints([
        { x: 0, y: 0 },
        { x: 255, y: 255 },
      ]);
      setDraggingIdx(null);
      setSelectedIdx(null);
      setHoveredIdx(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (draggingIdx === null) return;
    const onMove = (e: PointerEvent) => {
      if (!svgRef.current) return;
      const pt = mapPointerToCurvePoint(e.clientX, e.clientY, svgRef.current, 255);
      if (!pt) return;
      setPoints(prev => clampDraggedCurvePoint(prev, draggingIdx, pt.x, pt.y));
    };
    const onUp = () => setDraggingIdx(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingIdx]);

  if (!isOpen) return null;

  const lut = createCurveLookupTable(points);

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !svgRef.current) return;
    e.preventDefault();
    const pt = mapPointerToCurvePoint(e.clientX, e.clientY, svgRef.current, 255);
    if (!pt) return;

    const res = insertOrSelectCurvePoint(points, pt, 18);
    if (res.added) {
      setPoints(res.points);
    }
    if (res.selectedIndex !== -1) {
      setSelectedIdx(res.selectedIndex);
      setDraggingIdx(res.selectedIndex);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedIdx === null || selectedIdx <= 0 || selectedIdx >= points.length - 1) return;
    setPoints(prev => prev.filter((_, idx) => idx !== selectedIdx));
    setSelectedIdx(null);
    setDraggingIdx(null);
  };

  // Generate curve path string for the SVG preview
  let curvePath = `M 0 ${255 - lut[0]}`;
  for (let i = 1; i < 256; i += 2) {
    curvePath += ` L ${i} ${255 - lut[i]}`;
  }
  curvePath += ` L 255 ${255 - lut[255]}`;

  const applyPreset = (preset: 'linear' | 'contrast' | 'lighten' | 'darken' | 'invert') => {
    setSelectedIdx(null);
    setDraggingIdx(null);
    switch (preset) {
      case 'linear':
        setPoints([
          { x: 0, y: 0 },
          { x: 255, y: 255 },
        ]);
        break;
      case 'contrast':
        setPoints([
          { x: 0, y: 0 },
          { x: 64, y: 48 },
          { x: 192, y: 208 },
          { x: 255, y: 255 },
        ]);
        break;
      case 'lighten':
        setPoints([
          { x: 0, y: 0 },
          { x: 128, y: 170 },
          { x: 255, y: 255 },
        ]);
        break;
      case 'darken':
        setPoints([
          { x: 0, y: 0 },
          { x: 128, y: 85 },
          { x: 255, y: 255 },
        ]);
        break;
      case 'invert':
        setPoints([
          { x: 0, y: 255 },
          { x: 255, y: 0 },
        ]);
        break;
    }
  };

  const handleConfirm = () => {
    onApply(lut);
    onClose();
  };

  const selectedPoint = selectedIdx !== null ? points[selectedIdx] : null;
  const canDeleteSelected = selectedIdx !== null && selectedIdx > 0 && selectedIdx < points.length - 1;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-md"
      extraCardClass="flex flex-col"
      testId="curves-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/50 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <Sliders className="w-5 h-5 text-[var(--camaleon-accent)]" />
          <div>
            <h2 className="text-sm font-semibold text-white">{tr('Curvas de Tono', 'Tone Curves')}</h2>
            <p className="text-[11px] text-neutral-400">{tr('Ajuste tonal profesional RGB', 'Professional RGB tone adjustment')}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label={tr('Cerrar', 'Close')}
          className="p-1 rounded text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        {/* Content */}
        <div className="p-5 flex flex-col items-center">
          {/* Preset buttons */}
          <div className="flex flex-wrap gap-1.5 mb-3 w-full justify-center">
            <button
              onClick={() => applyPreset('linear')}
              className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
            >
              {tr('Lineal', 'Linear')}
            </button>
            <button
              onClick={() => applyPreset('contrast')}
              className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
            >
              {tr('Curva S (Contraste)', 'S-Curve (Contrast)')}
            </button>
            <button
              onClick={() => applyPreset('lighten')}
              className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
            >
              {tr('Aclarar', 'Lighten')}
            </button>
            <button
              onClick={() => applyPreset('darken')}
              className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
            >
              {tr('Oscurecer', 'Darken')}
            </button>
            <button
              onClick={() => applyPreset('invert')}
              className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
            >
              {tr('Invertir', 'Invert')}
            </button>
          </div>

          {/* Interactive Graph */}
          <div className="relative border border-neutral-700 bg-neutral-950 rounded-lg p-1 shadow-inner select-none">
            <svg
              ref={svgRef}
              viewBox="0 0 255 255"
              className="w-64 h-64 cursor-crosshair touch-none overflow-visible"
              onPointerDown={handleSvgPointerDown}
            >
              {/* Grid lines */}
              {[64, 128, 192].map(coord => (
                <React.Fragment key={coord}>
                  <line x1={coord} y1="0" x2={coord} y2="255" stroke="#333" strokeDasharray="3 3" />
                  <line x1="0" y1={coord} x2="255" y2={coord} stroke="#333" strokeDasharray="3 3" />
                </React.Fragment>
              ))}

              {/* Diagonal reference line */}
              <line x1="0" y1="255" x2="255" y2="0" stroke="#444" strokeWidth="1" strokeDasharray="4 4" />

              {/* Smoothed curve path */}
              <path d={curvePath} fill="none" stroke="var(--camaleon-accent, #90de4d)" strokeWidth="2.5" />

              {/* Control points */}
              {points.map((pt, i) => {
                const isSelected = selectedIdx === i;
                const isHovered = hoveredIdx === i;
                const cx = pt.x;
                const cy = 255 - pt.y;
                return (
                  <g
                    key={i}
                    onPointerEnter={() => setHoveredIdx(i)}
                    onPointerLeave={() => setHoveredIdx(prev => (prev === i ? null : prev))}
                    onPointerDown={e => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      e.preventDefault();
                      setSelectedIdx(i);
                      setDraggingIdx(i);
                    }}
                    onDoubleClick={e => {
                      e.stopPropagation();
                      if (i > 0 && i < points.length - 1) {
                        setPoints(prev => prev.filter((_, idx) => idx !== i));
                        setSelectedIdx(null);
                      }
                    }}
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <circle cx={cx} cy={cy} r={14} fill="transparent" />
                    {(isSelected || isHovered) && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSelected ? 10 : 8.5}
                        fill="none"
                        stroke="rgba(255,255,255,0.35)"
                        strokeWidth="1.5"
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected || isHovered ? 6.5 : 5.5}
                      fill={isSelected ? 'var(--camaleon-accent, #90de4d)' : '#ffffff'}
                      stroke={isSelected ? '#ffffff' : 'var(--camaleon-accent, #90de4d)'}
                      strokeWidth="2.5"
                      pointerEvents="none"
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-2.5 flex items-center justify-between w-64 text-[11px] text-neutral-400">
            <span className="font-mono">
              {selectedPoint
                ? `${tr('E', 'In')}: ${selectedPoint.x} · ${tr('S', 'Out')}: ${selectedPoint.y}`
                : `${tr('E', 'In')}: — · ${tr('S', 'Out')}: —`}
            </span>
            {canDeleteSelected && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="flex items-center gap-1 text-red-400 hover:text-red-300 transition"
                aria-label={tr('Eliminar punto de curva', 'Delete curve point')}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr('Eliminar punto', 'Delete point')}</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-neutral-400 mt-1.5 text-center">
            {tr(
              'Haz clic sobre la gráfica para añadir puntos, arrastra o haz doble clic en un punto interior para eliminarlo.',
              'Click the graph to add points, drag to adjust, or double-click an interior point to remove it.'
            )}
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-neutral-800 bg-neutral-950/40">
          <button
            onClick={() => applyPreset('linear')}
            className="flex items-center gap-1 text-xs text-neutral-400 hover:text-white"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr('Restablecer', 'Reset')}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              onClick={handleConfirm}
              className="px-4 py-1.5 text-xs font-bold bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              {tr('Aplicar Curva', 'Apply Curve')}
            </button>
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};
