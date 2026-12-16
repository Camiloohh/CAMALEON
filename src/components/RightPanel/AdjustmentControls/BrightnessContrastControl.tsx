import React from 'react';
import { BrightnessContrastData } from '../../../types/adjustments';
import { Sun, Contrast, RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';

interface Props {
  data: BrightnessContrastData;
  onChange: (updates: Partial<BrightnessContrastData>) => void;
  onReset: () => void;
}

export const BrightnessContrastControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  return (
    <div className="space-y-4">
      {/* Brightness */}
      <div className="space-y-1.5">
        <div className="flex justify-between items-center text-[11px]">
          <span className="flex items-center gap-1.5 text-neutral-300 font-medium">
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            Brillo
          </span>
          <input
            type="number"
            aria-label="Brillo"
            min={-100}
            max={100}
            value={data.brightness}
            onChange={e => {
              const val = Number(e.target.value);
              if (!Number.isFinite(val)) return;
              onChange({ brightness: Math.max(-100, Math.min(100, val)) });
            }}
            className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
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
            Contraste
          </span>
          <input
            type="number"
            aria-label="Contraste"
            min={-100}
            max={100}
            value={data.contrast}
            onChange={e => {
              const val = Number(e.target.value);
              if (!Number.isFinite(val)) return;
              onChange({ contrast: Math.max(-100, Math.min(100, val)) });
            }}
            className="w-14 px-1.5 py-0.5 bg-neutral-950 border border-neutral-700 rounded text-right text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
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

      <label className="flex items-center gap-2 text-neutral-300 text-[11px] cursor-pointer">
        <input
          type="checkbox"
          checked={data.useLegacy ?? false}
          onChange={e => onChange({ useLegacy: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        Usar cálculo anterior
      </label>
      {data.useLegacy && (
        <p className="text-[11px] text-neutral-400">
          Para reproducir el aspecto de proyectos anteriores. Puede perder detalle en luces y sombras.
        </p>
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
