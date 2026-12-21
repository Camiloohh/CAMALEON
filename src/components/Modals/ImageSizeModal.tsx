import React, { useState, useEffect } from 'react';
import { GripHorizontal, Link2, Link2Off, Maximize2, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';

import { SuperResolutionPanel, type UpscaleProps } from './SuperResolutionPanel';
import { StyledSelect } from '../Common/StyledSelect';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

interface ImageSizeModalProps extends UpscaleProps {
  isOpen: boolean;
  currentWidth: number;
  currentHeight: number;
  currentDpi?: number;
  onPrecision: (depth:8|16|32,ev:number,compress:boolean)=>void;
  onApply: (targetWidth: number, targetHeight: number, resample: boolean) => Promise<void> | void;
}

export const ImageSizeModal: React.FC<ImageSizeModalProps> = ({
  isOpen,
  currentWidth,
  currentHeight,
  currentDpi = 72,
  onClose,
  onApply,
  onPrecision,
  ...upscale
}) => {
  const { tr } = useI18n();
  const [tab,setTab]=useState(0);
  const [depth,setDepth]=useState(upscale.doc.bitDepth??8);
  const [ev,setEv]=useState(upscale.doc.exposureEV??0);
  const [compress,setCompress]=useState(upscale.doc.compressHighlights!==false);
  const [unit, setUnit] = useState<'px' | 'percent'>('px');
  const [widthInput, setWidthInput] = useState<string>(String(currentWidth));
  const [heightInput, setHeightInput] = useState<string>(String(currentHeight));
  const [lockRatio, setLockRatio] = useState<boolean>(true);
  const [resample, setResample] = useState<boolean>(true);
  const [isApplying, setIsApplying] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setTab(0);
      setDepth(upscale.doc.bitDepth ?? 8);
      setEv(upscale.doc.exposureEV ?? 0);
      setCompress(upscale.doc.compressHighlights !== false);
      setUnit('px');
      setWidthInput(String(Math.max(1, Math.round(currentWidth))));
      setHeightInput(String(Math.max(1, Math.round(currentHeight))));
      setLockRatio(true);
      setResample(true);
      setIsApplying(false);
    }
  }, [isOpen, currentWidth, currentHeight, upscale.doc.bitDepth, upscale.doc.exposureEV, upscale.doc.compressHighlights]);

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
            <h2 className="text-sm font-semibold text-white">{tr('Tamaño de imagen', 'Image Size')}</h2>
            <p className="text-[11px] text-neutral-400">
              {tr('Original', 'Original')}: {safeOrigW} × {safeOrigH} px ({currentDpi} {tr('PPP', 'PPI')})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar tamaño de imagen', 'Close image size')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex gap-1 mx-5 mt-4 mb-3 p-1 bg-neutral-950 rounded-lg text-xs">
        {[tr('Tamaño', 'Size'), tr('Superresolución IA', 'AI Super-Resolution'), tr('Color y HDR', 'Color & HDR')].map((label, i) => (
          <button key={label} type="button" aria-pressed={tab === i}
            onClick={() => setTab(i)}
            className="flex-1 rounded-md py-2 text-neutral-400 aria-pressed:bg-neutral-800 aria-pressed:text-white">
            {label}
          </button>
        ))}
      </div>
      {tab===2?<div className="p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between"><span>{tr('Bits por canal', 'Bits per channel')}</span>
        <StyledSelect value={String(depth)} ariaLabel={tr('Bits por canal', 'Bits per channel')} testId="image-depth"
          options={['8','16','32'].map(v=>({value:v,label:v==='32'?tr('32 bits · HDR','32-bit · HDR'):tr(v+' bits',v+'-bit')}))}
          onChange={v=>setDepth(Number(v) as 8|16|32)}/></div>
        {depth!==8&&<label className="block">{tr('Exposición del documento', 'Document exposure')} · {ev.toFixed(2)} EV
          <input className="w-full mt-2 accent-[var(--camaleon-accent)]" type="range" data-testid="document-exposure"
          min="-12" max="12" step="0.05" value={ev} onChange={e=>setEv(+e.target.value)}/></label>}
        {depth===32&&<label className="flex gap-2"><input type="checkbox" checked={compress} onChange={e=>setCompress(e.target.checked)}/>{tr('Comprimir luces en vista SDR', 'Compress highlights in SDR view')}</label>}
        {depth<(upscale.doc.bitDepth??8)&&<p className="text-amber-400">{tr('La reducción puede recortar luces y perder precisión.', 'Reducing bit depth may clip highlights and lose precision.')}</p>}
        <div className="flex justify-end gap-4"><button onClick={onClose}>{tr('Cancelar', 'Cancel')}</button>
          <button data-testid="apply-depth" className="rounded px-4 py-2 bg-[var(--camaleon-accent)] text-white" onClick={()=>{onPrecision(depth,ev,compress);onClose();}}>{tr('Aplicar', 'Apply')}</button></div>
      </div>:tab===1 ? <SuperResolutionPanel {...upscale} onClose={onClose} /> :
      <form onSubmit={e => void handleSubmit(e)} className="p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between bg-neutral-950/50 border border-neutral-800 rounded-lg px-3 py-2">
          <span className="text-neutral-400">{tr('Dimensiones de salida', 'Output dimensions')}</span>
          <span className="font-mono text-neutral-200 font-semibold">
            {resolvedW} × {resolvedH} px ({deltaPct}%)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="img-size-width" className="block text-[11px] text-neutral-300 mb-1">
                {tr('Anchura', 'Width')} ({unit === 'px' ? 'px' : '%'})
              </label>
              <NumberStepper
                id="img-size-width"
                dataTestId="image-size-width-input"
                ariaLabel={`${tr('Anchura', 'Width')} (${unit === 'px' ? 'px' : '%'})`}
                size="md"
                min={unit === 'px' ? 10 : 1}
                max={unit === 'px' ? 10000 : 2000}
                step={unit === 'px' ? 1 : 0.1}
                value={widthInput}
                onChange={e => handleWidthChange(e.target.value)}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="img-size-height" className="block text-[11px] text-neutral-300 mb-1">
                {tr('Altura', 'Height')} ({unit === 'px' ? 'px' : '%'})
              </label>
              <NumberStepper
                id="img-size-height"
                dataTestId="image-size-height-input"
                ariaLabel={`${tr('Altura', 'Height')} (${unit === 'px' ? 'px' : '%'})`}
                size="md"
                min={unit === 'px' ? 10 : 1}
                max={unit === 'px' ? 10000 : 2000}
                step={unit === 'px' ? 1 : 0.1}
                value={heightInput}
                onChange={e => handleHeightChange(e.target.value)}
                className="w-full"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLockRatio(prev => !prev)}
            aria-label={lockRatio ? tr('Desbloquear proporción', 'Unlock aspect ratio') : tr('Bloquear proporción', 'Lock aspect ratio')}
            title={lockRatio ? tr('Proporción bloqueada', 'Aspect ratio locked') : tr('Proporción libre', 'Free aspect ratio')}
            className={`mt-5 p-2 rounded-md border transition ${
              lockRatio
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)]'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            {lockRatio ? <Link2 className="w-4 h-4" /> : <Link2Off className="w-4 h-4" />}
          </button>

          <div className="mt-5">
            <StyledSelect<'px' | 'percent'>
              ariaLabel={tr('Unidad de medida', 'Unit of measure')}
              testId="image-size-unit-select"
              size="md"
              value={unit}
              onChange={handleUnitChange}
              minMenuWidth={128}
              className="w-[116px]"
              options={[
                { value: 'px', label: tr('Píxeles', 'Pixels') },
                { value: 'percent', label: tr('Porcentaje', 'Percent') },
              ]}
            />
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
            <span className="font-medium text-neutral-200 block">{tr('Remuestrear imagen (Bilineal)', 'Resample image (Bilinear)')}</span>
            <span className="text-[11px] text-neutral-400">
              {tr(
                'Interpola las capas rasterizadas y máscaras a la nueva resolución. Desactívalo para ajustar solo las coordenadas del documento.',
                'Interpolates raster layers and masks to the new resolution. Disable to adjust only document coordinates.'
              )}
            </span>
          </div>
        </label>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={isApplying}
            data-testid="apply-image-size-btn"
            className="px-4 py-1.5 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-105 text-[var(--camaleon-accent-contrast)] font-semibold transition disabled:opacity-50"
          >
            {isApplying ? tr('Aplicando...', 'Applying...') : tr('Aplicar', 'Apply')}
          </button>
        </div>
      </form>}
    </DraggableFloatingWindow>
  );
};
