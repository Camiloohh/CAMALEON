import React from 'react';
import { Layer, SelectionMode } from '../../types/editor';
import { LayerEditTarget } from '../../state/editorMachines';
import { AdjustmentIcon } from './AdjustmentIcon';
import { AdjustmentLayerIcon } from './LayerActionIcons';
import { buildGradientCssPreview } from '../../utils/gradientEngine';
import { DEFAULT_FOLDER_COLOR, normalizeFolderColor } from '../../constants/folderColors';
import { useI18n } from '../../i18n/useI18n';
import {
  Component,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Link2Off,
  Shapes,
  Square,
  Type,
} from 'lucide-react';

export type ThumbnailPixelTarget = 'layer' | 'mask' | 'filter-mask';

export function resolveThumbnailSelectionMode(e: {
  shiftKey: boolean;
  altKey: boolean;
}): SelectionMode {
  if (e.shiftKey && e.altKey) return 'intersect';
  if (e.shiftKey) return 'add';
  if (e.altKey) return 'subtract';
  return 'new';
}

export const LayerTypeIcon: React.FC<{ layer: Layer }> = ({ layer }) => {
  const { tr } = useI18n();
  if (layer.type === 'smart_object') {
    return (
      <div className="relative flex items-center justify-center">
        <Component className="w-3.5 h-3.5 text-purple-400" />
      </div>
    );
  }
  if (layer.type === 'adjustment') {
    const adjType = layer.adjustmentData?.type;
    if (adjType) {
      return <AdjustmentIcon type={adjType} className="w-3.5 h-3.5 shrink-0" />;
    }
    return <AdjustmentLayerIcon className="w-3.5 h-3.5 text-neutral-300 shrink-0" />;
  }
  if (layer.type === 'gradient' && layer.gradientData) {
    return (
      <div
        className="w-full h-full"
        style={{
          backgroundImage: `${buildGradientCssPreview(layer.gradientData, 16)}, linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)`,
          backgroundSize: '100% 100%, 6px 6px, 6px 6px, 6px 6px, 6px 6px',
          backgroundPosition: '0 0, 0 0, 0 3px, 3px -3px, -3px 0',
        }}
        title={tr('Capa de degradado (doble clic para editar)', 'Gradient layer (double-click to edit)')}
      />
    );
  }
  if (layer.type === 'raster') return <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />;
  if (layer.type === 'shape') return <Square className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />;
  if (layer.type === 'vector') return <Shapes className="w-3.5 h-3.5 text-amber-400" />;
  if (layer.type === 'text') return <Type className="w-3.5 h-3.5 text-indigo-400" />;
  if (layer.type === 'empty') return <Layers className="w-3.5 h-3.5 text-neutral-400" />;
  if (layer.type === 'group') {
    const fColor = normalizeFolderColor(layer.folderColor) || DEFAULT_FOLDER_COLOR;
    const iconStyle = { color: fColor, fill: `${fColor}33` };
    return layer.collapsed ? (
      <Folder className="w-3.5 h-3.5" style={iconStyle} />
    ) : (
      <FolderOpen className="w-3.5 h-3.5" style={iconStyle} />
    );
  }
  return <Layers className="w-3.5 h-3.5 text-neutral-400" />;
};

interface LayerThumbnailStripProps {
  layer: Layer;
  isRowSelected: boolean;
  activeEditTarget: LayerEditTarget;
  draggedMaskSourceId: string | null;
  onSelectLayer: (
    id: string,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; target?: LayerEditTarget }
  ) => void;
  onToggleMaskLink?: (layerId: string) => void;
  onToggleMaskEnabled?: (layerId: string) => void;
  onToggleMaskPreview?: (layerId?: string) => void;
  onSelectPixelsFromThumbnail?: (
    layerId: string,
    targetKind: ThumbnailPixelTarget,
    mode: SelectionMode
  ) => void;
  onMaskDragStart: (e: React.DragEvent, sourceLayerId: string) => void;
  onDragEnd: () => void;
  onOpenEditSmartObject?: (layerId: string) => void;
  onOpenGradientEditor?: (layerId: string) => void;
}

