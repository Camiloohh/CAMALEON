import React from 'react';
import { Sparkles, AlertTriangle, X, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface RasterizeConfirmModalProps {
  isOpen: boolean;
  layerName: string;
  layerType: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const RasterizeConfirmModal: React.FC<RasterizeConfirmModalProps> = ({
  isOpen,
  layerName,
  layerType,
  onConfirm,
  onCancel,
}) => {
  const { tr } = useI18n();
  if (!isOpen) return null;

  const typeLabelMap: Record<string, string> = {
    text: tr('Capa de Texto', 'Text Layer'),
    shape: tr('Capa de Forma', 'Shape Layer'),
    vector: tr('Capa Vectorial', 'Vector Layer'),
    smart_object: tr('Objeto Inteligente', 'Smart Object'),
  };

  const readableType = typeLabelMap[layerType] || layerType;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-md"
      testId="rasterize-confirm-modal"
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
            <Sparkles className="w-5 h-5 text-cyan-400" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-white">{tr('Rasterizar Capa Requerido', 'Layer Rasterization Required')}</h3>
            <p className="text-[11px] text-neutral-400">{tr('Herramienta de pintura / mapa de bits', 'Paint / bitmap tool')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cerrar diálogo de rasterización', 'Close rasterization dialog')}
          className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        {/* Content */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-950/20 border border-amber-800/40 text-amber-200 text-xs">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-amber-300">
                {tr(
                  `La capa activa "${layerName}" (${readableType}) no es una capa rasterizada.`,
                  `The active layer "${layerName}" (${readableType}) is not a rasterized layer.`
                )}
              </p>
              <p className="text-neutral-300 text-[11px] leading-relaxed">
                {tr(
                  'Esta capa debe rasterizarse antes de continuar con la acción de dibujo o relleno. Al rasterizarla, el contenido se convertirá en un mapa de bits y ya no se podrá editar vectorialmente ni como texto.',
                  'This layer must be rasterized before continuing with the paint or fill action. Once rasterized, its content becomes pixels and can no longer be edited as vector or text.'
                )}
              </p>
            </div>
          </div>

          <p className="text-xs text-neutral-300">
            {tr('¿Deseas rasterizar la capa ahora para continuar pintando?', 'Do you want to rasterize this layer now to continue painting?')}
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
            onClick={onConfirm}
            className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>OK</span>
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
