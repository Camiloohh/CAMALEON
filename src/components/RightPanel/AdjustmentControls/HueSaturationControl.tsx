import React, { useMemo } from 'react';
import { ChromaticRange, HueSaturationData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: HueSaturationData;
  onChange: (updates: Partial<HueSaturationData>) => void;
  onReset: () => void;
}

export const HueSaturationControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { tr } = useI18n();
  const activeRange = data.activeRange || 'master';
  const rangeData = data.ranges[activeRange] || { hue: 0, saturation: 0, lightness: 0 };

  const chromaticRangeOptions = useMemo<ReadonlyArray<StyledSelectOption<ChromaticRange>>>(
    () => [
      { value: 'master', label: tr('Todos (Master)', 'Master (All)'), dotColor: '#d4d4d8' },
      { value: 'reds', label: tr('Rojos', 'Reds'), dotColor: '#ef4444' },
      { value: 'yellows', label: tr('Amarillos', 'Yellows'), dotColor: '#eab308' },
      { value: 'greens', label: tr('Verdes', 'Greens'), dotColor: '#22c55e' },
      { value: 'cyans', label: tr('Cianes', 'Cyans'), dotColor: '#06b6d4' },
      { value: 'blues', label: tr('Azules', 'Blues'), dotColor: '#3b82f6' },
      { value: 'magentas', label: tr('Magentas', 'Magentas'), dotColor: '#d946ef' },
    ],
    [tr]
  );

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
        <span className="text-neutral-400">{tr('Canal / Rango:', 'Channel / Range:')}</span>
        <StyledSelect
          ariaLabel={tr('Rango cromático de Tono y Saturación', 'Hue and Saturation color range')}
          testId="hue-sat-range-select"
          value={activeRange}
          disabled={data.colorize}
          options={chromaticRangeOptions}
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
        <span>{tr('Colorear (Monocromático)', 'Colorize (Monochrome)')}</span>
      </label>

      {data.colorize ? (
        /* Colorize Controls */
        <div className="space-y-3 bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
          {/* Tono */}
          <div className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-neutral-300">{tr('Tono', 'Hue')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Tono al colorear', 'Colorize hue')}
                min={0}
                max={360}
                value={data.colorizeHue}
                onValueChange={val => onChange({ colorizeHue: Math.max(0, Math.min(360, val)) })}
                className="w-[92px]"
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
              <span className="text-neutral-300">{tr('Saturación', 'Saturation')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Saturación al colorear', 'Colorize saturation')}
                min={0}
                max={100}
                value={data.colorizeSaturation}
                onValueChange={val => onChange({ colorizeSaturation: Math.max(0, Math.min(100, val)) })}
                className="w-[92px]"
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
              <span className="text-neutral-300">{tr('Luminosidad', 'Lightness')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Luminosidad al colorear', 'Colorize lightness')}
                min={-100}
                max={100}
                value={data.colorizeLightness}
                onValueChange={val => onChange({ colorizeLightness: Math.max(-100, Math.min(100, val)) })}
                className="w-[92px]"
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
              <span className="text-neutral-300">{tr('Tono', 'Hue')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Tono', 'Hue')}
                min={-180}
                max={180}
                value={rangeData.hue}
                onValueChange={val => handleRangeUpdate({ hue: Math.max(-180, Math.min(180, val)) })}
                className="w-[92px]"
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
              <span className="text-neutral-300">{tr('Saturación', 'Saturation')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Saturación', 'Saturation')}
                min={-100}
                max={100}
                value={rangeData.saturation}
                onValueChange={val => handleRangeUpdate({ saturation: Math.max(-100, Math.min(100, val)) })}
                className="w-[92px]"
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
              <span className="text-neutral-300">{tr('Luminosidad', 'Lightness')}</span>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Luminosidad', 'Lightness')}
                min={-100}
                max={100}
                value={rangeData.lightness}
                onValueChange={val => handleRangeUpdate({ lightness: Math.max(-100, Math.min(100, val)) })}
                className="w-[92px]"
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
          {tr('Restablecer', 'Reset')}
        </button>
      </div>
    </div>
  );
};
