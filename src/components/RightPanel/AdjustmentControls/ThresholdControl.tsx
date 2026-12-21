import React from 'react';
import { ThresholdData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { NumberStepper } from '../../Common/NumberStepper';
import { useEditorUiSelector } from '../../../state/editorUiStore';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: ThresholdData;
  histogram?: {
    composite: number[];
    maxCount: number;
  } | null;
  onChange: (updates: Partial<ThresholdData>) => void;
  onReset: () => void;
}

export const ThresholdControl: React.FC<Props> = ({ data, histogram, onChange, onReset }) => {
  const { tr } = useI18n();
  const storeHistogram = useEditorUiSelector(s => s.histogram);
  const effectiveHistogram = histogram ?? storeHistogram;
  const maxH = effectiveHistogram?.maxCount || 1;
  const points = effectiveHistogram?.composite
    ? effectiveHistogram.composite
        .map((count, i) => {
          const x = (i / 255) * 200;
          const y = 45 - Math.min(43, (count / maxH) * 43);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ')
    : '0,45 200,45';

  return (
    <div className="space-y-4">
      {/* Histogram with threshold indicator */}
      <div className="relative bg-neutral-950 border border-neutral-800 rounded p-1 overflow-hidden">
        <svg viewBox="0 0 200 45" className="w-full h-12 block overflow-hidden">
          <polygon points={`0,45 ${points} 200,45`} fill="rgba(255, 255, 255, 0.3)" />
          {/* Threshold cursor line */}
          <line
            x1={(data.threshold / 255) * 200}
            y1="0"
            x2={(data.threshold / 255) * 200}
            y2="45"
            stroke="var(--camaleon-accent)"
            strokeWidth="2"
          />
        </svg>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-neutral-300 font-medium">{tr('Nivel de umbral', 'Threshold level')}</span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Nivel de umbral', 'Threshold level')}
            min={1}
            max={255}
            value={data.threshold}
            onValueChange={val => onChange({ threshold: Math.max(1, Math.min(255, Math.round(val))) })}
            className="w-[92px]"
          />
        </div>
        <RangeSlider
          min={1}
          max={255}
          value={data.threshold}
          size="sm"
          onValueChange={val => onChange({ threshold: val })}
        />
        <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
          <span>{tr('1 (Negro)', '1 (Black)')}</span>
          <span>128</span>
          <span>{tr('255 (Blanco)', '255 (White)')}</span>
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
