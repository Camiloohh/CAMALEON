import { renameLayer } from '../../core/layerProperties';
import React, { useState, useEffect, useMemo, useRef, useReducer } from 'react';
import { Layer, SelectionMode } from '../../types/editor';
import { LayerEditTarget, MaskViewMode, canLayerHaveMask } from '../../state/editorMachines';
import {
  INITIAL_LAYERS_OVERLAY,
  LayerDragReorderState,
  LayerDropPosition,
  collectEyeButtonIdsInSweepSegment,
  layersOverlayReducer,
  resolveRootDropTarget,
} from '../../state/layersPanelMachine';
import { LayerThumbnailStrip, ThumbnailPixelTarget } from './LayerThumbnail';
import { AdjustmentLayerPortalMenu, LayerContextMenu } from './LayerContextMenus';
import { AdjustmentLayerIcon, LayerMaskIcon } from './LayerActionIcons';
import { LayersHeaderControls } from './LayersHeaderControls';
import {
  SmartFilterDragInfo,
  SmartFiltersTree,
  parseSmartFilterDragData,
} from './SmartFiltersTree';
import { SmartFilterEffectType, SmartFilterItem } from '../../types/adjustments';
import { DEFAULT_FOLDER_COLOR, normalizeFolderColor } from '../../constants/folderColors';
import { hiddenByClippingBase, canLayerBeClipped, isClippingBaseLayer } from '../../utils/clippingMasks';
import { hasAnyLayerStyleConfigured } from '../../utils/layerStyles';
import { canLayerReceiveSmartFilters } from '../../utils/smartFilterEngine';
import { useI18n } from '../../i18n/useI18n';

const CLIP_CURSOR_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 10v6a2 2 0 0 0 2 2h4" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 15l3 3-3 3" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 10v6a2 2 0 0 0 2 2h4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 15l3 3-3 3" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="11" y="4" width="9" height="9" rx="1.5" fill="#171717" stroke="#fff" stroke-width="1.5"/></svg>`
);
const UNCLIP_CURSOR_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 10v6a2 2 0 0 0 2 2h4" fill="none" stroke="#000" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 10v6a2 2 0 0 0 2 2h4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="11" y="4" width="9" height="9" rx="1.5" fill="#171717" stroke="#fff" stroke-width="1.5"/><path d="M9 20L21 4" stroke="#000" stroke-width="3" stroke-linecap="round"/><path d="M9 20L21 4" stroke="#f87171" stroke-width="1.6" stroke-linecap="round"/></svg>`
);
const CLIP_CURSOR = `url("data:image/svg+xml,${CLIP_CURSOR_SVG}") 12 12, pointer`;
const UNCLIP_CURSOR = `url("data:image/svg+xml,${UNCLIP_CURSOR_SVG}") 12 12, pointer`;
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Trash2,
  Copy,
  ChevronRight,
  ChevronDown,
  FolderPlus,
  GripVertical,
  FilePlus,
  CornerDownRight,
} from 'lucide-react';

