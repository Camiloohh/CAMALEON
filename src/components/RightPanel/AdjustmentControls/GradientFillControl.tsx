import { gradientTrackPosition } from '../../../utils/gradientEditing';
import { GradientSwatch } from '../GradientSwatch';
import React, { useRef, useState } from 'react';
import { GradientFillData, GradientStop } from '../../../types/adjustments';
import { normalizeGradientStops } from '../../../utils/adjustmentEngine';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect } from '../../Common/StyledSelect';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

const GRADIENT_PRESET_NAME_EN: Record<string, string> = {
  'Blanco y negro': 'Black & White',
  'Oro y violeta': 'Gold and violet',
  'Atardecer': 'Sunset',
  'Esmeralda Camaleón': 'Chameleon Emerald',
  'Arcoíris': 'Rainbow',
  'Viñeta oscura': 'Dark Vignette',
};

interface Props {
  map?: boolean;
  data: GradientFillData;
  onChange: (updates: Partial<GradientFillData>) => void;
  onReset: () => void;
}

const GRADIENT_PRESETS: Array<{
  name: string;
  type: 'linear' | 'radial';
  stops: GradientStop[];
}> = [
  {
    name: 'Blanco y negro',
    type: 'linear',
    stops: [
      { id: '1', color: '#000000', position: 0, opacity: 1 },
      { id: '2', color: '#ffffff', position: 100, opacity: 1 },
    ],
  },
  {
    name: 'Oro y violeta',
    type: 'linear',
    stops: ['#08080b', '#16092c', '#37066e', '#8500d9', '#dc14ca', '#ff6031', '#ffab44', '#ffdb85', '#fffdf0']
      .map((color, i) => ({ id: 'tone' + i, color, position: [0, 10, 22, 35, 48, 65, 80, 91, 100][i], opacity: 1 })),
  },
  {
    name: 'Atardecer',
    type: 'linear',
    stops: [
      { id: '1', color: '#4f46e5', position: 0, opacity: 1 },
      { id: '2', color: '#ec4899', position: 50, opacity: 1 },
      { id: '3', color: '#f59e0b', position: 100, opacity: 1 },
    ],
  },
  {
    name: 'Esmeralda Camaleón',
    type: 'linear',
    stops: [
      { id: '1', color: '#064e3b', position: 0, opacity: 1 },
      { id: '2', color: '#90de4d', position: 100, opacity: 1 },
    ],
  },
  {
    name: 'Arcoíris',
    type: 'linear',
    stops: [
      { id: '1', color: '#ef4444', position: 0, opacity: 1 },
      { id: '2', color: '#f59e0b', position: 20, opacity: 1 },
      { id: '3', color: '#10b981', position: 40, opacity: 1 },
      { id: '4', color: '#06b6d4', position: 60, opacity: 1 },
      { id: '5', color: '#3b82f6', position: 80, opacity: 1 },
      { id: '6', color: '#8b5cf6', position: 100, opacity: 1 },
    ],
  },
  {
    name: 'Viñeta oscura',
    type: 'radial',
    stops: [
      { id: '1', color: '#ffffff', position: 0, opacity: 0 },
      { id: '2', color: '#000000', position: 100, opacity: 0.8 },
    ],
  },
];

type MapParams = Pick<GradientFillData, 'stops' | 'reverse'>;

export function GradientMapControl({ data, onChange, onReset }: {
  data: MapParams;
  onChange: (updates: Partial<MapParams>) => void;
  onReset: () => void;
}) {
  return <GradientFillControl map data={{ ...data, type: 'gradient-fill', gradientType: 'linear', scale: 100, angle: 0 }}
    onChange={onChange} onReset={onReset} />;
}

