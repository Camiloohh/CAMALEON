import React, { useState, useEffect } from 'react';
import { GripHorizontal, Link2, Link2Off, Maximize2, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';

import { SuperResolutionPanel, type UpscaleProps } from './SuperResolutionPanel';

interface ImageSizeModalProps extends UpscaleProps {
  isOpen: boolean;
  currentWidth: number;
  currentHeight: number;
  currentDpi?: number;
  onApply: (targetWidth: number, targetHeight: number, resample: boolean) => Promise<void> | void;
}

export const ImageSizeModal: React.FC<ImageSizeModalProps> = ({
  isOpen,
  currentWidth,
  currentHeight,
  currentDpi = 72,
  onClose,
  onApply,
  ...upscale
}) => {
  const [ai, setAi] = useState(false);
  const [unit, setUnit] = useState<'px' | 'percent'>('px');
  const [widthInput, setWidthInput] = useState<string>(String(currentWidth));
  const [heightInput, setHeightInput] = useState<string>(String(currentHeight));
  const [lockRatio, setLockRatio] = useState<boolean>(true);
  const [resample, setResample] = useState<boolean>(true);
  const [isApplying, setIsApplying] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setUnit('px');
      setWidthInput(String(Math.max(1, Math.round(currentWidth))));
      setHeightInput(String(Math.max(1, Math.round(currentHeight))));
      setLockRatio(true);
      setResample(true);
      setIsApplying(false);
    }
  }, [isOpen, currentWidth, currentHeight]);

  if (!isOpen) return null;

  const safeOrigW = Math.max(1, Math.round(currentWidth));
  const safeOrigH = Math.max(1, Math.round(currentHeight));
  const aspect = safeOrigW / safeOrigH;

  const parsePx = (raw: string, origDim: number): number => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return origDim;
    return unit === 'percent' ? Math.round((origDim * n) / 100) : Math.round(n);
  };

  const resolvedW = Math.max(10, Math.min(10000, parsePx(widthInput, safeOrigW)));
  const resolvedH = Math.max(10, Math.min(10000, parsePx(heightInput, safeOrigH)));

  const handleUnitChange = (nextUnit: 'px' | 'percent') => {
    if (nextUnit === unit) return;
    if (nextUnit === 'percent') {
      setWidthInput(String(Math.round((resolvedW / safeOrigW) * 1000) / 10));
      setHeightInput(String(Math.round((resolvedH / safeOrigH) * 1000) / 10));
    } else {
      setWidthInput(String(resolvedW));
      setHeightInput(String(resolvedH));
    }
    setUnit(nextUnit);
  };

  const handleWidthChange = (raw: string) => {
    setWidthInput(raw);
    const n = Number(raw);
    if (!lockRatio || !Number.isFinite(n) || n <= 0) return;
    if (unit === 'percent') {
      setHeightInput(raw);
    } else {
      setHeightInput(String(Math.max(10, Math.min(10000, Math.round(n / aspect)))));
    }
  };

  const handleHeightChange = (raw: string) => {
    setHeightInput(raw);
    const n = Number(raw);
    if (!lockRatio || !Number.isFinite(n) || n <= 0) return;
    if (unit === 'percent') {
      setWidthInput(raw);
    } else {
      setWidthInput(String(Math.max(10, Math.min(10000, Math.round(n * aspect)))));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsApplying(true);
    try {
      await onApply(resolvedW, resolvedH, resample);
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  const deltaPct = Math.round(((resolvedW * resolvedH) / (safeOrigW * safeOrigH)) * 100);

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-md"
      testId="image-size-modal"
      ariaModal
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] flex items-center justify-center border border-[var(--camaleon-accent)]/30">
            <Maximize2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Tamaño de imagen</h2>
            <p className="text-[11px] text-neutral-400">
              Original: {safeOrigW} × {safeOrigH} px ({currentDpi} PPP)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar tamaño de imagen"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex gap-1 mx-5 mt-4 mb-3 p-1 bg-neutral-950 rounded-lg text-xs">
        {['Tamaño', 'Superresolución IA'].map((label, i) => (
          <button key={label} type="button" aria-pressed={ai === Boolean(i)}
            onClick={() => setAi(!!i)}
            className="flex-1 rounded-md py-2 text-neutral-400 aria-pressed:bg-neutral-800 aria-pressed:text-white">
            {label}
          </button>
        ))}
      </div>
      {ai ? <SuperResolutionPanel {...upscale} onClose={onClose} /> :
      <form onSubmit={e => void handleSubmit(e)} className="p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between bg-neutral-950/50 border border-neutral-800 rounded-lg px-3 py-2">
          <span className="text-neutral-400">Dimensiones de salida</span>
          <span className="font-mono text-neutral-200 font-semibold">
            {resolvedW} × {resolvedH} px ({deltaPct}%)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="img-size-width" className="block text-[11px] text-neutral-300 mb-1">
                Anchura ({unit === 'px' ? 'px' : '%'})
              </label>
              <input
                id="img-size-width"
                data-testid="image-size-width-input"
                type="number"
                min={unit === 'px' ? 10 : 1}
                max={unit === 'px' ? 10000 : 2000}
                step={unit === 'px' ? 1 : 0.1}
                value={widthInput}
                onChange={e => handleWidthChange(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
            <div>
              <label htmlFor="img-size-height" className="block text-[11px] text-neutral-300 mb-1">
                Altura ({unit === 'px' ? 'px' : '%'})
              </label>
              <input
                id="img-size-height"
                data-testid="image-size-height-input"
                type="number"
                min={unit === 'px' ? 10 : 1}
                max={unit === 'px' ? 10000 : 2000}
                step={unit === 'px' ? 1 : 0.1}
                value={heightInput}
                onChange={e => handleHeightChange(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLockRatio(prev => !prev)}
            aria-label={lockRatio ? 'Desbloquear proporción' : 'Bloquear proporción'}
            title={lockRatio ? 'Proporción bloqueada' : 'Proporción libre'}
            className={`mt-5 p-2 rounded-md border transition ${
              lockRatio
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)]'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            {lockRatio ? <Link2 className="w-4 h-4" /> : <Link2Off className="w-4 h-4" />}
          </button>

          <div className="mt-5">
            <select
              aria-label="Unidad de medida"
              value={unit}
              onChange={e => handleUnitChange(e.target.value as 'px' | 'percent')}
              className="px-2 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-neutral-200 text-xs focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="px">Píxeles</option>
              <option value="percent">Porcentaje</option>
            </select>
          </div>
        </div>

        <label className="flex items-start gap-2.5 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800 cursor-pointer">
          <input
            type="checkbox"
            checked={resample}
            onChange={e => setResample(e.target.checked)}
            className="mt-0.5 rounded accent-[var(--camaleon-accent)]"
          />
          <div>
            <span className="font-medium text-neutral-200 block">Remuestrear imagen (Bilineal)</span>
            <span className="text-[11px] text-neutral-400">
              Interpola las capas rasterizadas y máscaras a la nueva resolución. Desactívalo para ajustar solo las coordenadas del documento.
            </span>
          </div>
        </label>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isApplying}
            data-testid="apply-image-size-btn"
            className="px-4 py-1.5 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-105 text-[var(--camaleon-accent-contrast)] font-semibold transition disabled:opacity-50"
          >
            {isApplying ? 'Aplicando...' : 'Aplicar'}
          </button>
        </div>
      </form>}
    </DraggableFloatingWindow>
  );
};
