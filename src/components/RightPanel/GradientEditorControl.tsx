import { GradientField } from './GradientField';
import { gradientTrackPosition } from '../../utils/gradientEditing';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Copy,
  Edit2,
  Plus,
  Save,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import type { GradientLayerData, GradientPreset } from '../../types/gradient';
import {
  buildGradientCssPreview,
  clampNum,
  cloneGradientData,
  evaluateGradientAtNormalizedT,
  getSortedColorStops,
  getSortedOpacityStops,
} from '../../utils/gradientEngine';
import { RangeSlider } from '../Common/RangeSlider';
import { useI18n } from '../../i18n/useI18n';

interface GradientEditorControlProps {
  data: GradientLayerData;
  onChange: (next: GradientLayerData, actionName?: string | null) => void;
  presets: GradientPreset[];
  onSavePreset?: (name: string, data: GradientLayerData) => GradientPreset | void;
  onRenamePreset?: (id: string, newName: string) => void;
  onDuplicatePreset?: (preset: GradientPreset) => GradientPreset | void;
  onDeletePreset?: (id: string) => void;
  compact?: boolean;
  showClipToggle?: boolean;
}

type DragTarget =
  | { kind: 'color'; stopId: string }
  | { kind: 'opacity'; stopId: string }
  | { kind: 'midpoint'; leftStopId: string; minPos: number; maxPos: number };

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundColor: '#18181b',
  backgroundImage:
    'linear-gradient(45deg, #2c2c32 25%, transparent 25%), linear-gradient(-45deg, #2c2c32 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2c2c32 75%), linear-gradient(-45deg, transparent 75%, #2c2c32 75%)',
  backgroundSize: '10px 10px',
  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
};

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    clampNum(Math.round(v * 255), 0, 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export const GradientEditorControl: React.FC<GradientEditorControlProps> = ({
  data,
  onChange,
  presets,
  onSavePreset,
  onRenamePreset,
  onDuplicatePreset,
  onDeletePreset,
  compact = false,
  showClipToggle = false,
}) => {
  const { tr } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const sortedColors = useMemo(() => getSortedColorStops(data.colorStops), [data.colorStops]);
  const sortedOpacities = useMemo(
    () => getSortedOpacityStops(data.opacityStops),
    [data.opacityStops]
  );

  const [selectedColorId, setSelectedColorId] = useState<string>(
    () => sortedColors[0]?.id || ''
  );
  const [selectedOpacityId, setSelectedOpacityId] = useState<string>(
    () => sortedOpacities[0]?.id || ''
  );
  const [selectedMidpointLeftId, setSelectedMidpointLeftId] = useState<string | null>(null);
  const drag = useRef<{ target: DragTarget; pointerId: number; latest?: GradientLayerData } | null>(null);

  // Presets UI state
  const [newPresetName, setNewPresetName] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Ensure selected stop IDs always resolve when stops change externally (e.g. preset switch)
  useEffect(() => {
    if (!data.colorStops.some(s => s.id === selectedColorId)) {
      setSelectedColorId(sortedColors[0]?.id || '');
    }
  }, [data.colorStops, selectedColorId, sortedColors]);

  useEffect(() => {
    if (!data.opacityStops.some(s => s.id === selectedOpacityId)) {
      setSelectedOpacityId(sortedOpacities[0]?.id || '');
    }
  }, [data.opacityStops, selectedOpacityId, sortedOpacities]);

  const previewCss = useMemo(() => buildGradientCssPreview(data, 48), [data]);

  const getTrackPctFromClientX = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1) return 0;
    return clampNum(Math.round(((clientX - rect.left) / rect.width) * 1000) / 10, 0, 100);
  }, []);

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>, target: DragTarget) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { target, pointerId: event.pointerId };
  };

  const handleMove = (event: React.PointerEvent) => {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const target = session.target;
    const cur = session.latest ?? data;
    const position = gradientTrackPosition(getTrackPctFromClientX(event.clientX), cur.reverse);
    const next = { ...cur, presetId: undefined };
    if (target.kind === 'color') {
      next.colorStops = cur.colorStops.map(s => s.id === target.stopId ? { ...s, position } : s);
    } else if (target.kind === 'opacity') {
      next.opacityStops = cur.opacityStops.map(s => s.id === target.stopId ? { ...s, position } : s);
    } else {
      const span = Math.max(0.5, target.maxPos - target.minPos);
      const midpoint = clampNum(Math.round(((position - target.minPos) / span) * 100), 5, 95);
      next.colorStops = cur.colorStops.map(s => s.id === target.leftStopId ? { ...s, midpoint } : s);
    }
    session.latest = next;
    onChange(next, null);
  };

  const finishDrag = (event: React.PointerEvent) => {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    drag.current = null;
    if (session.latest) onChange(session.latest, 'Editar degradado');
  };

  const handleAddOpacityStopAt = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget || e.currentTarget.closest('fieldset:disabled') || data.opacityStops.length >= 64) return;
    const pct = gradientTrackPosition(getTrackPctFromClientX(e.clientX), data.reverse);
    const [, , , a] = evaluateGradientAtNormalizedT(
      { ...data, reverse: false },
      pct / 100,
      false
    );
    const newId = `ostop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const next: GradientLayerData = {
      ...data,
      presetId: undefined,
      opacityStops: [
        ...data.opacityStops,
        { id: newId, opacity: Math.round(a * 100), position: pct },
      ],
    };
    setSelectedOpacityId(newId);
    onChange(next, 'Añadir parada de opacidad');
  };

  const handleAddColorStopAt = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget || e.currentTarget.closest('fieldset:disabled') || data.colorStops.length >= 64) return;
    const pct = gradientTrackPosition(getTrackPctFromClientX(e.clientX), data.reverse);
    const [r, g, b] = evaluateGradientAtNormalizedT(
      { ...data, reverse: false },
      pct / 100,
      false
    );
    const newId = `cstop_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const next: GradientLayerData = {
      ...data,
      presetId: undefined,
      colorStops: [
        ...data.colorStops,
        { id: newId, color: rgbToHex(r, g, b), position: pct, midpoint: 50 },
      ],
    };
    setSelectedColorId(newId);
    onChange(next, 'Añadir parada de color');
  };

  const selectedColorStop =
    data.colorStops.find(s => s.id === selectedColorId) || sortedColors[0];
  const selectedOpacityStop =
    data.opacityStops.find(s => s.id === selectedOpacityId) || sortedOpacities[0];

  const [saved, setSaved] = useState<{ id: string; data: GradientLayerData } | null>(null);
  const selectedPreset = presets.find(p => p.id === (saved?.data === data ? saved.id : data.presetId));
  const savePreset = () => {
    const created = onSavePreset?.(newPresetName, data);
    if (created) setSaved({ id: created.id, data });
    setIsSavingPreset(false);
  };

  const applyPreset = (preset: GradientPreset) => {
    setSaved(null);
    const p = preset.data;
    onChange(
      {
        ...data,
        shape: p.shape,
        aspectRatio: p.aspectRatio,
        scale: p.scale,
        mode: p.mode,
        bandCount: p.bandCount,
        bandHardness: p.bandHardness,
        interpolation: p.interpolation,
        dithering: p.dithering,
        reverse: p.reverse,
        clipToShape: p.clipToShape,
        starPoints: p.starPoints,
        starInnerRatio: p.starInnerRatio,
        rectCornerRadius: p.rectCornerRadius,
        colorStops: p.colorStops.map(s => ({ ...s })),
        opacityStops: p.opacityStops.map(s => ({ ...s })),
        presetId: preset.id,
      },
      `Preset degradado: ${preset.name}`
    );
  };

  return (
    <div className="space-y-3 select-none" data-testid="gradient-editor-control"
      onPointerMove={handleMove} onPointerUp={finishDrag}
      onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}>
      {/* 1. Interactive Gradient Bar + Opacity Stops (Top) + Color Stops & Midpoints (Bottom) */}
      <div className="bg-neutral-950/75 border border-neutral-800 rounded-lg p-2.5 space-y-1">
        {/* Opacity Stops Track (Top) */}
        <div
          ref={trackRef}
          onMouseDown={handleAddOpacityStopAt}
          className="relative h-5 cursor-crosshair"
          title={
            data.opacityStops.length >= 64
              ? tr('Máximo de 64 puntos de opacidad', 'Maximum 64 opacity stops')
              : tr('Añadir punto de opacidad', 'Add opacity stop')
          }
          data-testid="gradient-opacity-track"
        >
          {sortedOpacities.map(stop => {
            const isSel = stop.id === selectedOpacityStop?.id;
            return (
              <button
                key={stop.id}
                type="button"
                aria-label={tr(
                  `Parada de opacidad ${Math.round(stop.opacity)}% en ${Math.round(gradientTrackPosition(stop.position, data.reverse))}%`,
                  `Opacity stop ${Math.round(stop.opacity)}% at ${Math.round(gradientTrackPosition(stop.position, data.reverse))}%`
                )}
                onPointerDown={e => {
                  if (e.button !== 0 || !e.isPrimary) return;
                  setSelectedOpacityId(stop.id);
                  startDrag(e, { kind: 'opacity', stopId: stop.id });
                }}
                style={{ left: `${gradientTrackPosition(stop.position, data.reverse)}%` }}
                className={`absolute touch-none bottom-0 -translate-x-1/2 w-3.5 h-4 rounded-t-sm border flex items-center justify-center transition-colors ${
                  isSel
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800 ring-1 ring-[var(--camaleon-accent)]/40 z-20'
                    : 'border-neutral-500 bg-neutral-900 hover:border-neutral-300 z-10'
                }`}
                title={tr(
                  `Opacidad: ${Math.round(stop.opacity)}% (${Math.round(gradientTrackPosition(stop.position, data.reverse))}%)`,
                  `Opacity: ${Math.round(stop.opacity)}% (${Math.round(gradientTrackPosition(stop.position, data.reverse))}%)`
                )}
              >
                <span
                  className="w-2 h-2 rounded-xs border border-white/20"
                  style={{
                    backgroundColor: `rgba(255,255,255,${clampNum(stop.opacity / 100, 0.08, 1)})`,
                  }}
                />
              </button>
            );
          })}
        </div>

        {/* Live Checkerboard Preview Strip */}
        <div
          className="relative h-8 rounded border border-neutral-700 overflow-hidden shadow-inner"
          style={CHECKERBOARD_STYLE}
          data-testid="gradient-preview-bar"
        >
          <div className="w-full h-full" style={{ background: previewCss }} />
        </div>

        {/* Color Stops + Midpoints Track (Bottom) */}
        <div
          onMouseDown={handleAddColorStopAt}
          className="relative h-6 cursor-crosshair"
          title={
            data.colorStops.length >= 64
              ? tr('Máximo de 64 puntos de color', 'Maximum 64 color stops')
              : tr('Añadir punto de color', 'Add color stop')
          }
          data-testid="gradient-color-track"
        >
          {/* Midpoint Diamonds between adjacent Color Stops */}
          {sortedColors.slice(0, -1).map((stopA, idx) => {
            const stopB = sortedColors[idx + 1];
            const span = stopB.position - stopA.position;
            if (span < 2) return null;
            const midRel = stopA.midpoint ?? 50;
            const midPos = stopA.position + (midRel / 100) * span;
            const isSelMid = selectedMidpointLeftId === stopA.id;
            return (
              <button
                key={`mid_${stopA.id}`}
                type="button"
                aria-label={tr(
                  `Punto medio ${Math.round(gradientTrackPosition(midRel, data.reverse))}% entre paradas ${idx + 1} y ${idx + 2}`,
                  `Midpoint ${Math.round(gradientTrackPosition(midRel, data.reverse))}% between stops ${idx + 1} and ${idx + 2}`
                )}
                onPointerDown={e => {
                  if (e.button !== 0 || !e.isPrimary) return;
                  setSelectedMidpointLeftId(stopA.id);
                  startDrag(e, {
                    kind: 'midpoint',
                    leftStopId: stopA.id,
                    minPos: stopA.position,
                    maxPos: stopB.position,
                  });
                }}
                onDoubleClick={e => {
                  e.stopPropagation();
                  onChange(
                    {
                      ...data,
                      presetId: undefined,
                      colorStops: data.colorStops.map(s =>
                        s.id === stopA.id ? { ...s, midpoint: 50 } : s
                      ),
                    },
                    'Restablecer punto medio'
                  );
                }}
                style={{ left: `${gradientTrackPosition(midPos, data.reverse)}%` }}
                className={`absolute touch-none top-1.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 border transition-colors ${
                  isSelMid
                    ? 'bg-[var(--camaleon-accent)] border-neutral-950 z-30'
                    : 'bg-neutral-300 border-neutral-900 hover:bg-white z-20'
                }`}
                title={tr(
                  `Punto medio: ${Math.round(gradientTrackPosition(midRel, data.reverse))}% (doble clic para 50%)`,
                  `Midpoint: ${Math.round(gradientTrackPosition(midRel, data.reverse))}% (double-click for 50%)`
                )}
              />
            );
          })}

          {/* Color Stop Handles */}
          {sortedColors.map((stop, idx) => {
            const isSel = stop.id === selectedColorStop?.id;
            return (
              <button
                key={stop.id}
                type="button"
                data-testid={`gradient-color-stop-${idx}`}
                aria-label={tr(
                  `Parada de color ${stop.color} en ${Math.round(gradientTrackPosition(stop.position, data.reverse))}%`,
                  `Color stop ${stop.color} at ${Math.round(gradientTrackPosition(stop.position, data.reverse))}%`
                )}
                onPointerDown={e => {
                  if (e.button !== 0 || !e.isPrimary) return;
                  setSelectedColorId(stop.id);
                  setSelectedMidpointLeftId(null);
                  startDrag(e, { kind: 'color', stopId: stop.id });
                }}
                style={{ left: `${gradientTrackPosition(stop.position, data.reverse)}%` }}
                className={`absolute touch-none top-0.5 -translate-x-1/2 w-4 h-4 rounded-b-sm border flex items-center justify-center transition-colors ${
                  isSel
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800 ring-1 ring-[var(--camaleon-accent)]/40 z-20'
                    : 'border-neutral-500 bg-neutral-900 hover:border-neutral-300 z-10'
                }`}
                title={tr(
                  `Color ${stop.color} (${Math.round(gradientTrackPosition(stop.position, data.reverse))}%)`,
                  `Color ${stop.color} (${Math.round(gradientTrackPosition(stop.position, data.reverse))}%)`
                )}
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-black/40"
                  style={{ backgroundColor: stop.color }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Selected Color Stop & Opacity Stop Inspectors */}
      <div className="grid grid-cols-1 gap-2">
        {selectedColorStop && (
          <div className="bg-neutral-950/60 border border-neutral-800 rounded-md p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span className="font-semibold text-neutral-300 uppercase tracking-wider">
                {tr('Punto de color', 'Color stop')}
              </span>
              <button
                type="button"
                disabled={data.colorStops.length <= 2}
                onClick={() => {
                  if (data.colorStops.length <= 2) return;
                  const nextStops = data.colorStops.filter(s => s.id !== selectedColorStop.id);
                  onChange(
                    { ...data, presetId: undefined, colorStops: nextStops },
                    'Eliminar parada de color'
                  );
                }}
                className="p-1 rounded text-neutral-400 hover:text-red-400 hover:bg-neutral-800 disabled:opacity-30 disabled:pointer-events-none"
                title={tr('Eliminar punto de color (mínimo 2)', 'Delete color stop (minimum 2)')}
                aria-label={tr('Eliminar punto de color', 'Delete color stop')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={tr('Color de parada', 'Stop color')}
                value={selectedColorStop.color}
                onChange={e => {
                  const nextColor = e.target.value;
                  onChange(
                    {
                      ...data,
                      presetId: undefined,
                      colorStops: data.colorStops.map(s =>
                        s.id === selectedColorStop.id ? { ...s, color: nextColor } : s
                      ),
                    },
                    null
                  );
                }}
                onBlur={() => onChange(cloneGradientData(dataRef.current), 'Cambiar color de parada')}
                className="w-7 h-6 rounded border border-neutral-700 bg-transparent p-0 cursor-pointer shrink-0"
              />
              <GradientField
                key={selectedColorStop.id}
                type="hex"
                label={tr('Código hexadecimal de parada', 'Stop hex code')}
                value={selectedColorStop.color}
                data={data} onChange={onChange} action="Cambiar color de parada"
                update={(base, color) => ({
                  ...base,
                  presetId: undefined,
                  colorStops: base.colorStops.map(s => s.id === selectedColorStop.id ? { ...s, color } : s),
                })}
                className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white uppercase focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
              <div className="flex items-center gap-1 ml-auto">
                <span className="text-[11px] text-neutral-400">Pos:</span>
                <GradientField
                  key={selectedColorStop.id}
                  label={tr('Posición de color %', 'Color position %')}
                  min={0} max={100} step={0.1}
                  data={data} onChange={onChange} action="Mover parada de color"
                  value={Math.round(gradientTrackPosition(selectedColorStop.position, data.reverse) * 10) / 10}
                  update={(base, pos) => ({
                    ...base,
                    presetId: undefined,
                    colorStops: base.colorStops.map(s => s.id === selectedColorStop.id
                      ? { ...s, position: gradientTrackPosition(pos, base.reverse) } : s),
                  })}
                  className="w-12 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-right focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
                <span className="text-[11px] text-neutral-400">%</span>
              </div>
            </div>
          </div>
        )}

        {selectedOpacityStop && (
          <div className="bg-neutral-950/60 border border-neutral-800 rounded-md p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span className="font-semibold text-neutral-300 uppercase tracking-wider">
                {tr('Punto de opacidad', 'Opacity stop')}
              </span>
              <button
                type="button"
                disabled={data.opacityStops.length <= 1}
                onClick={() => {
                  if (data.opacityStops.length <= 1) return;
                  const nextStops = data.opacityStops.filter(s => s.id !== selectedOpacityStop.id);
                  onChange(
                    { ...data, presetId: undefined, opacityStops: nextStops },
                    'Eliminar parada de opacidad'
                  );
                }}
                className="p-1 rounded text-neutral-400 hover:text-red-400 hover:bg-neutral-800 disabled:opacity-30 disabled:pointer-events-none"
                title={tr('Eliminar punto de opacidad', 'Delete opacity stop')}
                aria-label={tr('Eliminar punto de opacidad', 'Delete opacity stop')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <RangeSlider
                aria-label={tr('Opacidad de parada', 'Stop opacity')}
                min={0}
                max={100}
                value={Math.round(selectedOpacityStop.opacity)}
                unit="%"
                size="sm"
                onChange={e => {
                  const op = clampNum(Number(e.target.value), 0, 100);
                  onChange(
                    {
                      ...data,
                      presetId: undefined,
                      opacityStops: data.opacityStops.map(s =>
                        s.id === selectedOpacityStop.id ? { ...s, opacity: op } : s
                      ),
                    },
                    null
                  );
                }}
                onValueCommit={() =>
                  onChange(cloneGradientData(dataRef.current), 'Editar opacidad de parada')
                }
                className="flex-1"
              />
              <span className="w-9 text-[11px] font-mono tabular-nums text-neutral-200 text-right">
                {Math.round(selectedOpacityStop.opacity)}%
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-neutral-400">Pos:</span>
                <GradientField
                  key={selectedOpacityStop.id}
                  label="Posición de opacidad %"
                  min={0} max={100} step={0.1}
                  data={data} onChange={onChange} action="Mover parada de opacidad"
                  value={Math.round(gradientTrackPosition(selectedOpacityStop.position, data.reverse) * 10) / 10}
                  update={(base, pos) => ({
                    ...base,
                    presetId: undefined,
                    opacityStops: base.opacityStops.map(s => s.id === selectedOpacityStop.id
                      ? { ...s, position: gradientTrackPosition(pos, base.reverse) } : s),
                  })}
                  className="w-12 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-right focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Mode (Suave / Bandas), Interpolation & Options */}
      <div className="bg-neutral-950/60 border border-neutral-800 rounded-md p-2 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Modo', 'Mode')}</label>
            <div className="grid grid-cols-2 gap-1 bg-neutral-900 p-0.5 rounded border border-neutral-800">
              <button
                type="button"
                onClick={() => onChange({ ...data, mode: 'smooth' }, 'Modo Degradado: Suave')}
                className={`py-1 text-[11px] rounded transition ${
                  data.mode === 'smooth'
                    ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {tr('Suave', 'Smooth')}
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...data, mode: 'bands' }, 'Modo Degradado: Bandas')}
                className={`py-1 text-[11px] rounded transition ${
                  data.mode === 'bands'
                    ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                {tr('Bandas', 'Bands')}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Interpolación', 'Interpolation')}</label>
            <div className="grid grid-cols-2 gap-1 bg-neutral-900 p-0.5 rounded border border-neutral-800">
              <button
                type="button"
                onClick={() =>
                  onChange({ ...data, interpolation: 'oklab' }, 'Interpolación OKLab')
                }
                className={`py-1 text-[11px] rounded transition ${
                  data.interpolation === 'oklab'
                    ? 'bg-neutral-700 text-white font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                OKLab
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...data, interpolation: 'rgb' }, 'Interpolación RGB')}
                className={`py-1 text-[11px] rounded transition ${
                  data.interpolation === 'rgb'
                    ? 'bg-neutral-700 text-white font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                RGB
              </button>
            </div>
          </div>
        </div>

        {data.mode === 'bands' && (
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-neutral-800/80">
            <div>
              <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                <span>{tr('Bandas', 'Bands')}</span>
                <span className="font-mono tabular-nums text-neutral-200">{data.bandCount}</span>
              </div>
              <RangeSlider
                aria-label={tr('Cantidad de bandas', 'Band count')}
                min={2}
                max={64}
                value={data.bandCount}
                size="sm"
                onChange={e =>
                  onChange(
                    { ...data, bandCount: clampNum(Number(e.target.value), 2, 64) },
                    null
                  )
                }
                onValueCommit={() =>
                  onChange(cloneGradientData(dataRef.current), 'Ajustar bandas de degradado')
                }
                className="w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                <span>{tr('Dureza borde', 'Edge hardness')}</span>
                <span className="font-mono tabular-nums text-neutral-200">
                  {Math.round(data.bandHardness)}%
                </span>
              </div>
              <RangeSlider
                aria-label={tr('Dureza entre bandas', 'Band hardness')}
                min={0}
                max={100}
                value={data.bandHardness}
                unit="%"
                size="sm"
                onChange={e =>
                  onChange(
                    { ...data, bandHardness: clampNum(Number(e.target.value), 0, 100) },
                    null
                  )
                }
                onValueCommit={() =>
                  onChange(cloneGradientData(dataRef.current), 'Dureza de bandas')
                }
                className="w-full"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-neutral-800/80">
          <button
            type="button"
            onClick={() =>
              onChange({ ...data, reverse: !data.reverse }, 'Invertir degradado')
            }
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border transition ${
              data.reverse
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                : 'bg-neutral-900 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>{tr('Invertir', 'Reverse')}</span>
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              disabled={data.mode === 'bands'}
              checked={data.mode === 'smooth' && data.dithering}
              onChange={e =>
                onChange({ ...data, dithering: e.target.checked }, 'Tramado de degradado')
              }
              className="accent-[var(--camaleon-accent)]"
            />
            <span title={tr('Disponible en modo Suave', 'Available in Smooth mode')} className={data.mode === 'bands' ? 'opacity-50' : ''}>{tr('Tramado', 'Dither')}</span>
          </label>

          {showClipToggle && (
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={data.clipToShape}
                onChange={e =>
                  onChange({ ...data, clipToShape: e.target.checked }, 'Recortar degradado')
                }
                className="accent-[var(--camaleon-accent)]"
              />
              <span>{tr('Recortar forma', 'Clip to shape')}</span>
            </label>
          )}
        </div>
      </div>

      {/* 4. Presets Grid + Save / Rename / Duplicate / Delete */}
      <div className="bg-neutral-950/60 border border-neutral-800 rounded-md p-2 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-neutral-300 uppercase tracking-wider">
            Presets ({presets.length})
          </span>
          <div className="flex items-center gap-1">
            {onSavePreset && (
              <button
                type="button"
                onClick={() => {
                  setIsSavingPreset(v => !v);
                  setNewPresetName('');
                }}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] text-[var(--camaleon-accent)] border border-neutral-700"
                title={tr('Guardar degradado actual como preset', 'Save current gradient as preset')}
              >
                <Plus className="w-3 h-3" />
                <span>{tr('Guardar', 'Save')}</span>
              </button>
            )}
            {selectedPreset && onDuplicatePreset && (
              <button
                type="button"
                onClick={() => {
                  const created = onDuplicatePreset(selectedPreset);
                  if (created) setSaved({ id: created.id, data });
                }}
                className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border border-neutral-700"
                title={tr(`Duplicar preset "${selectedPreset.name}"`, `Duplicate preset "${selectedPreset.name}"`)}
                aria-label={tr('Duplicar preset', 'Duplicate preset')}
              >
                <Copy className="w-3 h-3" />
              </button>
            )}
            {selectedPreset && !selectedPreset.isBuiltin && onRenamePreset && (
              <button
                type="button"
                onClick={() => {
                  setRenamingId(selectedPreset.id);
                  setRenameDraft(selectedPreset.name);
                }}
                className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border border-neutral-700"
                title={tr('Renombrar preset personalizado', 'Rename custom preset')}
                aria-label={tr('Renombrar preset', 'Rename preset')}
              >
                <Edit2 className="w-3 h-3" />
              </button>
            )}
            {selectedPreset && !selectedPreset.isBuiltin && onDeletePreset && (
              <button
                type="button"
                onClick={() => onDeletePreset(selectedPreset.id)}
                className="p-1 rounded bg-neutral-800 hover:bg-red-950/60 text-neutral-300 hover:text-red-400 border border-neutral-700"
                title={tr('Eliminar preset personalizado', 'Delete custom preset')}
                aria-label={tr('Eliminar preset', 'Delete preset')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {isSavingPreset && onSavePreset && (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={newPresetName}
              onChange={e => setNewPresetName(e.target.value)}
              placeholder={tr('Nombre del preset...', 'Preset name...')}
              aria-label={tr('Nombre del nuevo preset', 'New preset name')}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  savePreset();
                } else if (e.key === 'Escape') {
                  setIsSavingPreset(false);
                }
              }}
              className="flex-1 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
            <button
              type="button"
              onClick={() => {
                savePreset();
              }}
              aria-label={tr('Confirmar guardar preset', 'Confirm save preset')}
              title={tr('Guardar preset', 'Save preset')}
              className="px-2 py-1 rounded bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3 h-3" />
            </button>
          </div>
        )}

        {renamingId && onRenamePreset && (
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={renameDraft}
              onChange={e => setRenameDraft(e.target.value)}
              aria-label={tr('Nuevo nombre del preset', 'New preset name')}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  onRenamePreset(renamingId, renameDraft);
                  setRenamingId(null);
                } else if (e.key === 'Escape') {
                  setRenamingId(null);
                }
              }}
              className="flex-1 px-2 py-1 bg-neutral-900 border border-[var(--camaleon-accent)]/70 rounded text-[11px] text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                onRenamePreset(renamingId, renameDraft);
                setRenamingId(null);
              }}
              className="p-1 rounded bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]"
              aria-label={tr('Confirmar nombre de preset', 'Confirm preset name')}
            >
              <Check className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setRenamingId(null)}
              className="p-1 rounded bg-neutral-800 text-neutral-300"
              aria-label={tr('Cancelar renombrar', 'Cancel rename')}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div
          className={`grid gap-1.5 ${
            compact ? 'grid-cols-6' : 'grid-cols-4'
          } max-h-28 overflow-y-auto pr-0.5`}
        >
          {presets.map(preset => {
            const isActive = preset.id === selectedPreset?.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`gradient-preset-${preset.id}`}
                aria-pressed={isActive}
                onClick={() => applyPreset(preset)}
                className={`group relative h-7 rounded border overflow-hidden transition ${
                  isActive
                    ? 'border-[var(--camaleon-accent)] ring-1 ring-[var(--camaleon-accent)]/50'
                    : 'border-neutral-700 hover:border-neutral-400'
                }`}
                style={CHECKERBOARD_STYLE}
                title={`${preset.name}${preset.isBuiltin ? '' : tr(' (Personalizado)', ' (Custom)')}`}
                aria-label={`Preset ${preset.name}`}
              >
                <div
                  className="w-full h-full"
                  style={{ background: buildGradientCssPreview(preset.data, 20) }}
                />
                {!preset.isBuiltin && (
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--camaleon-accent)] shadow" />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