export const GradientFillControl: React.FC<Props> = ({ data, onChange, onReset, map }) => {
  const { locale, tr } = useI18n();
  const [selectedStopId, setSelectedStopId] = useState<string>(data.stops[0]?.id || '1');

  const drag = useRef<{ id: string; pointer: number; offset: number } | null>(null);
  const stops = data.stops || [];
  const selectedStop = stops.find(s => s.id === selectedStopId) || stops[0];

  const handleStopChange = (updates: Partial<GradientStop>) => {
    if (!selectedStop) return;
    const updatedStops = stops
      .map(s => (s.id === selectedStop.id ? { ...s, ...updates } : s))
      .sort((a, b) => a.position - b.position);
    onChange({ stops: updatedStops });
  };

  const moveStop = (e: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || e.pointerId !== current.pointer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const percent = (e.clientX - current.offset - rect.left) * 100 / rect.width;
    const position = Math.max(0, Math.min(100, Math.round(gradientTrackPosition(percent, data.reverse))));
    const stop = stops.find(s => s.id === current.id);
    if (!stop || position === stop.position) return;
    onChange({ stops: stops.map(s => s === stop ? { ...s, position } : s).sort((a,b) => a.position - b.position) });
  };

  const handleAddStop = () => {
    const newId = Date.now().toString();
    const newStop: GradientStop = {
      id: newId,
      color: '#90de4d',
      position: 50,
      opacity: 1,
    };
    const updated = [...stops, newStop].sort((a, b) => a.position - b.position);
    onChange({ stops: updated });
    setSelectedStopId(newId);
  };

  const handleDeleteStop = () => {
    if (stops.length <= 2) return; // Keep at least 2 stops
    const updated = stops.filter(s => s.id !== selectedStop?.id);
    onChange({ stops: updated });
    setSelectedStopId(updated[0].id);
  };

  // Build CSS gradient preview string matching WebGL2/SVG/Canvas2D stop ordering and alpha
  const normalizedStops = normalizeGradientStops(stops, data.reverse);
  const cssStops = normalizedStops
    .map(s => `rgba(${s.r}, ${s.g}, ${s.b}, ${s.opacity.toFixed(3)}) ${s.position}%`)
    .join(', ');

  const safeAngle = Number.isFinite(data.angle) ? data.angle : 0;
  const previewStyle =
    data.gradientType === 'radial'
      ? `radial-gradient(circle, ${cssStops})`
      : `linear-gradient(${safeAngle + 90}deg, ${cssStops})`;

  const selectedOpacityPct = Math.round(
    (typeof selectedStop?.opacity === 'number' && Number.isFinite(selectedStop.opacity)
      ? selectedStop.opacity
      : 1) * 100
  );

  return (
    <div className="space-y-4">
      {!map && (
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[11px] text-neutral-400 mb-1">{tr('Estilo', 'Style')}</label>
          <StyledSelect
            ariaLabel={tr('Estilo de degradado', 'Gradient style')}
            testId="gradient-fill-style-select"
            value={data.gradientType}
            options={[
              { value: 'linear', label: tr('Lineal', 'Linear') },
              { value: 'radial', label: tr('Radial', 'Radial') },
            ]}
            onChange={val => onChange({ gradientType: val })}
            className="w-full"
          />
        </div>

        {data.gradientType === 'linear' && (
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">{tr('Ángulo', 'Angle')}</label>
            <NumberStepper
              size="sm"
              ariaLabel={tr('Ángulo del degradado', 'Gradient angle')}
              min={-180}
              max={180}
              unit="°"
              value={safeAngle}
              onValueChange={val => onChange({ angle: Math.max(-180, Math.min(180, val)) })}
              className="w-full"
            />
          </div>
        )}
      </div>

      )}
      {/* Interactive Gradient Preview Bar */}
      <div className="space-y-2">
        <label className="text-[11px] text-neutral-400 font-semibold uppercase tracking-wider block">
          {tr('Degradado', 'Gradient')}
        </label>
        <div
          className="relative w-full h-7 rounded-lg border border-neutral-700 shadow-inner overflow-hidden"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #2a2a2a 25%, transparent 25%), linear-gradient(-45deg, #2a2a2a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2a2a 75%), linear-gradient(-45deg, transparent 75%, #2a2a2a 75%)',
            backgroundSize: '10px 10px',
            backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0px',
            backgroundColor: '#1a1a1a',
          }}
        >
          <div className="w-full h-full" style={{ background: previewStyle }} />
        </div>

        {/* Color Stops Track */}
        <div
          className="relative w-full h-6 flex items-center"
          data-testid="adjustment-stop-track"
          onPointerMove={moveStop}
          onPointerUp={e => { moveStop(e); drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onLostPointerCapture={() => { drag.current = null; }}
        >
          {stops.map(s => {
            const isSelected = s.id === selectedStop?.id;
            const visualPos = gradientTrackPosition(s.position, data.reverse);
            return (
              <button
                key={s.id}
                type="button"
                aria-label={tr(`Parada de degradado ${s.position}% ${s.color}`, `Gradient stop ${s.position}% ${s.color}`)}
                onPointerDown={e => {
                  if (!e.isPrimary || e.button !== 0) return;
                  // Capture on the stable track. Sorting can move the handle in the DOM.
                  const track = e.currentTarget.parentElement!;
                  const rect = track.getBoundingClientRect();
                  drag.current = { id: s.id, pointer: e.pointerId, offset: e.clientX - rect.left - rect.width * visualPos / 100 };
                  track.setPointerCapture(e.pointerId);
                  setSelectedStopId(s.id);
                }}
                onClick={() => setSelectedStopId(s.id)}
                className={`absolute touch-none select-none cursor-ew-resize -translate-x-1/2 w-4 h-5 rounded-sm border-2 transition-transform ${
                  isSelected
                    ? 'border-white scale-125 z-10 shadow-lg ring-1 ring-[var(--camaleon-accent)]'
                    : 'border-neutral-900 hover:scale-110 z-0'
                }`}
                style={{
                  left: `${visualPos}%`,
                  backgroundColor: s.color,
                  opacity: Math.max(
                    0.25,
                    typeof s.opacity === 'number' && Number.isFinite(s.opacity) ? s.opacity : 1
                  ),
                }}
                title={tr(
                  `Parada: ${s.position}%, ${s.color} (${Math.round((s.opacity ?? 1) * 100)}%)`,
                  `Stop: ${s.position}%, ${s.color} (${Math.round((s.opacity ?? 1) * 100)}%)`
                )}
              />
            );
          })}
        </div>

        <div className="flex justify-between items-center text-[11px] pt-1">
          <button
            type="button"
            onClick={handleAddStop}
            className="flex items-center gap-1 text-[11px] text-[var(--camaleon-accent)] hover:underline"
          >
            <Plus className="w-3 h-3" />
            <span>{tr('Añadir parada', 'Add stop')}</span>
          </button>
          <label className="flex items-center gap-1.5 text-neutral-300 text-[11px] cursor-pointer">
            <input
              type="checkbox"
              checked={data.reverse}
              onChange={e => onChange({ reverse: e.target.checked })}
              className="rounded border-neutral-700 bg-neutral-950 text-[var(--camaleon-accent)] accent-[var(--camaleon-accent)] focus:ring-0 focus:ring-offset-0"
            />
            <span>{tr('Invertir', 'Reverse')}</span>
          </label>
        </div>
      </div>

      {/* Selected Stop Details */}
      {selectedStop && (
        <div className="bg-neutral-950/40 p-2.5 rounded border border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
              {tr('Parada de color', 'Color stop')}
            </span>
            {stops.length > 2 && (
              <button
                type="button"
                onClick={handleDeleteStop}
                aria-label={tr('Eliminar parada de degradado', 'Delete gradient stop')}
                className="text-neutral-400 hover:text-red-400 p-0.5 rounded transition"
                title={tr('Eliminar parada', 'Delete stop')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Color', 'Color')}</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label={tr('Selector de color de parada', 'Stop color picker')}
                  value={selectedStop.color}
                  onChange={e => handleStopChange({ color: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent"
                />
                <input
                  type="text"
                  aria-label={tr('Código hexadecimal de color de parada', 'Stop color hex code')}
                  value={selectedStop.color}
                  onChange={e => handleStopChange({ color: e.target.value })}
                  className="w-16 px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded font-mono text-[11px] text-white uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Ubicación (%)', 'Location (%)')}</label>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Ubicación de parada (%)', 'Stop location (%)')}
                min={0}
                max={100}
                unit="%"
                value={selectedStop.position}
                onValueChange={val => handleStopChange({ position: Math.max(0, Math.min(100, val)) })}
                className="w-full"
              />
            </div>
          </div>

          {/* Stop Opacity */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-400">{tr('Opacidad de parada', 'Stop opacity')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Opacidad de parada (%)', 'Stop opacity (%)')}
                min={0}
                max={100}
                unit="%"
                value={selectedOpacityPct}
                onValueChange={val => {
                  const clamped = Math.max(0, Math.min(100, val));
                  handleStopChange({ opacity: clamped / 100 });
                }}
                className="w-[92px]"
              />
            </div>
            <RangeSlider
              min={0}
              max={100}
              value={selectedOpacityPct}
              unit="%"
              size="sm"
              onValueChange={val => handleStopChange({ opacity: Math.max(0, Math.min(100, val)) / 100 })}
            />
          </div>
        </div>
      )}

      {!map && (
      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-neutral-300">{tr('Escala', 'Scale')}</span>
          <span className="font-mono text-neutral-300">{data.scale}%</span>
        </div>
        <RangeSlider
          min={10}
          max={150}
          value={data.scale}
          unit="%"
          size="sm"
          onValueChange={val => onChange({ scale: val })}
        />
      </div>

      )}
      {/* Presets */}
      <div className="space-y-1.5 pt-1">
        <span className="text-[11px] text-neutral-400 block">Presets ({GRADIENT_PRESETS.length})</span>
        <div className="grid grid-cols-4 gap-1.5 max-h-28 overflow-y-auto pr-0.5">
          {GRADIENT_PRESETS.map(p => {
            const name = locale === 'en' ? (GRADIENT_PRESET_NAME_EN[p.name] ?? p.name) : p.name;
            const active = (map || data.gradientType === p.type) && stops.length === p.stops.length &&
              stops.every((s, i) => s.position === p.stops[i].position && s.color.toLowerCase() === p.stops[i].color &&
                (s.opacity ?? 1) === (p.stops[i].opacity ?? 1));
            const colors = normalizeGradientStops(p.stops, data.reverse)
              .map(s => `rgba(${s.r},${s.g},${s.b},${s.opacity}) ${s.position}%`).join(', ');
            return (
              <GradientSwatch
                key={p.name}
                active={!!active}
                title={name}
                aria-label={`Preset ${name}`}
                preview={`linear-gradient(90deg, ${colors})`}
                onClick={() => {
                  onChange({ ...(!map ? { gradientType: p.type } : {}), stops: p.stops.map(s => ({ ...s })) });
                  setSelectedStopId(p.stops[0].id);
                }}
              />
            );
          })}
        </div>
      </div>

      <div className="pt-2 flex justify-end">
        <button
          type="button"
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
