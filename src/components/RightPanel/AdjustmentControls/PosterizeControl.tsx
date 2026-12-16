import React from 'react';
import { PosterizeData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';

interface Props {
  data: PosterizeData;
  onChange: (updates: Partial<PosterizeData>) => void;
  onReset: () => void;
}

export const PosterizeControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-neutral-300 font-medium">Niveles de posterización</span>
          <input
            type="number"
            aria-label="Niveles de posterización"
            min={2}
            max={255}
            value={data.levels}
            onChange={e => {
              const val = Number(e.target.value);
              if (!Number.isFinite(val)) return;
              onChange({ levels: Math.max(2, Math.min(255, Math.round(val))) });
            }}
            className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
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
          <span>2 (Máx. contraste)</span>
          <span>128</span>
          <span>255 (Suave)</span>
        </div>
      </div>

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
