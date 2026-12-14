import React, { useMemo } from 'react';
import { PhotoFilterData, PHOTO_FILTER_PRESETS } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';

interface Props {
  data: PhotoFilterData;
  onChange: (updates: Partial<PhotoFilterData>) => void;
  onReset: () => void;
}

export const PhotoFilterControl: React.FC<Props> = ({ data, onChange, onReset }) => {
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
      label: p.name,
      swatchColor: p.color,
      hint: `${p.density}%`,
    }));
    if (!PHOTO_FILTER_PRESETS.some(p => p.name === data.presetName)) {
      list.push({
        value: 'Personalizado',
        label: 'Personalizado',
        swatchColor: data.color,
      });
    }
    return list;
  }, [data.presetName, data.color]);

  return (
    <div className="space-y-4">
      {/* Preset Selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] text-neutral-400 font-semibold uppercase tracking-wider block">
          Filtro
        </label>
        <StyledSelect
          ariaLabel="Filtro fotográfico preestablecido"
          testId="photo-filter-preset-select"
          value={PHOTO_FILTER_PRESETS.some(p => p.name === data.presetName) ? (data.presetName as string) : 'Personalizado'}
          options={presetOptions}
          onChange={handlePresetSelect}
          className="w-full"
        />
      </div>

      {/* Color picker */}
      <div className="flex items-center justify-between text-[11px] bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
        <span className="text-neutral-300 font-medium">Color de filtro:</span>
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
          <span className="text-neutral-300 font-medium">Densidad</span>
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
        <span>Conservar luminosidad</span>
      </label>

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
