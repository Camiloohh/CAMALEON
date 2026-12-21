import React, { useState, useRef, useEffect } from 'react';
import { Layer, SelectionMode } from '../../types/editor';
import {
  PIXEL_ADJUSTMENT_TYPES,
  SmartFilterEffectType,
  SmartFilterItem,
  getAdjustmentTypeName,
} from '../../types/adjustments';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor } from '../../filters/registry';
import { getSmartFilterEffectName } from '../../utils/smartFilterEngine';
import { LayerEditTarget } from '../../state/editorMachines';
import { ThumbnailPixelTarget, resolveThumbnailSelectionMode } from './LayerThumbnail';
import { AdjustmentIcon } from './AdjustmentIcon';
import { useI18n } from '../../i18n/useI18n';
import {
  getLocalizedAdjustmentName,
  getLocalizedFilterCategoryLabel,
  getLocalizedFilterName,
} from '../../i18n/domainLabels';
import {
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Link2,
  Link2Off,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';

export interface SmartFilterDragInfo {
  kind: 'single' | 'stack';
  sourceLayerId: string;
  filterId: string | null;
  startedWithAlt: boolean;
}

export function parseSmartFilterDragData(
  raw: string | null | undefined,
  fallbackFilterId?: string | null,
  fallbackSourceLayerId?: string | null
): SmartFilterDragInfo | null {
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<SmartFilterDragInfo>;
      if (
        parsed &&
        typeof parsed.sourceLayerId === 'string' &&
        (parsed.kind === 'single' || parsed.kind === 'stack')
      ) {
        return {
          kind: parsed.kind,
          sourceLayerId: parsed.sourceLayerId,
          filterId: typeof parsed.filterId === 'string' ? parsed.filterId : null,
          startedWithAlt: Boolean(parsed.startedWithAlt),
        };
      }
    } catch {
      // Legacy plain filter ID string
      if (fallbackSourceLayerId) {
        return {
          kind: 'single',
          sourceLayerId: fallbackSourceLayerId,
          filterId: raw,
          startedWithAlt: false,
        };
      }
    }
  }
  if (fallbackFilterId && fallbackSourceLayerId) {
    return {
      kind: 'single',
      sourceLayerId: fallbackSourceLayerId,
      filterId: fallbackFilterId,
      startedWithAlt: false,
    };
  }
  return null;
}

interface SmartFiltersTreeProps {
  layer: Layer;
  activeLayerId: string;
  activeEditTarget: LayerEditTarget;
  selectedSmartFilterId?: string | null;
  onSelectSmartFilter?: (layerId: string, filterId: string | null) => void;
  onOpenFilterProperties?: (layerId: string, filterId: string) => void;
  onAddSmartFilter?: (layerId: string, type: SmartFilterEffectType) => void;
  onUpdateSmartFilter?: (
    layerId: string,
    filterId: string,
    updates: Partial<SmartFilterItem>
  ) => void;
  onRemoveSmartFilter?: (layerId: string, filterId: string) => void;
  onDuplicateSmartFilter?: (layerId: string, filterId: string) => void;
  onCopySmartFilterToLayer?: (
    sourceLayerId: string,
    filterId: string | null,
    targetLayerId: string
  ) => void;
  onReorderSmartFilters?: (
    layerId: string,
    sourceFilterId: string,
    targetFilterId: string,
    position: 'above' | 'below'
  ) => void;
  onToggleAllSmartFilters?: (layerId: string) => void;
  onToggleSmartFiltersCollapsed?: (layerId: string) => void;
  onSelectLayer: (
    id: string,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; target?: LayerEditTarget }
  ) => void;
  onAddFilterMask?: (layerId: string) => void;
  onToggleFilterMaskLink?: (layerId: string) => void;
  onToggleFilterMaskEnabled?: (layerId: string) => void;
  onToggleFilterMaskPreview?: (layerId?: string) => void;
  onSelectPixelsFromThumbnail?: (
    layerId: string,
    targetKind: ThumbnailPixelTarget,
    mode: SelectionMode
  ) => void;
  smartFilterDragRef?: React.MutableRefObject<SmartFilterDragInfo | null>;
  onSmartFilterDragStateChange?: (info: SmartFilterDragInfo | null) => void;
  isSmartFilterDropTarget?: boolean;
  onSmartFilterTreeDragOver?: (e: React.DragEvent, targetLayer: Layer) => void;
  onSmartFilterTreeDrop?: (e: React.DragEvent, targetLayer: Layer) => void;
}

