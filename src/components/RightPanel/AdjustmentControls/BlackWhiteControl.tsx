import React, { useMemo } from 'react';
import { BlackWhiteData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: BlackWhiteData;
  onChange: (updates: Partial<BlackWhiteData>) => void;
  onReset: () => void;
}

const PRESETS: Record<string, Partial<BlackWhiteData>> = {
  'Por defecto': { reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80 },
  'Filtro azul': { reds: 0, yellows: 0, greens: 0, cyans: 50, blues: 100, magentas: 50 },
  'Filtro rojo': { reds: 100, yellows: 50, greens: 0, cyans: 0, blues: 0, magentas: 30 },
  'Filtro amarillo': { reds: 50, yellows: 100, greens: 50, cyans: 0, blues: 0, magentas: 0 },
  'Filtro verde': { reds: 0, yellows: 50, greens: 100, cyans: 50, blues: 0, magentas: 0 },
  'Infrarrojo': { reds: -70, yellows: 200, greens: 90, cyans: -60, blues: -10, magentas: -50 },
  'Contraste alto': { reds: 80, yellows: 100, greens: -20, cyans: -30, blues: -50, magentas: 50 },
  'Densidad neutra': { reds: 30, yellows: 30, greens: 30, cyans: 30, blues: 30, magentas: 30 },
};

const PRESET_LABELS_EN: Record<string, string> = {
  'Por defecto': 'Default',
  'Filtro azul': 'Blue Filter',
  'Filtro rojo': 'Red Filter',
  'Filtro amarillo': 'Yellow Filter',
  'Filtro verde': 'Green Filter',
  'Infrarrojo': 'Infrared',
  'Contraste alto': 'High Contrast',
  'Densidad neutra': 'Neutral Density',
};

export const BlackWhiteControl: React.FC<Props> = ({ data, onChange, onReset }) => {
  const { locale, tr } = useI18n();
  const handlePresetChange = (presetName: string) => {
    const preset = PRESETS[presetName];
    if (preset) {
      onChange({
        preset: presetName,
        ...preset,
      });
    }
  };

  const channels: Array<{
    id: keyof Pick<BlackWhiteData, 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas'>;
    label: string;
    color: string;
  }> = [
    { id: 'reds', label: tr('Rojos', 'Reds'), color: '#ef4444' },
    { id: 'yellows', label: tr('Amarillos', 'Yellows'), color: '#eab308' },
    { id: 'greens', label: tr('Verdes', 'Greens'), color: '#22c55e' },
    { id: 'cyans', label: tr('Cianes', 'Cyans'), color: '#06b6d4' },
    { id: 'blues', label: tr('Azules', 'Blues'), color: '#3b82f6' },
    { id: 'magentas', label: tr('Magentas', 'Magentas'), color: '#d946ef' },
  ];

  const presetOptions = useMemo<StyledSelectOption<string>[]>(() => {
    const base = Object.keys(PRESETS).map(name => ({
      value: name,
      label: locale === 'en' ? (PRESET_LABELS_EN[name] ?? name) : name,
    }));
    if (!PRESETS[data.preset || '']) {
      base.push({ value: 'Personalizado', label: tr('Personalizado', 'Custom') });
    }
    return base;
  }, [data.preset, locale, tr]);

  return (
    <div className="space-y-4">
      {/* Preset Selector */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-400">{tr('Ajuste preestablecido:', 'Preset:')}</span>
        <StyledSelect
          ariaLabel={tr('Ajuste preestablecido de Blanco y negro', 'Black & White preset')}
          testId="bw-preset-select"
          value={PRESETS[data.preset || ''] ? data.preset || 'Por defecto' : 'Personalizado'}
          options={presetOptions}
          onChange={handlePresetChange}
          className="min-w-[136px]"
        />
      </div>

      {/* 6 Color Channel Mixer Sliders */}
      <div className="space-y-2.5 bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
        {channels.map(ch => (
          <div key={ch.id} className="space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="flex items-center gap-1.5 text-neutral-300 font-medium">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ch.color }} />
                {ch.label}
              </span>
              <NumberStepper
                size="xs"
                ariaLabel={tr(`Canal ${ch.label}`, `${ch.label} channel`)}
                min={-200}
                max={300}
                value={data[ch.id]}
                onValueChange={val =>
                  onChange({
                    preset: 'Personalizado',
                    [ch.id]: Math.max(-200, Math.min(300, Math.round(val))),
                  })
                }
                className="w-[92px]"
              />
            </div>
            <RangeSlider
              min={-200}
              max={300}
              value={data[ch.id]}
              size="sm"
              formatValue={v => `${v > 0 ? '+' : ''}${v}%`}
              onValueChange={val =>
                onChange({
                  preset: 'Personalizado',
                  [ch.id]: val,
                })
              }
            />
          </div>
        ))}
      </div>

      {/* Tint (Matiz) */}
      <div className="space-y-2 bg-neutral-950/40 p-2.5 rounded border border-neutral-800">
        <label className="flex items-center gap-2 text-neutral-300 text-[11px] cursor-pointer">
          <input
            type="checkbox"
            checked={data.tintEnabled}
            onChange={e => onChange({ tintEnabled: e.target.checked })}
            className="rounded border-neutral-700 bg-neutral-950 text-[var(--camaleon-accent)] accent-[var(--camaleon-accent)] focus:ring-0 focus:ring-offset-0"
          />
          <span className="font-medium">{tr('Matiz (Virado / Tint)', 'Tint')}</span>
        </label>

        {data.tintEnabled && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-neutral-400">{tr('Color del matiz:', 'Tint color:')}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={data.tintColor}
                  onChange={e => onChange({ tintColor: e.target.value })}
                  className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent"
                />
                <input
                  type="text"
                  value={data.tintColor}
                  onChange={e => onChange({ tintColor: e.target.value })}
                  className="w-16 px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded font-mono text-[11px] text-white"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center text-[11px]">
                <span className="text-neutral-400">{tr('Saturación del matiz', 'Tint saturation')}</span>
                <span className="font-mono text-neutral-300">{data.tintSaturation}%</span>
              </div>
              <RangeSlider
                min={0}
                max={100}
                value={data.tintSaturation}
                unit="%"
                size="sm"
                onValueChange={val => onChange({ tintSaturation: val })}
              />
            </div>
          </div>
        )}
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
