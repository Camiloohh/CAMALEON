import React from 'react';
import { createPortal } from 'react-dom';
import { Layer } from '../../types/editor';
import { AdjustmentType } from '../../types/adjustments';
import { LayerEditTarget, MaskViewMode, canLayerHaveMask } from '../../state/editorMachines';
import {
  DEFAULT_FOLDER_COLOR,
  FOLDER_COLOR_PRESETS,
  normalizeFolderColor,
} from '../../constants/folderColors';
import { AdjustmentIcon } from './AdjustmentIcon';
import { LayerMaskIcon } from './LayerActionIcons';
import {
  canLayerBeClipped,
  getClippingGroupMembers,
  getClippingMenuActionState,
} from '../../utils/clippingMasks';
import { hasAnyLayerStyleConfigured } from '../../utils/layerStyles';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedAdjustmentName } from '../../i18n/domainLabels';
import {
  Box,
  Clipboard,
  Component,
  Copy,
  CornerDownRight,
  Edit2,
  Eye,
  EyeOff,
  FlipHorizontal,
  FolderOpen,
  FolderPlus,
  Layers,
  Lock,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';

interface LayerContextMenuProps {
  contextMenu: { x: number; y: number; layer: Layer };
  layers: Layer[];
  currentSelectedIds: string[];
  supportsMasks: boolean;
  hasCopiedMask: boolean;
  maskViewMode: MaskViewMode;
  onClose: () => void;
  onSelectLayer: (
    id: string,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; target?: LayerEditTarget }
  ) => void;
  onMergeLayers?: (layerIds?: string[]) => void;
  onGroupSelectedLayers?: () => void;
  onExtractLayersFromFolder?: (layerIds: string[]) => void;
  onDuplicateSelectedLayers?: () => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteSelectedLayers?: (layerIds?: string[]) => void;
  onDeleteLayer: (id: string) => void;
  onRasterizeLayer?: (layerId: string) => void;
  onConvertToSmartObject?: (layerId: string) => void;
  onUnpackSmartObject?: (layerId: string) => void;
  onAddLayerMask?: (layerId: string) => void;
  onPasteMask?: (layerId: string) => void;
  onToggleMaskPreview?: (layerId?: string) => void;
  onToggleMaskEnabled?: (layerId: string) => void;
  onInvertLayerMask?: (layerId: string) => void;
  onCopyMask?: (layerId: string) => void;
  onRequestApplyMask?: (layerId: string) => void;
  onDeleteLayerMask?: (layerId: string) => void;
  onToggleLock: (id: string) => void;
  onStartRename: (layer: Layer) => void;
  onOpenEditSmartObject?: (layerId: string) => void;
  onClearAllSmartFilters?: (layerId: string) => void;
  onAddFilterMask?: (layerId: string) => void;
  onCopyFilterMask?: (layerId: string) => void;
  onPasteFilterMask?: (layerId: string) => void;
  onDeleteFilterMask?: (layerId: string) => void;
  onInvertFilterMask?: (layerId: string) => void;
  onToggleFilterMaskEnabled?: (layerId: string) => void;
  onChangeFolderColor?: (layerId: string, color?: string) => void;
  hasCopiedLayerStyle?: boolean;
  onToggleClippingMask?: (layerId: string) => void;
  onReleaseClippingGroup?: (layerId: string) => void;
  onDuplicateClippingSet?: (layerId: string) => void;
  onMergeClippingGroup?: (layerId: string) => void;
  onOpenLayerStyles?: (layerId: string) => void;
  onCopyLayerStyle?: (layerId: string) => void;
  onPasteLayerStyle?: (layerId: string) => void;
  onClearLayerStyles?: (layerId: string) => void;
}

