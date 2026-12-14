import React from 'react';
import { LevelsData } from '../../../types/adjustments';
import { RotateCcw } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';
import { HistogramSnapshot, useEditorUiSelector } from '../../../state/editorUiStore';

type LevelsChannel = 'rgb' | 'red' | 'green' | 'blue';

const LEVELS_CHANNEL_OPTIONS: ReadonlyArray<StyledSelectOption<LevelsChannel>> = [
  { value: 'rgb', label: 'RGB', dotColor: '#d4d4d8' },
  { value: 'red', label: 'Rojo', dotColor: '#ef4444' },
  { value: 'green', label: 'Verde', dotColor: '#22c55e' },
  { value: 'blue', label: 'Azul', dotColor: '#3b82f6' },
];

interface Props {
  data: LevelsData;
  histogram?: HistogramSnapshot | null;
  onChange: (updates: Partial<LevelsData>) => void;
  onReset: () => void;
}

export const LevelsControl: React.FC<Props> = ({ data, histogram, onChange, onReset }) => {
  const storeHistogram = useEditorUiSelector(s => s.histogram);
  const effectiveHistogram = histogram ?? storeHistogram;
  const channel = data.channel || 'rgb';

  // Render SVG histogram
  const histData = effectiveHistogram
    ? channel === 'red'
      ? effectiveHistogram.red
      : channel === 'green'
      ? effectiveHistogram.green
      : channel === 'blue'
      ? effectiveHistogram.blue
      : effectiveHistogram.composite
    : null;

  const maxH = effectiveHistogram?.maxCount || 1;

  // Build SVG polygon points for the histogram
  const points = histData
    ? histData
        .map((count, i) => {
          const x = (i / 255) * 200;
          const y = 60 - Math.min(58, (count / maxH) * 58);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ')
    : '0,60 200,60';

  const histColor =
    channel === 'red'
      ? 'rgba(239, 68, 68, 0.45)'
      : channel === 'green'
      ? 'rgba(34, 197, 94, 0.45)'
      : channel === 'blue'
      ? 'rgba(59, 130, 246, 0.45)'
      : 'rgba(255, 255, 255, 0.35)';

  const safeInBlack = Number.isFinite(data.inBlack) ? Math.max(0, Math.min(253, data.inBlack)) : 0;
  const safeInWhite = Number.isFinite(data.inWhite) ? Math.max(safeInBlack + 2, Math.min(255, data.inWhite)) : 255;
  const safeGamma = Number.isFinite(data.gamma) ? Math.max(0.1, Math.min(9.99, data.gamma)) : 1;
  const gammaMidX = ((safeInBlack + (safeInWhite - safeInBlack) * Math.pow(0.5, safeGamma)) / 255) * 200;

  return (
    <div className="space-y-4">
      {/* Channel Selector */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-400">Canal:</span>
        <StyledSelect
          ariaLabel="Canal de niveles"
          testId="levels-channel-select"
          value={channel}
          options={LEVELS_CHANNEL_OPTIONS}
          onChange={val => onChange({ channel: val })}
          className="min-w-[120px]"
        />
      </div>

      {/* Visual Histogram Box */}
      <div className="relative bg-neutral-950 border border-neutral-800 rounded p-1 overflow-hidden">
        <svg viewBox="0 0 200 60" className="w-full h-16 block overflow-hidden">
          {/* Background grid lines */}
          <line x1="50" y1="0" x2="50" y2="60" stroke="#333" strokeDasharray="2 2" strokeWidth="0.5" />
          <line x1="100" y1="0" x2="100" y2="60" stroke="#333" strokeDasharray="2 2" strokeWidth="0.5" />
          <line x1="150" y1="0" x2="150" y2="60" stroke="#333" strokeDasharray="2 2" strokeWidth="0.5" />

          {/* Histogram distribution */}
          <polygon points={`0,60 ${points} 200,60`} fill={histColor} />

          {/* Markers for input black, gamma midpoint, and white */}
          <line
            x1={(safeInBlack / 255) * 200}
            y1="0"
            x2={(safeInBlack / 255) * 200}
            y2="60"
            stroke="#ffffff"
            strokeWidth="1.5"
          />
          <line
            x1={gammaMidX}
            y1="0"
            x2={gammaMidX}
            y2="60"
            stroke="var(--camaleon-accent)"
            strokeWidth="1.5"
            strokeDasharray="2 2"
          />
          <line
            x1={(safeInWhite / 255) * 200}
            y1="0"
            x2={(safeInWhite / 255) * 200}
            y2="60"
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        </svg>

        {/* Input indicators underneath */}
        <div className="flex justify-between items-center px-1 pt-1 text-[11px] text-neutral-400 font-mono">
          <span>0</span>
          <span>128</span>
          <span>255</span>
        </div>
      </div>

      {/* Input Levels (Negros de entrada, Gamma, Blancos de entrada) */}
      <div className="space-y-2 bg-neutral-950/40 p-2.5 rounded border border-neutral-800/60">
        <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
          Niveles de Entrada
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Punto Negro</label>
            <input
              type="number"
              aria-label="Punto negro de entrada"
              min={0}
              max={safeInWhite - 2}
              value={safeInBlack}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                onChange({ inBlack: Math.max(0, Math.min(safeInWhite - 2, Math.round(val))) });
              }}
              className="w-full px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-center text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Gamma</label>
            <input
              type="number"
              aria-label="Gamma de entrada"
              step="0.05"
              min={0.1}
              max={9.99}
              value={safeGamma}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                onChange({ gamma: Math.max(0.1, Math.min(9.99, val)) });
              }}
              className="w-full px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-center text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Punto Blanco</label>
            <input
              type="number"
              aria-label="Punto blanco de entrada"
              min={safeInBlack + 2}
              max={255}
              value={safeInWhite}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                onChange({ inWhite: Math.max(safeInBlack + 2, Math.min(255, Math.round(val))) });
              }}
              className="w-full px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-center text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
        </div>

        {/* Sliders for Input */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 w-12">Negros:</span>
            <RangeSlider
              min={0}
              max={253}
              value={safeInBlack}
              size="sm"
              className="flex-1"
              onValueChange={val => onChange({ inBlack: Math.min(val, safeInWhite - 2) })}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 w-12">Gamma:</span>
            <RangeSlider
              min={0.1}
              max={9.99}
              step={0.05}
              value={safeGamma}
              size="sm"
              className="flex-1"
              formatValue={v => v.toFixed(2)}
              onValueChange={val => onChange({ gamma: Math.max(0.1, Math.min(9.99, Number(val.toFixed(2)))) })}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 w-12">Blancos:</span>
            <RangeSlider
              min={2}
              max={255}
              value={safeInWhite}
              size="sm"
              className="flex-1"
              onValueChange={val => onChange({ inWhite: Math.max(val, safeInBlack + 2) })}
            />
          </div>
        </div>
      </div>

      {/* Output Levels (Salida de negros y blancos) */}
      <div className="space-y-2 bg-neutral-950/40 p-2.5 rounded border border-neutral-800/60">
        <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
          Niveles de Salida
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Negros Salida</label>
            <input
              type="number"
              aria-label="Negros de salida"
              min={0}
              max={255}
              value={data.outBlack}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                onChange({ outBlack: Math.max(0, Math.min(255, Math.round(val))) });
              }}
              className="w-full px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-center text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Blancos Salida</label>
            <input
              type="number"
              aria-label="Blancos de salida"
              min={0}
              max={255}
              value={data.outWhite}
              onChange={e => {
                const val = Number(e.target.value);
                if (!Number.isFinite(val)) return;
                onChange({ outWhite: Math.max(0, Math.min(255, Math.round(val))) });
              }}
              className="w-full px-1.5 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-center text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 w-12">Mín:</span>
            <RangeSlider
              min={0}
              max={255}
              value={data.outBlack}
              size="sm"
              className="flex-1"
              onValueChange={val => onChange({ outBlack: val })}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 w-12">Máx:</span>
            <RangeSlider
              min={0}
              max={255}
              value={data.outWhite}
              size="sm"
              className="flex-1"
              onValueChange={val => onChange({ outWhite: val })}
            />
          </div>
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
