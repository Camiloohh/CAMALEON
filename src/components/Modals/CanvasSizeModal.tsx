import React, { useState, useEffect } from 'react';
import { AlertTriangle, Crop, GripHorizontal, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { CanvasAnchor } from '../../utils/smartFilterEngine';

interface CanvasSizeModalProps {
  isOpen: boolean;
  currentWidth: number;
  currentHeight: number;
  onClose: () => void;
  onApply: (targetWidth: number, targetHeight: number, anchor: CanvasAnchor) => void;
}

const ANCHOR_CELLS: Array<{ id: CanvasAnchor; label: string; arrow: string }> = [
  { id: 'tl', label: 'Superior izquierda', arrow: '↖' },
  { id: 'tc', label: 'Superior centro', arrow: '↑' },
  { id: 'tr', label: 'Superior derecha', arrow: '↗' },
  { id: 'ml', label: 'Centro izquierda', arrow: '←' },
  { id: 'mc', label: 'Centro', arrow: '•' },
  { id: 'mr', label: 'Centro derecha', arrow: '→' },
  { id: 'bl', label: 'Inferior izquierda', arrow: '↙' },
  { id: 'bc', label: 'Inferior centro', arrow: '↓' },
  { id: 'br', label: 'Inferior derecha', arrow: '↘' },
];

export const CanvasSizeModal: React.FC<CanvasSizeModalProps> = ({
  isOpen,
  currentWidth,
  currentHeight,
  onClose,
  onApply,
}) => {
  const [relative, setRelative] = useState<boolean>(false);
  const [widthVal, setWidthVal] = useState<string>(String(currentWidth));
  const [heightVal, setHeightVal] = useState<string>(String(currentHeight));
  const [anchor, setAnchor] = useState<CanvasAnchor>('mc');

  useEffect(() => {
    if (isOpen) {
      setRelative(false);
      setWidthVal(String(Math.max(1, Math.round(currentWidth))));
      setHeightVal(String(Math.max(1, Math.round(currentHeight))));
      setAnchor('mc');
    }
  }, [isOpen, currentWidth, currentHeight]);

  if (!isOpen) return null;

  const safeOrigW = Math.max(1, Math.round(currentWidth));
  const safeOrigH = Math.max(1, Math.round(currentHeight));

  const parsedW = Number(widthVal);
  const parsedH = Number(heightVal);
  const rawW = Number.isFinite(parsedW) ? (relative ? safeOrigW + parsedW : parsedW) : safeOrigW;
  const rawH = Number.isFinite(parsedH) ? (relative ? safeOrigH + parsedH : parsedH) : safeOrigH;
  const targetW = Math.max(10, Math.min(10000, Math.round(rawW)));
  const targetH = Math.max(10, Math.min(10000, Math.round(rawH)));
  const willCrop = targetW < safeOrigW || targetH < safeOrigH;

  const handleToggleRelative = (nextRel: boolean) => {
    if (nextRel === relative) return;
    if (nextRel) {
      setWidthVal(String(targetW - safeOrigW));
      setHeightVal(String(targetH - safeOrigH));
    } else {
      setWidthVal(String(targetW));
      setHeightVal(String(targetH));
    }
    setRelative(nextRel);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(targetW, targetH, anchor);
    onClose();
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-md"
      testId="canvas-size-modal"
      ariaModal
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-400 flex items-center justify-center border border-cyan-500/30">
            <Crop className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Tamaño de lienzo</h2>
            <p className="text-[11px] text-neutral-400">
              Actual: {safeOrigW} × {safeOrigH} px (sin escalar capas)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar tamaño de lienzo"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between bg-neutral-950/50 border border-neutral-800 rounded-lg px-3 py-2">
          <span className="text-neutral-400">Nuevo lienzo</span>
          <span className="font-mono text-neutral-100 font-semibold">
            {targetW} × {targetH} px
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="canvas-size-width" className="block text-[11px] text-neutral-300 mb-1">
              {relative ? 'Delta anchura (px)' : 'Anchura (px)'}
            </label>
            <input
              id="canvas-size-width"
              data-testid="canvas-size-width-input"
              type="number"
              value={widthVal}
              onChange={e => setWidthVal(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label htmlFor="canvas-size-height" className="block text-[11px] text-neutral-300 mb-1">
              {relative ? 'Delta altura (px)' : 'Altura (px)'}
            </label>
            <input
              id="canvas-size-height"
              data-testid="canvas-size-height-input"
              type="number"
              value={heightVal}
              onChange={e => setHeightVal(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-neutral-800 border border-neutral-700 rounded-md text-white font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={relative}
            onChange={e => handleToggleRelative(e.target.checked)}
            className="rounded accent-[var(--camaleon-accent)]"
          />
          <span>Relativo (añadir o restar píxeles respecto al lienzo actual)</span>
        </label>

        {/* 3x3 Anchor Grid */}
        <div className="flex items-center justify-between gap-4 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
          <div>
            <span className="font-medium text-neutral-200 block">Ancla de posicionamiento</span>
            <span className="text-[11px] text-neutral-400">
              Define desde qué borde o centro se expandirá o recortará el lienzo.
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="Ancla del lienzo"
            className="grid grid-cols-3 gap-1 shrink-0"
          >
            {ANCHOR_CELLS.map(cell => {
              const selected = anchor === cell.id;
              return (
                <button
                  key={cell.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={cell.label}
                  title={cell.label}
                  onClick={() => setAnchor(cell.id)}
                  className={`w-7 h-7 rounded flex items-center justify-center text-xs font-mono border transition ${
                    selected
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] border-[var(--camaleon-accent)] font-bold shadow-sm'
                      : 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border-neutral-700'
                  }`}
                >
                  {cell.arrow}
                </button>
              );
            })}
          </div>
        </div>

        {willCrop && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-950/40 border border-amber-700/50 text-amber-200 text-[11px]">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              El nuevo tamaño del lienzo es menor que el actual. El área visible quedará recortada al marco del documento.
            </span>
          </div>
        )}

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
            data-testid="apply-canvas-size-btn"
            className="px-4 py-1.5 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-105 text-[var(--camaleon-accent-contrast)] font-semibold transition"
          >
            Aplicar
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
