import React from 'react';
import { ColorBalanceData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: ColorBalanceData;
  onChange: (updates: Partial<ColorBalanceData>) => void;
  onReset: () => void;
}

export const ColorBalanceControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { tr } = useI18n();
  const activeTone = data.activeTone || 'midtones';
  const toneData = data[activeTone] || { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 };

  const handleToneUpdate = (updates: Partial<typeof toneData>) => {
    onChange({
      [activeTone]: {
        ...toneData,
        ...updates,
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Tonal Range Selector (Sombras / Medios tonos / Altas luces) */}
      <div className="space-y-1.5">
        <label className="text-[11px] text-neutral-400 font-semibold uppercase tracking-wider block">
          {tr('Tono', 'Tone')}
        </label>
        <div className="grid grid-cols-3 gap-1 bg-neutral-950 p-1 rounded border border-neutral-800">
          {(
            [
              { id: 'shadows', label: tr('Sombras', 'Shadows') },
              { id: 'midtones', label: tr('Medios tonos', 'Midtones') },
              { id: 'highlights', label: tr('Altas luces', 'Highlights') },
            ] as const
          ).map(t => (
            <button
              key={t.id}
              onClick={() => onChange({ activeTone: t.id })}
              className={`py-1 rounded text-[11px] font-medium transition ${
                activeTone === t.id
                  ? 'bg-neutral-800 text-[var(--camaleon-accent)] shadow-sm'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cyan <--> Red */}
      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-cyan-400 font-medium">{tr('Cian', 'Cyan')}</span>
          <span className="font-mono text-neutral-300">{toneData.cyanRed > 0 ? `+${toneData.cyanRed}` : toneData.cyanRed}</span>
          <span className="text-red-400 font-medium">{tr('Rojo', 'Red')}</span>
        </div>
        <RangeSlider
          min={-100}
          max={100}
          value={toneData.cyanRed}
          size="sm"
          hideFill
          trackBackground="linear-gradient(to right, #06b6d4 0%, #3f3f46 50%, #ef4444 100%)"
          formatValue={v => (v > 0 ? `+${v}` : String(v))}
          onValueChange={val => handleToneUpdate({ cyanRed: val })}
        />
      </div>

      {/* Magenta <--> Green */}
      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-fuchsia-400 font-medium">{tr('Magenta', 'Magenta')}</span>
          <span className="font-mono text-neutral-300">{toneData.magentaGreen > 0 ? `+${toneData.magentaGreen}` : toneData.magentaGreen}</span>
          <span className="text-emerald-400 font-medium">{tr('Verde', 'Green')}</span>
        </div>
        <RangeSlider
          min={-100}
          max={100}
          value={toneData.magentaGreen}
          size="sm"
          hideFill
          trackBackground="linear-gradient(to right, #d946ef 0%, #3f3f46 50%, #10b981 100%)"
          formatValue={v => (v > 0 ? `+${v}` : String(v))}
          onValueChange={val => handleToneUpdate({ magentaGreen: val })}
        />
      </div>

      {/* Yellow <--> Blue */}
      <div className="space-y-1">
        <div className="flex justify-between items-center text-[11px]">
          <span className="text-amber-300 font-medium">{tr('Amarillo', 'Yellow')}</span>
          <span className="font-mono text-neutral-300">{toneData.yellowBlue > 0 ? `+${toneData.yellowBlue}` : toneData.yellowBlue}</span>
          <span className="text-blue-400 font-medium">{tr('Azul', 'Blue')}</span>
        </div>
        <RangeSlider
          min={-100}
          max={100}
          value={toneData.yellowBlue}
          size="sm"
          hideFill
          trackBackground="linear-gradient(to right, #facc15 0%, #3f3f46 50%, #3b82f6 100%)"
          formatValue={v => (v > 0 ? `+${v}` : String(v))}
          onValueChange={val => handleToneUpdate({ yellowBlue: val })}
        />
      </div>

      {/* Preservar luminosidad */}
      <label className="flex items-center gap-2 text-neutral-300 text-[11px] cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={data.preserveLuminosity}
          onChange={e => onChange({ preserveLuminosity: e.target.checked })}
          className="rounded border-neutral-700 bg-neutral-950 text-[var(--camaleon-accent)] accent-[var(--camaleon-accent)] focus:ring-0 focus:ring-offset-0"
        />
        <span>{tr('Preservar luminosidad', 'Preserve luminosity')}</span>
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