export const LayerContextMenu: React.FC<LayerContextMenuProps> = ({
  contextMenu,
  layers,
  currentSelectedIds,
  supportsMasks,
  hasCopiedMask,
  maskViewMode,
  onClose,
  onSelectLayer,
  onMergeLayers,
  onGroupSelectedLayers,
  onExtractLayersFromFolder,
  onDuplicateSelectedLayers,
  onDuplicateLayer,
  onDeleteSelectedLayers,
  onDeleteLayer,
  onRasterizeLayer,
  onConvertToSmartObject,
  onUnpackSmartObject,
  onAddLayerMask,
  onPasteMask,
  onToggleMaskPreview,
  onToggleMaskEnabled,
  onInvertLayerMask,
  onCopyMask,
  onRequestApplyMask,
  onDeleteLayerMask,
  onToggleLock,
  onStartRename,
  onOpenEditSmartObject,
  onClearAllSmartFilters,
  onAddFilterMask,
  onCopyFilterMask,
  onPasteFilterMask,
  onDeleteFilterMask,
  onInvertFilterMask,
  onToggleFilterMaskEnabled,
  onChangeFolderColor,
  hasCopiedLayerStyle = false,
  onToggleClippingMask,
  onReleaseClippingGroup,
  onDuplicateClippingSet,
  onMergeClippingGroup,
  onOpenLayerStyles,
  onCopyLayerStyle,
  onPasteLayerStyle,
  onClearLayerStyles,
}) => {
  const { tr } = useI18n();
  const multiClipState =
    currentSelectedIds.length > 1
      ? getClippingMenuActionState(layers, contextMenu.layer.id, currentSelectedIds)
      : null;
  const singleClipGroup =
    currentSelectedIds.length <= 1
      ? getClippingGroupMembers(layers, contextMenu.layer.id)
      : null;
  const singleCanClip = canLayerBeClipped(layers, contextMenu.layer.id);

  return (
  <div
    data-testid="layer-context-menu"
    onClick={e => e.stopPropagation()}
    style={{ top: contextMenu.y, left: contextMenu.x }}
    className="fixed z-50 w-56 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 text-neutral-200 text-xs backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
  >
    <div className="px-3 py-1.5 border-b border-neutral-800 text-[11px] uppercase font-bold tracking-wider text-neutral-400 flex items-center justify-between">
      <span className="truncate">
        {currentSelectedIds.length > 1
          ? tr(`${currentSelectedIds.length} capas seleccionadas`, `${currentSelectedIds.length} layers selected`)
          : contextMenu.layer.name}
      </span>
      <span className="font-mono text-neutral-500">
        {currentSelectedIds.length > 1 ? tr('Múltiples', 'Multiple') : contextMenu.layer.type}
      </span>
    </div>

    <div className="py-1">
      {currentSelectedIds.length > 1 ? (
        <>
          <button
            onClick={() => {
              onMergeLayers?.(currentSelectedIds);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition font-medium"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Combinar capas', 'Merge layers')}</span>
            </div>
            <span className="text-[11px] font-mono text-neutral-400 bg-neutral-800/80 px-1 py-0.5 rounded border border-neutral-700/50">
              Ctrl + E
            </span>
          </button>

          <button
            onClick={() => {
              onGroupSelectedLayers?.();
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-neutral-800 hover:text-white transition"
          >
            <div className="flex items-center gap-2">
              <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
              <span>{tr('Agrupar capas', 'Group layers')}</span>
            </div>
            <span className="text-[11px] font-mono text-neutral-400 bg-neutral-800/80 px-1 py-0.5 rounded border border-neutral-700/50">
              Ctrl + G
            </span>
          </button>

          {onExtractLayersFromFolder &&
            currentSelectedIds.some(id => Boolean(layers.find(l => l.id === id)?.parentId)) && (
              <button
                data-testid="ctx-extract-from-folder"
                onClick={() => {
                  onExtractLayersFromFolder(currentSelectedIds);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-neutral-800 hover:text-white transition"
              >
                <div className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>{tr('Sacar de carpeta', 'Move out of folder')}</span>
                </div>
              </button>
            )}

          <button
            onClick={() => {
              if (onDuplicateSelectedLayers) onDuplicateSelectedLayers();
              else onDuplicateLayer(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-neutral-800 hover:text-white transition"
          >
            <div className="flex items-center gap-2">
              <Copy className="w-3.5 h-3.5 text-neutral-400" />
              <span>{tr('Duplicar capas', 'Duplicate layers')}</span>
            </div>
            <span className="text-[11px] font-mono text-neutral-400 bg-neutral-800/80 px-1 py-0.5 rounded border border-neutral-700/50">
              Ctrl + J
            </span>
          </button>

          {multiClipState?.canToggle && (
            <button
              data-testid="ctx-toggle-clipping-mask"
              onClick={() => {
                onToggleClippingMask?.('');
                onClose();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
            >
              <span className="flex items-center gap-2">
                <CornerDownRight className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>
                  {multiClipState.toggleLabel.includes('Soltar')
                    ? tr(multiClipState.toggleLabel, 'Release clipping mask')
                    : tr(multiClipState.toggleLabel, 'Create clipping mask')}
                </span>
              </span>
              <span className="text-[11px] font-mono text-neutral-400 bg-neutral-800/80 px-1 py-0.5 rounded border border-neutral-700/50">
                Ctrl+Alt+G
              </span>
            </button>
          )}

          {multiClipState?.canMergeClippingGroup && (
            <button
              data-testid="ctx-merge-clipping-group"
              onClick={() => {
                onMergeClippingGroup?.(contextMenu.layer.id);
                onClose();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
            >
              <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Fusionar capas recortadas', 'Merge clipped layers')}</span>
            </button>
          )}

          <div className="my-1 border-t border-neutral-800" />

          <button
            type="button"
            data-testid="ctx-delete-selected-layers"
            onClick={() => {
              if (onDeleteSelectedLayers) onDeleteSelectedLayers(currentSelectedIds);
              else onDeleteLayer(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-400 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{tr(`Eliminar ${currentSelectedIds.length} capas`, `Delete ${currentSelectedIds.length} layers`)}</span>
          </button>
        </>
      ) : (
        <>
          <button
            disabled={
              contextMenu.layer.type === 'raster' ||
              contextMenu.layer.type === 'empty' ||
              contextMenu.layer.type === 'group'
            }
            onClick={() => {
              onRasterizeLayer?.(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-neutral-400 transition"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>{tr('Rasterizar capa', 'Rasterize layer')}</span>
          </button>

          {contextMenu.layer.type === 'smart_object' ? (
            <>
              <button
                onClick={() => {
                  onOpenEditSmartObject?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-purple-600/20 hover:text-purple-200 transition"
              >
                <Edit2 className="w-3.5 h-3.5 text-purple-300" />
                <span>{tr('Editar contenido de Objeto Inteligente...', 'Edit Smart Object contents...')}</span>
              </button>
              <button
                onClick={() => {
                  onUnpackSmartObject?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-purple-600/20 hover:text-purple-300 transition"
              >
                <Box className="w-3.5 h-3.5 text-purple-400" />
                <span>{tr('Desempaquetar Objeto Inteligente', 'Unpack Smart Object')}</span>
              </button>
              {contextMenu.layer.smartFilters && contextMenu.layer.smartFilters.length > 0 && (
                <button
                  onClick={() => {
                    onClearAllSmartFilters?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-300 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr('Eliminar filtros inteligentes', 'Delete smart filters')}</span>
                </button>
              )}
              {!contextMenu.layer.smartFiltersMask ? (
                <button
                  onClick={() => {
                    onAddFilterMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                >
                  <LayerMaskIcon className="w-3.5 h-3.5 text-purple-400" />
                  <span>{tr('Añadir máscara de filtros', 'Add filter mask')}</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      onToggleFilterMaskEnabled?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                  >
                    {contextMenu.layer.smartFiltersMask.enabled ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                        <span>{tr('Desactivar máscara de filtros', 'Disable filter mask')}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                        <span>{tr('Activar máscara de filtros', 'Enable filter mask')}</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      onInvertFilterMask?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                  >
                    <FlipHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{tr('Invertir máscara de filtros', 'Invert filter mask')}</span>
                  </button>
                  <button
                    onClick={() => {
                      onCopyFilterMask?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                  >
                    <Copy className="w-3.5 h-3.5 text-neutral-300" />
                    <span>{tr('Copiar máscara de filtros', 'Copy filter mask')}</span>
                  </button>
                  {hasCopiedMask && (
                    <button
                      onClick={() => {
                        onPasteFilterMask?.(contextMenu.layer.id);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                    >
                      <Clipboard className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{tr('Pegar en máscara de filtros', 'Paste into filter mask')}</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      onDeleteFilterMask?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-400 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{tr('Eliminar máscara de filtros', 'Delete filter mask')}</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <button
              disabled={contextMenu.layer.type === 'group'}
              onClick={() => {
                onConvertToSmartObject?.(contextMenu.layer.id);
                onClose();
              }}
              className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-purple-600/20 hover:text-purple-300 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-neutral-400 transition"
            >
              <Component className="w-3.5 h-3.5 text-purple-400" />
              <span>{tr('Convertir en Objeto Inteligente', 'Convert to Smart Object')}</span>
            </button>
          )}

          <div className="my-1 border-t border-neutral-800" />

          {(singleCanClip || singleClipGroup !== null || contextMenu.layer.type !== 'group') && (
            <>
              {singleCanClip && (
                <button
                  data-testid="ctx-toggle-clipping-mask"
                  onClick={() => {
                    onToggleClippingMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
                >
                  <span className="flex items-center gap-2">
                    <CornerDownRight className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>
                      {contextMenu.layer.clippingMask
                        ? tr('Soltar máscara de recorte', 'Release clipping mask')
                        : tr('Crear máscara de recorte', 'Create clipping mask')}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-neutral-400 bg-neutral-800/80 px-1 py-0.5 rounded border border-neutral-700/50">
                    Ctrl+Alt+G
                  </span>
                </button>
              )}

              {singleClipGroup && (
                <>
                  <button
                    data-testid="ctx-release-clipping-group"
                    onClick={() => {
                      onReleaseClippingGroup?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                  >
                    <CornerDownRight className="w-3.5 h-3.5 text-neutral-400" />
                    <span>{tr('Soltar todas las máscaras de recorte', 'Release all clipping masks')}</span>
                  </button>

                  <button
                    data-testid="ctx-duplicate-clipping-set"
                    onClick={() => {
                      onDuplicateClippingSet?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>{tr('Duplicar conjunto de recorte', 'Duplicate clipping group')}</span>
                  </button>

                  <button
                    data-testid="ctx-merge-clipping-group"
                    onClick={() => {
                      onMergeClippingGroup?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition font-medium"
                  >
                    <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>{tr('Fusionar capas recortadas', 'Merge clipped layers')}</span>
                  </button>
                </>
              )}

              {contextMenu.layer.type !== 'group' && (
                <>
                  <button
                    data-testid="ctx-open-layer-styles"
                    onClick={() => {
                      onOpenLayerStyles?.(contextMenu.layer.id);
                      onClose();
                    }}
                    className="w-full text-left px-3 py-1.5 flex items-center justify-between hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-3.5 text-center font-bold italic text-[var(--camaleon-accent)] text-[11px]">
                        fx
                      </span>
                      <span>{tr('Estilos de capa (fx)...', 'Layer styles (fx)...')}</span>
                    </span>
                  </button>

                  {hasAnyLayerStyleConfigured(contextMenu.layer.layerStyles) && (
                    <button
                      data-testid="ctx-copy-layer-style"
                      onClick={() => {
                        onCopyLayerStyle?.(contextMenu.layer.id);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                    >
                      <Copy className="w-3.5 h-3.5 text-neutral-400" />
                      <span>{tr('Copiar estilo de capa', 'Copy layer style')}</span>
                    </button>
                  )}

                  {hasCopiedLayerStyle && (
                    <button
                      data-testid="ctx-paste-layer-style"
                      onClick={() => {
                        onPasteLayerStyle?.(contextMenu.layer.id);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                    >
                      <Clipboard className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                      <span>{tr('Pegar estilo de capa', 'Paste layer style')}</span>
                    </button>
                  )}

                  {hasAnyLayerStyleConfigured(contextMenu.layer.layerStyles) && (
                    <button
                      data-testid="ctx-clear-layer-styles"
                      onClick={() => {
                        onClearLayerStyles?.(contextMenu.layer.id);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-400 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tr('Borrar estilos de capa', 'Clear layer styles')}</span>
                    </button>
                  )}
                </>
              )}

              <div className="my-1 border-t border-neutral-800" />
            </>
          )}

          {contextMenu.layer.type === 'group' && (
            <>
              <div
                data-testid="ctx-folder-color-section"
                className="px-3 py-1.5 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px] uppercase font-semibold tracking-wider text-neutral-400">
                  <span>{tr('Color de carpeta', 'Folder color')}</span>
                  <button
                    type="button"
                    data-testid="folder-color-reset-btn"
                    onClick={() => {
                      onChangeFolderColor?.(contextMenu.layer.id, undefined);
                      onClose();
                    }}
                    className="text-[11px] normal-case font-normal text-neutral-400 hover:text-white transition"
                  >
                    {tr('Restablecer', 'Reset')}
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-1.5 items-center">
                  {FOLDER_COLOR_PRESETS.map(preset => {
                    const currentColor =
                      normalizeFolderColor(contextMenu.layer.folderColor) || DEFAULT_FOLDER_COLOR;
                    const isActive = currentColor === preset.hex;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`folder-color-swatch-${preset.id}`}
                        title={preset.label}
                        aria-label={`Color ${preset.label}`}
                        onClick={() => {
                          onChangeFolderColor?.(
                            contextMenu.layer.id,
                            preset.id === 'amber' ? undefined : preset.hex
                          );
                          onClose();
                        }}
                        style={{ backgroundColor: preset.hex }}
                        className={`w-5 h-5 rounded-full transition transform hover:scale-110 ${
                          isActive
                            ? 'ring-2 ring-white ring-offset-1 ring-offset-neutral-900 scale-105'
                            : 'ring-1 ring-white/15'
                        }`}
                      />
                    );
                  })}
                  <label
                    title={tr('Color personalizado', 'Custom color')}
                    style={{
                      background:
                        'conic-gradient(from 0deg, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)',
                    }}
                    className="relative w-5 h-5 rounded-full border border-neutral-500/80 overflow-hidden cursor-pointer flex items-center justify-center hover:scale-110 hover:border-white transition"
                  >
                    <span className="w-2 h-2 rounded-full bg-neutral-900/90 border border-white/60 pointer-events-none" />
                    <input
                      type="color"
                      data-testid="folder-color-custom-input"
                      aria-label={tr('Color personalizado de carpeta', 'Custom folder color')}
                      value={
                        normalizeFolderColor(contextMenu.layer.folderColor) || DEFAULT_FOLDER_COLOR
                      }
                      onChange={e => onChangeFolderColor?.(contextMenu.layer.id, e.target.value)}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
              <div className="my-1 border-t border-neutral-800" />
            </>
          )}

          {!contextMenu.layer.mask ? (
            <>
              {canLayerHaveMask(contextMenu.layer) && (
                <button
                  disabled={!supportsMasks}
                  title={
                    supportsMasks
                      ? undefined
                      : tr('Requiere WebGL 2 para previsualización de máscaras en vivo', 'Requires WebGL 2 for live mask preview')
                  }
                  onClick={() => {
                    if (!supportsMasks) return;
                    onAddLayerMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-neutral-400 transition"
                >
                  <LayerMaskIcon className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>{tr('Añadir máscara de capa', 'Add layer mask')}</span>
                </button>
              )}
              {hasCopiedMask && canLayerHaveMask(contextMenu.layer) && (
                <button
                  onClick={() => {
                    onPasteMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                >
                  <Clipboard className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{tr('Pegar máscara copiada', 'Paste copied mask')}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  onSelectLayer(contextMenu.layer.id, { target: 'mask' });
                  onToggleMaskPreview?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
              >
                <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>
                  {maskViewMode === 'grayscale-preview'
                    ? tr('Ocultar vista de máscara', 'Hide mask preview')
                    : tr('Ver máscara en lienzo', 'View mask on canvas')}
                </span>
              </button>
              <button
                onClick={() => {
                  onToggleMaskEnabled?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
              >
                {contextMenu.layer.mask.enabled ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                    <span>{tr('Desactivar máscara', 'Disable mask')}</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>{tr('Activar máscara', 'Enable mask')}</span>
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  onInvertLayerMask?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
              >
                <FlipHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                <span>{tr('Invertir máscara', 'Invert mask')}</span>
              </button>
              <button
                onClick={() => {
                  onCopyMask?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
              >
                <Copy className="w-3.5 h-3.5 text-neutral-300" />
                <span>{tr('Copiar máscara', 'Copy mask')}</span>
              </button>
              {hasCopiedMask && (
                <button
                  onClick={() => {
                    onPasteMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
                >
                  <Clipboard className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{tr('Pegar máscara', 'Paste mask')}</span>
                </button>
              )}
              {contextMenu.layer.type !== 'group' && contextMenu.layer.type !== 'adjustment' && (
                <button
                  onClick={() => {
                    onRequestApplyMask?.(contextMenu.layer.id);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>{tr('Aplicar máscara', 'Apply mask')}</span>
                </button>
              )}
              <button
                onClick={() => {
                  onDeleteLayerMask?.(contextMenu.layer.id);
                  onClose();
                }}
                className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-400 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr('Eliminar máscara', 'Delete mask')}</span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-neutral-800" />

          <button
            onClick={() => {
              onDuplicateLayer(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
          >
            <Copy className="w-3.5 h-3.5 text-neutral-400" />
            <span>{tr('Duplicar capa', 'Duplicate layer')}</span>
          </button>

          <button
            onClick={() => {
              onToggleLock(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
          >
            {contextMenu.layer.locked ? (
              <>
                <Unlock className="w-3.5 h-3.5 text-amber-400" />
                <span>{tr('Desbloquear capa', 'Unlock layer')}</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-neutral-400" />
                <span>{tr('Bloquear capa', 'Lock layer')}</span>
              </>
            )}
          </button>

          <button
            onClick={() => {
              onStartRename(contextMenu.layer);
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-neutral-800 hover:text-white transition"
          >
            <Edit2 className="w-3.5 h-3.5 text-neutral-400" />
            <span>{tr('Renombrar', 'Rename')}</span>
          </button>

          <div className="my-1 border-t border-neutral-800" />

          <button
            disabled={layers.length <= 1}
            onClick={() => {
              onDeleteLayer(contextMenu.layer.id);
              onClose();
            }}
            className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-red-950/40 text-red-400 disabled:opacity-30 disabled:hover:bg-transparent disabled:text-neutral-500 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{tr('Eliminar capa', 'Delete layer')}</span>
          </button>
        </>
      )}
    </div>
  </div>
  );
};

interface AdjustmentLayerPortalMenuProps {
  adjustmentMenuRef: React.RefObject<HTMLDivElement | null>;
  pos: { bottom: number; right: number };
  onSelect: (type: AdjustmentType) => void;
  onAddGradientLayer?: () => void;
  onClose: () => void;
}

const ADJUSTMENT_MENU_SECTIONS: Array<{
  titleEs: string;
  titleEn: string;
  items: Array<{ type: AdjustmentType; label: string; highlight?: boolean }>;
}> = [
  {
    titleEs: 'Capas de Relleno',
    titleEn: 'Fill Layers',
    items: [
      { type: 'color-fill', label: 'Color uniforme...', highlight: true },
      { type: 'gradient-fill', label: 'Relleno degradado (Ajuste)...', highlight: true },
    ],
  },
  {
    titleEs: 'Ajustes Tonales',
    titleEn: 'Tonal Adjustments',
    items: [
      { type: 'brightness-contrast', label: 'Brillo / Contraste...' },
      { type: 'levels', label: 'Niveles...' },
      { type: 'curves', label: 'Curvas...' },
    ],
  },
  {
    titleEs: 'Color y Tono',
    titleEn: 'Color & Tone',
    items: [
      { type: 'hue-saturation', label: 'Tono / Saturación...' },
      { type: 'color-balance', label: 'Equilibrio de color...' },
      { type: 'black-white', label: 'Blanco y negro...' },
      { type: 'photo-filter', label: 'Filtro de fotografía...' },
    ],
  },
  {
    titleEs: 'Efectos Especiales',
    titleEn: 'Special Effects',
    items: [
      { type: 'invert', label: 'Invertir' },
      { type: 'posterize', label: 'Posterizar...' },
      { type: 'threshold', label: 'Umbral...' },
    ],
  },
];

export const AdjustmentLayerPortalMenu: React.FC<AdjustmentLayerPortalMenuProps> = ({
  adjustmentMenuRef,
  pos,
  onSelect,
  onAddGradientLayer,
  onClose,
}) => {
  const { locale, tr } = useI18n();
  return createPortal(
    <div
      ref={adjustmentMenuRef}
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed',
        bottom: `${pos.bottom}px`,
        right: `${pos.right}px`,
        maxHeight: 'min(460px, calc(100vh - 80px))',
      }}
      data-floating-window="true"
      className="z-[99999] w-64 bg-neutral-900/98 border border-neutral-700/90 rounded-lg shadow-2xl py-1 text-neutral-200 text-xs backdrop-blur-md overflow-y-auto animate-in fade-in zoom-in-95"
    >
      <div className="px-3 py-1.5 border-b border-neutral-800 text-[11px] uppercase font-bold tracking-wider text-neutral-400 flex items-center justify-between">
        <span>{tr('Capas de ajuste y relleno', 'Adjustment & fill layers')}</span>
        <span className="text-[11px] text-[var(--camaleon-accent)] font-normal">
          {onAddGradientLayer ? tr('13 opciones', '13 options') : tr('12 opciones', '12 options')}
        </span>
      </div>

      {onAddGradientLayer && (
        <button
          type="button"
          onClick={() => {
            onAddGradientLayer();
            onClose();
          }}
          className="w-full text-left px-3 py-1.5 flex items-center gap-2.5 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] transition"
        >
          <span
            className="w-4 h-4 rounded-sm border border-neutral-600 shrink-0"
            style={{ background: 'linear-gradient(135deg, var(--camaleon-accent) 0%, #0f172a 100%)' }}
          />
          <span className="font-medium">{tr('Capa de degradado...', 'Gradient layer...')}</span>
        </button>
      )}

      {ADJUSTMENT_MENU_SECTIONS.map((section, idx) => (
        <React.Fragment key={section.titleEs}>
          {(idx > 0 || Boolean(onAddGradientLayer)) && <div className="my-1 border-t border-neutral-800" />}
          <div className="px-3 pt-1.5 pb-0.5 text-[11px] uppercase tracking-wider text-neutral-500 font-semibold">
            {tr(section.titleEs, section.titleEn)}
          </div>
          {section.items.map(item => (
            <button
              key={item.type}
              onClick={() => {
                onSelect(item.type);
                onClose();
              }}
              className={`w-full text-left px-3 py-1.5 flex items-center gap-2.5 transition ${
                item.highlight
                  ? 'hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)]'
                  : 'hover:bg-neutral-800 hover:text-white'
              }`}
            >
              <AdjustmentIcon type={item.type} className="w-4 h-4 shrink-0" />
              <span>{getLocalizedAdjustmentName(item.type, locale)}</span>
            </button>
          ))}
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
};
