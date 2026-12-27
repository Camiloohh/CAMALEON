import React, { Suspense, useState, useRef, useEffect, useCallback } from 'react';
import {
  DocumentSettings,
  ImageAdjustments,
  Layer,
  LayerMask,
  SelectionMode,
  TechnicalMapLayerMeta,
  ToolType,
  VectorObject,
} from '../../types/editor';
import type {
  ColorManagementSettings,
  EyedropperSampleTarget,
} from '../../utils/colorManagement/types';
import type { EyedropperSampleDetail } from '../canvas/types';
import { SmartFilterEffectType, SmartFilterItem } from '../../types/adjustments';
import { LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import { ThumbnailPixelTarget } from './LayerThumbnail';
import { BrushPreset } from '../../types/brushes';
import { LayersPanel } from './LayersPanel';
import { PropertiesPanel } from './PropertiesPanel';
import type { HistoryEntry } from './HistoryPanel';
import { ColorPaletteConfig } from '../../constants/palettes';
import { Layers, Palette, Paintbrush, SlidersHorizontal, History, ChevronRight, ChevronLeft } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

const ColorPanel = React.lazy(() =>
  import('./ColorPanel').then(m => ({ default: m.ColorPanel }))
);
const CustomBrushesPanel = React.lazy(() =>
  import('./CustomBrushesPanel').then(m => ({ default: m.CustomBrushesPanel }))
);
const HistoryPanel = React.lazy(() =>
  import('./HistoryPanel').then(m => ({ default: m.HistoryPanel }))
);

interface RightSidebarProps {
  layers: Layer[];
  activeLayerId: string;
  activeEditTarget?: LayerEditTarget;
  maskViewMode?: MaskViewMode;
  hasCopiedMask?: boolean;
  hasSelection?: boolean;
  maskForegroundColor?: string;
  maskBackgroundColor?: string;
  onMaskForegroundColorChange?: (color: string) => void;
  onMaskBackgroundColorChange?: (color: string) => void;
  onSwapMaskColors?: () => void;
  onResetMaskColors?: () => void;
  selectedLayerIds?: string[];
  currentColor?: string;
  onColorChange?: (color: string, commit?: boolean) => void;
  palettes?: ColorPaletteConfig[];
  onOpenPaletteCustomizer?: () => void;
  onSelectLayer: (id: string, options?: { ctrlKey?: boolean; shiftKey?: boolean; target?: LayerEditTarget }) => void;
  onAddLayer: (type: 'empty' | 'raster' | 'vector' | 'text' | 'group') => void;
  onAddEmptyLayer?: () => void;
  onAddFolder?: () => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onToggleVisibility: (id: string, options?: { altKey?: boolean }) => void;
  onToggleLock: (id: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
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
  selectedVectorObject?: VectorObject | null;
  onSeparateTrail?: (objectId: string) => void;
  onUpdateVectorObject?: (id: string, updates: Partial<VectorObject>, actionName?: string | null) => void;
  onApplyAdjustments: (adjustments: ImageAdjustments) => void;
  onOpenCurvesModal: () => void;
  history: HistoryEntry[];
  currentHistoryIndex: number;
  onJumpToHistoryStep: (index: number) => void;
  customFonts?: import('../../types/editor').CustomFont[];
  onOpenFontsModal?: () => void;
  maxHistorySteps?: number;
  onCommitHistory?: (actionName: string) => void;
  onAddAdjustmentLayer?: (type: import('../../types/adjustments').AdjustmentType) => void;
  onAddLayerMask?: (layerId: string) => void;
  onDeleteLayerMask?: (layerId: string) => void;
  onUpdateLayerMask?: (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => void;
  onToggleMaskLink?: (layerId: string) => void;
  onToggleMaskEnabled?: (layerId: string) => void;
  onInvertLayerMask?: (layerId: string) => void;
  onResetLayerMask?: (layerId: string, value: 0 | 255) => void;
  onCopyMask?: (layerId: string) => void;
  onPasteMask?: (layerId: string) => void;
  onCopyMaskToLayer?: (sourceLayerId: string, targetLayerId: string) => void;
  onToggleMaskPreview?: (layerId?: string) => void;
  onRequestApplyMask?: (layerId: string) => void;
  brushPresets?: BrushPreset[];
  activeBrushId?: string;
  onSelectBrush?: (preset: BrushPreset) => void;
  onAddCustomBrushes?: (newBrushes: BrushPreset[]) => void;
  onDeleteCustomBrush?: (brushId: string) => void;
  requestedTopTab?: 'properties' | 'color' | 'brushes' | 'history' | null;
  onClearRequestedTopTab?: () => void;
  rendererCapabilities?: import('../../engine/rendererCapabilities').RendererCapabilities;
  selectedSmartFilterId?: string | null;
  onSelectSmartFilter?: (layerId: string, filterId: string | null) => void;
  onAddSmartFilter?: (layerId: string, type: SmartFilterEffectType) => void;
  smartFilterCompareOriginal?: boolean;
  onCompareSmartFilterOriginal?: (compare: boolean) => void;
  onOpenCameraRaw?: (layerId:string, filterId:string) => void;
  onOpenLiquifyWorkspace?: (layerId: string, filterId: string) => void;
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
  onUpdateFilterMask?: (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => void;
  onToggleFilterMaskLink?: (layerId: string) => void;
  onToggleFilterMaskEnabled?: (layerId: string) => void;
  onInvertFilterMask?: (layerId: string) => void;
  onResetFilterMask?: (layerId: string, value: 0 | 255) => void;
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
  docWidth?: number;
  docHeight?: number;
  gradientPresets?: import('../../types/gradient').GradientPreset[];
  onUpdateGradientLayer?: (
    layerId: string,
    nextData: import('../../types/gradient').GradientLayerData,
    opts?: { actionName?: string | null }
  ) => void;
  onSaveGradientPreset?: (
    name: string,
    data: import('../../types/gradient').GradientLayerData
  ) => import('../../types/gradient').GradientPreset | void;
  onRenameGradientPreset?: (id: string, newName: string) => void;
  onDuplicateGradientPreset?: (
    preset: import('../../types/gradient').GradientPreset
  ) => import('../../types/gradient').GradientPreset | void;
  onDeleteGradientPreset?: (id: string) => void;
  onOpenGradientEditor?: (layerId: string) => void;
  doc?: DocumentSettings;
  colorSettings?: ColorManagementSettings;
  sampledColorDetail?: EyedropperSampleDetail | null;
  onChangeEyedropperTarget?: (target: EyedropperSampleTarget) => void;
  onOpenColorSettings?: () => void;
  onOpenAssignProfile?: () => void;
  onOpenConvertProfile?: () => void;
  onConvertActiveLayerToWorking?: () => void;
  hasCopiedLayerStyle?: boolean;
  onToggleClippingMask?: (layerId?: string) => void;
  onReleaseClippingGroup?: (layerId?: string) => void;
  onDuplicateClippingSet?: (layerId?: string) => void;
  onMergeClippingGroup?: (layerId?: string) => void;
  onOpenLayerStyles?: (layerId: string) => void;
  onCopyLayerStyle?: (layerId?: string) => void;
  onPasteLayerStyle?: (layerId?: string) => void;
  onClearLayerStyles?: (layerId?: string) => void;
  onUpdateTechnicalLayer?: (
    layerId: string,
    updates: Partial<TechnicalMapLayerMeta>,
    actionName?: string | null,
    options?: { visualPreviewOnly?: boolean }
  ) => void;
  onForceRecomputeTechnicalLayer?: (layerId: string) => void;
  onUpdateSpecialEffectLayer?: (
    layerId: string,
    nextData: import('../../filters/types').LensFlareData | import('../../filters/types').GlassmorphismData,
    actionName?: string | null
  ) => void;
  onLocateBrightestFlare?: (layerId: string) => { centerX: number; centerY: number } | null;
  onSelectTool?: (tool: ToolType) => void;
  activeTool?: ToolType;
  onConvertPathToSelection?: (obj: VectorObject, layer?: Layer) => void;
  onSaveVersionSnapshot?: (name: string) => void;
  onDeleteVersionSnapshot?: (snapshotId: string) => void;
  onAddDocumentComment?: (text: string) => void;
  onToggleDocumentCommentResolved?: (commentId: string) => void;
  onDeleteDocumentComment?: (commentId: string) => void;
}

export const RightSidebar: React.FC<RightSidebarProps> = React.memo(({
  layers,
  activeLayerId,
  activeEditTarget = 'layer',
  maskViewMode = 'normal',
  hasCopiedMask = false,
  hasSelection = false,
  maskForegroundColor = '#000000',
  maskBackgroundColor = '#ffffff',
  onMaskForegroundColorChange,
  onMaskBackgroundColorChange,
  onSwapMaskColors,
  onResetMaskColors,
  selectedLayerIds,
  currentColor,
  onColorChange,
  palettes,
  onOpenPaletteCustomizer,
  onSelectLayer,
  onAddLayer,
  onAddEmptyLayer,
  onAddFolder,
  onDeleteLayer,
  onDuplicateLayer,
  onToggleVisibility,
  onToggleLock,
  onUpdateLayer,
  onMoveLayer,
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
  selectedVectorObject,
  onSeparateTrail,
  onUpdateVectorObject,
  onApplyAdjustments: _onApplyAdjustments,
  onOpenCurvesModal: _onOpenCurvesModal,
  history,
  currentHistoryIndex,
  onJumpToHistoryStep,
  customFonts,
  onOpenFontsModal,
  maxHistorySteps,
  onCommitHistory,
  onAddAdjustmentLayer,
  onAddLayerMask,
  onDeleteLayerMask,
  onUpdateLayerMask,
  onToggleMaskLink,
  onToggleMaskEnabled,
  onInvertLayerMask,
  onResetLayerMask,
  onCopyMask,
  onPasteMask,
  onCopyMaskToLayer,
  onToggleMaskPreview,
  onRequestApplyMask,
  brushPresets = [],
  activeBrushId = 'round-soft',
  onSelectBrush,
  onAddCustomBrushes,
  onDeleteCustomBrush,
  requestedTopTab,
  onClearRequestedTopTab,
  rendererCapabilities,
  selectedSmartFilterId,
  onSelectSmartFilter,
  onAddSmartFilter,
  smartFilterCompareOriginal,
  onCompareSmartFilterOriginal,
  onOpenCameraRaw,
  onOpenLiquifyWorkspace,
  onUpdateSmartFilter,
  onRemoveSmartFilter,
  onClearAllSmartFilters,
  onDuplicateSmartFilter,
  onCopySmartFilterToLayer,
  onReorderSmartFilters,
  onToggleAllSmartFilters,
  onToggleSmartFiltersCollapsed,
  onAddFilterMask,
  onUpdateFilterMask,
  onToggleFilterMaskLink,
  onToggleFilterMaskEnabled,
  onInvertFilterMask,
  onResetFilterMask,
  onCopyFilterMask,
  onPasteFilterMask,
  onDeleteFilterMask,
  onToggleFilterMaskPreview,
  onSmartTransform,
  onOpenEditSmartObject,
  onSelectPixelsFromThumbnail,
  docWidth = 1920,
  docHeight = 1080,
  gradientPresets = [],
  onUpdateGradientLayer,
  onSaveGradientPreset,
  onRenameGradientPreset,
  onDuplicateGradientPreset,
  onDeleteGradientPreset,
  onOpenGradientEditor,
  doc,
  colorSettings,
  sampledColorDetail,
  onChangeEyedropperTarget,
  onOpenColorSettings,
  onOpenAssignProfile,
  onOpenConvertProfile,
  onConvertActiveLayerToWorking,
  hasCopiedLayerStyle = false,
  onToggleClippingMask,
  onReleaseClippingGroup,
  onDuplicateClippingSet,
  onMergeClippingGroup,
  onOpenLayerStyles,
  onCopyLayerStyle,
  onPasteLayerStyle,
  onClearLayerStyles,
  onUpdateTechnicalLayer,
  onForceRecomputeTechnicalLayer,
  onUpdateSpecialEffectLayer,
  onLocateBrightestFlare,
  onSelectTool,
  activeTool,
  onConvertPathToSelection,
  onSaveVersionSnapshot,
  onDeleteVersionSnapshot,
  onAddDocumentComment,
  onToggleDocumentCommentResolved,
  onDeleteDocumentComment,
}) => {
  const { t: i18n } = useI18n();
  // Top panel tab state: Properties, Color, Brushes, History
  const [topTab, setTopTab] = useState<'properties' | 'color' | 'brushes' | 'history'>('properties');
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  // Open requested tab from Navbar / ToolOptionsBar
  useEffect(() => {
    if (requestedTopTab) {
      setTopTab(requestedTopTab);
      setIsCollapsed(false);
      onClearRequestedTopTab?.();
    }
  }, [requestedTopTab, onClearRequestedTopTab]);

  // Vertical split ratio between top panel and bottom layers panel (default: 48% top, 52% bottom)
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('camaleon_sidebar_split_ratio');
      if (saved) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed >= 0.15 && parsed <= 0.85) return parsed;
      }
    } catch {}
    return 0.48;
  });
  const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);

  const activeLayer = layers.find(l => l.id === activeLayerId);
  const isEditingMask = activeEditTarget === 'mask' && Boolean(activeLayer?.mask);
  const isEditingFilterMask =
    activeEditTarget === 'filter-mask' && Boolean(activeLayer?.smartFiltersMask);
  const isAnyMaskEditing = isEditingMask || isEditingFilterMask;

  // Auto-switch to Properties panel when selecting an adjustment layer, gradient layer, technical PBR layer, smart filter, or filter mask
  useEffect(() => {
    if (
      activeLayer?.type === 'adjustment' ||
      activeLayer?.type === 'gradient' ||
      Boolean(activeLayer?.technicalMapMeta) ||
      selectedSmartFilterId ||
      isEditingFilterMask
    ) {
      setTopTab('properties');
    }
  }, [activeLayer?.id, activeLayer?.type, activeLayer?.technicalMapMeta, selectedSmartFilterId, isEditingFilterMask]);

  const handleOpenFilterProperties = useCallback(
    (layerId: string, filterId: string) => {
      onSelectSmartFilter?.(layerId, filterId);
      const filter=layers.find(l=>l.id===layerId)?.smartFilters?.find(f=>f.id===filterId);
      if(filter?.type==='camera-raw') onOpenCameraRaw?.(layerId, filterId);
      setTopTab('properties');
      setIsCollapsed(false);
    },
    [onSelectSmartFilter,layers,onOpenCameraRaw]
  );

  const handleOpenGradientEditorSidebar = useCallback(
    (layerId: string) => {
      onOpenGradientEditor?.(layerId);
      setTopTab('properties');
      setIsCollapsed(false);
    },
    [onOpenGradientEditor]
  );

  // Resize handler for vertical splitter
  useEffect(() => {
    if (!isDraggingSplitter) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!sidebarRef.current) return;
      const rect = sidebarRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const totalHeight = rect.height;
      if (totalHeight <= 0) return;

      // Ensure minimum 120px for top panel and minimum 140px for bottom layers panel
      const minRatio = 120 / totalHeight;
      const maxRatio = (totalHeight - 140) / totalHeight;
      const clampedRatio = Math.max(minRatio, Math.min(maxRatio, relativeY / totalHeight));

      setSplitRatio(clampedRatio);
    };

    const handleMouseUp = () => {
      setIsDraggingSplitter(false);
      try {
        localStorage.setItem('camaleon_sidebar_split_ratio', splitRatio.toString());
      } catch {}
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingSplitter, splitRatio]);

  const topTabs: Array<{
    id: typeof topTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'properties', label: i18n.sidebar.properties, icon: <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'color', label: i18n.sidebar.color, icon: <Palette className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'brushes', label: i18n.sidebar.brushes, icon: <Paintbrush className="w-3.5 h-3.5 shrink-0" /> },
    { id: 'history', label: i18n.sidebar.history, icon: <History className="w-3.5 h-3.5 shrink-0" /> },
  ];

  if (isCollapsed) {
    return (
      <aside className="w-10 border-l border-neutral-800 bg-neutral-950 flex flex-col items-center py-2 space-y-2 select-none z-20 shrink-0">
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          aria-label={i18n.sidebar.expandSidebar}
          className="p-1.5 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition"
          title={i18n.sidebar.expandSidebar}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="h-px w-6 bg-neutral-800" />
        {topTabs.map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTopTab(t.id);
              setIsCollapsed(false);
            }}
            aria-label={t.label}
            className={`p-2 rounded transition ${
              topTab === t.id ? 'text-[var(--camaleon-accent)] bg-neutral-800' : 'text-neutral-400 hover:text-white'
            }`}
            title={t.label}
          >
            {t.icon}
          </button>
        ))}
        <div className="h-px w-6 bg-neutral-800 my-1" />
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          aria-label={i18n.sidebar.openLayers}
          className="p-2 text-neutral-400 hover:text-white rounded transition"
          title={i18n.sidebar.layers}
        >
          <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      ref={sidebarRef}
      className="w-[352px] border-l border-neutral-800 bg-neutral-900 flex flex-col select-none z-20 shrink-0 h-full relative"
    >
      {/* Invisible overlay when dragging splitter to ensure smooth interaction */}
      {isDraggingSplitter && (
        <div className="fixed inset-0 z-50 cursor-row-resize" />
      )}

      {/* 1. TOP PANEL: Propiedades, Color, Pinceles, Historial */}
      <div
        style={{ height: `${splitRatio * 100}%` }}
        className="flex flex-col shrink-0 overflow-hidden min-h-[120px]"
      >
        {/* Top Header with Tabs */}
        <div className="h-10 border-b border-neutral-800 bg-neutral-950/90 flex items-center justify-between gap-1 px-1.5 shrink-0">
          <div className="flex items-center gap-0.5 min-w-0">
            {topTabs.map(t => (
              <button
                key={t.id}
                data-testid={`sidebar-tab-${t.id}`}
                aria-pressed={topTab === t.id}
                onClick={() => setTopTab(t.id)}
                className={`flex items-center gap-1 px-1.5 py-1.5 rounded-md text-[11px] transition shrink-0 ${
                  topTab === t.id
                    ? 'bg-neutral-800 text-white font-medium border border-neutral-700/60 shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {t.icon}
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsCollapsed(true)}
            aria-label={i18n.sidebar.collapseSidebar}
            className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition shrink-0"
            title={i18n.sidebar.collapseSidebar}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Top Active Tab Content */}
        <div className="flex-1 overflow-y-auto">
          {topTab === 'properties' && (
            <PropertiesPanel
              activeLayer={activeLayer}
              activeEditTarget={activeEditTarget}
              maskViewMode={maskViewMode}
              hasCopiedMask={hasCopiedMask}
              selectedObject={selectedVectorObject}
              onUpdateObject={onUpdateVectorObject}
              onSeparateTrail={onSeparateTrail}
              onUpdateLayer={onUpdateLayer}
              onUpdateMask={onUpdateLayerMask}
              onToggleMaskEnabled={onToggleMaskEnabled}
              onToggleMaskLink={onToggleMaskLink}
              onInvertMask={onInvertLayerMask}
              onResetMask={onResetLayerMask}
              onCopyMask={onCopyMask}
              onPasteMask={onPasteMask}
              onToggleMaskPreview={() => onToggleMaskPreview?.()}
              onRequestApplyMask={onRequestApplyMask}
              onDeleteMask={onDeleteLayerMask}
              customFonts={customFonts}
              onOpenFontsModal={onOpenFontsModal}
              onCommitHistory={onCommitHistory}
              rendererCapabilities={rendererCapabilities}
              selectedSmartFilterId={selectedSmartFilterId}
              onSelectSmartFilter={onSelectSmartFilter}
              onAddSmartFilter={onAddSmartFilter}
              smartFilterCompareOriginal={smartFilterCompareOriginal}
              onCompareSmartFilterOriginal={onCompareSmartFilterOriginal}
              onOpenCameraRaw={onOpenCameraRaw}
              onOpenLiquifyWorkspace={onOpenLiquifyWorkspace}
              onUpdateSmartFilter={onUpdateSmartFilter}
              onRemoveSmartFilter={onRemoveSmartFilter}
              onUpdateFilterMask={onUpdateFilterMask}
              onToggleFilterMaskEnabled={onToggleFilterMaskEnabled}
              onToggleFilterMaskLink={onToggleFilterMaskLink}
              onInvertFilterMask={onInvertFilterMask}
              onResetFilterMask={onResetFilterMask}
              onCopyFilterMask={onCopyFilterMask}
              onPasteFilterMask={onPasteFilterMask}
              onToggleFilterMaskPreview={() => onToggleFilterMaskPreview?.()}
              onDeleteFilterMask={onDeleteFilterMask}
              onOpenEditSmartObject={onOpenEditSmartObject}
              docWidth={docWidth}
              docHeight={docHeight}
              gradientPresets={gradientPresets}
              onUpdateGradientLayer={onUpdateGradientLayer}
              onSaveGradientPreset={onSaveGradientPreset}
              onRenameGradientPreset={onRenameGradientPreset}
              onDuplicateGradientPreset={onDuplicateGradientPreset}
              onDeleteGradientPreset={onDeleteGradientPreset}
              onRasterizeLayer={onRasterizeLayer}
              doc={doc}
              colorSettings={colorSettings}
              sampledColorDetail={sampledColorDetail}
              onChangeEyedropperTarget={onChangeEyedropperTarget}
              onOpenColorSettings={onOpenColorSettings}
              onOpenAssignProfile={onOpenAssignProfile}
              onOpenConvertProfile={onOpenConvertProfile}
              onConvertActiveLayerToWorking={onConvertActiveLayerToWorking}
              layers={layers}
              onUpdateTechnicalLayer={onUpdateTechnicalLayer}
              onForceRecomputeTechnicalLayer={onForceRecomputeTechnicalLayer}
              onUpdateSpecialEffectLayer={onUpdateSpecialEffectLayer}
              onLocateBrightestFlare={onLocateBrightestFlare}
              onSelectTool={onSelectTool}
              activeTool={activeTool}
              onConvertPathToSelection={onConvertPathToSelection}
              onToggleClippingMask={onToggleClippingMask}
            />
          )}

          {topTab === 'color' && (
            <Suspense
              fallback={
                <div className="p-4 text-[11px] text-neutral-400">{i18n.sidebar.loadingColor}</div>
              }
            >
              <ColorPanel
                currentColor={isAnyMaskEditing ? maskForegroundColor : (currentColor || '#90de4d')}
                onColorChange={
                  isAnyMaskEditing
                    ? (c => onMaskForegroundColorChange?.(c))
                    : (onColorChange || (() => {}))
                }
                activeLayer={activeLayer}
                selectedObject={selectedVectorObject}
                palettes={palettes}
                onOpenPaletteCustomizer={onOpenPaletteCustomizer}
                isMaskMode={isAnyMaskEditing}
                maskBackgroundColor={maskBackgroundColor}
                onMaskBackgroundColorChange={onMaskBackgroundColorChange}
                onSwapMaskColors={onSwapMaskColors}
                onResetMaskColors={onResetMaskColors}
              />
            </Suspense>
          )}

          {topTab === 'brushes' && (
            <Suspense
              fallback={
                <div className="p-4 text-[11px] text-neutral-400">{i18n.sidebar.loadingBrushes}</div>
              }
            >
              <CustomBrushesPanel
                presets={brushPresets}
                activeBrushId={activeBrushId}
                onSelectBrush={p => onSelectBrush?.(p)}
                onAddCustomBrushes={b => onAddCustomBrushes?.(b)}
                onDeleteCustomBrush={id => onDeleteCustomBrush?.(id)}
              />
            </Suspense>
          )}

          {topTab === 'history' && (
            <Suspense
              fallback={
                <div className="p-4 text-[11px] text-neutral-400">{i18n.sidebar.loadingHistory}</div>
              }
            >
              <HistoryPanel
                history={history}
                currentIndex={currentHistoryIndex}
                onJumpToStep={onJumpToHistoryStep}
                maxHistorySteps={maxHistorySteps}
                snapshots={doc?.snapshots}
                comments={doc?.comments}
                onSaveSnapshot={onSaveVersionSnapshot}
                onDeleteSnapshot={onDeleteVersionSnapshot}
                onAddComment={onAddDocumentComment}
                onToggleCommentResolved={onToggleDocumentCommentResolved}
                onDeleteComment={onDeleteDocumentComment}
              />
            </Suspense>
          )}
        </div>
      </div>

      {/* 2. DRAGGABLE SPLITTER DIVIDER (move up or down to resize panels to liking) */}
      <div
        onMouseDown={e => {
          e.preventDefault();
          setIsDraggingSplitter(true);
        }}
        className={`h-2.5 w-full bg-neutral-950 border-y border-neutral-800 flex items-center justify-center cursor-row-resize select-none shrink-0 transition-colors group ${
          isDraggingSplitter ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)]' : 'hover:bg-neutral-800/80 hover:border-neutral-700'
        }`}
        title={i18n.sidebar.splitterTitle}
        aria-label={i18n.sidebar.splitterAria}
      >
        <div
          className={`w-8 h-1 rounded-full transition-colors ${
            isDraggingSplitter ? 'bg-[var(--camaleon-accent)]' : 'bg-neutral-600 group-hover:bg-neutral-300'
          }`}
        />
      </div>

      {/* 3. BOTTOM PANEL: Capas (Always visible below) */}
      <div className="flex-1 flex flex-col overflow-hidden min-h-[140px] bg-neutral-900">
        {/* Bottom Header: Capas */}
        <div className="h-8 border-b border-neutral-800 bg-neutral-950/80 flex items-center justify-between px-3 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-200">
            <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            <span>{i18n.sidebar.layers}</span>
            <span className="text-[11px] text-neutral-400 font-mono bg-neutral-800/80 px-1.5 py-0.5 rounded-full border border-neutral-700/50">
              {layers.length}
            </span>
          </div>
          <span className="text-[11px] text-neutral-500 uppercase tracking-wider font-medium">{i18n.sidebar.bottomPanel}</span>
        </div>

        {/* Layers Content */}
        <div className="flex-1 overflow-hidden">
          <LayersPanel
            onSmartTransform={onSmartTransform}
            layers={layers}
            activeLayerId={activeLayerId}
            activeEditTarget={activeEditTarget}
            maskViewMode={maskViewMode}
            hasCopiedMask={hasCopiedMask}
            hasSelection={hasSelection}
            selectedLayerIds={selectedLayerIds}
            onSelectLayer={onSelectLayer}
            onAddLayer={onAddLayer}
            onAddEmptyLayer={onAddEmptyLayer}
            onAddFolder={onAddFolder}
            onDeleteLayer={onDeleteLayer}
            onDuplicateLayer={onDuplicateLayer}
            onToggleVisibility={onToggleVisibility}
            onToggleLock={onToggleLock}
            onUpdateLayer={onUpdateLayer}
            onMoveLayer={onMoveLayer}
            onSetLayerParent={onSetLayerParent}
            onReorderLayers={onReorderLayers}
            onDuplicateAndReorderLayers={onDuplicateAndReorderLayers}
            onExtractLayersFromFolder={onExtractLayersFromFolder}
            onRasterizeLayer={onRasterizeLayer}
            onConvertToSmartObject={onConvertToSmartObject}
            onUnpackSmartObject={onUnpackSmartObject}
            onMergeLayers={onMergeLayers}
            onGroupSelectedLayers={onGroupSelectedLayers}
            onDeleteSelectedLayers={onDeleteSelectedLayers}
            onDuplicateSelectedLayers={onDuplicateSelectedLayers}
            onAddAdjustmentLayer={onAddAdjustmentLayer}
            onAddLayerMask={onAddLayerMask}
            onDeleteLayerMask={onDeleteLayerMask}
            onToggleMaskLink={onToggleMaskLink}
            onToggleMaskEnabled={onToggleMaskEnabled}
            onInvertLayerMask={onInvertLayerMask}
            onCopyMask={onCopyMask}
            onPasteMask={onPasteMask}
            onCopyMaskToLayer={onCopyMaskToLayer}
            onToggleMaskPreview={onToggleMaskPreview}
            onRequestApplyMask={onRequestApplyMask}
            onCommitHistory={onCommitHistory}
            rendererCapabilities={rendererCapabilities}
            selectedSmartFilterId={selectedSmartFilterId}
            onSelectSmartFilter={onSelectSmartFilter}
            onOpenFilterProperties={handleOpenFilterProperties}
            onAddSmartFilter={onAddSmartFilter}
            onUpdateSmartFilter={onUpdateSmartFilter}
            onRemoveSmartFilter={onRemoveSmartFilter}
            onClearAllSmartFilters={onClearAllSmartFilters}
            onDuplicateSmartFilter={onDuplicateSmartFilter}
            onCopySmartFilterToLayer={onCopySmartFilterToLayer}
            onReorderSmartFilters={onReorderSmartFilters}
            onToggleAllSmartFilters={onToggleAllSmartFilters}
            onToggleSmartFiltersCollapsed={onToggleSmartFiltersCollapsed}
            onAddFilterMask={onAddFilterMask}
            onToggleFilterMaskLink={onToggleFilterMaskLink}
            onToggleFilterMaskEnabled={onToggleFilterMaskEnabled}
            onInvertFilterMask={onInvertFilterMask}
            onCopyFilterMask={onCopyFilterMask}
            onPasteFilterMask={onPasteFilterMask}
            onDeleteFilterMask={onDeleteFilterMask}
            onToggleFilterMaskPreview={onToggleFilterMaskPreview}
            onOpenEditSmartObject={onOpenEditSmartObject}
            onSelectPixelsFromThumbnail={onSelectPixelsFromThumbnail}
            onOpenGradientEditor={handleOpenGradientEditorSidebar}
            hasCopiedLayerStyle={hasCopiedLayerStyle}
            onToggleClippingMask={onToggleClippingMask}
            onReleaseClippingGroup={onReleaseClippingGroup}
            onDuplicateClippingSet={onDuplicateClippingSet}
            onMergeClippingGroup={onMergeClippingGroup}
            onOpenLayerStyles={onOpenLayerStyles}
            onCopyLayerStyle={onCopyLayerStyle}
            onPasteLayerStyle={onPasteLayerStyle}
            onClearLayerStyles={onClearLayerStyles}
          />
        </div>
      </div>
    </aside>
  );
});