export const LayerThumbnailStrip: React.FC<LayerThumbnailStripProps> = ({
  layer,
  isRowSelected,
  activeEditTarget,
  draggedMaskSourceId,
  onSelectLayer,
  onToggleMaskLink,
  onToggleMaskEnabled,
  onToggleMaskPreview,
  onSelectPixelsFromThumbnail,
  onMaskDragStart,
  onDragEnd,
  onOpenEditSmartObject,
  onOpenGradientEditor,
}) => {
  const { tr } = useI18n();
  const isLayerTargetActive = isRowSelected && activeEditTarget === 'layer';
  const isMaskTargetActive = isRowSelected && activeEditTarget === 'mask' && Boolean(layer.mask);
  const layerPreviewSrc = layer.thumbnailUrl || layer.imageDataUrl;
  const hasRasterPreview =
    (layer.type === 'raster' || layer.type === 'smart_object') && Boolean(layerPreviewSrc);
  const smartGradData =
    layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'gradient'
      ? layer.gradientData || layer.smartObjectData.originalGradientData
      : undefined;

  return (
    <div className="flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        data-testid={`layer-thumb-${layer.id}`}
        aria-label={tr(`Seleccionar contenido de ${layer.name}`, `Select contents of ${layer.name}`)}
        title={
          layer.type === 'smart_object'
            ? tr('Doble clic para editar contenido', 'Double-click to edit contents')
            : layer.type === 'gradient'
            ? tr('Clic: seleccionar | Doble clic: editar degradado | Ctrl+Clic: seleccionar píxeles', 'Click: select | Double-click: edit gradient | Ctrl+Click: select pixels')
            : tr('Clic: editar capa | Ctrl+Clic: seleccionar píxeles (+Shift añadir, +Alt restar)', 'Click: edit layer | Ctrl+Click: select pixels (+Shift add, +Alt subtract)')
        }
        onDoubleClick={e => {
          if (layer.type === 'smart_object') {
            e.stopPropagation();
            onOpenEditSmartObject?.(layer.id);
          } else if (layer.type === 'gradient') {
            e.stopPropagation();
            onOpenGradientEditor?.(layer.id);
          }
        }}
        onClick={e => {
          e.stopPropagation();
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            onSelectPixelsFromThumbnail?.(layer.id, 'layer', resolveThumbnailSelectionMode(e));
            return;
          }
          onSelectLayer(layer.id, {
            ctrlKey: false,
            shiftKey: e.shiftKey,
            target: 'layer',
          });
        }}
        className={`relative w-6 h-5 rounded-sm border flex items-center justify-center overflow-hidden bg-neutral-950/90 transition shrink-0 ${
          isLayerTargetActive
            ? 'ring-2 ring-[var(--camaleon-accent)] border-[var(--camaleon-accent)]'
            : 'border-neutral-700 hover:border-neutral-500'
        }`}
      >
        {hasRasterPreview && layerPreviewSrc ? (
          <img
            src={layerPreviewSrc}
            alt={layer.name}
            className="w-full h-full object-contain pointer-events-none"
          />
        ) : smartGradData ? (
          <div
            className="w-full h-full pointer-events-none"
            style={{ background: buildGradientCssPreview(smartGradData, 16) }}
          />
        ) : (
          <LayerTypeIcon layer={layer} />
        )}
        {layer.type === 'smart_object' && (
          <span
            data-testid={`smart-object-star-${layer.id}`}
            title={tr('Objeto Inteligente', 'Smart Object')}
            className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-tl-[3px] bg-neutral-950/85 flex items-center justify-center pointer-events-none shadow-sm"
          >
            <svg
              viewBox="0 0 24 24"
              className="w-2 h-2"
              aria-hidden="true"
            >
              <path
                d="M12 1L14.8 9.2L23 12L14.8 14.8L12 23L9.2 14.8L1 12L9.2 9.2Z"
                fill="#a855f7"
              />
            </svg>
          </span>
        )}
      </button>

      {layer.mask && (
        <>
          <button
            type="button"
            data-testid={`mask-link-btn-${layer.id}`}
            aria-label={
              layer.mask.linked
                ? tr(`Desenlazar máscara de ${layer.name}`, `Unlink mask from ${layer.name}`)
                : tr(`Enlazar máscara de ${layer.name}`, `Link mask to ${layer.name}`)
            }
            title={
              layer.mask.linked
                ? tr('Máscara enlazada a la capa (clic para desenlazar)', 'Mask linked to layer (click to unlink)')
                : tr('Máscara desenlazada (clic para enlazar)', 'Mask unlinked (click to link)')
            }
            onClick={e => {
              e.stopPropagation();
              onToggleMaskLink?.(layer.id);
            }}
            className={`w-3.5 h-5 flex items-center justify-center rounded-sm transition shrink-0 ${
              layer.mask.linked
                ? 'text-neutral-300 hover:text-[var(--camaleon-accent)]'
                : 'text-neutral-600 hover:text-amber-400'
            }`}
          >
            {layer.mask.linked ? (
              <Link2 className="w-2.5 h-2.5" />
            ) : (
              <Link2Off className="w-2.5 h-2.5 text-amber-400" />
            )}
          </button>

          <button
            type="button"
            data-testid={`mask-thumb-${layer.id}`}
            data-mask-disabled={layer.mask.enabled ? 'false' : 'true'}
            draggable={!layer.locked}
            onDragStart={e => onMaskDragStart(e, layer.id)}
            onDragEnd={onDragEnd}
            aria-label={tr(`Seleccionar máscara de ${layer.name}`, `Select mask for ${layer.name}`)}
            title={tr('Clic: editar máscara | Ctrl+Clic: seleccionar píxeles | Shift+Clic: activar/desactivar | Alt+Clic: ver en lienzo | Arrastrar a otra capa', 'Click: edit mask | Ctrl+Click: select pixels | Shift+Click: toggle | Alt+Click: view on canvas | Drag to another layer')}
            onClick={e => {
              e.stopPropagation();
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                onSelectPixelsFromThumbnail?.(layer.id, 'mask', resolveThumbnailSelectionMode(e));
                return;
              }
              if (e.shiftKey) {
                onToggleMaskEnabled?.(layer.id);
              } else if (e.altKey) {
                onSelectLayer(layer.id, { target: 'mask' });
                onToggleMaskPreview?.(layer.id);
              } else {
                onSelectLayer(layer.id, {
                  ctrlKey: false,
                  shiftKey: false,
                  target: 'mask',
                });
              }
            }}
            className={`relative w-6 h-5 rounded-sm border overflow-hidden bg-white transition shrink-0 ${
              isMaskTargetActive
                ? 'ring-2 ring-[var(--camaleon-accent)] border-[var(--camaleon-accent)] shadow-[0_0_0_1px_rgba(0,0,0,0.75)]'
                : 'border-neutral-600 hover:border-neutral-300'
            } ${draggedMaskSourceId === layer.id ? 'opacity-50' : ''}`}
          >
            {layer.mask.thumbnailUrl || layer.mask.imageDataUrl ? (
              <img
                src={layer.mask.thumbnailUrl || layer.mask.imageDataUrl}
                alt={tr(`Máscara de ${layer.name}`, `Mask for ${layer.name}`)}
                className={`w-full h-full object-cover pointer-events-none ${
                  layer.mask.enabled ? '' : 'opacity-45'
                }`}
              />
            ) : (
              <div
                className={`w-full h-full pointer-events-none ${
                  layer.mask.enabled ? '' : 'opacity-45'
                }`}
                style={{
                  backgroundColor:
                    (layer.mask.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff',
                }}
              />
            )}
            {!layer.mask.enabled && (
              <svg
                viewBox="0 0 24 20"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                <line
                  x1="3"
                  y1="3"
                  x2="21"
                  y2="17"
                  stroke="#ef4444"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <line
                  x1="21"
                  y1="3"
                  x2="3"
                  y2="17"
                  stroke="#ef4444"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>
        </>
      )}
    </div>
  );
};
