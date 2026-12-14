import React, { useState } from 'react';
import { ImageAdjustments, Layer } from '../../types/editor';
import { Sliders, Sun, Contrast, Check, RotateCcw } from 'lucide-react';
import { RangeSlider } from '../Common/RangeSlider';

interface AdjustmentsPanelProps {
  activeLayer?: Layer;
  onApplyAdjustments: (adjustments: ImageAdjustments) => void;
  onOpenCurvesModal: () => void;
}

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  exposure: 0,
  invert: false,
  grayscale: false,
  sepia: false,
  threshold: 0,
  posterize: 0,
  blur: 0,
  sharpen: 0,
};

export const AdjustmentsPanel: React.FC<AdjustmentsPanelProps> = ({
  activeLayer,
  onApplyAdjustments,
  onOpenCurvesModal,
}) => {
  const [adjustments, setAdjustments] = useState<ImageAdjustments>({ ...DEFAULT_ADJUSTMENTS });

  const isRaster = activeLayer?.type === 'raster';

  const handleApply = () => {
    onApplyAdjustments(adjustments);
    setAdjustments({ ...DEFAULT_ADJUSTMENTS });
  };

  const handleReset = () => {
    setAdjustments({ ...DEFAULT_ADJUSTMENTS });
  };

  return (
    <div className="flex flex-col h-full bg-neutral-900 text-neutral-200 text-xs p-3 space-y-4 overflow-y-auto">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-neutral-300 uppercase tracking-wider text-[11px]">
          Ajustes de Imagen
        </span>
        <button
          onClick={onOpenCurvesModal}
          className="flex items-center gap-1 px-2 py-1 bg-[var(--camaleon-accent)]/20 hover:bg-[var(--camaleon-accent)]/30 border border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)] rounded text-[11px] font-medium transition"
        >
          <Sliders className="w-3 h-3" />
          <span>Curvas Bézier</span>
        </button>
      </div>

      {!isRaster && (
        <div className="p-2.5 bg-amber-950/20 border border-amber-800/40 rounded text-[11px] text-amber-300">
          Nota: Los ajustes de píxeles operan directamente sobre capas rasterizadas. Selecciona una capa de tipo Raster para aplicarlos.
        </div>
      )}

      {/* Brightness & Contrast */}
      <div className="space-y-3 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span className="flex items-center gap-1">
              <Sun className="w-3 h-3 text-amber-400" /> Brillo
            </span>
            <span className="font-mono">{adjustments.brightness}</span>
          </div>
          <RangeSlider
            min={-100}
            max={100}
            value={adjustments.brightness}
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, brightness: Number(e.target.value) }))}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span className="flex items-center gap-1">
              <Contrast className="w-3 h-3 text-cyan-400" /> Contraste
            </span>
            <span className="font-mono">{adjustments.contrast}</span>
          </div>
          <RangeSlider
            min={-100}
            max={100}
            value={adjustments.contrast}
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, contrast: Number(e.target.value) }))}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span>Saturación</span>
            <span className="font-mono">{adjustments.saturation}</span>
          </div>
          <RangeSlider
            min={-100}
            max={100}
            value={adjustments.saturation}
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, saturation: Number(e.target.value) }))}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span>Tono (Hue Shift)</span>
            <span className="font-mono">{adjustments.hue}°</span>
          </div>
          <RangeSlider
            min={-180}
            max={180}
            value={adjustments.hue}
            unit="°"
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, hue: Number(e.target.value) }))}
            className="w-full"
          />
        </div>
      </div>

      {/* Fast color filters */}
      <div className="space-y-2 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
        <span className="text-[11px] uppercase font-semibold text-neutral-400">Efectos Rápidos</span>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => setAdjustments(a => ({ ...a, grayscale: !a.grayscale }))}
            className={`py-1.5 px-2 rounded border text-[11px] transition ${
              adjustments.grayscale
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-medium'
                : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'
            }`}
          >
            B/N
          </button>
          <button
            onClick={() => setAdjustments(a => ({ ...a, sepia: !a.sepia }))}
            className={`py-1.5 px-2 rounded border text-[11px] transition ${
              adjustments.sepia
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-medium'
                : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'
            }`}
          >
            Sepia
          </button>
          <button
            onClick={() => setAdjustments(a => ({ ...a, invert: !a.invert }))}
            className={`py-1.5 px-2 rounded border text-[11px] transition ${
              adjustments.invert
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-medium'
                : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'
            }`}
          >
            Invertir
          </button>
        </div>
      </div>

      {/* Blur & Sharpen */}
      <div className="space-y-3 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span>Desenfoque Gaussiano</span>
            <span className="font-mono">{adjustments.blur}px</span>
          </div>
          <RangeSlider
            min={0}
            max={15}
            value={adjustments.blur}
            unit=" px"
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, blur: Number(e.target.value) }))}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span>Enfoque (Sharpen)</span>
            <span className="font-mono">{adjustments.sharpen}</span>
          </div>
          <RangeSlider
            min={0}
            max={5}
            value={adjustments.sharpen}
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, sharpen: Number(e.target.value) }))}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
            <span>Umbral (Threshold)</span>
            <span className="font-mono">{adjustments.threshold > 0 ? adjustments.threshold : 'Apagado'}</span>
          </div>
          <RangeSlider
            min={0}
            max={255}
            value={adjustments.threshold}
            formatValue={v => (v > 0 ? String(Math.round(v)) : 'Off')}
            size="sm"
            onChange={e => setAdjustments(a => ({ ...a, threshold: Number(e.target.value) }))}
            className="w-full"
          />
        </div>
      </div>

      {/* Apply / Reset actions */}
      <div className="flex items-center gap-2 pt-2 mt-auto">
        <button
          onClick={handleReset}
          className="flex-1 py-1.5 px-3 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded font-medium flex items-center justify-center gap-1 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
        <button
          onClick={handleApply}
          disabled={!isRaster}
          className="flex-1 py-1.5 px-3 bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-40 text-[var(--camaleon-accent-contrast)] font-bold rounded flex items-center justify-center gap-1 transition shadow-md shadow-[var(--camaleon-accent)]/20"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Aplicar</span>
        </button>
      </div>
    </div>
  );
};