export const SmartFiltersTree: React.FC<SmartFiltersTreeProps> = React.memo(({
  layer,
  activeLayerId,
  activeEditTarget,
  selectedSmartFilterId,
  onSelectSmartFilter,
  onOpenFilterProperties,
  onAddSmartFilter,
  onUpdateSmartFilter,
  onRemoveSmartFilter,
  onDuplicateSmartFilter,
  onCopySmartFilterToLayer,
  onReorderSmartFilters,
  onToggleAllSmartFilters,
  onSelectLayer,
  onAddFilterMask,
  onToggleFilterMaskLink,
  onToggleFilterMaskEnabled,
  onToggleFilterMaskPreview,
  onSelectPixelsFromThumbnail,
  smartFilterDragRef,
  onSmartFilterDragStateChange,
  isSmartFilterDropTarget = false,
  onSmartFilterTreeDragOver,
  onSmartFilterTreeDrop,
}) => {
  const { locale, tr } = useI18n();
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [draggedFilterId, setDraggedFilterId] = useState<string | null>(null);
  const [isDraggingStack, setIsDraggingStack] = useState(false);
  const [dragTarget, setDragTarget] = useState<{
    id: string;
    position: 'above' | 'below';
  } | null>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAddMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [addMenuOpen]);

  const filters = layer.smartFilters || [];
  const filterMask = layer.smartFiltersMask;
  const collapsed = Boolean(layer.smartFiltersCollapsed);
  if (layer.type !== 'smart_object' || (filters.length === 0 && !filterMask) || collapsed) {
    return null;
  }

  const allEnabled = layer.smartFiltersEnabled !== false;
  const isFilterMaskSelected =
    activeLayerId === layer.id && activeEditTarget === 'filter-mask' && Boolean(filterMask);

  // Display stack in reverse compositing order (last-applied at top, Photoshop style)
  const displayFilters = [...filters].reverse();

  return (
    <div
      data-testid={`smart-filters-tree-${layer.id}`}
      className={`ml-4 pl-2 border-l-2 space-y-0.5 py-0.5 select-none rounded-r transition ${
        isSmartFilterDropTarget
          ? 'border-purple-400 bg-purple-500/15 ring-1 ring-purple-400/70'
          : 'border-purple-500/35'
      }`}
      onClick={e => e.stopPropagation()}
      onDragOver={e => {
        const active = smartFilterDragRef?.current;
        if (active && active.sourceLayerId !== layer.id) {
          e.preventDefault();
          e.stopPropagation();
          onSmartFilterTreeDragOver?.(e, layer);
        }
      }}
      onDrop={e => {
        const active = smartFilterDragRef?.current;
        if (
          (active && active.sourceLayerId !== layer.id) ||
          e.dataTransfer.types.includes('application/x-camaleon-smart-filter')
        ) {
          const parsed =
            active ??
            parseSmartFilterDragData(
              e.dataTransfer.getData('application/x-camaleon-smart-filter'),
              e.dataTransfer.getData('application/x-camaleon-smart-filter-id'),
              layer.id
            );
          if (parsed && parsed.sourceLayerId !== layer.id) {
            e.preventDefault();
            e.stopPropagation();
            onSmartFilterTreeDrop?.(e, layer);
            setDraggedFilterId(null);
            setIsDraggingStack(false);
            setDragTarget(null);
          }
        }
      }}
    >
      {/* Header Row: Filtros inteligentes + shared Máscara de filtros thumbnail */}
      <div
        data-testid={`sf-stack-row-${layer.id}`}
        draggable={filters.length > 0}
        onDragStart={e => {
          if (filters.length === 0) {
            e.preventDefault();
            return;
          }
          e.stopPropagation();
          const info: SmartFilterDragInfo = {
            kind: 'stack',
            sourceLayerId: layer.id,
            filterId: null,
            startedWithAlt: e.altKey,
          };
          e.dataTransfer.setData('application/x-camaleon-smart-filter', JSON.stringify(info));
          e.dataTransfer.effectAllowed = 'copyMove';
          if (smartFilterDragRef) {
            smartFilterDragRef.current = info;
          }
          onSmartFilterDragStateChange?.(info);
          setIsDraggingStack(true);
        }}
        onDragEnd={() => {
          setIsDraggingStack(false);
          if (smartFilterDragRef) {
            smartFilterDragRef.current = null;
          }
          onSmartFilterDragStateChange?.(null);
        }}
        className={`group flex items-center justify-between gap-1 px-1.5 py-1 rounded border text-[11px] transition ${
          isFilterMaskSelected
            ? 'bg-purple-950/45 border-purple-400/70 text-white'
            : allEnabled
            ? 'bg-neutral-900/80 border-neutral-800 text-neutral-200'
            : 'bg-neutral-900/40 border-neutral-800/60 text-neutral-500'
        } ${filters.length > 0 ? 'cursor-grab active:cursor-grabbing' : ''} ${
          isDraggingStack ? 'opacity-45 border-dashed border-purple-400' : ''
        }`}
      >
        <div className="flex items-center gap-1 min-w-0 flex-1">
          {filters.length > 0 && (
            <GripVertical
              className="w-2.5 h-2.5 text-neutral-600 group-hover:text-neutral-400 shrink-0 cursor-grab"
              aria-hidden="true"
            />
          )}
          <button
            type="button"
            draggable={false}
            data-testid={`sf-master-eye-${layer.id}`}
            onClick={() => onToggleAllSmartFilters?.(layer.id)}
            title={
              allEnabled
                ? tr('Desactivar todos los filtros inteligentes', 'Disable all Smart Filters')
                : tr('Activar todos los filtros inteligentes', 'Enable all Smart Filters')
            }
            aria-label={
              allEnabled
                ? tr(`Desactivar filtros inteligentes de ${layer.name}`, `Disable Smart Filters for ${layer.name}`)
                : tr(`Activar filtros inteligentes de ${layer.name}`, `Enable Smart Filters for ${layer.name}`)
            }
            className="p-0.5 text-neutral-400 hover:text-white transition shrink-0"
          >
            {allEnabled ? (
              <Eye className="w-3 h-3 text-[var(--camaleon-accent)]" />
            ) : (
              <EyeOff className="w-3 h-3 text-neutral-600" />
            )}
          </button>

          {/* Shared Smart Filter Mask Thumbnail */}
          {filterMask ? (
            <div className="flex items-center gap-0.5 shrink-0">
              {onToggleFilterMaskLink && (
                <button
                  type="button"
                  onClick={() => onToggleFilterMaskLink(layer.id)}
                  title={
                    filterMask.linked
                      ? tr(
                          'Máscara enlazada al Objeto Inteligente (clic para desenlazar)',
                          'Mask linked to Smart Object (click to unlink)'
                        )
                      : tr('Máscara desenlazada (clic para enlazar)', 'Mask unlinked (click to link)')
                  }
                  aria-label={tr('Alternar enlace de máscara de filtros', 'Toggle filter mask link')}
                  className="p-0.5 text-neutral-400 hover:text-white transition"
                >
                  {filterMask.linked ? (
                    <Link2 className="w-2.5 h-2.5 text-purple-300" />
                  ) : (
                    <Link2Off className="w-2.5 h-2.5 text-amber-400" />
                  )}
                </button>
              )}

              <button
                type="button"
                data-testid={`filter-mask-thumb-${layer.id}`}
                onClick={e => {
                  e.stopPropagation();
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    onSelectPixelsFromThumbnail?.(
                      layer.id,
                      'filter-mask',
                      resolveThumbnailSelectionMode(e)
                    );
                    return;
                  }
                  if (e.altKey && onToggleFilterMaskPreview) {
                    onSelectLayer(layer.id, { target: 'filter-mask' });
                    onToggleFilterMaskPreview(layer.id);
                  } else if (e.shiftKey && onToggleFilterMaskEnabled) {
                    onToggleFilterMaskEnabled(layer.id);
                  } else {
                    onSelectLayer(layer.id, { target: 'filter-mask' });
                  }
                }}
                title={tr(
                  'Máscara de filtros (Clic: editar · Ctrl+Clic: seleccionar píxeles · Shift+Clic: activar/desactivar · Alt+Clic: ver escala de grises)',
                  'Filter mask (Click: edit · Ctrl+Click: select pixels · Shift+Click: enable/disable · Alt+Click: view grayscale)'
                )}
                aria-label={tr(`Seleccionar máscara de filtros de ${layer.name}`, `Select filter mask for ${layer.name}`)}
                className={`relative w-5 h-5 rounded border overflow-hidden shrink-0 transition ${
                  isFilterMaskSelected
                    ? 'ring-2 ring-[var(--camaleon-accent)] border-[var(--camaleon-accent)]'
                    : 'border-neutral-600 hover:border-purple-400'
                } ${!filterMask.enabled ? 'opacity-45' : ''}`}
              >
                {filterMask.thumbnailUrl || filterMask.imageDataUrl ? (
                  <img
                    src={filterMask.thumbnailUrl || filterMask.imageDataUrl}
                    alt={tr('Máscara de filtros', 'Filter mask')}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-white" />
                )}
                {!filterMask.enabled && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                    <span className="text-[11px] font-bold text-red-400 leading-none">×</span>
                  </div>
                )}
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid={`add-filter-mask-btn-${layer.id}`}
              onClick={() => onAddFilterMask?.(layer.id)}
              title={tr('Crear máscara de filtros inteligentes', 'Create Smart Filter mask')}
              className="px-1 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] text-neutral-300 border border-neutral-700"
            >
              {tr('+ Máscara', '+ Mask')}
            </button>
          )}

          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (filterMask) {
                onSelectLayer(layer.id, { target: 'filter-mask' });
              }
            }}
            onKeyDown={e => {
              if ((e.key === 'Enter' || e.key === ' ') && filterMask) {
                e.preventDefault();
                onSelectLayer(layer.id, { target: 'filter-mask' });
              }
            }}
            className="flex items-center gap-1 truncate text-left ml-0.5 flex-1 min-w-0"
            title={tr(
              'Filtros inteligentes · Mantén Alt y arrastra hacia otra capa para duplicar todos',
              'Smart Filters · Hold Alt and drag to another layer to duplicate all'
            )}
          >
            <Sparkles className="w-3 h-3 text-purple-400 shrink-0" />
            <span className="font-semibold text-[11px] text-purple-200 truncate">
              {tr('Filtros inteligentes', 'Smart Filters')}
            </span>
          </div>
        </div>

        {/* + Quick add smart filter */}
        <div ref={addMenuRef} className="relative shrink-0">
          <button
            type="button"
            data-testid={`sf-add-btn-${layer.id}`}
            onClick={() => setAddMenuOpen(prev => !prev)}
            title={tr('Añadir filtro inteligente', 'Add Smart Filter')}
            aria-label={tr('Añadir filtro inteligente', 'Add Smart Filter')}
            className="p-0.5 rounded text-neutral-400 hover:text-[var(--camaleon-accent)] hover:bg-neutral-800 transition"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          {addMenuOpen && (
            <div className="absolute right-0 bottom-full mb-1 w-56 max-h-72 overflow-y-auto bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl py-1 z-[120] text-[11px]">
              <div className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-purple-300 font-semibold border-b border-neutral-800">
                {tr('Filtros profesionales', 'Professional Filters')}
              </div>
              {FILTER_MENU_CATEGORIES.map(cat => (
                <div key={cat.category} className="py-0.5">
                  <div className="px-2.5 py-0.5 text-[11px] uppercase tracking-wider text-neutral-500 font-semibold">
                    {getLocalizedFilterCategoryLabel(cat.category, cat.label, locale)}
                  </div>
                  {cat.items.map(t => {
                    const desc = getFilterDescriptor(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          onAddSmartFilter?.(layer.id, t);
                          setAddMenuOpen(false);
                        }}
                        className="w-full text-left px-2.5 py-1 flex items-center gap-2 hover:bg-neutral-800 text-neutral-200 hover:text-white transition"
                      >
                        <AdjustmentIcon type={t} className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{getLocalizedFilterName(t, desc.name, locale)}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="px-2.5 py-1 text-[11px] uppercase tracking-wider text-neutral-500 font-semibold border-y border-neutral-800 mt-1">
                {tr('Ajustes de color', 'Color Adjustments')}
              </div>
              {PIXEL_ADJUSTMENT_TYPES.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    onAddSmartFilter?.(layer.id, t);
                    setAddMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 flex items-center gap-2 hover:bg-neutral-800 text-neutral-200 hover:text-white transition"
                >
                  <AdjustmentIcon type={t} className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{getLocalizedAdjustmentName(t, locale) || getAdjustmentTypeName(t)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Individual Filters List */}
      {displayFilters.length > 0 && (
        <div className="space-y-0.5 pl-2">
          {displayFilters.map(filter => {
            const isSelected = activeLayerId === layer.id && selectedSmartFilterId === filter.id;
            const isActiveEffect = allEnabled && filter.enabled;
            const isHoverTarget = dragTarget?.id === filter.id && draggedFilterId !== filter.id;
            const label = filter.name || getSmartFilterEffectName(filter.type);

            return (
              <div
                key={filter.id}
                data-testid={`smart-filter-row-${filter.id}`}
                draggable
                onDragStart={e => {
                  e.stopPropagation();
                  const info: SmartFilterDragInfo = {
                    kind: 'single',
                    sourceLayerId: layer.id,
                    filterId: filter.id,
                    startedWithAlt: e.altKey,
                  };
                  e.dataTransfer.setData('application/x-camaleon-smart-filter', JSON.stringify(info));
                  e.dataTransfer.setData('application/x-camaleon-smart-filter-id', filter.id);
                  e.dataTransfer.effectAllowed = 'copyMove';
                  setDraggedFilterId(filter.id);
                  if (smartFilterDragRef) {
                    smartFilterDragRef.current = info;
                  }
                  onSmartFilterDragStateChange?.(info);
                }}
                onDragEnd={() => {
                  setDraggedFilterId(null);
                  setDragTarget(null);
                  if (smartFilterDragRef) {
                    smartFilterDragRef.current = null;
                  }
                  onSmartFilterDragStateChange?.(null);
                }}
                onDragOver={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  const active = smartFilterDragRef?.current;
                  if (active && active.sourceLayerId !== layer.id) {
                    onSmartFilterTreeDragOver?.(e, layer);
                    return;
                  }
                  const isAlt = Boolean(e.altKey || active?.startedWithAlt);
                  if (!draggedFilterId || (draggedFilterId === filter.id && !isAlt)) return;
                  e.dataTransfer.dropEffect = isAlt ? 'copy' : 'move';
                  if (draggedFilterId === filter.id) {
                    setDragTarget(null);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  const isTopHalf = e.clientY - rect.top < rect.height / 2;
                  // Remember display list is reversed relative to underlying stack array:
                  // visual top half -> stack 'above', visual bottom half -> stack 'below'
                  setDragTarget({
                    id: filter.id,
                    position: isTopHalf ? 'above' : 'below',
                  });
                }}
                onDrop={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  const active = smartFilterDragRef?.current;
                  const parsed =
                    active ??
                    parseSmartFilterDragData(
                      e.dataTransfer.getData('application/x-camaleon-smart-filter'),
                      e.dataTransfer.getData('application/x-camaleon-smart-filter-id'),
                      layer.id
                    );
                  const isAlt = Boolean(e.altKey || parsed?.startedWithAlt);

                  if (parsed && parsed.sourceLayerId !== layer.id) {
                    if (isAlt) {
                      onCopySmartFilterToLayer?.(
                        parsed.sourceLayerId,
                        parsed.kind === 'single' ? parsed.filterId : null,
                        layer.id
                      );
                    }
                  } else {
                    const srcId =
                      (parsed?.kind === 'single' ? parsed.filterId : null) || draggedFilterId;
                    if (srcId && isAlt) {
                      onDuplicateSmartFilter?.(layer.id, srcId);
                    } else if (srcId && srcId !== filter.id) {
                      const pos =
                        dragTarget?.id === filter.id ? dragTarget.position : 'above';
                      onReorderSmartFilters?.(layer.id, srcId, filter.id, pos);
                    }
                  }
                  setDraggedFilterId(null);
                  setIsDraggingStack(false);
                  setDragTarget(null);
                  if (smartFilterDragRef) {
                    smartFilterDragRef.current = null;
                  }
                  onSmartFilterDragStateChange?.(null);
                }}
                onClick={() => onSelectSmartFilter?.(layer.id, filter.id)}
                onDoubleClick={() => {
                  if (onOpenFilterProperties) onOpenFilterProperties(layer.id, filter.id);
                  else onSelectSmartFilter?.(layer.id, filter.id);
                }}
                className={`group relative flex items-center justify-between gap-1 px-1.5 py-1 rounded border text-[11px] cursor-pointer transition ${
                  isSelected
                    ? 'bg-purple-600/20 border-purple-400/70 text-white ring-1 ring-purple-400/35'
                    : isActiveEffect
                    ? 'bg-neutral-900/75 border-neutral-800 hover:bg-neutral-800/75 text-neutral-200'
                    : 'bg-neutral-950/40 border-neutral-800/50 text-neutral-500 hover:bg-neutral-800/40'
                } ${draggedFilterId === filter.id ? 'opacity-40' : ''}`}
              >
                {isHoverTarget && dragTarget?.position === 'above' && (
                  <div className="absolute -top-0.5 left-0 right-0 h-0.5 bg-[var(--camaleon-accent)] rounded-full pointer-events-none z-10" />
                )}
                {isHoverTarget && dragTarget?.position === 'below' && (
                  <div className="absolute -bottom-0.5 left-0 right-0 h-0.5 bg-[var(--camaleon-accent)] rounded-full pointer-events-none z-10" />
                )}

                <div className="flex items-center gap-1 min-w-0">
                  <GripVertical className="w-2.5 h-2.5 text-neutral-600 group-hover:text-neutral-400 shrink-0 cursor-grab" />
                  <button
                    type="button"
                    data-testid={`sf-eye-${filter.id}`}
                    onClick={e => {
                      e.stopPropagation();
                      onUpdateSmartFilter?.(layer.id, filter.id, { enabled: !filter.enabled });
                    }}
                    title={filter.enabled ? tr('Ocultar este filtro', 'Hide this filter') : tr('Mostrar este filtro', 'Show this filter')}
                    aria-label={filter.enabled ? tr(`Ocultar ${label}`, `Hide ${label}`) : tr(`Mostrar ${label}`, `Show ${label}`)}
                    className="p-0.5 text-neutral-400 hover:text-white shrink-0"
                  >
                    {filter.enabled && allEnabled ? (
                      <Eye className="w-3 h-3 text-neutral-200" />
                    ) : (
                      <EyeOff className="w-3 h-3 text-neutral-600" />
                    )}
                  </button>

                  <AdjustmentIcon type={filter.type} className="w-3.5 h-3.5 shrink-0" />

                  <span
                    className={`truncate ${
                      !isActiveEffect ? 'line-through opacity-75' : 'font-medium'
                    }`}
                    title={tr(
                      'Clic para seleccionar · Doble clic para editar en Propiedades',
                      'Click to select · Double-click to edit in Properties'
                    )}
                  >
                    {label}
                  </span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {filter.opacity < 0.99 && (
                    <span className="text-[11px] font-mono text-neutral-400 px-1">
                      {Math.round(filter.opacity * 100)}%
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid={`sf-dup-${filter.id}`}
                    onClick={e => {
                      e.stopPropagation();
                      onDuplicateSmartFilter?.(layer.id, filter.id);
                    }}
                    title={tr('Duplicar filtro inteligente', 'Duplicate Smart Filter')}
                    aria-label={tr(`Duplicar ${label}`, `Duplicate ${label}`)}
                    className="p-0.5 text-neutral-500 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
                  >
                    <Copy className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    data-testid={`sf-del-${filter.id}`}
                    onClick={e => {
                      e.stopPropagation();
                      onRemoveSmartFilter?.(layer.id, filter.id);
                    }}
                    title={tr('Eliminar filtro inteligente', 'Delete Smart Filter')}
                    aria-label={tr(`Eliminar ${label}`, `Delete ${label}`)}
                    className="p-0.5 text-neutral-500 hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
