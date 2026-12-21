import React from 'react';
import { PosterizeData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: PosterizeData;
  onChange: (updates: Partial<PosterizeData>) => void;
  onReset: () => void;
}

export const PosterizeControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-neutral-300 font-medium">{tr('Niveles de posterización', 'Posterize levels')}</span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Niveles de posterización', 'Posterize levels')}
            min={2}
            max={255}
            value={data.levels}
            onValueChange={val => onChange({ levels: Math.max(2, Math.min(255, Math.round(val))) })}
            className="w-[92px]"
          />
        </div>
        <RangeSlider
          min={2}
          max={255}
          value={data.levels}
          size="sm"
          onValueChange={val => onChange({ levels: val })}
        />
        <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
          <span>{tr('2 (Máx. contraste)', '2 (Max contrast)')}</span>
          <span>128</span>
          <span>{tr('255 (Suave)', '255 (Smooth)')}</span>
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
