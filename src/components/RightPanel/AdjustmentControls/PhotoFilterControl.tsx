import React, { useMemo } from 'react';
import { PhotoFilterData, PHOTO_FILTER_PRESETS } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';
import { useI18n } from '../../../i18n/useI18n';

const PHOTO_FILTER_NAME_EN: Record<string, string> = {
  'Filtro caliente (85)': 'Warming Filter (85)',
  'Filtro caliente (81)': 'Warming Filter (81)',
  'Filtro frío (80)': 'Cooling Filter (80)',
  'Filtro frío (82)': 'Cooling Filter (82)',
  Rojo: 'Red',
  Naranja: 'Orange',
  Amarillo: 'Yellow',
  Verde: 'Green',
  Cian: 'Cyan',
  Azul: 'Blue',
  Violeta: 'Violet',
  Magenta: 'Magenta',
  Sepia: 'Sepia',
  Submarino: 'Underwater',
  Esmeralda: 'Emerald',
  Personalizado: 'Custom',
};

interface Props {
  data: PhotoFilterData;
  onChange: (updates: Partial<PhotoFilterData>) => void;
  onReset: () => void;
}

export const PhotoFilterControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { locale, tr } = useI18n();

  const handlePresetSelect = (presetName: string) => {
    const found = PHOTO_FILTER_PRESETS.find(p => p.name === presetName);
    if (found) {
      onChange({
        presetName: found.name,
        color: found.color,
        density: found.density,
      });
    }
  };

  const presetOptions = useMemo<StyledSelectOption<string>[]>(() => {
    const list: StyledSelectOption<string>[] = PHOTO_FILTER_PRESETS.map(p => ({
      value: p.name,
      label: locale === 'en' ? PHOTO_FILTER_NAME_EN[p.name] ?? p.name : p.name,
      swatchColor: p.color,
      hint: `${p.density}%`,
    }));
    if (!PHOTO_FILTER_PRESETS.some(p => p.name === data.presetName)) {
      list.push({
        value: 'Personalizado',
        label: tr('Personalizado', 'Custom'),
        swatchColor: data.color,
      });
    }
    return list;
  }, [data.presetName, data.color, locale, tr]);

  return (
    <div className="space-y-4">
      {/* Preset Selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] text-neutral-400 font-semibold uppercase tracking-wider block">
          {tr('Filtro', 'Filter')}
        </label>
        <StyledSelect
          ariaLabel={tr('Filtro fotográfico preestablecido', 'Photo filter preset')}
          testId="photo-filter-preset-select"
          value={PHOTO_FILTER_PRESETS.some(p => p.name === data.presetName) ? (data.presetName as string) : 'Personalizado'}
          options={presetOptions}
          onChange={handlePresetSelect}
          className="w-full"
        />
      </div>

      {/* Color picker */}
      <div className="flex items-center justify-between text-[11px] bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
        <span className="text-neutral-300 font-medium">{tr('Color de filtro:', 'Filter color:')}</span>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={data.color}
            onChange={e =>
              onChange({
                presetName: 'Personalizado',
                color: e.target.value,
              })
            }
            className="w-7 h-7 rounded cursor-pointer border border-neutral-700 bg-transparent"
          />
          <input
            type="text"
            value={data.color}
            onChange={e =>
              onChange({
                presetName: 'Personalizado',
                color: e.target.value,
              })
            }
            className="w-20 px-2 py-0.5 bg-neutral-900 border border-neutral-700 rounded font-mono text-[11px] text-white"
          />
        </div>
      </div>

      {/* Density Slider */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-neutral-300 font-medium">{tr('Densidad', 'Density')}</span>
          <span className="font-mono text-neutral-300">{data.density}%</span>
        </div>
        <RangeSlider
          min={1}
          max={100}
          value={data.density}
          unit="%"
          size="sm"
          onValueChange={val => onChange({ density: val })}
        />
      </div>

      {/* Preservar luminosidad */}
      <label className="flex items-center gap-2 text-neutral-300 text-[11px] cursor-pointer">
        <input
          type="checkbox"
          checked={data.preserveLuminosity}
          onChange={e => onChange({ preserveLuminosity: e.target.checked })}
          className="rounded border-neutral-700 bg-neutral-950 text-[var(--camaleon-accent)] accent-[var(--camaleon-accent)] focus:ring-0 focus:ring-offset-0"
        />
        <span>{tr('Conservar luminosidad', 'Preserve luminosity')}</span>
      </label>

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