interface LayersPanelProps {
  layers: Layer[];
  activeLayerId: string;
  activeEditTarget?: LayerEditTarget;
  maskViewMode?: MaskViewMode;
  hasCopiedMask?: boolean;
  hasSelection?: boolean;
  selectedLayerIds?: string[];
  onSelectLayer: (id: string, options?: { ctrlKey?: boolean; shiftKey?: boolean; target?: LayerEditTarget }) => void;
  onAddLayer?: (type: 'empty' | 'raster' | 'vector' | 'text' | 'group') => void;
  onAddEmptyLayer?: () => void;
  onAddFolder?: () => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onToggleVisibility: (id: string, options?: { altKey?: boolean }) => void;
  onToggleLock: (id: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  onMoveLayer?: (id: string, direction: 'up' | 'down') => void;
  onSetLayerParent: (layerId: string, parentId: string | null) => void;
  onReorderLayers?: (
    sourceIdOrIds: string | string[],
    targetId: string,
    position: 'above' | 'below' | 'inside-folder'
  ) => void;
  onDuplicateAndReorderLayers?: (
    sourceIdOrIds: string | string[],
    targetId: string,
    position: 'above' | 'below' | 'inside-folder'
  ) => void;
  onExtractLayersFromFolder?: (layerIds: string[]) => void;
  onRasterizeLayer?: (layerId: string) => void;
  onConvertToSmartObject?: (layerId: string) => void;
  onUnpackSmartObject?: (layerId: string) => void;
  onMergeLayers?: (layerIds?: string[]) => void;
  onGroupSelectedLayers?: () => void;
  onDeleteSelectedLayers?: (layerIds?: string[]) => void;
  onDuplicateSelectedLayers?: () => void;
  onAddAdjustmentLayer?: (type: import('../../types/adjustments').AdjustmentType) => void;
  onAddLayerMask?: (layerId: string) => void;
  onDeleteLayerMask?: (layerId: string) => void;
  onToggleMaskLink?: (layerId: string) => void;
  onToggleMaskEnabled?: (layerId: string) => void;
  onInvertLayerMask?: (layerId: string) => void;
  onCopyMask?: (layerId: string) => void;
  onPasteMask?: (layerId: string) => void;
  onCopyMaskToLayer?: (sourceLayerId: string, targetLayerId: string) => void;
  onToggleMaskPreview?: (layerId?: string) => void;
  onRequestApplyMask?: (layerId: string) => void;
  onCommitHistory?: (actionName: string) => void;
  rendererCapabilities?: import('../../engine/rendererCapabilities').RendererCapabilities;
  selectedSmartFilterId?: string | null;
  onSelectSmartFilter?: (layerId: string, filterId: string | null) => void;
  onOpenFilterProperties?: (layerId: string, filterId: string) => void;
  onAddSmartFilter?: (layerId: string, type: SmartFilterEffectType) => void;
  onUpdateSmartFilter?: (
    layerId: string,
    filterId: string,
    updates: Partial<SmartFilterItem>,
    actionName?: string | null
  ) => void;
  onRemoveSmartFilter?: (layerId: string, filterId: string) => void;
  onClearAllSmartFilters?: (layerId: string) => void;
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
  onAddFilterMask?: (layerId: string) => void;
  onToggleFilterMaskLink?: (layerId: string) => void;
  onToggleFilterMaskEnabled?: (layerId: string) => void;
  onInvertFilterMask?: (layerId: string) => void;
  onCopyFilterMask?: (layerId: string) => void;
  onPasteFilterMask?: (layerId: string) => void;
  onDeleteFilterMask?: (layerId: string) => void;
  onToggleFilterMaskPreview?: (layerId?: string) => void;
  onSmartTransform?: (id: string, action: 'edit' | 'toggle' | 'remove') => void;
  onOpenEditSmartObject?: (layerId: string) => void;
  onSelectPixelsFromThumbnail?: (
    layerId: string,
    targetKind: ThumbnailPixelTarget,
    mode: SelectionMode
  ) => void;
  onOpenGradientEditor?: (layerId: string) => void;
  hasCopiedLayerStyle?: boolean;
  onToggleClippingMask?: (layerId?: string) => void;
  onReleaseClippingGroup?: (layerId?: string) => void;
  onDuplicateClippingSet?: (layerId?: string) => void;
  onMergeClippingGroup?: (layerId?: string) => void;
  onOpenLayerStyles?: (layerId: string) => void;
  onCopyLayerStyle?: (layerId?: string) => void;
  onPasteLayerStyle?: (layerId?: string) => void;
  onClearLayerStyles?: (layerId?: string) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = React.memo(({
  layers,
  activeLayerId,
  activeEditTarget = 'layer',
  maskViewMode = 'normal',
  hasCopiedMask = false,
  hasSelection = false,
  selectedLayerIds = [],
  onSelectLayer,
  onAddLayer,
  onAddEmptyLayer,
  onAddFolder,
  onDeleteLayer,
  onDuplicateLayer,
  onToggleVisibility,
  onToggleLock,
  onUpdateLayer,
  onSetLayerParent,
  onReorderLayers,
  onDuplicateAndReorderLayers,
  onExtractLayersFromFolder,
  onRasterizeLayer,
  onConvertToSmartObject,
  onUnpackSmartObject,
  onMergeLayers,
  onGroupSelectedLayers,
  onDeleteSelectedLayers,
  onDuplicateSelectedLayers,
  onAddAdjustmentLayer,
  onAddLayerMask,
  onDeleteLayerMask,
  onToggleMaskLink,
  onToggleMaskEnabled,
  onInvertLayerMask,
  onCopyMask,
  onPasteMask,
  onCopyMaskToLayer,
  onToggleMaskPreview,
  onRequestApplyMask,
  onCommitHistory,
  rendererCapabilities,
  selectedSmartFilterId,
  onSelectSmartFilter,
  onOpenFilterProperties,
  onAddSmartFilter,
  onUpdateSmartFilter,
  onRemoveSmartFilter,
  onClearAllSmartFilters,
  onDuplicateSmartFilter,
  onCopySmartFilterToLayer,
  onReorderSmartFilters,
  onToggleAllSmartFilters,
  onToggleSmartFiltersCollapsed,
  onAddFilterMask,
  onToggleFilterMaskLink,
  onToggleFilterMaskEnabled,
  onInvertFilterMask,
  onCopyFilterMask,
  onPasteFilterMask,
  onDeleteFilterMask,
  onToggleFilterMaskPreview,
  onSmartTransform,
  onOpenEditSmartObject,
  onSelectPixelsFromThumbnail,
  onOpenGradientEditor,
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
  const supportsMasks = rendererCapabilities?.supportsLayerMasks ?? true;
  const supportsAdjustments = rendererCapabilities?.supportsAdjustmentLayers ?? true;
  const supportsAdvancedBlend = rendererCapabilities?.supportsAdvancedBlendModes ?? true;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  // Inline keyboard editable opacity state
  const [isEditingOpacity, setIsEditingOpacity] = useState(false);
  const [opacityInputStr, setOpacityInputStr] = useState('');
  const isDraggingOpacityRef = useRef(false);

  const currentSelectedIds = useMemo(() => {
    const existingIds = new Set(layers.map(l => l.id));
    const validSelected = selectedLayerIds.filter(id => existingIds.has(id));
    if (validSelected.length > 0) return validSelected;
    if (activeLayerId && existingIds.has(activeLayerId)) return [activeLayerId];
    return layers[0] ? [layers[0].id] : [];
  }, [layers, selectedLayerIds, activeLayerId]);

  const hiddenClips = useMemo(() => hiddenByClippingBase(layers), [layers]);
  const activeLayer = layers.find(l => l.id === activeLayerId) || layers[0];

  // Explicit mutually exclusive Overlay State Machine (none | context-menu | adjustment-menu | opacity-slider)
  const [overlay, dispatchOverlay] = useReducer(layersOverlayReducer, INITIAL_LAYERS_OVERLAY);
  const contextMenu = overlay.kind === 'context-menu' ? overlay : null;
  const isAdjustmentMenuOpen = overlay.kind === 'adjustment-menu';
  const adjustmentMenuPos = overlay.kind === 'adjustment-menu' ? { bottom: overlay.bottom, right: overlay.right } : null;
  const showOpacitySlider = overlay.kind === 'opacity-slider';
  const closeOverlay = () => dispatchOverlay({ type: 'CLOSE' });
  React.useLayoutEffect(() => {
    const close = (e:Event) => {
      if ((overlay.kind === 'context-menu' || overlay.kind === 'adjustment-menu') &&
          (e as CustomEvent).detail === overlay.kind) {
        e.preventDefault();
        closeOverlay();
      }
    };
    window.addEventListener('camaleon:close-layer-menu',close);
    return () => window.removeEventListener('camaleon:close-layer-menu',close);
  },[overlay.kind]);

  // Unified Drag and Drop State Machine + Mask Reuse Drag State
  const [dragState, setDragState] = useState<LayerDragReorderState | null>(null);
  const dragStateRef = useRef<LayerDragReorderState | null>(null);
  dragStateRef.current = dragState;
  const draggedLayerIds =
    dragState?.sourceIds && dragState.sourceIds.length > 0
      ? dragState.sourceIds
      : dragState?.sourceId
      ? [dragState.sourceId]
      : [];
  const dragOverLayerId = dragState?.targetId ?? null;
  const dragPosition = dragState?.position ?? null;

  const [draggedMaskSourceId, setDraggedMaskSourceId] = useState<string | null>(null);
  const draggedMaskSourceIdRef = useRef<string | null>(null);
  const [maskDropTargetId, setMaskDropTargetId] = useState<string | null>(null);

  const smartFilterDragRef = useRef<SmartFilterDragInfo | null>(null);
  const [smartFilterDropTargetId, setSmartFilterDropTargetId] = useState<string | null>(null);

  const renameInputRef = useRef<HTMLInputElement>(null);

  const layersRef = useRef(layers);
  layersRef.current = layers;
  const onUpdateLayerRef = useRef(onUpdateLayer);
  onUpdateLayerRef.current = onUpdateLayer;
  const onCommitHistoryRef = useRef(onCommitHistory);
  onCommitHistoryRef.current = onCommitHistory;

  const eyeScrubRef = useRef<{
    active: boolean;
    targetVisible: boolean;
    visitedIds: Set<string>;
    toggledCount: number;
    lastX: number;
    lastY: number;
    suppressNextClickId: string | null;
  } | null>(null);
  const suppressEyeClickIdRef = useRef<string | null>(null);

  const adjustmentMenuRef = useRef<HTMLDivElement>(null);
  const adjustmentButtonRef = useRef<HTMLButtonElement>(null);
  const layerListRef = useRef<HTMLDivElement>(null);

  // Alt+Hover / Alt+Click boundary state for Photoshop-style Clipping Masks
  const [isAltPressed, setIsAltPressed] = useState(false);
  const isAltPressedRef = useRef(false);
  const [altBoundaryUpperId, setAltBoundaryUpperId] = useState<string | null>(null);

  // Auto-select all text with visible selection highlight whenever rename starts
  useEffect(() => {
    if (!editingId) return;
    const selectAll = () => {
      const input = renameInputRef.current;
      if (!input) return;
      input.focus();
      input.select();
    };
    selectAll();
    const rafId = requestAnimationFrame(selectAll);
    return () => cancelAnimationFrame(rafId);
  }, [editingId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        isAltPressedRef.current = true;
        setIsAltPressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        isAltPressedRef.current = false;
        setIsAltPressed(false);
        setAltBoundaryUpperId(null);
      }
    };
    const onBlur = () => {
      isAltPressedRef.current = false;
      setIsAltPressed(false);
      setAltBoundaryUpperId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Scrubby eye visibility drag painting (click-hold & sweep across eye icons)
  useEffect(() => {
    const applySweepAt = (clientX: number, clientY: number) => {
      const scrub = eyeScrubRef.current;
      if (!scrub || !scrub.active) return;
      const container = layerListRef.current;
      if (container) {
        const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-eye-layer-id]'));
        const rects = nodes.map(node => {
          const r = node.getBoundingClientRect();
          return {
            layerId: node.dataset.eyeLayerId || '',
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
          };
        });
        const hitIds = collectEyeButtonIdsInSweepSegment(
          rects,
          scrub.lastX,
          scrub.lastY,
          clientX,
          clientY,
          8
        );
        for (const hitId of hitIds) {
          if (!hitId || scrub.visitedIds.has(hitId)) continue;
          scrub.visitedIds.add(hitId);
          const targetLayer = layersRef.current.find(l => l.id === hitId);
          if (targetLayer && !hiddenByClippingBase(layersRef.current).has(hitId) && targetLayer.visible !== scrub.targetVisible) {
            scrub.toggledCount += 1;
            onUpdateLayerRef.current(hitId, { visible: scrub.targetVisible }, null);
          }
        }
      }
      scrub.lastX = clientX;
      scrub.lastY = clientY;
    };

    const handleScrubMove = (e: MouseEvent) => {
      if (!eyeScrubRef.current?.active) return;
      if ((e.buttons & 1) === 0) {
        finishScrub();
        return;
      }
      applySweepAt(e.clientX, e.clientY);
    };

    const finishScrub = () => {
      const scrub = eyeScrubRef.current;
      if (!scrub || !scrub.active) return;
      eyeScrubRef.current = null;
      const suppressId = scrub.suppressNextClickId;
      if (suppressId) {
        suppressEyeClickIdRef.current = suppressId;
        window.setTimeout(() => {
          if (suppressEyeClickIdRef.current === suppressId) {
            suppressEyeClickIdRef.current = null;
          }
        }, 0);
      }
      if (scrub.toggledCount > 0) {
        if (scrub.visitedIds.size > 1 || scrub.toggledCount > 1) {
          onCommitHistoryRef.current?.(
            scrub.targetVisible
              ? `Mostrar ${scrub.toggledCount} capas`
              : `Ocultar ${scrub.toggledCount} capas`
          );
        } else {
          const singleId = Array.from(scrub.visitedIds)[0];
          const singleLayer = layersRef.current.find(l => l.id === singleId);
          onCommitHistoryRef.current?.(
            scrub.targetVisible
              ? `Mostrar ${singleLayer?.name || 'Capa'}`
              : `Ocultar ${singleLayer?.name || 'Capa'}`
          );
        }
      }
    };

    window.addEventListener('mousemove', handleScrubMove);
    window.addEventListener('mouseup', finishScrub);
    window.addEventListener('pointerup', finishScrub);
    window.addEventListener('blur', finishScrub);
    return () => {
      window.removeEventListener('mousemove', handleScrubMove);
      window.removeEventListener('mouseup', finishScrub);
      window.removeEventListener('pointerup', finishScrub);
      window.removeEventListener('blur', finishScrub);
    };
  }, []);

  // Close overlays on global click, contextmenu, or Escape + clean stuck dragState on window dragend/drop
  useEffect(() => {
    const handleClose = (e: MouseEvent) => {
      if (overlay.kind === 'adjustment-menu' && adjustmentMenuRef.current?.contains(e.target as Node)) {
        return;
      }
      if (overlay.kind === 'context-menu' || overlay.kind === 'adjustment-menu') {
        dispatchOverlay({ type: 'CLOSE' });
      }
    };
    window.addEventListener('click', handleClose);
    window.addEventListener('contextmenu', handleClose);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dispatchOverlay({ type: 'CLOSE' });
      }
    };
    const handleGlobalDragEnd = () => {
      setDragState(null);
      draggedMaskSourceIdRef.current = null;
      setDraggedMaskSourceId(null);
      setMaskDropTargetId(null);
      smartFilterDragRef.current = null;
      setSmartFilterDropTargetId(null);
    };
    const handleGlobalPointerUp = () => {
      if (isDraggingOpacityRef.current) {
        isDraggingOpacityRef.current = false;
        onCommitHistory?.('Cambiar Opacidad de Capa');
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('dragend', handleGlobalDragEnd);
    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('mouseup', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('click', handleClose);
      window.removeEventListener('contextmenu', handleClose);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('dragend', handleGlobalDragEnd);
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('mouseup', handleGlobalPointerUp);
    };
  }, [overlay.kind, onCommitHistory]);

  const handleContextMenu = (e: React.MouseEvent, layer: Layer) => {
    e.preventDefault();
    e.stopPropagation();
    if (!currentSelectedIds.includes(layer.id)) {
      onSelectLayer(layer.id);
    }
    const menuWidth = 240;
    const menuHeight = layer.type === 'group' ? 460 : 420;
    const x = Math.max(10, Math.min(e.clientX, window.innerWidth - menuWidth - 10));
    const y = Math.max(10, Math.min(e.clientY, window.innerHeight - menuHeight - 10));
    dispatchOverlay({ type: 'OPEN_CONTEXT_MENU', x, y, layer });
  };



  const handleStartRename = (layer: Layer) => {
    setEditingId(layer.id);
    setEditName(layer.name);
    closeOverlay();
  };

  const handleFinishRename = (id: string) => {
    renameLayer(onUpdateLayer, id, editName);
    setEditingId(null);
  };

  const toggleFolderCollapse = (folderId: string) => {
    const f = layers.find(l => l.id === folderId);
    if (f) {
      onUpdateLayer(folderId, { collapsed: !f.collapsed });
    }
  };

  // Fluid Drag and Drop helpers (unified dragState + root container resolution)
  const getVisibleRootCardRects = () => {
    const container = layerListRef.current;
    if (!container) return [];
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-root-layer-id]'));
    return nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return {
        id: node.dataset.rootLayerId || '',
        isGroup: node.dataset.isGroup === 'true',
        top: rect.top,
        height: rect.height,
      };
    });
  };

  const getActiveDragSourceIds = (fallbackDataTransfer?: DataTransfer | null): string[] => {
    const refIds = dragStateRef.current?.sourceIds;
    if (refIds && refIds.length > 0) return refIds;
    if (dragStateRef.current?.sourceId) return [dragStateRef.current.sourceId];
    if (fallbackDataTransfer) {
      const rawJson = fallbackDataTransfer.getData('application/x-camaleon-layers');
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.filter((id): id is string => typeof id === 'string');
          }
        } catch {
          // ignore malformed payload
        }
      }
      const single = fallbackDataTransfer.getData('text/plain');
      if (single) return [single];
    }
    return [];
  };

  const commitLayerReorder = (
    sourceIds: string[],
    targetId: string,
    position: LayerDropPosition,
    isCopy = false
  ) => {
    const validIds = isCopy
      ? sourceIds.filter(Boolean)
      : sourceIds.filter(id => Boolean(id) && id !== targetId);
    if (validIds.length === 0 || !targetId) return;
    if (isCopy && onDuplicateAndReorderLayers) {
      onDuplicateAndReorderLayers(
        validIds.length === 1 ? validIds[0] : validIds,
        targetId,
        position
      );
      return;
    }
    if (onReorderLayers) {
      onReorderLayers(validIds.length === 1 ? validIds[0] : validIds, targetId, position);
    } else if (position === 'inside-folder') {
      for (const sid of validIds) {
        onSetLayerParent(sid, targetId);
      }
    }
  };

  const handleMaskDragStart = (e: React.DragEvent, sourceLayerId: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('application/x-camaleon-mask', sourceLayerId);
    e.dataTransfer.effectAllowed = 'copy';
    draggedMaskSourceIdRef.current = sourceLayerId;
    setDraggedMaskSourceId(sourceLayerId);
    setDragState(null);
    dragStateRef.current = null;
  };

  const isSmartFilterDragActive = (dt?: DataTransfer | null): boolean =>
    Boolean(smartFilterDragRef.current || dt?.types.includes('application/x-camaleon-smart-filter'));

  const resolveSmartFilterDragInfo = (dt?: DataTransfer | null): SmartFilterDragInfo | null => {
    if (smartFilterDragRef.current) return smartFilterDragRef.current;
    if (!dt) return null;
    return parseSmartFilterDragData(
      dt.getData('application/x-camaleon-smart-filter'),
      dt.getData('application/x-camaleon-smart-filter-id')
    );
  };

  const handleEyeMouseDown = (e: React.MouseEvent, targetLayer: Layer) => {
    if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const targetVisible = !targetLayer.visible;
    eyeScrubRef.current = {
      active: true,
      targetVisible,
      visitedIds: new Set([targetLayer.id]),
      toggledCount: 1,
      lastX: e.clientX,
      lastY: e.clientY,
      suppressNextClickId: targetLayer.id,
    };
    onUpdateLayer(targetLayer.id, { visible: targetVisible }, null);
  };

  const handleEyeMouseEnter = (targetLayer: Layer) => {
    const scrub = eyeScrubRef.current;
    if (!scrub || !scrub.active || scrub.visitedIds.has(targetLayer.id) || hiddenClips.has(targetLayer.id)) return;
    scrub.visitedIds.add(targetLayer.id);
    if (targetLayer.visible !== scrub.targetVisible) {
      scrub.toggledCount += 1;
      onUpdateLayer(targetLayer.id, { visible: scrub.targetVisible }, null);
    }
  };

  const handleRenameInputMouseDown = (e: React.MouseEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const inp = e.currentTarget;
    if (
      e.button === 0 &&
      e.detail === 1 &&
      !e.shiftKey &&
      (inp.selectionEnd ?? 0) > (inp.selectionStart ?? 0)
    ) {
      // Collapse prior selection before browser default mousedown runs so dragging
      // across already-highlighted text starts a substring selection instead of text-DnD.
      inp.setSelectionRange(0, 0);
    }
  };

  const handleDragStart = (e: React.DragEvent, layerId: string) => {
    if (editingId === layerId) {
      e.preventDefault();
      return;
    }
    // If dragging any member of a multi-selection, carry all selected layers together (locked or unlocked)
    const multiIds =
      currentSelectedIds.includes(layerId) && currentSelectedIds.length > 1
        ? currentSelectedIds.filter(id => layers.some(l => l.id === id))
        : [layerId];
    const sourceIds = multiIds.length > 0 ? multiIds : [layerId];
    const isCopy = Boolean(e.altKey || isAltPressedRef.current);

    e.dataTransfer.setData('text/plain', layerId);
    e.dataTransfer.setData('application/x-camaleon-layers', JSON.stringify(sourceIds));
    e.dataTransfer.effectAllowed = 'copyMove';
    const initial: LayerDragReorderState = {
      sourceId: layerId,
      sourceIds,
      targetId: null,
      position: null,
      isCopy,
    };
    dragStateRef.current = initial;
    setDragState(initial);
  };

  const handleDragEnd = () => {
    dragStateRef.current = null;
    setDragState(null);
    draggedMaskSourceIdRef.current = null;
    setDraggedMaskSourceId(null);
    setMaskDropTargetId(null);
    smartFilterDragRef.current = null;
    setSmartFilterDropTargetId(null);
  };

  const handleRootListDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      e.dataTransfer.dropEffect = 'none';
      setSmartFilterDropTargetId(null);
      return;
    }
    if (draggedMaskSourceIdRef.current || e.dataTransfer.types.includes('application/x-camaleon-mask')) {
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';

    const sourceId = dragStateRef.current?.sourceId;
    const sourceIds = getActiveDragSourceIds();
    if (!sourceId || sourceIds.length === 0) return;

    // Gentle edge auto-scroll when dragging near top/bottom of list
    const container = layerListRef.current;
    if (container) {
      const cRect = container.getBoundingClientRect();
      if (e.clientY < cRect.top + 24) {
        container.scrollTop = Math.max(0, container.scrollTop - 10);
      } else if (e.clientY > cRect.bottom - 24) {
        container.scrollTop += 10;
      }
    }

    const rootCards = getVisibleRootCardRects();
    const resolved = resolveRootDropTarget({
      clientY: e.clientY,
      draggedLayerId: sourceId,
      draggedLayerIds: sourceIds,
      rootCards,
      layers,
      allowSelfTarget: isCopy,
    });

    if (resolved) {
      const next: LayerDragReorderState = {
        sourceId,
        sourceIds,
        targetId: resolved.targetId,
        position: resolved.position,
        isCopy,
      };
      dragStateRef.current = next;
      setDragState(prev =>
        prev &&
        prev.sourceId === next.sourceId &&
        prev.targetId === next.targetId &&
        prev.position === next.position &&
        Boolean(prev.isCopy) === isCopy &&
        (prev.sourceIds?.length || 1) === sourceIds.length
          ? prev
          : next
      );
    }
  };

  const handleRootListDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      handleDragEnd();
      return;
    }
    if (draggedMaskSourceIdRef.current || e.dataTransfer.types.includes('application/x-camaleon-mask')) {
      handleDragEnd();
      return;
    }
    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    const sourceIds = getActiveDragSourceIds(e.dataTransfer);
    const primarySourceId = dragStateRef.current?.sourceId || sourceIds[0];
    if (!primarySourceId || sourceIds.length === 0) {
      handleDragEnd();
      return;
    }

    let targetId = dragStateRef.current?.targetId ?? null;
    let position = dragStateRef.current?.position ?? null;

    if (!targetId || !position) {
      const resolved = resolveRootDropTarget({
        clientY: e.clientY,
        draggedLayerId: primarySourceId,
        draggedLayerIds: sourceIds,
        rootCards: getVisibleRootCardRects(),
        layers,
        allowSelfTarget: isCopy,
      });
      if (resolved) {
        targetId = resolved.targetId;
        position = resolved.position;
      }
    }

    if (targetId && position && (isCopy || !sourceIds.includes(targetId))) {
      commitLayerReorder(sourceIds, targetId, position, isCopy);
    }
    handleDragEnd();
  };

  const handleDragOver = (e: React.DragEvent, targetLayer: Layer) => {
    e.preventDefault();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      const info = resolveSmartFilterDragInfo(e.dataTransfer);
      const isAltCopy = Boolean(e.altKey || isAltPressedRef.current || info?.startedWithAlt);
      const canDropHere = Boolean(
        info &&
          isAltCopy &&
          info.sourceLayerId !== targetLayer.id &&
          canLayerReceiveSmartFilters(targetLayer)
      );
      e.dataTransfer.dropEffect = canDropHere ? 'copy' : 'none';
      setSmartFilterDropTargetId(canDropHere ? targetLayer.id : null);
      return;
    }
    const maskSourceId = draggedMaskSourceIdRef.current || e.dataTransfer.getData('application/x-camaleon-mask');
    if (maskSourceId || e.dataTransfer.types.includes('application/x-camaleon-mask')) {
      e.dataTransfer.dropEffect = 'copy';
      if (canLayerHaveMask(targetLayer) && targetLayer.id !== maskSourceId) {
        setMaskDropTargetId(targetLayer.id);
      }
      return;
    }
    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';

    const sourceId = dragStateRef.current?.sourceId;
    const sourceIds = getActiveDragSourceIds();
    if (!sourceId || sourceIds.length === 0) return;

    // If hovering a root card, let root-space resolution handle smooth wide edges & gaps
    if (!targetLayer.parentId) {
      handleRootListDragOver(e);
      return;
    }

    if (!isCopy && sourceIds.includes(targetLayer.id)) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const nextPosition: LayerDropPosition = offsetY < rect.height / 2 ? 'above' : 'below';
    const next: LayerDragReorderState = {
      sourceId,
      sourceIds,
      targetId: targetLayer.id,
      position: nextPosition,
      isCopy,
    };
    dragStateRef.current = next;
    setDragState(prev =>
      prev &&
      prev.sourceId === next.sourceId &&
      prev.targetId === next.targetId &&
      prev.position === next.position &&
      Boolean(prev.isCopy) === isCopy
        ? prev
        : next
    );
  };

  const handleDrop = (e: React.DragEvent, targetLayer: Layer) => {
    e.preventDefault();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      const info = resolveSmartFilterDragInfo(e.dataTransfer);
      const isAltCopy = Boolean(e.altKey || isAltPressedRef.current || info?.startedWithAlt);
      if (
        info &&
        isAltCopy &&
        info.sourceLayerId !== targetLayer.id &&
        canLayerReceiveSmartFilters(targetLayer)
      ) {
        onCopySmartFilterToLayer?.(
          info.sourceLayerId,
          info.kind === 'single' ? info.filterId : null,
          targetLayer.id
        );
      }
      handleDragEnd();
      return;
    }
    const maskSourceId = draggedMaskSourceIdRef.current || e.dataTransfer.getData('application/x-camaleon-mask');
    if (maskSourceId) {
      if (maskSourceId !== targetLayer.id && canLayerHaveMask(targetLayer)) {
        onCopyMaskToLayer?.(maskSourceId, targetLayer.id);
      }
      handleDragEnd();
      return;
    }

    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    const sourceIds = getActiveDragSourceIds(e.dataTransfer);
    const resolvedPos = dragStateRef.current?.position;
    const resolvedTarget = dragStateRef.current?.targetId;

    if (sourceIds.length === 0) {
      handleDragEnd();
      return;
    }

    const finalTargetId = resolvedTarget || targetLayer.id;
    const finalPos = resolvedPos || 'above';

    if (isCopy || !sourceIds.includes(finalTargetId)) {
      commitLayerReorder(sourceIds, finalTargetId, finalPos, isCopy);
    }
    handleDragEnd();
  };

  const handleChildrenContainerDragOver = (
    e: React.DragEvent,
    parentFolder: Layer,
    children: Layer[]
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      e.dataTransfer.dropEffect = 'none';
      setSmartFilterDropTargetId(null);
      return;
    }
    if (draggedMaskSourceIdRef.current || e.dataTransfer.types.includes('application/x-camaleon-mask')) {
      e.dataTransfer.dropEffect = 'copy';
      if (canLayerHaveMask(parentFolder) && parentFolder.id !== draggedMaskSourceIdRef.current) {
        setMaskDropTargetId(parentFolder.id);
      }
      return;
    }
    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';

    const sourceId = dragStateRef.current?.sourceId;
    const sourceIds = getActiveDragSourceIds();
    if (!sourceId || sourceIds.length === 0 || children.length === 0) return;

    const container = e.currentTarget as HTMLElement;
    const childCards = Array.from(container.querySelectorAll<HTMLElement>('[data-layer-id]'));
    if (childCards.length === 0) return;

    const mouseY = e.clientY;
    let closestChildId: string | null = null;
    let closestDist = Infinity;
    let pos: 'above' | 'below' = 'above';

    for (const card of childCards) {
      const cid = card.dataset.layerId || '';
      if (!cid || (!isCopy && sourceIds.includes(cid))) continue;
      const rect = card.getBoundingClientRect();
      const cardMidY = rect.top + rect.height / 2;
      const dist = Math.abs(mouseY - cardMidY);

      if (dist < closestDist) {
        closestDist = dist;
        closestChildId = cid;
        pos = mouseY < cardMidY ? 'above' : 'below';
      }
    }

    if (!closestChildId) {
      // All children in this folder are being dragged together
      const next: LayerDragReorderState = {
        sourceId,
        sourceIds,
        targetId: parentFolder.id,
        position: 'inside-folder',
        isCopy,
      };
      dragStateRef.current = next;
      setDragState(next);
      return;
    }

    const next: LayerDragReorderState = {
      sourceId,
      sourceIds,
      targetId: closestChildId,
      position: pos,
      isCopy,
    };
    dragStateRef.current = next;
    setDragState(prev =>
      prev &&
      prev.sourceId === next.sourceId &&
      prev.targetId === next.targetId &&
      prev.position === next.position &&
      Boolean(prev.isCopy) === isCopy
        ? prev
        : next
    );
  };

  const handleChildrenContainerDrop = (
    e: React.DragEvent,
    parentFolder: Layer,
    children: Layer[]
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSmartFilterDragActive(e.dataTransfer)) {
      handleDragEnd();
      return;
    }
    const maskSourceId = draggedMaskSourceIdRef.current || e.dataTransfer.getData('application/x-camaleon-mask');
    if (maskSourceId) {
      if (maskSourceId !== parentFolder.id && canLayerHaveMask(parentFolder)) {
        onCopyMaskToLayer?.(maskSourceId, parentFolder.id);
      }
      handleDragEnd();
      return;
    }
    const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
    const sourceIds = getActiveDragSourceIds(e.dataTransfer);
    const targetId = dragStateRef.current?.targetId;
    const pos = dragStateRef.current?.position;

    if (sourceIds.length === 0 || !targetId || !pos) {
      handleDragEnd();
      return;
    }

    const targetChild = children.find(c => c.id === targetId);
    if (targetChild && (isCopy || !sourceIds.includes(targetChild.id))) {
      commitLayerReorder(sourceIds, targetChild.id, pos, isCopy);
    } else if (isCopy || !sourceIds.includes(parentFolder.id)) {
      commitLayerReorder(sourceIds, parentFolder.id, 'inside-folder', isCopy);
    }
    handleDragEnd();
  };

  const { layerById, rootLayers, visualRootLayers, childrenByParentId } = useMemo(() => {
    const byId = new Map<string, Layer>();
    const roots: Layer[] = [];
    const byParent = new Map<string, Layer[]>();

    for (const l of layers) {
      byId.set(l.id, l);
      if (!l.parentId) {
        roots.push(l);
      } else {
        const list = byParent.get(l.parentId);
        if (list) {
          list.push(l);
        } else {
          byParent.set(l.parentId, [l]);
        }
      }
    }

    return {
      layerById: byId,
      rootLayers: roots,
      visualRootLayers: roots.slice().reverse(),
      childrenByParentId: byParent,
    };
  }, [layers]);

  const renderTransform = (layer: Layer) => {
    if (layer.type !== 'smart_object' || !layer.smartTransform) return null;
    const enabled = layer.smartTransform.enabled;
    return (
      <div className="flex items-center gap-2 pl-9 pr-3 py-1 text-[11px] text-neutral-300"
        onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
        <button type="button" data-testid="smart-transform-toggle" disabled={layer.locked}
          aria-pressed={enabled} aria-label={enabled ? tr('Ocultar transformación', 'Hide transform') : tr('Mostrar transformación', 'Show transform')}
          onClick={() => onSmartTransform?.(layer.id, 'toggle')}>
          {enabled ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
        <button type="button" data-testid="smart-transform-edit" disabled={layer.locked}
          className="flex-1 text-left hover:underline" onClick={() => onSmartTransform?.(layer.id, 'edit')}>
          {tr('Transformación libre', 'Free transform')}
        </button>
        <button type="button" data-testid="smart-transform-remove" disabled={layer.locked}
          title={tr('Revertir transformación', 'Revert transform')} onClick={() => onSmartTransform?.(layer.id, 'remove')}>
          <Trash2 size={13} />
        </button>
      </div>
    );
  };

  const renderThumbnails = (layer: Layer, isRowSelected: boolean) => (
    <LayerThumbnailStrip
      layer={layer}
      isRowSelected={isRowSelected}
      activeEditTarget={activeEditTarget}
      draggedMaskSourceId={draggedMaskSourceId}
      onSelectLayer={onSelectLayer}
      onToggleMaskLink={onToggleMaskLink}
      onToggleMaskEnabled={onToggleMaskEnabled}
      onToggleMaskPreview={onToggleMaskPreview}
      onSelectPixelsFromThumbnail={onSelectPixelsFromThumbnail}
      onMaskDragStart={handleMaskDragStart}
      onDragEnd={handleDragEnd}
      onOpenEditSmartObject={onOpenEditSmartObject}
      onOpenGradientEditor={onOpenGradientEditor}
    />
  );

  const handleCreateEmptyLayer = () => {
    if (onAddEmptyLayer) {
      onAddEmptyLayer();
    } else if (onAddLayer) {
      onAddLayer('empty');
    }
  };

  const handleCreateFolder = () => {
    if (onAddFolder) {
      onAddFolder();
    } else if (onAddLayer) {
      onAddLayer('group');
    }
  };

  return (
    <div
      data-panel-overlay={overlay.kind}
      className="flex flex-col h-full bg-neutral-900 text-neutral-200 text-xs select-none"
    >
      {activeLayer && (
        <LayersHeaderControls
          activeLayer={activeLayer}
          supportsAdvancedBlend={supportsAdvancedBlend}
          isEditingOpacity={isEditingOpacity}
          opacityInputStr={opacityInputStr}
          showOpacitySlider={showOpacitySlider}
          isDraggingOpacityRef={isDraggingOpacityRef}
          onSetIsEditingOpacity={setIsEditingOpacity}
          onSetOpacityInputStr={setOpacityInputStr}
          onToggleOpacitySlider={() => dispatchOverlay({ type: 'TOGGLE_OPACITY_SLIDER' })}
          onUpdateLayer={onUpdateLayer}
          onCommitHistory={onCommitHistory}
          onHeaderDragOver={e => {
            if (!dragStateRef.current?.sourceId) return;
            e.preventDefault();
            const isCopy = Boolean(e.altKey || isAltPressedRef.current || dragStateRef.current?.isCopy);
            e.dataTransfer.dropEffect = isCopy ? 'copy' : 'move';
            const sourceIds = getActiveDragSourceIds();
            const topRoot = rootLayers
              .slice()
              .reverse()
              .find(l => isCopy || !sourceIds.includes(l.id));
            if (topRoot && dragStateRef.current) {
              const next: LayerDragReorderState = {
                sourceId: dragStateRef.current.sourceId,
                sourceIds,
                targetId: topRoot.id,
                position: 'above',
                isCopy,
              };
              dragStateRef.current = next;
              setDragState(next);
            }
          }}
          onHeaderDrop={e => {
            if (!dragStateRef.current?.sourceId) return;
            handleRootListDrop(e);
          }}
        />
      )}

      {/* Layer List with Folders & Drag-and-Drop - Compact & Fluid Interface */}
      <div
        ref={layerListRef}
        data-testid="layers-list-container"
        className="flex-1 overflow-y-auto px-1.5 py-2 space-y-1 relative"
        onDragOver={handleRootListDragOver}
        onDrop={handleRootListDrop}
        onMouseLeave={() => setAltBoundaryUpperId(null)}
      >
        {visualRootLayers.map((layer, vIdx, visualRoots) => {
            const isGroup = layer.type === 'group';
            const customFolderColor = isGroup ? normalizeFolderColor(layer.folderColor) : undefined;
            const folderAccent = isGroup ? customFolderColor || DEFAULT_FOLDER_COLOR : undefined;
            const isSelected = currentSelectedIds.includes(layer.id);
            const children = childrenByParentId.get(layer.id) || [];
            const isClipped = Boolean(layer.clippingMask);
            const isClippingBase = isClippingBaseLayer(layers, layer.id);
            const hasStyles = hasAnyLayerStyleConfigured(layer.layerStyles);
            const visualAbove = vIdx > 0 ? visualRoots[vIdx - 1] : null;
            const visualBelow = vIdx < visualRoots.length - 1 ? visualRoots[vIdx + 1] : null;
            const canToggleBottomBoundary = Boolean(visualBelow && canLayerBeClipped(layers, layer.id));

            const isCurrentDragOver = dragOverLayerId === layer.id;
            const isInsideFolderTarget = isCurrentDragOver && dragPosition === 'inside-folder' && isGroup;
            const draggedFromThisFolderCount =
              draggedLayerIds.length === 0
                ? 0
                : draggedLayerIds.filter(did => layerById.get(did)?.parentId === layer.id).length;
            const isDraggingThisFolderChild = draggedFromThisFolderCount > 0;

            return (
              <div key={layer.id} className="relative space-y-1">
                {/* Extraction dropzone when dragging one or multiple children of this group */}
                {isGroup && isDraggingThisFolderChild && (
                  <div
                    data-testid={`extract-from-folder-${layer.id}`}
                    onDragOver={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      const sourceId = dragStateRef.current?.sourceId;
                      if (!sourceId) return;
                      const next: LayerDragReorderState = {
                        sourceId,
                        sourceIds: getActiveDragSourceIds(),
                        targetId: layer.id,
                        position: 'above',
                      };
                      dragStateRef.current = next;
                      setDragState(next);
                    }}
                    onDrop={e => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleDrop(e, layer);
                    }}
                    className={`py-1 px-3 rounded-lg border-2 border-dashed flex items-center justify-center gap-1.5 transition select-none ${
                      isCurrentDragOver && dragPosition === 'above'
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/25 text-white ring-2 ring-[var(--camaleon-accent)] shadow-lg'
                        : 'border-[var(--camaleon-accent)]/60 bg-[var(--camaleon-accent)]/10 text-[var(--camaleon-accent)]'
                    }`}
                  >
                    <span className="text-[11px] font-semibold tracking-wide">
                      {draggedFromThisFolderCount > 1
                        ? tr(
                            `⇡ Soltar aquí para extraer (${draggedFromThisFolderCount} capas) de la carpeta`,
                            `⇡ Drop here to extract (${draggedFromThisFolderCount} layers) from folder`
                          )
                        : tr('⇡ Soltar aquí para extraer de la carpeta', '⇡ Drop here to extract from folder')}
                    </span>
                  </div>
                )}

                {/* Main Layer or Folder Card (zero-layout-shift insertion indicators) */}
                <div
                  data-layer-id={layer.id}
                  data-root-layer-id={layer.id}
                  data-is-group={isGroup ? 'true' : 'false'}
                  data-clipping-mask={isClipped ? 'true' : undefined}
                  data-clipping-base={isClippingBase ? 'true' : undefined}
                  draggable={editingId !== layer.id}
                  onDragStart={e => handleDragStart(e, layer.id)}
                  onDragEnd={handleDragEnd}
                  onDragOver={e => {
                    e.stopPropagation();
                    handleDragOver(e, layer);
                  }}
                  onDrop={e => {
                    e.stopPropagation();
                    handleDrop(e, layer);
                  }}
                  onMouseMove={e => {
                    if (e.altKey && !isAltPressedRef.current) {
                      isAltPressedRef.current = true;
                      setIsAltPressed(true);
                    } else if (!e.altKey && !isAltPressed) {
                      if (altBoundaryUpperId) setAltBoundaryUpperId(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relY = e.clientY - rect.top;
                    if (relY <= 10 && visualAbove && canLayerBeClipped(layers, visualAbove.id)) {
                      setAltBoundaryUpperId(visualAbove.id);
                    } else if (rect.bottom - e.clientY <= 10 && canToggleBottomBoundary) {
                      setAltBoundaryUpperId(layer.id);
                    } else if (altBoundaryUpperId) {
                      setAltBoundaryUpperId(null);
                    }
                  }}
                  onClick={e => {
                    if (editingId === layer.id) return;
                    if (e.altKey) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const relY = e.clientY - rect.top;
                      const boundaryTargetId =
                        relY <= 10 && visualAbove && canLayerBeClipped(layers, visualAbove.id)
                          ? visualAbove.id
                          : rect.bottom - e.clientY <= 10 && canToggleBottomBoundary
                          ? layer.id
                          : altBoundaryUpperId;
                      if (boundaryTargetId) {
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleClippingMask?.(boundaryTargetId);
                        return;
                      }
                    }
                    onSelectLayer(layer.id, { ctrlKey: e.ctrlKey || e.metaKey, shiftKey: e.shiftKey });
                  }}
                  onContextMenu={e => handleContextMenu(e, layer)}
                  style={{
                    ...(customFolderColor
                      ? {
                          borderLeftWidth: 3,
                          borderLeftColor: customFolderColor,
                          backgroundColor: isSelected ? undefined : `${customFolderColor}14`,
                        }
                      : {}),
                    ...(altBoundaryUpperId &&
                    (altBoundaryUpperId === layer.id || altBoundaryUpperId === visualAbove?.id)
                      ? {
                          cursor: layers.find(l => l.id === altBoundaryUpperId)?.clippingMask
                            ? UNCLIP_CURSOR
                            : CLIP_CURSOR,
                        }
                      : {}),
                  }}
                  className={`group relative flex items-center justify-between px-1.5 py-1 rounded-md border cursor-pointer transition ${
                    editingId === layer.id ? '' : 'select-none'
                  } ${
                    isClipped ? 'ml-4' : ''
                  } ${
                    smartFilterDropTargetId === layer.id
                      ? 'border-2 border-purple-400 bg-purple-500/20 ring-2 ring-purple-400/70'
                      : maskDropTargetId === layer.id
                      ? 'border-2 border-cyan-400 bg-cyan-500/20 ring-2 ring-cyan-400/70'
                      : isInsideFolderTarget
                      ? 'border-2 border-amber-400 bg-amber-500/25 ring-2 ring-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.5)]'
                      : isGroup && isDraggingThisFolderChild && isCurrentDragOver && dragPosition === 'above'
                      ? 'border-2 border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)]'
                      : isSelected
                      ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-white shadow-sm ring-1 ring-[var(--camaleon-accent)]/40'
                      : isGroup
                      ? 'bg-neutral-900/90 border-neutral-700/80 hover:bg-neutral-800/80 text-neutral-200'
                      : layer.type === 'empty'
                      ? 'bg-neutral-900/50 border-dashed border-neutral-800 hover:bg-neutral-800/50 text-neutral-400'
                      : 'bg-neutral-900 border-neutral-800 hover:bg-neutral-800/60 text-neutral-300'
                  } ${draggedLayerIds.includes(layer.id) ? 'opacity-40 border-dashed border-neutral-500' : ''}`}
                >
                  <div className="flex items-center gap-1 min-w-0 flex-1 mr-1">
                    <div
                      className="text-neutral-600 group-hover:text-neutral-400 cursor-grab active:cursor-grabbing p-0.5 shrink-0"
                      title={tr('Arrastrar para reordenar', 'Drag to reorder')}
                    >
                      <GripVertical className="w-3 h-3" />
                    </div>

                    {isClipped && (
                      <CornerDownRight
                        className="w-3 h-3 text-[var(--camaleon-accent)] shrink-0"
                        aria-label={tr('Acoplada como máscara de recorte', 'Clipped as clipping mask')}
                      />
                    )}

                    {isGroup && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          toggleFolderCollapse(layer.id);
                        }}
                        aria-expanded={!layer.collapsed}
                        aria-label={
                          layer.collapsed
                            ? tr(`Expandir carpeta ${layer.name}`, `Expand folder ${layer.name}`)
                            : tr(`Colapsar carpeta ${layer.name}`, `Collapse folder ${layer.name}`)
                        }
                        className="text-neutral-400 hover:text-white transition p-0.5 shrink-0"
                        title={
                          layer.collapsed
                            ? tr('Expandir carpeta', 'Expand folder')
                            : tr('Colapsar carpeta', 'Collapse folder')
                        }
                      >
                        {layer.collapsed ? (
                          <ChevronRight className="w-3 h-3" style={{ color: folderAccent }} />
                        ) : (
                          <ChevronDown className="w-3 h-3" style={{ color: folderAccent }} />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      draggable={false}
                      data-testid={`layer-eye-${layer.id}`}
                      data-eye-layer-id={layer.id} disabled={hiddenClips.has(layer.id)}
                      onMouseDown={e => handleEyeMouseDown(e, layer)}
                      onMouseEnter={() => handleEyeMouseEnter(layer)}
                      onDragStart={e => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={e => {
                        e.stopPropagation();
                        if (suppressEyeClickIdRef.current === layer.id) {
                          suppressEyeClickIdRef.current = null;
                          return;
                        }
                        onToggleVisibility(layer.id, { altKey: e.altKey });
                      }}
                      className="text-neutral-400 hover:text-white transition p-0.5 shrink-0"
                      title={
                        layer.visible && !hiddenClips.has(layer.id)
                          ? tr(
                              'Clic o arrastrar: ocultar | Alt+Clic: aislar esta capa',
                              'Click or drag: hide | Alt+Click: isolate this layer'
                            )
                          : tr(
                              'Clic o arrastrar: mostrar | Alt+Clic: aislar esta capa',
                              'Click or drag: show | Alt+Click: isolate this layer'
                            )
                      }
                      aria-label={
                        layer.visible && !hiddenClips.has(layer.id)
                          ? tr(`Ocultar ${layer.name}`, `Hide ${layer.name}`)
                          : tr(`Mostrar ${layer.name}`, `Show ${layer.name}`)
                      }
                    >
                      {layer.visible && !hiddenClips.has(layer.id) ? (
                        <Eye className="w-3 h-3 text-neutral-300" />
                      ) : (
                        <EyeOff className="w-3 h-3 text-neutral-600" />
                      )}
                    </button>

                    {renderThumbnails(layer, isSelected)}

                    {editingId === layer.id ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        autoFocus
                        draggable={false}
                        data-testid={`layer-rename-input-${layer.id}`}
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onBlur={() => handleFinishRename(layer.id)}
                        onKeyDown={e => {
                          e.stopPropagation();
                          if (e.key === 'Enter') handleFinishRename(layer.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        onMouseDown={handleRenameInputMouseDown}
                        onPointerDown={e => e.stopPropagation()}
                        onMouseUp={e => e.stopPropagation()}
                        onDragStart={e => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={e => e.stopPropagation()}
                        onDoubleClick={e => e.stopPropagation()}
                        className="bg-neutral-800 px-1.5 py-0.5 rounded text-[11px] text-white border border-[var(--camaleon-accent)] outline-none flex-1 min-w-[80px] select-text cursor-text selection:bg-[var(--camaleon-selection)] selection:text-[var(--camaleon-selection-contrast)]"
                      />
                    ) : (
                      <span
                        onDoubleClick={e => {
                          e.stopPropagation();
                          handleStartRename(layer);
                        }}
                        style={isGroup ? { color: folderAccent } : undefined}
                        className={`truncate text-[11px] cursor-text ${
                          isGroup
                            ? 'font-semibold'
                            : layer.type === 'smart_object'
                            ? 'font-medium text-purple-300'
                            : layer.type === 'empty'
                            ? 'italic text-neutral-400'
                            : 'font-medium'
                        } ${isClippingBase ? 'underline decoration-[var(--camaleon-accent)] decoration-2 underline-offset-2' : ''}`}
                        title={
                          isClippingBase
                            ? tr(
                                'Base de máscara de recorte · Doble clic para renombrar | Clic derecho para opciones',
                                'Clipping mask base · Double-click to rename | Right-click for options'
                              )
                            : tr(
                                'Doble clic para renombrar | Clic derecho para opciones',
                                'Double-click to rename | Right-click for options'
                              )
                        }
                      >
                        {layer.name}
                        {layer.technicalMapMeta && (
                          <span
                            className="text-[11px] bg-cyan-950/80 text-cyan-300 border border-cyan-700/50 px-1 py-0.2 rounded ml-1 font-mono"
                            title={tr(
                              `Mapa técnico PBR (${layer.technicalMapMeta.bitDepth}-bit)`,
                              `PBR technical map (${layer.technicalMapMeta.bitDepth}-bit)`
                            )}
                          >
                            {layer.technicalMapMeta.bitDepth === 16 ? 'PBR·16b' : 'PBR'}
                          </span>
                        )}
                        {isGroup && (
                          <span className="text-[11px] text-neutral-500 ml-1 font-normal">
                            ({children.length})
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Right side fx badge + Smart Filters collapse chevron + lock toggle */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    {hasStyles && (
                      <button
                        type="button"
                        data-testid={`layer-fx-badge-${layer.id}`}
                        onClick={e => {
                          e.stopPropagation();
                          onOpenLayerStyles?.(layer.id);
                        }}
                        title={tr('Editar estilos de capa (fx)', 'Edit layer styles (fx)')}
                        aria-label={tr(`Editar estilos de capa ${layer.name}`, `Edit layer styles ${layer.name}`)}
                        className={`px-1 py-0.5 rounded text-[11px] font-bold italic leading-none border transition shrink-0 ${
                          layer.layerStyles?.enabled !== false
                            ? 'bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] border-[var(--camaleon-accent)]/50 hover:bg-[var(--camaleon-accent)]/25'
                            : 'bg-neutral-800 text-neutral-500 border-neutral-700 hover:text-neutral-300'
                        }`}
                      >
                        fx
                      </button>
                    )}
                    {layer.type === 'smart_object' &&
                      ((layer.smartFilters?.length ?? 0) > 0 || Boolean(layer.smartFiltersMask)) && (
                        <button
                          type="button"
                          data-testid={`sf-collapse-${layer.id}`}
                          onClick={e => {
                            e.stopPropagation();
                            onToggleSmartFiltersCollapsed?.(layer.id);
                          }}
                          title={
                            layer.smartFiltersCollapsed
                              ? tr(
                                  'Desplegar Filtros inteligentes y máscara de filtros',
                                  'Expand Smart Filters and filter mask'
                                )
                              : tr(
                                  'Plegar Filtros inteligentes y máscara de filtros',
                                  'Collapse Smart Filters and filter mask'
                                )
                          }
                          aria-label={
                            layer.smartFiltersCollapsed
                              ? tr('Expandir Filtros inteligentes', 'Expand Smart Filters')
                              : tr('Contraer Filtros inteligentes', 'Collapse Smart Filters')
                          }
                          className="p-0.5 text-purple-400 hover:text-purple-200 transition"
                        >
                          {layer.smartFiltersCollapsed ? (
                            <ChevronRight className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        onToggleLock(layer.id);
                      }}
                      className="p-0.5 text-neutral-500 hover:text-white transition"
                      title={layer.locked ? tr('Desbloquear', 'Unlock') : tr('Bloquear', 'Lock')}
                      aria-label={
                        layer.locked
                          ? tr(`Desbloquear ${layer.name}`, `Unlock ${layer.name}`)
                          : tr(`Bloquear ${layer.name}`, `Lock ${layer.name}`)
                      }
                    >
                      {layer.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                  {/* Zero-shift Insertion Indicator Above */}
                  {isCurrentDragOver && dragPosition === 'above' && !isDraggingThisFolderChild && (
                    <div className="absolute -top-1 left-0 right-0 h-1 bg-[var(--camaleon-accent)] rounded-full shadow-[0_0_8px_var(--camaleon-accent)] flex items-center justify-between px-0.5 pointer-events-none z-20">
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                    </div>
                  )}

                  {/* Zero-shift Insertion Indicator Below */}
                  {isCurrentDragOver && dragPosition === 'below' && (
                    <div className="absolute -bottom-1 left-0 right-0 h-1 bg-[var(--camaleon-accent)] rounded-full shadow-[0_0_8px_var(--camaleon-accent)] flex items-center justify-between px-0.5 pointer-events-none z-20">
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      <div className="w-1.5 h-1.5 rounded-full bg-white" />
                    </div>
                  )}

                  {/* Alt+Hover Clipping Mask Boundary Indicator & Hit-zone */}
                  {isAltPressed && !dragState && canToggleBottomBoundary && (
                    <div
                      data-testid={`clipping-boundary-${layer.id}`}
                      onMouseEnter={() => setAltBoundaryUpperId(layer.id)}
                      onMouseLeave={() => setAltBoundaryUpperId(prev => (prev === layer.id ? null : prev))}
                      onClick={e => {
                        if (!e.altKey) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onToggleClippingMask?.(layer.id);
                      }}
                      className="absolute -bottom-2 left-2 right-2 h-3 flex items-center justify-center z-30"
                      style={{ cursor: isClipped ? UNCLIP_CURSOR : CLIP_CURSOR }}
                      title={
                        isClipped
                          ? tr('Alt+Clic: soltar máscara de recorte', 'Alt+Click: release clipping mask')
                          : tr('Alt+Clic: crear máscara de recorte', 'Alt+Click: create clipping mask')
                      }
                    >
                      {altBoundaryUpperId === layer.id && (
                        <div
                          data-testid="clipping-boundary-indicator"
                          className="w-full h-0.5 bg-[var(--camaleon-accent)] shadow-[0_0_6px_var(--camaleon-accent)] flex items-center justify-center"
                        >
                          <CornerDownRight className="w-3 h-3 text-[var(--camaleon-accent)] bg-neutral-900 rounded px-0.5" />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {renderTransform(layer)}
                {layer.type === 'smart_object' && (
                  <SmartFiltersTree
                    layer={layer}
                    activeLayerId={activeLayerId}
                    activeEditTarget={activeEditTarget}
                    selectedSmartFilterId={selectedSmartFilterId}
                    onSelectSmartFilter={onSelectSmartFilter}
                    onOpenFilterProperties={onOpenFilterProperties}
                    onAddSmartFilter={onAddSmartFilter}
                    onUpdateSmartFilter={onUpdateSmartFilter}
                    onRemoveSmartFilter={onRemoveSmartFilter}
                    onDuplicateSmartFilter={onDuplicateSmartFilter}
                    onCopySmartFilterToLayer={onCopySmartFilterToLayer}
                    onReorderSmartFilters={onReorderSmartFilters}
                    onToggleAllSmartFilters={onToggleAllSmartFilters}
                    onToggleSmartFiltersCollapsed={onToggleSmartFiltersCollapsed}
                    onSelectLayer={onSelectLayer}
                    onAddFilterMask={onAddFilterMask}
                    onToggleFilterMaskLink={onToggleFilterMaskLink}
                    onToggleFilterMaskEnabled={onToggleFilterMaskEnabled}
                    onToggleFilterMaskPreview={onToggleFilterMaskPreview}
                    onSelectPixelsFromThumbnail={onSelectPixelsFromThumbnail}
                    smartFilterDragRef={smartFilterDragRef}
                    onSmartFilterDragStateChange={info => {
                      if (!info) setSmartFilterDropTargetId(null);
                    }}
                    isSmartFilterDropTarget={smartFilterDropTargetId === layer.id}
                    onSmartFilterTreeDragOver={handleDragOver}
                    onSmartFilterTreeDrop={handleDrop}
                  />
                )}

                {/* Folder Children */}
                {isGroup && !layer.collapsed && (
                  <div
                    onDragOver={e => handleChildrenContainerDragOver(e, layer, children)}
                    onDrop={e => handleChildrenContainerDrop(e, layer, children)}
                    style={{ borderLeftColor: `${folderAccent}40` }}
                    className="pl-4 space-y-0.5 border-l-2 ml-2.5 py-0.5"
                  >
                    {children.length === 0 ? (
                      <div
                        onDragOver={e => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragState(prev =>
                            prev ? { ...prev, targetId: layer.id, position: 'inside-folder' } : null
                          );
                        }}
                        onDrop={e => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDrop(e, layer);
                        }}
                        className={`p-1.5 rounded border border-dashed text-center text-[11px] transition ${
                          isInsideFolderTarget
                            ? 'border-amber-400 bg-amber-500/25 text-amber-300 ring-2 ring-amber-400 font-medium'
                            : 'border-neutral-800 bg-neutral-950/30 text-neutral-600'
                        }`}
                      >
                        <span>{tr('Carpeta vacía (soltar aquí para incluir)', 'Empty folder (drop here to include)')}</span>
                      </div>
                    ) : (
                      children
                        .slice()
                        .reverse()
                        .map((child, cIdx, visualChildren) => {
                          const isChildSelected = currentSelectedIds.includes(child.id);
                          const isChildDragOver = dragOverLayerId === child.id;
                          const isChildClipped = Boolean(child.clippingMask);
                          const isChildClippingBase = isClippingBaseLayer(layers, child.id);
                          const hasChildStyles = hasAnyLayerStyleConfigured(child.layerStyles);
                          const childAbove = cIdx > 0 ? visualChildren[cIdx - 1] : null;
                          const childBelow = cIdx < visualChildren.length - 1 ? visualChildren[cIdx + 1] : null;
                          const canChildBottomClip = Boolean(childBelow && canLayerBeClipped(layers, child.id));

                          return (
                            <React.Fragment key={child.id}>
                              <div
                                data-layer-id={child.id}
                                data-clipping-mask={isChildClipped ? 'true' : undefined}
                                data-clipping-base={isChildClippingBase ? 'true' : undefined}
                                draggable={editingId !== child.id}
                                onDragStart={e => handleDragStart(e, child.id)}
                                onDragEnd={handleDragEnd}
                                onDragOver={e => {
                                  e.stopPropagation();
                                  handleDragOver(e, child);
                                }}
                                onDrop={e => {
                                  e.stopPropagation();
                                  handleDrop(e, child);
                                }}
                                onMouseMove={e => {
                                  if (e.altKey && !isAltPressedRef.current) {
                                    isAltPressedRef.current = true;
                                    setIsAltPressed(true);
                                  } else if (!e.altKey && !isAltPressed) {
                                    if (altBoundaryUpperId) setAltBoundaryUpperId(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const relY = e.clientY - rect.top;
                                  if (relY <= 9 && childAbove && canLayerBeClipped(layers, childAbove.id)) {
                                    setAltBoundaryUpperId(childAbove.id);
                                  } else if (rect.bottom - e.clientY <= 9 && canChildBottomClip) {
                                    setAltBoundaryUpperId(child.id);
                                  } else if (altBoundaryUpperId) {
                                    setAltBoundaryUpperId(null);
                                  }
                                }}
                                onClick={e => {
                                  e.stopPropagation();
                                  if (editingId === child.id) return;
                                  if (e.altKey) {
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const relY = e.clientY - rect.top;
                                    const boundaryTargetId =
                                      relY <= 9 && childAbove && canLayerBeClipped(layers, childAbove.id)
                                        ? childAbove.id
                                        : rect.bottom - e.clientY <= 9 && canChildBottomClip
                                        ? child.id
                                        : altBoundaryUpperId;
                                    if (boundaryTargetId) {
                                      e.preventDefault();
                                      onToggleClippingMask?.(boundaryTargetId);
                                      return;
                                    }
                                  }
                                  onSelectLayer(child.id, { ctrlKey: e.ctrlKey || e.metaKey, shiftKey: e.shiftKey });
                                }}
                                onContextMenu={e => handleContextMenu(e, child)}
                                style={
                                  altBoundaryUpperId &&
                                  (altBoundaryUpperId === child.id || altBoundaryUpperId === childAbove?.id)
                                    ? {
                                        cursor: layers.find(l => l.id === altBoundaryUpperId)?.clippingMask
                                          ? UNCLIP_CURSOR
                                          : CLIP_CURSOR,
                                      }
                                    : undefined
                                }
                                className={`group relative flex items-center justify-between px-1.5 py-0.5 rounded border cursor-pointer transition ${
                                  editingId === child.id ? '' : 'select-none'
                                } ${
                                  isChildClipped ? 'ml-4' : ''
                                } ${
                                  smartFilterDropTargetId === child.id
                                    ? 'border-2 border-purple-400 bg-purple-500/20 ring-2 ring-purple-400/70'
                                    : maskDropTargetId === child.id
                                    ? 'border-2 border-cyan-400 bg-cyan-500/20 ring-2 ring-cyan-400/70'
                                    : isChildSelected
                                    ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-white ring-1 ring-[var(--camaleon-accent)]/40'
                                    : child.type === 'empty'
                                    ? 'bg-neutral-900/40 border-dashed border-neutral-800 text-neutral-400 hover:bg-neutral-800/50'
                                    : 'bg-neutral-900/60 border-neutral-800 hover:bg-neutral-800/60 text-neutral-300'
                                } ${draggedLayerIds.includes(child.id) ? 'opacity-40 border-dashed border-neutral-500' : ''}`}
                              >
                                {isChildDragOver && dragPosition === 'above' && (
                                  <div className="absolute -top-1 left-0 right-0 h-1 bg-[var(--camaleon-accent)] rounded-full shadow-[0_0_8px_var(--camaleon-accent)] flex items-center justify-between px-0.5 pointer-events-none z-20">
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                  </div>
                                )}
                                {isChildDragOver && dragPosition === 'below' && (
                                  <div className="absolute -bottom-1 left-0 right-0 h-1 bg-[var(--camaleon-accent)] rounded-full shadow-[0_0_8px_var(--camaleon-accent)] flex items-center justify-between px-0.5 pointer-events-none z-20">
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                    <div className="w-1.5 h-1.5 rounded-full bg-white" />
                                  </div>
                                )}
                                {isAltPressed && !dragState && canChildBottomClip && (
                                  <div
                                    data-testid={`clipping-boundary-${child.id}`}
                                    onMouseEnter={() => setAltBoundaryUpperId(child.id)}
                                    onMouseLeave={() =>
                                      setAltBoundaryUpperId(prev => (prev === child.id ? null : prev))
                                    }
                                    onClick={e => {
                                      if (!e.altKey) return;
                                      e.preventDefault();
                                      e.stopPropagation();
                                      onToggleClippingMask?.(child.id);
                                    }}
                                    className="absolute -bottom-1.5 left-2 right-2 h-2.5 flex items-center justify-center z-30"
                                    style={{ cursor: isChildClipped ? UNCLIP_CURSOR : CLIP_CURSOR }}
                                    title={
                                      isChildClipped
                                        ? tr('Alt+Clic: soltar máscara de recorte', 'Alt+Click: release clipping mask')
                                        : tr('Alt+Clic: crear máscara de recorte', 'Alt+Click: create clipping mask')
                                    }
                                  >
                                    {altBoundaryUpperId === child.id && (
                                      <div
                                        data-testid="clipping-boundary-indicator"
                                        className="w-full h-0.5 bg-[var(--camaleon-accent)] shadow-[0_0_6px_var(--camaleon-accent)] flex items-center justify-center"
                                      >
                                        <CornerDownRight className="w-3 h-3 text-[var(--camaleon-accent)] bg-neutral-900 rounded px-0.5" />
                                      </div>
                                    )}
                                  </div>
                                )}
                                <div className="flex items-center gap-1 min-w-0 flex-1 mr-1">
                                  <div className="text-neutral-600 group-hover:text-neutral-400 cursor-grab active:cursor-grabbing p-0.5 shrink-0">
                                    <GripVertical className="w-2.5 h-2.5" />
                                  </div>

                                  {isChildClipped && (
                                    <CornerDownRight
                                      className="w-3 h-3 text-[var(--camaleon-accent)] shrink-0"
                                      aria-label={tr('Acoplada como máscara de recorte', 'Clipped as clipping mask')}
                                    />
                                  )}

                                  <button
                                    type="button"
                                    draggable={false}
                                    data-testid={`layer-eye-${child.id}`}
                                    data-eye-layer-id={child.id} disabled={hiddenClips.has(child.id)}
                                    onMouseDown={e => handleEyeMouseDown(e, child)}
                                    onMouseEnter={() => handleEyeMouseEnter(child)}
                                    onDragStart={e => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onClick={e => {
                                      e.stopPropagation();
                                      if (suppressEyeClickIdRef.current === child.id) {
                                        suppressEyeClickIdRef.current = null;
                                        return;
                                      }
                                      onToggleVisibility(child.id, { altKey: e.altKey });
                                    }}
                                    className="text-neutral-400 hover:text-white p-0.5 shrink-0"
                                    title={
                                      child.visible && !hiddenClips.has(child.id)
                                        ? tr(
                                            'Clic o arrastrar: ocultar | Alt+Clic: aislar esta capa',
                                            'Click or drag: hide | Alt+Click: isolate this layer'
                                          )
                                        : tr(
                                            'Clic o arrastrar: mostrar | Alt+Clic: aislar esta capa',
                                            'Click or drag: show | Alt+Click: isolate this layer'
                                          )
                                    }
                                    aria-label={
                                      child.visible && !hiddenClips.has(child.id)
                                        ? tr(`Ocultar ${child.name}`, `Hide ${child.name}`)
                                        : tr(`Mostrar ${child.name}`, `Show ${child.name}`)
                                    }
                                  >
                                    {child.visible && !hiddenClips.has(child.id) ? (
                                      <Eye className="w-3 h-3 text-neutral-300" />
                                    ) : (
                                      <EyeOff className="w-3 h-3 text-neutral-600" />
                                    )}
                                  </button>

                                  {renderThumbnails(child, isChildSelected)}

                                  {editingId === child.id ? (
                                    <input
                                      ref={renameInputRef}
                                      type="text"
                                      autoFocus
                                      draggable={false}
                                      data-testid={`layer-rename-input-${child.id}`}
                                      value={editName}
                                      onChange={e => setEditName(e.target.value)}
                                      onBlur={() => handleFinishRename(child.id)}
                                      onKeyDown={e => {
                                        e.stopPropagation();
                                        if (e.key === 'Enter') handleFinishRename(child.id);
                                        if (e.key === 'Escape') setEditingId(null);
                                      }}
                                      onMouseDown={handleRenameInputMouseDown}
                                      onPointerDown={e => e.stopPropagation()}
                                      onMouseUp={e => e.stopPropagation()}
                                      onDragStart={e => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                      }}
                                      onClick={e => e.stopPropagation()}
                                      onDoubleClick={e => e.stopPropagation()}
                                      className="bg-neutral-800 px-1.5 py-0.5 rounded text-[11px] text-white border border-[var(--camaleon-accent)] outline-none flex-1 min-w-[80px] select-text cursor-text selection:bg-[var(--camaleon-selection)] selection:text-[var(--camaleon-selection-contrast)]"
                                    />
                                  ) : (
                                    <span
                                      onDoubleClick={e => {
                                        e.stopPropagation();
                                        handleStartRename(child);
                                      }}
                                      className={`truncate text-[11px] cursor-text ${
                                        child.type === 'smart_object' ? 'text-purple-300' : ''
                                      } ${isChildClippingBase ? 'underline decoration-[var(--camaleon-accent)] decoration-2 underline-offset-2' : ''}`}
                                      title={
                                        isChildClippingBase
                                          ? tr(
                                              'Base de máscara de recorte · Doble clic para renombrar | Clic derecho para opciones',
                                              'Clipping mask base · Double-click to rename | Right-click for options'
                                            )
                                          : tr(
                                              'Doble clic para renombrar | Clic derecho para opciones',
                                              'Double-click to rename | Right-click for options'
                                            )
                                      }
                                    >
                                      {child.name}
                                      {child.technicalMapMeta && (
                                        <span
                                          className="text-[11px] bg-cyan-950/80 text-cyan-300 border border-cyan-700/50 px-1 py-0.2 rounded ml-1 font-mono"
                                          title={tr(
                                            `Mapa técnico PBR (${child.technicalMapMeta.bitDepth}-bit)`,
                                            `PBR technical map (${child.technicalMapMeta.bitDepth}-bit)`
                                          )}
                                        >
                                          {child.technicalMapMeta.bitDepth === 16 ? 'PBR·16b' : 'PBR'}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  {hasChildStyles && (
                                    <button
                                      type="button"
                                      data-testid={`layer-fx-badge-${child.id}`}
                                      onClick={e => {
                                        e.stopPropagation();
                                        onOpenLayerStyles?.(child.id);
                                      }}
                                      title={tr('Editar estilos de capa (fx)', 'Edit layer styles (fx)')}
                                      aria-label={tr(`Editar estilos de capa ${child.name}`, `Edit layer styles ${child.name}`)}
                                      className={`px-1 py-0.5 rounded text-[11px] font-bold italic leading-none border transition shrink-0 ${
                                        child.layerStyles?.enabled !== false
                                          ? 'bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] border-[var(--camaleon-accent)]/50 hover:bg-[var(--camaleon-accent)]/25'
                                          : 'bg-neutral-800 text-neutral-500 border-neutral-700 hover:text-neutral-300'
                                      }`}
                                    >
                                      fx
                                    </button>
                                  )}
                                  {child.type === 'smart_object' &&
                                    ((child.smartFilters?.length ?? 0) > 0 || Boolean(child.smartFiltersMask)) && (
                                      <button
                                        type="button"
                                        data-testid={`sf-collapse-${child.id}`}
                                        onClick={e => {
                                          e.stopPropagation();
                                          onToggleSmartFiltersCollapsed?.(child.id);
                                        }}
                                        title={
                                          child.smartFiltersCollapsed
                                            ? tr(
                                                'Desplegar Filtros inteligentes y máscara de filtros',
                                                'Expand Smart Filters and filter mask'
                                              )
                                            : tr(
                                                'Plegar Filtros inteligentes y máscara de filtros',
                                                'Collapse Smart Filters and filter mask'
                                              )
                                        }
                                        aria-label={
                                          child.smartFiltersCollapsed
                                            ? tr('Expandir Filtros inteligentes', 'Expand Smart Filters')
                                            : tr('Contraer Filtros inteligentes', 'Collapse Smart Filters')
                                        }
                                        className="p-0.5 text-purple-400 hover:text-purple-200 transition"
                                      >
                                        {child.smartFiltersCollapsed ? (
                                          <ChevronRight className="w-3 h-3" />
                                        ) : (
                                          <ChevronDown className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  <button
                                    onClick={e => {
                                      e.stopPropagation();
                                      onToggleLock(child.id);
                                    }}
                                    className="p-0.5 text-neutral-500 hover:text-white"
                                    title={child.locked ? tr('Desbloquear', 'Unlock') : tr('Bloquear', 'Lock')}
                                    aria-label={
                                      child.locked
                                        ? tr(`Desbloquear ${child.name}`, `Unlock ${child.name}`)
                                        : tr(`Bloquear ${child.name}`, `Lock ${child.name}`)
                                    }
                                  >
                                    {child.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                                  </button>
                                </div>
                              </div>
                              {renderTransform(child)}
                              {child.type === 'smart_object' && (
                                <SmartFiltersTree
                                  layer={child}
                                  activeLayerId={activeLayerId}
                                  activeEditTarget={activeEditTarget}
                                  selectedSmartFilterId={selectedSmartFilterId}
                                  onSelectSmartFilter={onSelectSmartFilter}
                                  onOpenFilterProperties={onOpenFilterProperties}
                                  onAddSmartFilter={onAddSmartFilter}
                                  onUpdateSmartFilter={onUpdateSmartFilter}
                                  onRemoveSmartFilter={onRemoveSmartFilter}
                                  onDuplicateSmartFilter={onDuplicateSmartFilter}
                                  onCopySmartFilterToLayer={onCopySmartFilterToLayer}
                                  onReorderSmartFilters={onReorderSmartFilters}
                                  onToggleAllSmartFilters={onToggleAllSmartFilters}
                                  onToggleSmartFiltersCollapsed={onToggleSmartFiltersCollapsed}
                                  onSelectLayer={onSelectLayer}
                                  onAddFilterMask={onAddFilterMask}
                                  onToggleFilterMaskLink={onToggleFilterMaskLink}
                                  onToggleFilterMaskEnabled={onToggleFilterMaskEnabled}
                                  onToggleFilterMaskPreview={onToggleFilterMaskPreview}
                                  onSelectPixelsFromThumbnail={onSelectPixelsFromThumbnail}
                                  smartFilterDragRef={smartFilterDragRef}
                                  onSmartFilterDragStateChange={info => {
                                    if (!info) setSmartFilterDropTargetId(null);
                                  }}
                                  isSmartFilterDropTarget={smartFilterDropTargetId === child.id}
                                  onSmartFilterTreeDragOver={handleDragOver}
                                  onSmartFilterTreeDrop={handleDrop}
                                />
                              )}
                            </React.Fragment>
                          );
                        })
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Footer: Compact Action Toolbar */}
      <div className="px-2 py-1 border-t border-neutral-800 bg-neutral-950/80 flex items-center justify-end gap-1 shrink-0">
        <button
          onClick={handleCreateEmptyLayer}
          className="p-1 text-neutral-300 hover:text-[var(--camaleon-accent)] hover:bg-neutral-800 rounded transition flex items-center justify-center active:scale-95"
          title={tr('Capa nueva (vacía)', 'New empty layer')}
          aria-label={tr('Capa nueva', 'New layer')}
        >
          <FilePlus className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
        </button>

        <button
          onClick={handleCreateFolder}
          className="p-1 text-neutral-300 hover:text-amber-400 hover:bg-neutral-800 rounded transition flex items-center justify-center active:scale-95"
          title={tr('Crear carpeta', 'Create folder')}
          aria-label={tr('Crear carpeta', 'Create folder')}
        >
          <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
        </button>

        {/* Layer Styles (fx) Button */}
        <button
          type="button"
          data-testid="layers-footer-fx-btn"
          disabled={!activeLayer || activeLayer.type === 'group'}
          onClick={() => activeLayer && onOpenLayerStyles?.(activeLayer.id)}
          className={`px-1.5 py-0.5 text-[11px] font-bold italic rounded transition disabled:opacity-30 disabled:hover:text-neutral-400 disabled:hover:bg-transparent flex items-center justify-center active:scale-95 ${
            activeLayer && hasAnyLayerStyleConfigured(activeLayer.layerStyles)
              ? 'text-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 hover:bg-[var(--camaleon-accent)]/20'
              : 'text-neutral-300 hover:text-[var(--camaleon-accent)] hover:bg-neutral-800'
          }`}
          title={tr('Estilos de capa (fx)', 'Layer styles (fx)')}
          aria-label={tr('Estilos de capa', 'Layer styles')}
        >
          fx
        </button>

        {/* Add Layer Mask Button */}
        <button
          type="button"
          data-testid="add-layer-mask-btn"
          disabled={
            !supportsMasks ||
            !activeLayer ||
            !canLayerHaveMask(activeLayer) ||
            (Boolean(activeLayer?.mask) && !hasSelection)
          }
          onClick={() => activeLayer && onAddLayerMask?.(activeLayer.id)}
          className="p-1 text-neutral-200 hover:text-[var(--camaleon-accent)] hover:bg-neutral-800 rounded transition disabled:opacity-30 disabled:hover:text-neutral-400 disabled:hover:bg-transparent flex items-center justify-center active:scale-95"
          title={
            !supportsMasks
              ? tr(
                  'Requiere WebGL 2 para previsualización de máscaras en vivo',
                  'Requires WebGL 2 for live mask preview'
                )
              : activeLayer?.mask
              ? hasSelection
                ? tr(
                    'Combinar o reemplazar máscara usando selección activa',
                    'Combine or replace mask using active selection'
                  )
                : tr('Esta capa ya tiene una máscara', 'This layer already has a mask')
              : hasSelection
              ? tr(
                  'Crear máscara de capa desde selección activa',
                  'Create layer mask from active selection'
                )
              : tr('Añadir máscara de capa', 'Add layer mask')
          }
          aria-label={tr('Añadir máscara de capa', 'Add layer mask')}
        >
          <LayerMaskIcon className="w-4 h-4" />
        </button>

        {/* New Fill or Adjustment Layer Button */}
        <button
          type="button"
          ref={adjustmentButtonRef}
          data-testid="add-adjustment-layer-btn"
          disabled={!supportsAdjustments}
          aria-expanded={isAdjustmentMenuOpen}
          aria-haspopup="menu"
          onClick={e => {
            e.stopPropagation();
            if (!supportsAdjustments) return;
            const rect = adjustmentButtonRef.current?.getBoundingClientRect();
            dispatchOverlay({
              type: 'TOGGLE_ADJUSTMENT_MENU',
              bottom: rect ? window.innerHeight - rect.top + 6 : 48,
              right: rect ? window.innerWidth - rect.right : 12,
            });
          }}
          className={`p-1 rounded transition flex items-center justify-center active:scale-95 disabled:opacity-30 ${
            isAdjustmentMenuOpen
              ? 'bg-neutral-800 text-[var(--camaleon-accent)] ring-1 ring-[var(--camaleon-accent)]'
              : 'text-neutral-200 hover:text-white hover:bg-neutral-800'
          }`}
          title={
            supportsAdjustments
              ? tr('Crear nueva capa de ajuste o de relleno', 'Create new adjustment or fill layer')
              : tr(
                  'Requiere WebGL 2 para capas de ajuste en vivo',
                  'Requires WebGL 2 for live adjustment layers'
                )
          }
          aria-label={tr('Nueva capa de ajuste', 'New adjustment layer')}
        >
          <AdjustmentLayerIcon className="w-4 h-4" />
        </button>

        {/* Duplicate button (supports multiple selected layers) */}
        <button
          type="button"
          onClick={() => {
            if (currentSelectedIds.length > 1 && onDuplicateSelectedLayers) {
              onDuplicateSelectedLayers();
            } else if (activeLayer) {
              onDuplicateLayer(activeLayer.id);
            }
          }}
          className="p-1 text-neutral-300 hover:text-white hover:bg-neutral-800 rounded transition flex items-center justify-center active:scale-95"
          title={
            currentSelectedIds.length > 1
              ? tr(
                  `Duplicar ${currentSelectedIds.length} capas seleccionadas (Ctrl+J)`,
                  `Duplicate ${currentSelectedIds.length} selected layers (Ctrl+J)`
                )
              : tr('Duplicar capa activa', 'Duplicate active layer')
          }
          aria-label={tr('Duplicar capa', 'Duplicate layer')}
        >
          <Copy className="w-3.5 h-3.5" />
        </button>

        {/* Delete button (supports multiple selected layers) */}
        <button
          type="button"
          data-testid="layers-footer-delete-btn"
          disabled={layers.length <= 1}
          onClick={() => {
            if (currentSelectedIds.length > 1 && onDeleteSelectedLayers) {
              onDeleteSelectedLayers(currentSelectedIds);
            } else if (activeLayer) {
              onDeleteLayer(activeLayer.id);
            }
          }}
          className="p-1 text-neutral-400 hover:text-red-400 hover:bg-neutral-800 rounded transition disabled:opacity-25 flex items-center justify-center active:scale-95"
          title={
            currentSelectedIds.length > 1
              ? tr(
                  `Eliminar ${currentSelectedIds.length} capas seleccionadas`,
                  `Delete ${currentSelectedIds.length} selected layers`
                )
              : tr('Eliminar capa activa', 'Delete active layer')
          }
          aria-label={tr('Eliminar capa', 'Delete layer')}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {contextMenu && (
        <LayerContextMenu
          contextMenu={contextMenu}
          layers={layers}
          currentSelectedIds={currentSelectedIds}
          supportsMasks={supportsMasks}
          hasCopiedMask={hasCopiedMask}
          maskViewMode={maskViewMode}
          onClose={closeOverlay}
          onSelectLayer={onSelectLayer}
          onMergeLayers={onMergeLayers}
          onGroupSelectedLayers={onGroupSelectedLayers}
          onExtractLayersFromFolder={onExtractLayersFromFolder}
          onDuplicateSelectedLayers={onDuplicateSelectedLayers}
          onDuplicateLayer={onDuplicateLayer}
          onDeleteSelectedLayers={onDeleteSelectedLayers}
          onDeleteLayer={onDeleteLayer}
          onRasterizeLayer={onRasterizeLayer}
          onConvertToSmartObject={onConvertToSmartObject}
          onUnpackSmartObject={onUnpackSmartObject}
          onAddLayerMask={onAddLayerMask}
          onPasteMask={onPasteMask}
          onToggleMaskPreview={onToggleMaskPreview}
          onToggleMaskEnabled={onToggleMaskEnabled}
          onInvertLayerMask={onInvertLayerMask}
          onCopyMask={onCopyMask}
          onRequestApplyMask={onRequestApplyMask}
          onDeleteLayerMask={onDeleteLayerMask}
          onToggleLock={onToggleLock}
          onStartRename={handleStartRename}
          onOpenEditSmartObject={onOpenEditSmartObject}
          onClearAllSmartFilters={onClearAllSmartFilters}
          onAddFilterMask={onAddFilterMask}
          onCopyFilterMask={onCopyFilterMask}
          onPasteFilterMask={onPasteFilterMask}
          onDeleteFilterMask={onDeleteFilterMask}
          onInvertFilterMask={onInvertFilterMask}
          onToggleFilterMaskEnabled={onToggleFilterMaskEnabled}
          onChangeFolderColor={(id, color) =>
            onUpdateLayer(id, { folderColor: normalizeFolderColor(color) }, 'Cambiar color de carpeta')
          }
          hasCopiedLayerStyle={hasCopiedLayerStyle}
          onToggleClippingMask={id => onToggleClippingMask?.(id)}
          onReleaseClippingGroup={id => onReleaseClippingGroup?.(id)}
          onDuplicateClippingSet={id => onDuplicateClippingSet?.(id)}
          onMergeClippingGroup={id => onMergeClippingGroup?.(id)}
          onOpenLayerStyles={onOpenLayerStyles}
          onCopyLayerStyle={id => onCopyLayerStyle?.(id)}
          onPasteLayerStyle={id => onPasteLayerStyle?.(id)}
          onClearLayerStyles={id => onClearLayerStyles?.(id)}
        />
      )}

      {isAdjustmentMenuOpen && adjustmentMenuPos && (
        <AdjustmentLayerPortalMenu
          adjustmentMenuRef={adjustmentMenuRef}
          pos={adjustmentMenuPos}
          onSelect={type => onAddAdjustmentLayer?.(type)}
          onClose={closeOverlay}
        />
      )}
    </div>
  );
});
