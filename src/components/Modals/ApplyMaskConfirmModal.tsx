import React from 'react';
import { AlertTriangle, Check, Layers, X, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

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
  const { tr } = useI18n();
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
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h3 id="apply-mask-modal-title" className="font-semibold text-sm text-white">
              {tr('Aplicar máscara de capa', 'Apply layer mask')}
            </h3>
            <p className="text-[11px] text-neutral-400">{tr('Operación destructiva permanente', 'Permanent destructive operation')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cerrar diálogo de aplicar máscara', 'Close apply mask dialog')}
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
                {tr(`¿Aplicar la máscara de forma permanente sobre "${layerName}"?`, `Permanently apply the mask to "${layerName}"?`)}
              </p>
              <p className="text-neutral-300 text-[11px] leading-relaxed">
                {tr(
                  'Los píxeles ocultos por la máscara se eliminarán definitivamente de la capa y la máscara desaparecerá como canal editable separado.',
                  'Pixels hidden by the mask will be permanently deleted from the layer and the mask will be removed as a separate editable channel.'
                )}
                {isNonRaster
                  ? tr(
                      ' Además, esta capa se rasterizará a mapa de bits para fusionar la transparencia resultante.',
                      ' In addition, this layer will be rasterized to merge the resulting transparency.'
                    )
                  : ''}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-neutral-400">
            {tr(
              'Si deseas conservar la edición no destructiva, puedes cancelar o usar "Desactivar máscara".',
              'To keep non-destructive editing, cancel or use "Disable mask".'
            )}
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-neutral-800 bg-neutral-950/50">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium transition active:scale-95"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="button"
            data-testid="confirm-apply-mask-btn"
            onClick={onConfirm}
            className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{tr('Aplicar máscara', 'Apply mask')}</span>
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
