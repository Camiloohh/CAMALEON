import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { CurvePoint } from '../../../types/editor';
import { CurvesData } from '../../../types/adjustments';
import { buildCurveLut } from '../../../utils/adjustmentEngine';
import { RotateCcw, Trash2 } from 'lucide-react';
import { StyledSelect } from '../../Common/StyledSelect';
import { NumberStepper } from '../../Common/NumberStepper';
import {
  clampDraggedCurvePoint,
  findHitCurvePointIndex,
  insertOrSelectCurvePoint,
  mapPointerToCurvePoint,
} from './curvesInteraction';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: CurvesData;
  onChange: (updates: Partial<CurvesData>) => void;
  onReset: () => void;
}

type CurveChannel = 'rgb' | 'red' | 'green' | 'blue';

export const CurvesControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { tr } = useI18n();
  const channel: CurveChannel = data.activeChannel || 'rgb';
  const propPoints = data[channel] || [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ];

  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
  const [localPoints, setLocalPoints] = useState<CurvePoint[] | null>(null);

  const points = localPoints ?? propPoints;

  const svgRef = useRef<SVGSVGElement>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const rafIdRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    index: number;
    channel: CurveChannel;
    points: CurvePoint[];
    pendingEmit: CurvePoint[] | null;
  } | null>(null);

  const stopDrag = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const drag = dragStateRef.current;
    if (drag) {
      if (drag.pendingEmit) {
        onChangeRef.current({ [drag.channel]: drag.pendingEmit });
      }
      dragStateRef.current = null;
    }
    setLocalPoints(null);
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Reset local preview when channel changes externally
  useEffect(() => {
    dragStateRef.current = null;
    setLocalPoints(null);
  }, [channel]);

  // Precompute curve path from LUT
  const lut = buildCurveLut(points);
  const pathD = lut.reduce((acc, y, x) => {
    const svgX = (x / 255) * 200;
    const svgY = 200 - (y / 255) * 200;
    return `${acc} ${x === 0 ? 'M' : 'L'} ${svgX.toFixed(1)} ${svgY.toFixed(1)}`;
  }, '');

  const strokeColor =
    channel === 'red'
      ? '#ef4444'
      : channel === 'green'
      ? '#22c55e'
      : channel === 'blue'
      ? '#3b82f6'
      : 'var(--camaleon-accent)';

  const beginDragSession = (initialIndex: number, initialPoints: CurvePoint[]) => {
    dragStateRef.current = {
      index: initialIndex,
      channel,
      points: initialPoints,
      pendingEmit: null,
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || !svgRef.current) return;
      const pt = mapPointerToCurvePoint(moveEvent.clientX, moveEvent.clientY, svgRef.current, 200);
      if (!pt) return;

      const updated = clampDraggedCurvePoint(drag.points, drag.index, pt.x, pt.y);
      drag.points = updated;
      drag.pendingEmit = updated;
      setLocalPoints(updated);

      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          const activeDrag = dragStateRef.current;
          if (activeDrag?.pendingEmit) {
            const payload = activeDrag.pendingEmit;
            activeDrag.pendingEmit = null;
            onChangeRef.current({ [activeDrag.channel]: payload });
          }
        });
      }
    };

    const handlePointerEnd = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd, true);
      window.removeEventListener('pointercancel', handlePointerEnd, true);
      stopDrag();
    };

    window.addEventListener('pointermove', handlePointerMove);
    // Capture phase guarantees final curve points are flushed before AdjustmentPropertiesView commits history
    window.addEventListener('pointerup', handlePointerEnd, true);
    window.addEventListener('pointercancel', handlePointerEnd, true);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !svgRef.current) return;
    e.preventDefault();

    const pt = mapPointerToCurvePoint(e.clientX, e.clientY, svgRef.current, 200);
    if (!pt) return;

    const currentPoints = pointsRef.current;
    const hitIdx = findHitCurvePointIndex(currentPoints, pt, 14);
    if (hitIdx !== -1) {
      setSelectedPointIndex(hitIdx);
      beginDragSession(hitIdx, currentPoints);
      return;
    }

    const res = insertOrSelectCurvePoint(currentPoints, pt, 14);
    setSelectedPointIndex(res.selectedIndex);
    if (res.added) {
      setLocalPoints(res.points);
      onChange({ [channel]: res.points });
    }
    if (res.selectedIndex !== -1) {
      beginDragSession(res.selectedIndex, res.points);
    }
  };

  const handleDeleteSelected = () => {
    if (selectedPointIndex === null) return;
    if (selectedPointIndex === 0 || selectedPointIndex === points.length - 1) return;

    const updated = points.filter((_, i) => i !== selectedPointIndex);
    onChange({ [channel]: updated });
    setSelectedPointIndex(null);
  };

  const selectedPoint = selectedPointIndex !== null ? points[selectedPointIndex] : null;
  const minSelectedX =
    selectedPointIndex !== null && selectedPointIndex > 0 ? (points[selectedPointIndex - 1]?.x ?? 0) + 1 : 0;
  const maxSelectedX =
    selectedPointIndex !== null && selectedPointIndex < points.length - 1
      ? (points[selectedPointIndex + 1]?.x ?? 255) - 1
      : 255;

  return (
    <div className="space-y-4">
      {/* Channel Selector */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-400">{tr('Canal:', 'Channel:')}</span>
        <StyledSelect
          ariaLabel={tr('Canal de curvas', 'Curves channel')}
          testId="curves-channel-select"
          value={channel}
          options={[
            { value: 'rgb', label: tr('RGB Compuesto', 'RGB Composite'), dotColor: '#d4d4d8' },
            { value: 'red', label: tr('Rojo', 'Red'), dotColor: '#ef4444' },
            { value: 'green', label: tr('Verde', 'Green'), dotColor: '#22c55e' },
            { value: 'blue', label: tr('Azul', 'Blue'), dotColor: '#3b82f6' },
          ]}
          onChange={val => {
            onChange({ activeChannel: val });
            setSelectedPointIndex(null);
          }}
          className="min-w-[140px]"
        />
      </div>

      {/* Interactive 1:1 Square 200x200 Curves Grid */}
      <div className="relative bg-neutral-950 border border-neutral-800 rounded p-2">
        <svg
          ref={svgRef}
          viewBox="0 0 200 200"
          data-testid="curves-grid-svg"
          className="w-full max-w-[232px] aspect-square mx-auto block cursor-crosshair select-none touch-none overflow-visible"
          onPointerDown={handleSvgPointerDown}
        >
          {/* 4x4 Grid */}
          <line x1="50" y1="0" x2="50" y2="200" stroke="#262626" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="100" y1="0" x2="100" y2="200" stroke="#333333" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="150" y1="0" x2="150" y2="200" stroke="#262626" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="0" y1="50" x2="200" y2="50" stroke="#262626" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="0" y1="100" x2="200" y2="100" stroke="#333333" strokeWidth="1" strokeDasharray="2 2" />
          <line x1="0" y1="150" x2="200" y2="150" stroke="#262626" strokeWidth="1" strokeDasharray="2 2" />

          {/* Reference Diagonal (Neutral 1:1) */}
          <line x1="0" y1="200" x2="200" y2="0" stroke="#404040" strokeWidth="1" strokeDasharray="4 4" />

          {/* Rendered Curve Path */}
          <path d={pathD} fill="none" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" />

          {/* Control Points (Zero CSS transform/scale so cx/cy stay locked on the curve) */}
          {points.map((p, idx) => {
            const cx = (p.x / 255) * 200;
            const cy = 200 - (p.y / 255) * 200;
            const isSelected = selectedPointIndex === idx;
            const isHovered = hoveredPointIndex === idx;

            return (
              <g
                key={idx}
                data-testid={`curve-point-${idx}`}
                onPointerEnter={() => setHoveredPointIndex(idx)}
                onPointerLeave={() => setHoveredPointIndex(prev => (prev === idx ? null : prev))}
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  e.preventDefault();
                  setSelectedPointIndex(idx);
                  beginDragSession(idx, pointsRef.current);
                }}
                onDoubleClick={e => {
                  e.stopPropagation();
                  if (idx > 0 && idx < points.length - 1) {
                    const updated = points.filter((_, i) => i !== idx);
                    onChange({ [channel]: updated });
                    setSelectedPointIndex(null);
                  }
                }}
                className="cursor-grab active:cursor-grabbing"
              >
                {/* Invisible hit target for easy grabbing */}
                <circle cx={cx} cy={cy} r={11} fill="transparent" />
                {(isSelected || isHovered) && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 8 : 7}
                    fill="none"
                    stroke={isSelected ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.25)'}
                    strokeWidth="1.5"
                    pointerEvents="none"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected || isHovered ? 5.5 : 4.5}
                  fill={isSelected ? '#ffffff' : strokeColor}
                  stroke="#171717"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              </g>
            );
          })}
        </svg>

        <div className="flex justify-between items-center text-[11px] text-neutral-500 font-mono pt-1.5 px-1">
          <span>{tr('0 (Sombras)', '0 (Shadows)')}</span>
          <span>{tr('128 (Medios)', '128 (Midtones)')}</span>
          <span>{tr('255 (Luces)', '255 (Highlights)')}</span>
        </div>
      </div>

      {/* Numerical Input / Output for selected point */}
      {selectedPoint && (
        <div className="flex items-center justify-between gap-2 bg-neutral-950/60 p-2 rounded border border-neutral-800 text-[11px]">
          <div className="grid grid-cols-2 gap-2 flex-1 min-w-0">
            <div className="space-y-1 min-w-0">
              <span className="block text-neutral-400">{tr('Entrada', 'Input')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Entrada del punto seleccionado', 'Selected point input')}
                min={minSelectedX}
                max={maxSelectedX}
                disabled={selectedPointIndex === 0 || selectedPointIndex === points.length - 1}
                value={selectedPoint.x}
                onValueChange={val => {
                  if (selectedPointIndex === null) return;
                  const parsed = Math.round(val);
                  if (!Number.isFinite(parsed)) return;
                  const updated = [...points];
                  updated[selectedPointIndex] = {
                    ...updated[selectedPointIndex],
                    x: Math.max(minSelectedX, Math.min(maxSelectedX, parsed)),
                  };
                  onChange({ [channel]: updated });
                }}
                className="w-full"
              />
            </div>
            <div className="space-y-1 min-w-0">
              <span className="block text-neutral-400">{tr('Salida', 'Output')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Salida del punto seleccionado', 'Selected point output')}
                min={0}
                max={255}
                value={selectedPoint.y}
                onValueChange={val => {
                  if (selectedPointIndex === null) return;
                  const parsed = Math.round(val);
                  if (!Number.isFinite(parsed)) return;
                  const updated = [...points];
                  updated[selectedPointIndex] = {
                    ...updated[selectedPointIndex],
                    y: Math.max(0, Math.min(255, parsed)),
                  };
                  onChange({ [channel]: updated });
                }}
                className="w-full"
              />
            </div>
          </div>

          {selectedPointIndex !== 0 && selectedPointIndex !== points.length - 1 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              aria-label={tr('Eliminar punto de curva seleccionado', 'Delete selected curve point')}
              className="p-1 text-neutral-400 hover:text-red-400 hover:bg-neutral-800 rounded transition"
              title={tr('Eliminar punto', 'Delete point')}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="pt-2 flex justify-end">
        <button
          onClick={onReset}
          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition"
        >
          <RotateCcw className="w-3 h-3" />
          {tr('Restablecer', 'Reset')}
        </button>
      </div>
    </div>
  );
};
