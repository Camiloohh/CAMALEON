import React from 'react';
import { ColorFillData } from '../../../types/adjustments';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: ColorFillData;
  onChange: (updates: Partial<ColorFillData>) => void;
}

const SWATCHES = [
  '#000000',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#334155',
  '#90de4d',
];

export const ColorFillControl: React.FC<Props> = ({ data, onChange }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-4">
      <div className="space-y-2 bg-neutral-950/40 p-3 rounded border border-neutral-800">
        <label className="text-[11px] text-neutral-400 font-semibold uppercase tracking-wider block">
          {tr('Color de relleno', 'Fill color')}
        </label>
        <div className="flex items-center gap-3">
          <input
            type="color"
            value={data.color}
            onChange={e => onChange({ color: e.target.value })}
            className="w-10 h-10 rounded-lg cursor-pointer border border-neutral-700 bg-transparent"
          />
          <div className="flex-1">
            <input
              type="text"
              value={data.color}
              onChange={e => onChange({ color: e.target.value })}
              className="w-full px-2 py-1 bg-neutral-900 border border-neutral-700 rounded font-mono text-xs text-white uppercase focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
        </div>

        {/* Quick Swatches */}
        <div className="pt-2">
          <div className="text-[11px] text-neutral-400 mb-1.5">{tr('Muestras rápidas:', 'Quick swatches:')}</div>
          <div className="grid grid-cols-6 gap-1.5">
            {SWATCHES.map(hex => (
              <button
                key={hex}
                type="button"
                onClick={() => onChange({ color: hex })}
                aria-label={tr(`Aplicar color ${hex}`, `Apply color ${hex}`)}
                className="w-6 h-6 rounded border border-neutral-700 hover:scale-110 transition shadow-sm"
                style={{ backgroundColor: hex }}
                title={hex}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
