import React from 'react';
import { ChromaticRange, HueSaturationData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';

interface Props {
  data: HueSaturationData;
  onChange: (updates: Partial<HueSaturationData>) => void;
  onReset: () => void;
}

const CHROMATIC_RANGE_OPTIONS: ReadonlyArray<StyledSelectOption<ChromaticRange>> = [
  { value: 'master', label: 'Todos (Master)', dotColor: '#d4d4d8' },
  { value: 'reds', label: 'Rojos', dotColor: '#ef4444' },
  { value: 'yellows', label: 'Amarillos', dotColor: '#eab308' },
  { value: 'greens', label: 'Verdes', dotColor: '#22c55e' },
  { value: 'cyans', label: 'Cianes', dotColor: '#06b6d4' },
  { value: 'blues', label: 'Azules', dotColor: '#3b82f6' },
  { value: 'magentas', label: 'Magentas', dotColor: '#d946ef' },
];

export const HueSaturationControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const activeRange = data.activeRange || 'master';
  const rangeData = data.ranges[activeRange] || { hue: 0, saturation: 0, lightness: 0 };

  const handleRangeUpdate = (updates: Partial<typeof rangeData>) => {
    onChange({
      ranges: {
        ...data.ranges,
        [activeRange]: {
          ...rangeData,
          ...updates,
        },
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Range Selector */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-400">Canal / Rango:</span>
        <StyledSelect
          ariaLabel="Rango cromático de Tono y Saturación"
          testId="hue-sat-range-select"
          value={activeRange}
          disabled={data.colorize}
          options={CHROMATIC_RANGE_OPTIONS}
          onChange={val => onChange({ activeRange: val })}
          className="min-w-[144px]"
        />
      </div>

      {/* Mode Colorize Checkbox */}
      <label className="flex items-center gap-2 text-neutral-300 text-[11px] cursor-pointer">
        <input
          type="checkbox"
          checked={data.colorize}
          onChange={e => onChange({ colorize: e.target.checked })}
          className="rounded border-neutral-700 bg-neutral-950 text-[var(--camaleon-accent)] accent-[var(--camaleon-accent)] focus:ring-0 focus:ring-offset-0"
        />
        <span>Colorear (Monocromático)</span>
      </label>

      {data.colorize ? (
        /* Colorize Controls */
        <div className="space-y-3 bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
          {/* Tono */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Tono</span>
              <input
                type="number"
                aria-label="Tono al colorear"
                min={0}
                max={360}
                value={data.colorizeHue}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  onChange({ colorizeHue: Math.max(0, Math.min(360, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={0}
              max={360}
              value={data.colorizeHue}
              unit="°"
              size="sm"
              hideFill
              trackBackground="linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)"
              onValueChange={val => onChange({ colorizeHue: val })}
            />
          </div>

          {/* Saturación */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Saturación</span>
              <input
                type="number"
                aria-label="Saturación al colorear"
                min={0}
                max={100}
                value={data.colorizeSaturation}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  onChange({ colorizeSaturation: Math.max(0, Math.min(100, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={0}
              max={100}
              value={data.colorizeSaturation}
              unit="%"
              size="sm"
              onValueChange={val => onChange({ colorizeSaturation: val })}
            />
          </div>

          {/* Luminosidad */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Luminosidad</span>
              <input
                type="number"
                aria-label="Luminosidad al colorear"
                min={-100}
                max={100}
                value={data.colorizeLightness}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  onChange({ colorizeLightness: Math.max(-100, Math.min(100, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={-100}
              max={100}
              value={data.colorizeLightness}
              size="sm"
              formatValue={v => `${v > 0 ? '+' : ''}${v}`}
              onValueChange={val => onChange({ colorizeLightness: val })}
            />
          </div>
        </div>
      ) : (
        /* Standard Channel Controls */
        <div className="space-y-3">
          {/* Tono */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Tono</span>
              <input
                type="number"
                aria-label="Tono"
                min={-180}
                max={180}
                value={rangeData.hue}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  handleRangeUpdate({ hue: Math.max(-180, Math.min(180, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={-180}
              max={180}
              value={rangeData.hue}
              size="sm"
              hideFill
              trackBackground="linear-gradient(to right, #00ffff 0%, #0000ff 17%, #ff00ff 33%, #ff0000 50%, #ffff00 67%, #00ff00 83%, #00ffff 100%)"
              formatValue={v => `${v > 0 ? '+' : ''}${v}°`}
              onValueChange={val => handleRangeUpdate({ hue: val })}
            />
            <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
              <span>-180°</span>
              <span>0°</span>
              <span>+180°</span>
            </div>
          </div>

          {/* Saturación */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Saturación</span>
              <input
                type="number"
                aria-label="Saturación"
                min={-100}
                max={100}
                value={rangeData.saturation}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  handleRangeUpdate({ saturation: Math.max(-100, Math.min(100, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={-100}
              max={100}
              value={rangeData.saturation}
              size="sm"
              formatValue={v => `${v > 0 ? '+' : ''}${v}`}
              onValueChange={val => handleRangeUpdate({ saturation: val })}
            />
            <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
              <span>-100</span>
              <span>0</span>
              <span>+100</span>
            </div>
          </div>

          {/* Luminosidad */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">Luminosidad</span>
              <input
                type="number"
                aria-label="Luminosidad"
                min={-100}
                max={100}
                value={rangeData.lightness}
                onChange={e => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val)) return;
                  handleRangeUpdate({ lightness: Math.max(-100, Math.min(100, val)) });
                }}
                className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <RangeSlider
              min={-100}
              max={100}
              value={rangeData.lightness}
              size="sm"
              formatValue={v => `${v > 0 ? '+' : ''}${v}`}
              onValueChange={val => handleRangeUpdate({ lightness: val })}
            />
            <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
              <span>-100</span>
              <span>0</span>
              <span>+100</span>
            </div>
          </div>
        </div>
      )}

      <div className="pt-2 flex justify-end">
        <button
          onClick={onReset}
          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition"
        >
          <RotateCcw className="w-3 h-3" />
          Restablecer
        </button>
      </div>
    </div>
  );
};
