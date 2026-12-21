import React from 'react';
import { BrightnessContrastData } from '../../../types/adjustments';
import { Sun, Contrast, RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: BrightnessContrastData;
  onChange: (updates: Partial<BrightnessContrastData>) => void;
  onReset: () => void;
}

export const BrightnessContrastControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-4">
      {/* Brightness */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="flex items-center gap-1.5 text-neutral-300 font-medium">
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            {tr('Brillo', 'Brightness')}
          </span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Brillo', 'Brightness')}
            min={-100}
            max={100}
            value={data.brightness}
            onValueChange={val => onChange({ brightness: Math.max(-100, Math.min(100, val)) })}
            className="w-[92px]"
          />
        </div>
        <RangeSlider
          min={-100}
          max={100}
          value={data.brightness}
          size="sm"
          formatValue={v => `${v > 0 ? '+' : ''}${v}`}
          onValueChange={val => onChange({ brightness: val })}
        />
        <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
          <span>-100</span>
          <span>0</span>
          <span>+100</span>
        </div>
      </div>

      {/* Contrast */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="flex items-center gap-1.5 text-neutral-300 font-medium">
            <Contrast className="w-3.5 h-3.5 text-sky-400" />
            {tr('Contraste', 'Contrast')}
          </span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Contraste', 'Contrast')}
            min={-100}
            max={100}
            value={data.contrast}
            onValueChange={val => onChange({ contrast: Math.max(-100, Math.min(100, val)) })}
            className="w-[92px]"
          />
        </div>
        <RangeSlider
          min={-100}
          max={100}
          value={data.contrast}
          size="sm"
          formatValue={v => `${v > 0 ? '+' : ''}${v}`}
          onValueChange={val => onChange({ contrast: val })}
        />
        <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
          <span>-100</span>
          <span>0</span>
          <span>+100</span>
        </div>
      </div>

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
