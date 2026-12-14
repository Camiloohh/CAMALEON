import React from 'react';
import { AlertTriangle, Check, Layers, X, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';

interface ApplyMaskConfirmModalProps {
  isOpen: boolean;
  layerName: string;
  layerType?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ApplyMaskConfirmModal: React.FC<ApplyMaskConfirmModalProps> = ({
  isOpen,
  layerName,
  layerType,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  const isNonRaster = layerType && ['text', 'shape', 'vector', 'smart_object'].includes(layerType);

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[120]"
      maxWidthClass="max-w-md"
      ariaModal={true}
      ariaLabelledBy="apply-mask-modal-title"
      testId="apply-mask-confirm-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title="Arrastrar para mover ventana"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h3 id="apply-mask-modal-title" className="font-semibold text-sm text-white">
              Aplicar máscara de capa
            </h3>
            <p className="text-[11px] text-neutral-400">Operación destructiva permanente</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar diálogo de aplicar máscara"
          className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        {/* Content */}
        <div className="p-5 space-y-3.5">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-950/20 border border-amber-800/40 text-amber-200 text-xs">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-amber-300">
                ¿Aplicar la máscara de forma permanente sobre "{layerName}"?
              </p>
              <p className="text-neutral-300 text-[11px] leading-relaxed">
                Los píxeles ocultos por la máscara se eliminarán definitivamente de la capa y la máscara desaparecerá como canal editable separado.
                {isNonRaster
                  ? ' Además, esta capa se rasterizará a mapa de bits para fusionar la transparencia resultante.'
                  : ''}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-neutral-400">
            Si deseas conservar la edición no destructiva, puedes cancelar o usar &quot;Desactivar máscara&quot;.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-neutral-800 bg-neutral-950/50">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium transition active:scale-95"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="confirm-apply-mask-btn"
            onClick={onConfirm}
            className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Aplicar máscara</span>
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
