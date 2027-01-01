import { retouch } from './utils/layeredTypography';
import { validTypography } from './core/typography';
import { panelController } from './core/panelCommands';
import { panelCommands, type PanelCommand } from './core/panelRoutes';
import { editingController } from './core/editingController';
import { AgentPanel } from './components/AgentPanel';
import { McpSession } from './core/mcpSession';
import { connectMcp, mcpWindow } from './core/mcpLink';
import { RecipeSession } from './core/recipe';
import { agentPng } from './core/agentPng';
import { readBrushFiles } from './utils/readBrushFiles';
import { captureProject, compareProject, renderProjectPng, previewProject } from './core/projectReview';
import { canLayerBeClipped } from './utils/clippingMasks';
import { only, preparePreview } from './core/effects';
import { canLayerReceiveSmartFilters } from './utils/smartFilterEngine';
import { filterCheck } from './core/smartFilterCommands';
import { canLayerHaveMask } from './state/editorMachines';
import { liquifyStroke, tuneFilter, tuneAdjustment } from './core/effectSettings';
import { isProfessionalFilterType, isPixelAdjustmentType, isSmartFilterEffectType } from './types/adjustments';
import { getAllModelsCacheStatus } from './ai/aiModelManager';
import { outlineAngle, resizeTransform, rotateTransform, translateTransform } from './utils/freeTransformGeometry';
import { isPenDraftingTool, isSelectionTool } from './constants/shortcuts';
import { workspaceReason, type WorkspaceState } from './core/workspaceRoutes';
import { adjustBrushSize, adjustBrushHardness } from './constants/shortcuts';
import { requestExternalZoom, requestZoomStep } from './state/editorUiStore';
import type { ShapeType, ToolType } from './types/editor';
import type { GradientColorStop, GradientOpacityStop, GradientShapeType, GradientToolSettings } from './types/gradient';
import { payload, validateCanvas, type CanvasCommand, type CanvasPort, type Gesture } from './core/canvasCommands';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { flushSync } from 'react-dom';
import { renameLayer, setLayerOpacity } from './core/layerProperties';
import { EditSession } from './core/editSession';
import { UpdateNotice } from './components/UpdateNotice';
import { inspectDocument, inspectLayers, restrictions } from './core/documentInspector';
import { inventory } from './core/uiInventory';
import { inspectorThumbnail } from './utils/inspectorThumbnail';
import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { CanvasWorkspace, EyedropperSampleDetail } from './components/CanvasWorkspace';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { AppWorkspaceModals } from './components/Modals/AppWorkspaceModals';
import { HomeScreen } from './components/Home/HomeScreen';
import { captureRecentPreview } from './components/Home/recentPreview';
import { Navbar } from './components/Navbar';
import { OfflineIndicator } from './components/PWAStatusControls';
import { RightSidebar } from './components/RightPanel/RightSidebar';
import { StatusBar } from './components/StatusBar';
import { TRANSFORM_PREVIEWS } from './engine/transformProjection';
import { FreeTransformBar } from './components/canvas/FreeTransformBar';
import { ToolOptionsBar } from './components/ToolOptionsBar';
import { Toolbar } from './components/Toolbar';
import {
  createInitialLayers,
  INITIAL_DOC,
  SELECTION_SURFACE_ID,
} from './constants/initialProject';
import { getRendererCapabilities, RendererBackend } from './engine/rendererCapabilities';
import { canCopyPixels, canCutPixels } from './engine/selectionClipboard';
import { surfaceStore } from './engine/SurfaceStore';
import { compressOldHistoryDeltas } from './engine/tileDeltaCompression';
import { registerEditorCommands } from './core/editorCatalog';
import { attachWindowAutomationBridge, editorCommandRegistry } from './core/commandRegistry';
import {
  appendDocumentComment,
  appendVersionSnapshot,
  createDocumentComment,
  createVersionSnapshot,
  removeDocumentComment,
  removeVersionSnapshot,
  toggleDocumentCommentResolved,
} from './utils/project/versionSnapshots';
import { fitDocumentToScreen, useAppWorkspaceActions } from './hooks/useAppWorkspaceActions';
import { useEditorToolPreferences } from './hooks/useEditorToolPreferences';
import { useGlobalWorkspaceShortcuts } from './hooks/useGlobalWorkspaceShortcuts';
import { useLayerOperations } from './hooks/useLayerOperations';
import { useLiquifyAndFilterPreview } from './hooks/useLiquifyAndFilterPreview';
import { usePluginSystem } from './hooks/usePluginSystem';
import { useProjectLifecycle } from './hooks/useProjectLifecycle';
import { isLayerOrParentHiddenDeep, isLayerOrParentLocked } from './utils/layerHitTest';
import { useSelectionAndAiController } from './hooks/useSelectionAndAiController';
import { useWorkspaceDocuments } from './hooks/useWorkspaceDocuments';
import {
  ActiveModalState,
  INITIAL_MODAL_STATE,
  isModalOpen,
  LayerEditTarget,
  MaskViewMode,
  modalReducer,
  resolveEffectiveEditTarget,
  sanitizeFreeTransformForLayers,
} from './state/editorMachines';
import {
  computeAdaptiveHistoryMemoryBudgetBytes,
  createInitialHistoryState,
  historyReducer,
  HistoryMachineAction,
  HistoryMachineState,
  selectCanRedo,
  selectCanUndo,
} from './state/historyMachine';
import {
  collectAllOpenTabsReachableSurfaceIds,
  WorkspaceDocumentTab,
} from './state/workspaceDocuments';
import type { SmartFilterItem } from './types/adjustments';
import {
  CustomFont,
  DocumentSettings,
  FreeTransformState,
  Layer,
  SerializedSelectionSnapshot,
} from './types/editor';
import { loadStoredCustomFonts, loadStoredCustomFontsAsync } from './utils/fonts';
import { getClippingMenuActionState } from './utils/clippingMasks';

export default function App() {
  const [doc, setDoc] = useState<DocumentSettings>(INITIAL_DOC);
  const [layers, setLayers] = useState<Layer[]>(createInitialLayers);
  const docRef = useRef<DocumentSettings>(doc);
  const layersRef = useRef<Layer[]>(layers);
  docRef.current = doc;
  layersRef.current = layers;

  const [activeLayerId, setActiveLayerId] = useState<string>('layer_star');
  const activeLayerIdRef = useRef<string>(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>(['layer_star']);
  const [selectedVectorObjectId, setSelectedVectorObjectId] = useState<string | null>('init_star');

  // Layer Mask Edit & Preview state
  const [activeEditTarget, setActiveEditTarget] = useState<LayerEditTarget>('layer');
  const [maskViewMode, setMaskViewMode] = useState<MaskViewMode>('normal');
  const activeEditTargetRef = useRef<LayerEditTarget>(activeEditTarget);
  activeEditTargetRef.current = activeEditTarget;

  const [requestedSidebarTab, setRequestedSidebarTab] = useState<
    'properties' | 'color' | 'brushes' | 'history' | null
  >(null);
  const [projectStatusError, setProjectStatusError] = useState<string | null>(null);
  const [sampledColor, setSampledColor] = useState<string | undefined>();
  const [sampledColorDetail, setSampledColorDetail] = useState<EyedropperSampleDetail | null>(null);
  const [cloneSourceAnchor, setCloneSourceAnchor] = useState<{ docX: number; docY: number } | null>(
    null
  );
  const [retouchNotice, setRetouchNotice] = useState<{
    type: 'info' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!retouchNotice) return;
    const t = window.setTimeout(() => setRetouchNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [retouchNotice]);

  // Renderer capabilities (WebGL 2 vs Canvas 2D fallback & context recovery)
  const [rendererBackend, setRendererBackend] = useState<RendererBackend>('webgl2');
  const [webglContextLost, setWebglContextLost] = useState<boolean>(false);
  const [fallbackBannerDismissed, setFallbackBannerDismissed] = useState<boolean>(false);
  const rendererCapabilities = React.useMemo(
    () => getRendererCapabilities(rendererBackend),
    [rendererBackend]
  );

  // Explicit Modal Exclusivity State Machine
  const [activeModal, dispatchModal] = useReducer(modalReducer, INITIAL_MODAL_STATE);
  const activeModalRef = useRef<ActiveModalState>(activeModal);
  activeModalRef.current = activeModal;
  const openModal = useCallback((modal: Exclude<ActiveModalState, { type: 'none' }>) => {
    dispatchModal({ type: 'OPEN_MODAL', modal });
  }, []);
  const closeModal = useCallback(() => {
    dispatchModal({ type: 'CLOSE_MODAL' });
  }, []);

  const [customFonts, setCustomFonts] = useState<CustomFont[]>(loadStoredCustomFonts);
  const customFontsRef = useRef<CustomFont[]>(customFonts);
  customFontsRef.current = customFonts;

  useEffect(() => {
    let cancelled = false;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const loadFonts = () => {
      if (cancelled) return;
      void loadStoredCustomFontsAsync().then(loaded => {
        if (!cancelled && loaded && loaded.length > 0) {
          setCustomFonts(loaded);
        }
      });
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(loadFonts, { timeout: 1200 });
    } else {
      timerId = window.setTimeout(loadFonts, 80);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const compositeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Explicit Synchronous History State Machine
  const [historyState, setHistoryState] = useState<HistoryMachineState>(() => {
    let initialMaxSteps = 50;
    try {
      const s = localStorage.getItem('camaleon_max_history_steps');
      if (s) {
        const n = parseInt(s, 10);
        if (!isNaN(n) && n >= 10 && n <= 300) initialMaxSteps = n;
      }
    } catch {
      // Ignore storage errors cleanly
    }
    return createInitialHistoryState(INITIAL_DOC, createInitialLayers(), initialMaxSteps);
  });
  const historyStateRef = useRef<HistoryMachineState>(historyState);

  const dispatchHistory = useCallback((action: HistoryMachineAction): HistoryMachineState => {
    const next = historyReducer(historyStateRef.current, action);
    historyStateRef.current = next;
    setHistoryState(next);
    return next;
  }, []);

  const createSelectionSnapshotRef = useRef<
    (
      stateOverride?: ReturnType<typeof useSelectionAndAiController>['selectionState']
    ) => SerializedSelectionSnapshot
  >(() => ({
    surfaceId: SELECTION_SURFACE_ID,
    hasSelection: false,
    bounds: null,
  }));

  const pushHistory = useCallback(
    (
      actionName: string,
      newLayers: Layer[],
      newDoc?: DocumentSettings,
      deltas?: import('./engine/TiledSurface').TileSurfaceDelta[],
      selectionOverride?: SerializedSelectionSnapshot | null
    ) => {
      dispatchHistory({
        type: 'PUSH',
        actionName,
        doc: newDoc || docRef.current,
        layers: newLayers,
        deltas,
        selection: selectionOverride ?? createSelectionSnapshotRef.current(),
      });
    },
    [dispatchHistory]
  );

  const commitCurrentStateToHistory = useCallback(
    (actionName: string) => {
      pushHistory(actionName, layersRef.current, docRef.current);
    },
    [pushHistory]
  );

  const getWorkspaceTabsStateProxyRef = useRef<
    (() => { tabs: WorkspaceDocumentTab[]; activeTabId: string } | null) | null
  >(null);
  const getActiveTabId = useCallback(() => getWorkspaceTabsStateProxyRef.current?.()?.activeTabId, []);

  // Selection Engine + Local AI Controller Hook
  const selectionAi = useSelectionAndAiController({
    getActiveTabId,
    setProjectStatusError,
    docRef,
    layersRef,
    activeLayerId,
    historyIndex: historyState.index,
    activeModalType: activeModal.type,
    closeModal,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setActiveTool: tool => prefs.setActiveTool(tool),
    pushHistory,
  });
  createSelectionSnapshotRef.current = selectionAi.createSelectionSnapshot;

  // Free Transform State (Photoshop Ctrl+T)
  const [freeTransform, setFreeTransform] = useState<FreeTransformState | null>(null);
  useEffect(() => {
    setFreeTransform(prev => sanitizeFreeTransformForLayers(prev, layers, activeLayerId));
  }, [layers, activeLayerId]);

  // Tool preferences, brushes, gradients, themes, view transform, snapping & color management
  const prefs = useEditorToolPreferences({
    doc,
    setActiveSelectionTool: selectionAi.setActiveSelectionTool,
    setFreeTransform,
  });

  // Adapt Undo/Redo memory cap to document resolution and device RAM
  useEffect(() => {
    const devMem =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
    const targetBudget = computeAdaptiveHistoryMemoryBudgetBytes(doc.width, doc.height, devMem);
    if (historyStateRef.current.maxMemoryBytes !== targetBudget) {
      dispatchHistory({ type: 'SET_MAX_MEMORY_BYTES', maxMemoryBytes: targetBudget });
    }
  }, [doc.width, doc.height, dispatchHistory]);

  // Idle background compression for older history tile deltas
  useEffect(() => {
    if (historyState.stack.length <= 3) return;
    let cancelled = false;
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    const keepRadius = doc.width * doc.height >= 16_000_000 ? 1 : 2;

    const schedulePass = () => {
      if (cancelled) return;
      const runPass = (deadline?: { timeRemaining: () => number }) => {
        if (cancelled) return;
        const budget = deadline ? Math.max(2, Math.min(8, deadline.timeRemaining() - 1)) : 6;
        const res = compressOldHistoryDeltas(
          historyStateRef.current.stack,
          historyStateRef.current.index,
          keepRadius,
          budget
        );
        if (res.hasMoreWork && !cancelled) {
          schedulePass();
        }
      };

      const win = window as Window & {
        requestIdleCallback?: (
          cb: (d: { timeRemaining: () => number }) => void,
          opts?: { timeout: number }
        ) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(deadline => runPass(deadline), { timeout: 1500 });
      } else {
        timeoutId = window.setTimeout(() => runPass(), 250);
      }
    };

    schedulePass();
    return () => {
      cancelled = true;
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [historyState.stack.length, historyState.index, doc.width, doc.height]);

  const handleUpdateMaxHistorySteps = useCallback(
    (steps: number) => {
      dispatchHistory({ type: 'SET_MAX_STEPS', maxSteps: steps });
      const clamped = Math.max(10, Math.min(300, Math.round(steps)));
      try {
        localStorage.setItem('camaleon_max_history_steps', clamped.toString());
      } catch {
        // Ignore storage errors cleanly
      }
    },
    [dispatchHistory]
  );

  const resetSoloVisibilityRef = useRef<() => void>(() => {});
  const startLiquifySessionRef = useRef<(layer: Layer, existingFilter?: SmartFilterItem) => void>(
    () => {}
  );
  const handleStartLiquifySessionProxy = useCallback(
    (layer: Layer, existingFilter?: SmartFilterItem) =>
      startLiquifySessionRef.current(layer, existingFilter),
    []
  );
  const handleOpenPropertiesPanel = useCallback(() => {
    setRequestedSidebarTab('properties');
  }, []);

  // Layer, Mask, Vector, FreeTransform, Crop, Adjustments & Global Color Hook
  const layerOps = useLayerOperations({
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    selectedVectorObjectId,
    activeEditTarget,
    activeEditTargetRef,
    freeTransform,
    cropBox: prefs.cropBox,
    mirror: prefs.mirror,
    toolSettings: prefs.toolSettings,
    activeModal,
    rendererCapabilities,
    colorSettingsRef: prefs.colorSettingsRef,
    selectionStateRef: selectionAi.selectionStateRef,
    getSelectionSurface: selectionAi.getSelectionSurface,
    syncSelectionFromSurface: selectionAi.syncSelectionFromSurface,
    createSelectionSnapshot: selectionAi.createSelectionSnapshot,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setActiveTool: prefs.setActiveTool,
    setFreeTransform,
    setCropBox: prefs.setCropBox,
    setMirror: prefs.setMirror,
    setToolSettings: prefs.setToolSettings,
    setSampledColor,
    setProjectStatusError,
    openModal,
    closeModal,
    onStartLiquifySession: handleStartLiquifySessionProxy,
    onOpenPropertiesPanel: handleOpenPropertiesPanel,
    pushHistory,
  });
  resetSoloVisibilityRef.current = layerOps.resetSoloVisibility;

  // Workspace tab proxies to break hook order circularity cleanly
  const openNewDocTabProxyRef = useRef<((tab: Omit<WorkspaceDocumentTab, 'tabId'>) => void) | null>(
    null
  );
  const appendBackgroundDocTabProxyRef = useRef<
    ((tab: Omit<WorkspaceDocumentTab, 'tabId'>) => string) | null
  >(null);
  const hasSiblingTabsProxyRef = useRef<(() => boolean) | null>(null);
  const executeCloseTabProxyRef = useRef<((tabId: string) => void) | null>(null);
  const markTabSavedIfRevisionProxyRef = useRef<
    ((tabId: string, mutationVersion: number, name: string) => void) | null
  >(null);
  const updateTabLinkedFileProxyRef = useRef<
    ((tabId: string, handle: any, fileName: string | null) => void) | null
  >(null);
  const patchWorkspaceTabsHydratedLayersProxyRef = useRef<
    ((patches: ReadonlyMap<string, any>) => void) | null
  >(null);

  // Project Lifecycle (.cami Open/Save/SaveAs, Unsaved Guard, Auto-Recovery, Image/SVG Import) Hook
  const getWorkspaceTabsState = useCallback(() => getWorkspaceTabsStateProxyRef.current?.() ?? null, []);
  const projectLifecycle = useProjectLifecycle({
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    activeLayerIdRef,
    selectedLayerIds,
    customFontsRef,
    savedSelections: selectionAi.savedSelections,
    savedSelectionsRef: selectionAi.savedSelectionsRef,
    historyStateRef,
    colorSettingsRef: prefs.colorSettingsRef,
    hasUnsavedChanges: historyState.hasUnsavedChanges,
    activeModal,
    activeModalRef,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setFreeTransform,
    setMirror: prefs.setMirror,
    setActiveTool: prefs.setActiveTool,
    setCustomFonts,
    setSavedSelections: selectionAi.setSavedSelections,
    setSelectionClipboard: selectionAi.setSelectionClipboard,
    setProjectStatusError,
    resetSoloVisibility: layerOps.resetSoloVisibility,
    syncSelectionFromSurface: selectionAi.syncSelectionFromSurface,
    dispatchHistory,
    pushHistory,
    openModal,
    closeModal,
    fitDocumentToScreen,
    onOpenNewDocumentTab: tab => openNewDocTabProxyRef.current?.(tab),
    onAppendBackgroundDocumentTab: tab => appendBackgroundDocTabProxyRef.current?.(tab),
    getWorkspaceTabsState,
    hasSiblingTabs: () => hasSiblingTabsProxyRef.current?.() ?? false,
    onExecuteCloseTab: tabId => executeCloseTabProxyRef.current?.(tabId),
    onMarkTabSavedIfRevision: (tabId, rev, name) =>
      markTabSavedIfRevisionProxyRef.current?.(tabId, rev, name),
    onUpdateTabLinkedFile: (tabId, handle, fileName) =>
      updateTabLinkedFileProxyRef.current?.(tabId, handle, fileName),
    onPatchWorkspaceTabsHydratedLayers: patches =>
      patchWorkspaceTabsHydratedLayersProxyRef.current?.(patches),
  });

  // Multi-Document Workspace Tabs Hook
  const workspaceDocs = useWorkspaceDocuments({
    doc,
    layers,
    activeLayerId,
    selectedLayerIds,
    selectedVectorObjectId,
    activeEditTarget,
    maskViewMode,
    savedSelections: selectionAi.savedSelections,
    selectionClipboard: selectionAi.selectionClipboard,
    historyState,
    linkedFileName: projectLifecycle.linkedFileName,
    getLinkedFileHandle: projectLifecycle.getLinkedFileHandle,
    setLinkedFileHandle: projectLifecycle.setLinkedFileHandleState,
    viewRotation: prefs.viewRotation,
    viewFlipH: prefs.viewFlipH,
    viewFlipV: prefs.viewFlipV,
    mirror: prefs.mirror,
    docRef,
    layersRef,
    historyStateRef,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setSavedSelections: selectionAi.setSavedSelections,
    setSelectionClipboard: selectionAi.setSelectionClipboard,
    setFreeTransform,
    setViewRotation: prefs.setViewRotation,
    setViewFlipH: prefs.setViewFlipH,
    setViewFlipV: prefs.setViewFlipV,
    setMirror: prefs.setMirror,
    resetSoloVisibility: layerOps.resetSoloVisibility,
    syncSelectionFromSurface: selectionAi.syncSelectionFromSurface,
    dispatchHistory,
  });

  const [fitOnMount, setFitOnMount] = useState(false);
  const [showHome, setShowHome] = useState(false);
  const homeVisible = showHome || workspaceDocs.tabs.length === 0;
  openNewDocTabProxyRef.current = tab => {
    setFitOnMount(homeVisible);
    workspaceDocs.handleOpenNewTabEntry(tab);
    setShowHome(false);
  };
  appendBackgroundDocTabProxyRef.current = workspaceDocs.handleAppendBackgroundTabEntry;
  getWorkspaceTabsStateProxyRef.current = workspaceDocs.getWorkspaceTabsState;
  hasSiblingTabsProxyRef.current = () => workspaceDocs.tabsRef.current.length > 1;
  executeCloseTabProxyRef.current = workspaceDocs.handleCloseTab;
  markTabSavedIfRevisionProxyRef.current = workspaceDocs.markTabSavedIfRevision;
  updateTabLinkedFileProxyRef.current = workspaceDocs.updateTabLinkedFile;
  patchWorkspaceTabsHydratedLayersProxyRef.current = workspaceDocs.patchWorkspaceTabsHydratedLayers;

  const activeLayerObj = layers.find(l => l.id === activeLayerId);
  const layerLocked = React.useMemo(() => isLayerOrParentLocked(layers, activeLayerObj), [layers, activeLayerObj]);
  const canTransform = React.useMemo(() => !!activeLayerObj && !isLayerOrParentHiddenDeep(layers, activeLayerObj) &&
    (activeLayerObj.type !== 'empty' && activeLayerObj.type !== 'group' || !!activeLayerObj.mask), [layers, activeLayerObj]);
  const canMerge = React.useMemo(() => {
    if (selectedLayerIds.length < 2) return false;
    const selected = new Set(selectedLayerIds);
    return layers.every(layer => !selected.has(layer.id) || (
      layer.type !== 'group' && layer.parentId === activeLayerObj?.parentId &&
      !layer.locked && (!layer.parentId || !layerLocked)
    ));
  }, [activeLayerObj, layerLocked, layers, selectedLayerIds]);
  const selectedVectorObject =
    (selectedVectorObjectId
      ? activeLayerObj?.objects?.find(o => o.id === selectedVectorObjectId) || null
      : null) ||
    (selectedLayerIds.length <= 1 && activeLayerObj?.objects?.length === 1
      ? activeLayerObj.objects[0]
      : null);
  const effectiveEditTarget: LayerEditTarget = resolveEffectiveEditTarget(
    activeEditTarget,
    activeLayerObj
  );
  const isEditingMask = effectiveEditTarget === 'mask' && Boolean(activeLayerObj?.mask);
  const isEditingFilterMask =
    effectiveEditTarget === 'filter-mask' && Boolean(activeLayerObj?.smartFiltersMask);
  const isAnyMaskEditing = isEditingMask || isEditingFilterMask;

  const activePanelColor =
    (selectedVectorObject?.fill &&
    selectedVectorObject.fill !== 'transparent' &&
    selectedVectorObject.fill !== 'none'
      ? selectedVectorObject.fill
      : null) ||
    (activeLayerObj?.type === 'adjustment' &&
    activeLayerObj.adjustmentData?.type === 'color-fill'
      ? activeLayerObj.adjustmentData.color
      : null) ||
    prefs.toolSettings.brushColor ||
    '#90de4d';

  const liquifyPreview = useLiquifyAndFilterPreview({
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    activeLayerObj,
    activeModalType: activeModal.type,
    isAnyMaskEditing,
    selectedSmartFilterId: layerOps.selectedSmartFilterId,
    selectionStateRef: selectionAi.selectionStateRef,
    getSelectionSurface: selectionAi.getSelectionSurface,
    commitCurrentStateToHistory,
    handleAddSmartFilter: layerOps.handleAddSmartFilter,
    handleUpdateSmartFilter: layerOps.handleUpdateSmartFilter,
    handleUpdateSpecialEffectLayer: layerOps.handleUpdateSpecialEffectLayer,
    handleConfirmProfessionalFilter: layerOps.handleConfirmProfessionalFilter,
  });
  startLiquifySessionRef.current = liquifyPreview.handleStartLiquifySession;

  const pluginSystem = usePluginSystem({
    updateSmartContent: layerOps.handleUpdateSmartObjectContent,
    docRef,
    layersRef,
    activeLayerId,
    selectionStateRef: selectionAi.selectionStateRef,
    getSelectionSurface: selectionAi.getSelectionSurface,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setProjectStatusError,
    setRetouchNotice,
    recomputeTechnicalDependencies: layerOps.recomputeTechnicalDependencies,
    openModal,
    closeModal,
    pushHistory,
  });

  const extraKeepSurfaceIds = React.useMemo(() => {
    const ids = [SELECTION_SURFACE_ID];
    if (layerOps.copiedMask?.surfaceId) ids.push(layerOps.copiedMask.surfaceId);
    for (const s of selectionAi.savedSelections) ids.push(s.surfaceId);
    if (selectionAi.selectionClipboard?.surfaceId) ids.push(selectionAi.selectionClipboard.surfaceId);
    if (freeTransform?.active) ids.push(...Object.values(TRANSFORM_PREVIEWS));
    const flip = freeTransform?.flip;
    if (flip) {
      for (const id of [flip.cutoutId, flip.patch.surfaceId, flip.patch.mask?.surfaceId, flip.patch.smartFiltersMask?.surfaceId]) {
        if (id) ids.push(id);
      }
    }
    if (freeTransform?.cutoutSurfaceId) ids.push(freeTransform.cutoutSurfaceId);
    if (freeTransform?.baseSurfaceId) ids.push(freeTransform.baseSurfaceId);
    if (freeTransform?.origLayerSurfaceId) ids.push(freeTransform.origLayerSurfaceId);
    if (liquifyPreview.previewMask?.surfaceId) ids.push(liquifyPreview.previewMask.surfaceId);
    if (liquifyPreview.techVisualPreview?.surfaceId) {
      ids.push(liquifyPreview.techVisualPreview.surfaceId);
    }
    return ids;
  }, [
    layerOps.copiedMask?.surfaceId,
    selectionAi.savedSelections,
    selectionAi.selectionClipboard?.surfaceId,
    freeTransform?.active,
    freeTransform?.flip,
    freeTransform?.cutoutSurfaceId,
    freeTransform?.baseSurfaceId,
    freeTransform?.origLayerSurfaceId,
    liquifyPreview.previewMask?.surfaceId,
    liquifyPreview.techVisualPreview?.surfaceId,
  ]);

  // Automatic RAM cleanup for expired undo branches while protecting all open workspace tabs
  useEffect(() => {
    const keepIds = collectAllOpenTabsReachableSurfaceIds(
      workspaceDocs.tabsRef.current,
      workspaceDocs.activeTabIdRef.current,
      historyState,
      layersRef.current,
      extraKeepSurfaceIds
    );
    surfaceStore.pruneExcept(keepIds);
  }, [
    historyState,
    extraKeepSurfaceIds,
    workspaceDocs.tabs.length,
    workspaceDocs.activeTabId,
    workspaceDocs.tabsRef,
    workspaceDocs.activeTabIdRef,
  ]);

  const actions = useAppWorkspaceActions({
    docRef,
    layersRef,
    activeLayerId,
    activeLayerIdRef,
    selectedVectorObjectId,
    activeEditTargetRef,
    historyStateRef,
    colorSettingsRef: prefs.colorSettingsRef,
    isAnyMaskEditing,
    gradientSettings: prefs.gradientSettings,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setActiveTool: prefs.setActiveTool,
    setFreeTransform,
    setCropBox: prefs.setCropBox,
    setGradientSettings: prefs.setGradientSettings,
    setToolSettings: prefs.setToolSettings,
    setCustomFonts,
    setSampledColor,
    setSampledColorDetail,
    setCloneSourceAnchor,
    setRetouchNotice,
    setRendererBackend,
    setFallbackBannerDismissed,
    setRequestedSidebarTab,
    handleSelectTool: prefs.handleSelectTool,
    dispatchHistory,
    openModal,
    layerOps,
    selectionAi,
    projectLifecycle,
    workspaceDocs,
  });

  const { handleOpenCameraRaw } = layerOps;
  const { shortcuts, handleSaveShortcuts } = useGlobalWorkspaceShortcuts({
    homeVisible,
    selectionStateRef: selectionAi.selectionStateRef,
    aiDownloadPrompt: selectionAi.aiDownloadPrompt,
    activeModal,
    activeTool: prefs.activeTool,
    activePenTool: prefs.activePenTool,
    activeLayerId,
    layers,
    activeEditTarget,
    maskViewMode,
    selectedLayerIds,
    selectedVectorObjectId,
    freeTransform,
    snapConfig: prefs.snapConfig,
    closeModal,
    setMaskViewMode,
    setToolSettings: prefs.setToolSettings,
    setSelectionToolSettings: selectionAi.setSelectionToolSettings,
    handleCancelAiDownload: selectionAi.handleCancelAiDownload,
    handleUndo: actions.handleUndo,
    handleRedo: actions.handleRedo,
    handleStartFreeTransform: layerOps.handleStartFreeTransform,
    handleCommitFreeTransform: layerOps.handleCommitFreeTransform,
    handleCancelFreeTransform: layerOps.handleCancelFreeTransform,
    handleSelectAll: selectionAi.handleSelectAll,
    handleDeselect: selectionAi.handleDeselect,
    handleInvertSelection: selectionAi.handleInvertSelection,
    handleCopySelection: selectionAi.handleCopySelection,
    handleCutSelection: selectionAi.handleCutSelection,
    handlePasteSelection: selectionAi.handlePasteSelection,
    handleDeleteSelectionPixels: selectionAi.handleDeleteSelectionPixels,
    handleNewDocument: projectLifecycle.handleRequestNewDocument,
    handleOpenProjectDialog: actions.handleOpenProjectShortcut,
    handleImportMultipleFiles: projectLifecycle.handleImportMultipleFiles,
    handleImportSvg: projectLifecycle.handleImportSvg,
    selectionClipboardRef: selectionAi.selectionClipboardRef,
    selectionClipboardIdRef: selectionAi.selectionClipboardIdRef,
    handleSaveProject: projectLifecycle.handleSaveProject,
    handleSaveProjectAs: projectLifecycle.handleSaveProjectAs,
    handleMergeLayers: layerOps.handleMergeLayers,
    handleCycleCompositionGuide: prefs.handleCycleCompositionGuide,
    handleGroupSelectedLayers: layerOps.handleGroupSelectedLayers,
    handleDuplicateSelectionOrLayer: layerOps.handleDuplicateSelectionOrLayer,
    handleOpenCurvesModal: layerOps.handleOpenCurvesModal,
    handleOpenCameraRaw: () => handleOpenCameraRaw(activeLayerId),
    handleApplyFastFilter: layerOps.handleApplyFastFilter,
    handleUpdateSnapConfig: prefs.handleUpdateSnapConfig,
    fitDocumentToScreen,
    handleApplyCrop: layerOps.handleApplyCrop,
    handleCancelCrop: layerOps.handleCancelCrop,
    handleSwapMaskColors: layerOps.handleSwapMaskColors,
    handleResetMaskColors: layerOps.handleResetMaskColors,
    handleDeleteVectorObject: layerOps.handleDeleteVectorObject,
    handleDeleteSelectedLayers: layerOps.handleDeleteSelectedLayers,
    handleDeleteLayerMask: layerOps.handleDeleteLayerMask,
    handleDeleteFilterMask: layerOps.handleDeleteFilterMask,
    handleSelectTool: prefs.handleSelectTool,
    handleToggleFlipView: prefs.handleToggleFlipView,
    handleToggleFlipViewVertical: prefs.handleToggleFlipViewVertical,
    handleResetViewTransform: prefs.handleResetViewTransform,
    handleToggleMirror: prefs.handleToggleMirror,
    onToggleClippingMask: layerOps.handleToggleClippingMask,
  });

  const canvasPort = useRef<CanvasPort | null>(null);
  const [draftEffect, setDraftEffect] = useState<{
    tab: string; source: Layer[]; next: Layer; params: Record<string, unknown>; target: LayerEditTarget;
  } | null>(null);
  const effectPreview = draftEffect && draftEffect.source === layers && draftEffect.next.id === activeLayerId &&
    selectedLayerIds.length === 1 && draftEffect.tab === workspaceDocs.activeTabId && draftEffect.target === effectiveEditTarget &&
    !homeVisible && !freeTransform?.active && !isModalOpen(activeModal) ? draftEffect : null;
  React.useLayoutEffect(() => {
    if (draftEffect && !effectPreview) setDraftEffect(null);
  }, [draftEffect, effectPreview]);
  const displayedLayers = React.useMemo(() => effectPreview ?
    layerOps.previewLayers.map(l => l.id === effectPreview.next.id ? effectPreview.next : l) :
    layerOps.previewLayers, [effectPreview, layerOps.previewLayers]);

  // A paste command can only consume a snapshot copied through this document's commands.
  const maskSource = useRef<{snapshot:typeof layerOps.copiedMask;width:number;height:number} | null>(null);
  React.useLayoutEffect(()=>{ maskSource.current = null; },[workspaceDocs.activeTabId,doc.id,homeVisible]);
  function clipboardError() {
    const source = maskSource.current;
    if (!source || source.snapshot!==layerOps.copiedMask) return 'COPY_REQUIRED';
    if (source.width!==doc.width || source.height!==doc.height) return 'SIZE_CHANGED';
    if (!source.snapshot?.surfaceId || !surfaceStore.has(source.snapshot.surfaceId)) return 'MASK_NOT_READY';
    return null;
  }
  function updateAnnotations(update:(prev:DocumentSettings)=>DocumentSettings) {
    setDoc(update);
    dispatchHistory({type:'ANNOTATIONS_CHANGED'});
  }
  const notes = {
    snapshot(name:string) {
      const snap=createVersionSnapshot({name,layerCount:layers.length,width:doc.width,height:doc.height,historyIndex:historyState.index});
      updateAnnotations(prev=>({...prev,snapshots:appendVersionSnapshot(prev.snapshots,snap)}));
    },
    deleteSnapshot:(id:string)=>updateAnnotations(prev=>({...prev,snapshots:removeVersionSnapshot(prev.snapshots,id)})),
    comment(text:string) {
      if(!text.trim()) return;
      const comment=createDocumentComment({text});
      updateAnnotations(prev=>({...prev,comments:appendDocumentComment(prev.comments,comment)}));
    },
    resolve:(id:string)=>updateAnnotations(prev=>({...prev,comments:toggleDocumentCommentResolved(prev.comments,id)})),
    deleteComment:(id:string)=>updateAnnotations(prev=>({...prev,comments:removeDocumentComment(prev.comments,id)})),
  };
  const goHome=async () => {
    if (freeTransform?.active) {
      setProjectStatusError('Confirma o cancela la transformación antes de ir a Inicio.');
      return;
    }
    // Give the GPU a frame before the canvas unmounts. Never wait on slow assets.
    const preview = captureRecentPreview(doc, layers);
    await Promise.race([preview, new Promise(resolve => window.setTimeout(resolve, 180))]);
    if (workspaceDocs.activeTabIdRef.current !== workspaceDocs.activeTabId) return;
    setFitOnMount(false);
    setShowHome(true);
    void preview.then(projectLifecycle.refreshRecentAndDrafts);
  };
  const flareData=activeLayerObj?.specialEffectMeta?.kind==='lens-flare'?activeLayerObj.specialEffectMeta.data:null;
  const editing=()=>editingController({
    layers,layer:activeLayerObj,selected:selectedLayerIds,target:effectiveEditTarget,doc,object:selectedVectorObject,
    canMerge,clone:!!cloneSourceAnchor,comparing:liquifyPreview.smartFilterCompareOriginal,paste:!!selectionAi.selectionClipboard,
    home:goHome,research:()=>openModal({type:'research'}),locate:liquifyPreview.handleLocateBrightestFlare,
    liquify:liquifyPreview.handleOpenLiquifyWorkspaceFromPanel,
    ops:layerOps,prefs,selection:selectionAi,actions,sidebar:setRequestedSidebarTab,
    compare:liquifyPreview.setSmartFilterCompareOriginal,newDocument:projectLifecycle.handleRequestNewDocument,
    saveAs:()=>openModal({type:'save-as'}),
  });
  const panels=()=>panelController({layers,active:activeLayerObj??undefined,selected:selectedLayerIds,target:effectiveEditTarget,
    doc,index:historyState.index,steps:historyState.stack.length,ops:layerOps,prefs,actions,notes});
  const workspaceState:WorkspaceState = {
    tool:prefs.activeTool,pen:prefs.activePenTool,mask:isAnyMaskEditing,
    selection:selectionAi.selectionState.hasSelection,saved:selectionAi.savedSelections.length>0,
    raster:activeLayerObj?.type==='raster' && !layerLocked && effectiveEditTarget==='layer' && selectedLayerIds.length===1,
    flipH:prefs.viewFlipH,flipV:prefs.viewFlipV,
  };
  function runEffect(command:string, p:Record<string, unknown>): string | null {
    const l = activeLayerObj;
    const { action, kind, target, objectId, text } = p;
    const send = (fn: () => void) => { flushSync(fn); return null; };
    if (panelCommands.some(id=>id===command)) return flushSync(()=>panels().run(command as PanelCommand,p));
    if (command === 'advanced.open') {
      if (action === 'panel') {
        const item = pluginSystem.registeredPanels.find(x => x.pluginId === p.pluginId && x.panel.id === p.panelId);
        if (!item) return 'UNAVAILABLE';
        return send(() => pluginSystem.openPluginPanel(item.pluginId,item.panel.id));
      }
      if (!only(p)) return 'INVALID_PARAMETERS';
      const reason = workspaceReason(action,workspaceState);
      if (reason) return reason;
      switch (action) {
        case 'fonts': return send(actions.handleOpenFontsModal);
        case 'palette': return send(actions.handleOpenPaletteCustomizerModal);
        case 'snap': return send(actions.handleOpenSnapSettingsModal);
        case 'canvasSize': return send(actions.handleOpenCanvasSizeModal);
        case 'curves': return send(layerOps.handleOpenCurvesModal);
        case 'modifySelection': return send(actions.handleOpenModifySelectionExpandModal);
        case 'saveSelection': return send(actions.handleOpenSaveSelectionModal);
        case 'loadSelection': return send(actions.handleOpenLoadSelectionModal);
        case 'size': return send(actions.handleOpenImageSizeModal);
        case 'color': return send(actions.handleOpenColorSettingsModal);
        case 'assign': return send(actions.handleOpenAssignProfileModal);
        case 'convert': return send(actions.handleOpenConvertProfileModal);
        case 'proof': return send(actions.handleOpenSoftProofModal);
        case 'styles': return !l || layerLocked ? 'INVALID_TARGET' : send(() => actions.handleOpenLayerStylesModal(l.id));
        case 'pbrExport': return send(actions.handleOpenPbrBatchExportModal);
        case 'plugins': return send(pluginSystem.openPluginsManager);
      }
      return 'INVALID_PARAMETERS';
    }
    if (command === 'effects.resolve' && action === 'cancel')
      return effectPreview ? send(() => setDraftEffect(null)) : 'NO_PREVIEW';
    if (!l || selectedLayerIds.length !== 1 || !selectedLayerIds.includes(l.id)) return 'INVALID_TARGET';
    if (layerLocked) return 'LOCKED';
    const id = l.id;
    if (command.startsWith('smartFilter.')) {
      if (effectiveEditTarget!=='layer') return 'INVALID_TARGET';
      const result = filterCheck(command,l,p,layerOps.selectedSmartFilterId);
      if (result) return result;
      const filterId = p.filterId as string;
      switch (command) {
        case 'smartFilter.clear': return send(()=>layerOps.handleClearAllSmartFilters(id));
        case 'smartFilter.remove': return send(()=>layerOps.handleRemoveSmartFilter(id,filterId));
        case 'smartFilter.copyTo': {
          const dst = layers.find(layer=>layer.id===p.layerId);
          if (!dst || dst.id===id || !canLayerReceiveSmartFilters(dst)) return 'INVALID_TARGET';
          if (isLayerOrParentLocked(layers,dst)) return 'LOCKED';
          if (dst.type!=='smart_object' && p.convert!==true) return 'SMART_OBJECT_REQUIRED';
          return send(()=>layerOps.handleCopySmartFilterToLayer(id,filterId??null,dst.id));
        }
        case 'smartFilter.select': return send(()=>layerOps.handleSelectSmartFilter(id,filterId??null));
        case 'smartFilter.duplicate': return send(()=>layerOps.handleDuplicateSmartFilter(id,filterId));
        case 'smartFilter.move': return send(()=>layerOps.handleReorderSmartFilters(id,filterId,String(p.anchorId),p.position as 'above'|'below'));
        case 'smartFilter.visibility': return send(()=>layerOps.handleUpdateSmartFilter(id,filterId,{enabled:p.visible===true}));
        case 'smartFilter.stackVisibility': return send(()=>layerOps.handleToggleAllSmartFilters(id,p.visible===true));
        case 'smartFilter.collapse': return send(()=>layerOps.handleToggleSmartFiltersCollapsed(id));
        default: return 'INVALID_PARAMETERS';
      }
    }
    if (command.startsWith('mask.')) {
      if (!rendererCapabilities.supportsLayerMasks) return 'UNSUPPORTED_RENDERER';
      const filter = target === 'filter-mask';
      const mask = filter ? l.smartFiltersMask : l.mask;
      if (command === 'mask.paste') {
        const error = clipboardError();
        if (error) return error;
        if (filter ? l.type!=='smart_object' || !mask : !canLayerHaveMask(l)) return 'INVALID_TARGET';
        if (Boolean(mask)!==p.replace) return 'DESTINATION_CHANGED';
        if (effectiveEditTarget!==(mask ? target : 'layer')) return 'INVALID_TARGET';
        return send(()=>filter ? layerOps.handlePasteFilterMask(id) : layerOps.handlePasteMask(id));
      }
      if (!mask) return 'NO_MASK';
      if (effectiveEditTarget !== target) return 'INVALID_TARGET';
      if (command === 'mask.requestApply') {
        if (l.type==='group' || l.type==='adjustment') return 'INVALID_TARGET';
        return send(()=>layerOps.handleRequestApplyMask(id));
      }
      if (command === 'mask.view') {
        if ((maskViewMode === 'grayscale-preview') === p.visible) return null;
        return send(() => filter ? layerOps.handleToggleFilterMaskPreview(id) : layerOps.handleToggleMaskPreview(id));
      }
      if (command === 'mask.delete')
        return send(() => filter ? layerOps.handleDeleteFilterMask(id) : layerOps.handleDeleteLayerMask(id));
      // The legacy image URL fallback decodes asynchronously, outside the edit transaction.
      if (!mask.surfaceId || !surfaceStore.get(mask.surfaceId)) return 'MASK_NOT_READY';
      if (command === 'mask.copy') return send(()=>{
        const snapshot = filter ? layerOps.handleCopyFilterMask(id) : layerOps.handleCopyMask(id);
        maskSource.current = snapshot ? {snapshot,width:doc.width,height:doc.height} : null;
      });
      if (command === 'mask.copyTo') {
        const dst = layers.find(item=>item.id===p.layerId);
        if (!dst || dst.id===id || !canLayerHaveMask(dst)) return 'INVALID_TARGET';
        if (isLayerOrParentLocked(layers,dst)) return 'LOCKED';
        if (Boolean(dst.mask)!==p.replace) return 'DESTINATION_CHANGED';
        return send(()=>layerOps.handleCopyMaskToLayer(id,dst.id));
      }
      if (command === 'mask.reset') {
        const value = p.color === 'white' ? 255 : 0;
        return send(() => filter ? layerOps.handleResetFilterMask(id,value) : layerOps.handleResetLayerMask(id,value));
      }
      if (command === 'mask.invert') return send(() => {
        const operation = filter ? layerOps.handleInvertFilterMask(id) : layerOps.handleInvertLayerMask(id);
        // Loaded surfaces commit synchronously. The session checks revision after flushSync.
        void operation.catch(error=>console.error('Mask inversion failed',error));
      });
      return 'INVALID_PARAMETERS';
    }
    if (command === 'effects.preview') {
      const next = preparePreview(l,p,rendererCapabilities);
      if (typeof next === 'string') return next;
      return send(() => setDraftEffect({ tab:workspaceDocs.activeTabId, source:layers, next, params:p, target:effectiveEditTarget }));
    }
    if (command === 'effects.resolve') {
      if (!effectPreview) return 'NO_PREVIEW';
      const { params } = effectPreview;
      const next = preparePreview(l,params,rendererCapabilities);
      if (typeof next === 'string') return next;
      return send(() => {
        setDraftEffect(null);
        switch (params.action) {
          case 'style': return actions.handleCommitLayerStyles(id,next.layerStyles);
          case 'filter': {
            const f = next.smartFilters!.find(x => x.id === params.filterId)!;
            return layerOps.handleUpdateSmartFilter(id,f.id,{enabled:f.enabled,opacity:f.opacity},'Editar filtro inteligente');
          }
          case 'mask': return layerOps.handleUpdateLayerMask(id,{enabled:next.mask!.enabled},'Activar o desactivar máscara');
          case 'filterMask': return layerOps.handleUpdateFilterMask(id,{enabled:next.smartFiltersMask!.enabled},'Activar o desactivar máscara de filtros');
          case 'blend': return layerOps.handleUpdateLayer(id,{blendMode:next.blendMode},'Modo de fusión');
          default: return layerOps.handleUpdateLayer(id,{adjustmentData:next.adjustmentData},'Editar mapa de degradado');
        }
      });
    }
    if (action === 'liquify') {
      if (!only(p,'points','settings','filterId')) return 'INVALID_PARAMETERS';
      if (l.type!=='smart_object' || effectiveEditTarget!=='layer') return 'INVALID_TARGET';
      const current=l.smartFilters?.find(f=>f.id===p.filterId && f.type==='liquify');
      if ('filterId' in p && (!current || typeof p.filterId!=='string')) return 'INVALID_TARGET';
      const stroke=liquifyStroke(p.points,p.settings,doc.width,doc.height);
      if (!stroke) return 'INVALID_PARAMETERS';
      const workspace=liquifyPreview;
      // Mount the same session used by the HUD before its pointer handlers read the session ref.
      flushSync(()=>{
        workspace.handleStartLiquifySession(l,current);
        workspace.handleLiquifyChangeTool(stroke.mode);
        workspace.handleLiquifyUpdateBrush(stroke.brush);
      });
      let changed=false;
      try {
        flushSync(()=>{
          workspace.handleLiquifyStrokeStart();
          let prev=stroke.points[0];
          for (const pt of stroke.points) {
            if (workspace.handleLiquifyDab(pt.x,pt.y,prev.x,prev.y)) changed=true;
            prev=pt;
          }
          workspace.handleLiquifyStrokeEnd();
        });
        if (!changed) return 'NO_EFFECT';
        return send(()=>{void workspace.handleLiquifyApply('smart-object');});
      } finally {
        if (!changed) flushSync(workspace.handleLiquifyCancel);
      }
    }
    if (action === 'tune') {
      if (!only(p,'kind','settings','filterId') || typeof kind!=='string') return 'INVALID_PARAMETERS';
      if (effectiveEditTarget!=='layer') return 'INVALID_TARGET';
      if (l.type==='smart_object') {
        if (typeof p.filterId!=='string') return 'INVALID_PARAMETERS';
        const filter=l.smartFilters?.find(item=>item.id===p.filterId);
        if (!filter || filter.type!==kind || filter.data.type!==kind || !isProfessionalFilterType(filter.data.type)) return 'INVALID_TARGET';
        const data=tuneFilter(filter.data as import('./filters/types').ProfessionalFilterData,p.settings);
        if (!data) return 'INVALID_PARAMETERS';
        return send(()=>layerOps.handleUpdateSmartFilter(id,filter.id,{data},'Editar filtro inteligente'));
      }
      if (l.type!=='adjustment' || !l.adjustmentData || l.adjustmentData.type!==kind || 'filterId' in p)
        return 'INVALID_TARGET';
      if (!rendererCapabilities.supportsAdjustmentLayers) return 'UNSUPPORTED_RENDERER';
      const adjustmentData=tuneAdjustment(l.adjustmentData,p.settings);
      if (!adjustmentData) return 'INVALID_PARAMETERS';
      return send(()=>layerOps.handleUpdateLayer(id,{adjustmentData},'Editar ajuste'));
    }
    if(action==='retouch'){
      if(!only(p,'settings') || !validTypography(p.settings))return 'INVALID_PARAMETERS';
      const smartObjectData=retouch(l,p.settings);
      if(!smartObjectData || effectiveEditTarget!=='layer')return 'INVALID_TARGET';
      return send(()=>layerOps.handleUpdateLayer(id,{smartObjectData},'Ajustar efecto de impresión'));
    }
    if (action==='separateTypography'){
      const settings=p.settings;
      const source=l.objects?.filter(o=>o.type==='text');
      if(!only(p,'settings') || !validTypography(settings)) return 'INVALID_PARAMETERS';
      if(l.type!=='text' || source?.length!==1 || layers.some(x=>x.smartObjectData?.textSourceId===source[0].id))
        return 'INVALID_TARGET';
      return send(()=>layerOps.handleSeparateTrail(source[0].id,settings));
    }
    if (!only(p,...(action === 'text' ? ['objectId','text'] : action === 'separateTrail' ? ['objectId'] : action === 'target' ? ['target'] :
      action === 'filter' || action === 'adjustment' ? ['kind'] : []))) return 'INVALID_PARAMETERS';
    if (['mask','filterMask','link','filterLink'].includes(String(action)) && !rendererCapabilities.supportsLayerMasks)
      return 'UNSUPPORTED_RENDERER';
    switch (action) {
      case 'target':
        if (target !== 'layer' && !(target === 'mask' && l.mask) && !(target === 'filter-mask' && l.smartFiltersMask)) return 'INVALID_TARGET';
        return send(() => layerOps.handleSelectLayer(id,{target}));
      case 'mask': return l.mask || !canLayerHaveMask(l) ? 'INVALID_TARGET' : send(() => layerOps.handleAddLayerMask(id));
      case 'filterMask': return l.smartFiltersMask || !l.smartFilters?.length ? 'INVALID_TARGET' : send(() => layerOps.handleAddFilterMask(id));
      case 'link': return l.mask ? send(() => layerOps.handleToggleMaskLink(id)) : 'NO_MASK';
      case 'filterLink': return l.smartFiltersMask ? send(() => layerOps.handleToggleFilterMaskLink(id)) : 'NO_MASK';
      case 'clip': return !l.clippingMask && !canLayerBeClipped(layers,id) ? 'NO_BASE' : send(() => layerOps.handleToggleClippingMask(id));
      case 'smart':
        if (l.objects?.some(o => layers.some(x => x.smartObjectData?.textSourceId === o.id))) return 'LINKED_SOURCE';
        return !['raster','text','vector','shape'].includes(l.type) ? 'INVALID_TARGET' :
        send(() => layerOps.handleConvertToSmartObject(id));
      case 'filter':
        if (l.type !== 'smart_object') return 'SMART_OBJECT_REQUIRED';
        if (!isSmartFilterEffectType(kind) || kind === 'camera-raw' || kind === 'liquify') return 'INVALID_PARAMETERS';
        return send(() => layerOps.handleAddSmartFilter(id,kind));
      case 'adjustment':
        if (!rendererCapabilities.supportsAdjustmentLayers) return 'UNSUPPORTED_RENDERER';
        if (typeof kind !== 'string' || !(kind === 'color-fill' || kind === 'gradient-fill' || isPixelAdjustmentType(kind))) return 'INVALID_PARAMETERS';
        return send(() => layerOps.handleAddAdjustmentLayer(kind));
      case 'separateTrail':
        if (l.type !== 'text' || typeof objectId !== 'string' ||
            !l.objects?.some(o => o.id === objectId && o.type === 'text' && o.textPathData) ||
            layers.some(x => x.smartObjectData?.textSourceId === objectId ||
              (x !== l && x.objects?.some(o => o.id === objectId)))) return 'INVALID_TARGET';
        return send(() => layerOps.handleSeparateTrail(objectId));
      case 'text':
        if (l.type !== 'text') return 'INVALID_TARGET';
        if (typeof text !== 'string' || !text.trim() || text.length > 4096 || typeof objectId !== 'string') return 'INVALID_PARAMETERS';
        if (!l.objects?.some(o => o.id === objectId && o.type === 'text') ||
          layers.some(other => other !== l && other.objects?.some(o => o.id === objectId))) return 'INVALID_TARGET';
        if (layers.some(x => x.smartObjectData?.textSourceId === objectId && isLayerOrParentLocked(layers,x))) return 'LOCKED';
        return send(() => layerOps.handleUpdateVectorObject(id,objectId,{text},'Cambiar texto'));
      default: return 'INVALID_PARAMETERS';
    }
  }
  const workspaceInfo = {
    mirror:prefs.mirror.enabled, snap:prefs.snapConfig,
    colorMode:prefs.colorSettings.viewColorMode,compareOriginal:!!prefs.colorSettings.compareOriginal,
    maskForeground:layerOps.maskForegroundColor,maskBackground:layerOps.maskBackgroundColor,
    savedSelections:selectionAi.savedSelections.length,
  };
  const canvasInputs = { documentName:doc.name,workingProfile:doc.workingProfile??doc.colorSpace,homeVisible,detections:selectionAi.detectedObjects.length,
    liquify:!!liquifyPreview.liquifySession, pixelClipboard:selectionAi.selectionClipboard,brushes:prefs.allBrushPresets,
    sample:prefs.colorSettings.eyedropperTarget,comparing:liquifyPreview.smartFilterCompareOriginal, snapshots:doc.snapshots,comments:doc.comments,presets:prefs.gradientPresets,
    styleClipboard:layerOps.copiedLayerStyle, snap:prefs.snapConfig,mirror:prefs.mirror.enabled,colorMode:workspaceInfo.colorMode,
    compareOriginal:workspaceInfo.compareOriginal,foreground:workspaceInfo.maskForeground,background:workspaceInfo.maskBackground,
    savedCount:workspaceInfo.savedSelections, maskClipboard:layerOps.copiedMask, maskViewMode, effectPreview, modal:activeModal.type, cloneSourceAnchor, tool: prefs.activeTool, shape: prefs.activeShape, settings: prefs.toolSettings,
    gradient: prefs.gradientSettings, selection: selectionAi.selectionToolSettings, crop: prefs.cropBox,
    transform: Boolean(freeTransform?.active), preview: freeTransform, rotation: prefs.viewRotation,
    flipH: prefs.viewFlipH, flipV: prefs.viewFlipV };
  function canvasReady(command: string, params: Record<string, unknown>) {
    const port = canvasPort.current;
    if (!port || port.pointerDown()) return false;
    if (port.interaction === 'idle') return true;
    return port.interaction === 'pen-building' && isPenDraftingTool(prefs.activeTool) &&
      ((command === 'canvas.gesture' && params.tool === prefs.activeTool) ||
       (command === 'canvas.action' && /^(pen(Cancel|Close|Finish|Undo)|enter|escape)$/.test(String(params.action))));
  }
  function runCanvas(command: CanvasCommand, params: Record<string, unknown>) {
    const port = canvasPort.current;
    if (!port) return 'NO_CANVAS';
    const error = validateCanvas(command, params, doc.width, doc.height);
    if (error) return error;
    const tool = params.tool as ToolType;
    const args = payload(params);
    if (command === 'canvas.gesture') {
      if (prefs.activeTool !== tool) return 'WRONG_TOOL';
      if (layerLocked && ['brush','eraser','clone-stamp','healing-brush','fill','direct-select'].includes(tool)) return 'LOCKED';
      if (tool === 'clone-stamp' || tool === 'healing-brush') {
        if (isAnyMaskEditing || !activeLayerObj?.visible) return 'INVALID_TARGET';
        if (!args.alt && !cloneSourceAnchor && (tool === 'clone-stamp' || prefs.toolSettings.healingMode === 'sampled'))
          return 'NO_SAMPLE';
      }
      return port.dispatch(params as Gesture) ? null : 'VERIFY_STATE';
    }
    if (command === 'canvas.configure') {
      const targetMode = (args.targetMode as GradientToolSettings['targetMode']) ?? prefs.gradientSettings.targetMode;
      const current = tool === 'gradient' && targetMode === 'layer' && effectiveEditTarget === 'layer' &&
        activeLayerObj?.type === 'gradient' ? activeLayerObj : undefined;
      const { targetMode: _mode, globalOpacity, gradientShape, colorStops, opacityStops, ...data } = args;
      const updateGradient = globalOpacity !== undefined || gradientShape !== undefined ||
        colorStops !== undefined || opacityStops !== undefined || Object.keys(data).length > 0;
      const editingText = tool === 'text' && selectedVectorObject?.type === 'text' && !isAnyMaskEditing && Object.keys(args).length > 0;
      if (((current && updateGradient) || editingText) && layerLocked) return 'LOCKED';
      flushSync(() => {
        prefs.handleSelectTool(tool);
        if (isSelectionTool(tool)) actions.handleUpdateSelectionSettingsPartial(args);
        else if (tool === 'gradient') {
          const base = current?.gradientData ?? prefs.gradientSettings.data;
          const next = { ...base, ...data, shape: (gradientShape as GradientShapeType) ?? base.shape,
            opacityStops: opacityStops ? (opacityStops as GradientOpacityStop[]).map((stop, i) =>
              ({ ...stop, id: 'opacity-' + i })) : base.opacityStops,
            colorStops: colorStops ? (colorStops as GradientColorStop[]).map((stop, i) =>
              ({ ...stop, id: 'stop-' + i })) : base.colorStops };
          if (current && updateGradient) layerOps.handleUpdateGradientLayer(current.id, next, {
            opacity: typeof globalOpacity === 'number' ? globalOpacity / 100 : undefined,
            actionName: 'Modificar degradado',
          });
          prefs.handleUpdateGradientSettings({ targetMode, data: next,
            globalOpacity: (globalOpacity as number) ?? prefs.gradientSettings.globalOpacity });
        } else {
          const { shape, ...settings } = args;
          if (shape) prefs.setActiveShape(shape as ShapeType);
          if (Object.keys(settings).length) prefs.handleUpdateToolSettingsPartial(settings);
          if (editingText && selectedVectorObject) {
            const { textColor, ...typography } = settings;
            actions.handleUpdateActiveVectorObject(selectedVectorObject.id,
              { ...typography, ...(typeof textColor === 'string' && { fill: textColor }) }, 'Ajustar texto');
          }
        }
      });
      return null;
    }
    if (command === 'canvas.workspace') {
      const action = String(args.action);
      const reason = workspaceReason(action,workspaceState);
      if (reason) return reason;
      const color = args.color;
      if (action==='maskForeground' || action==='maskBackground') {
        if (typeof color!=='string' || !/^#[0-9a-f]{6}$/i.test(color)) return 'INVALID_COLOR';
        flushSync(()=>action==='maskForeground' ? layerOps.handleMaskForegroundColorChange(color) :
          layerOps.handleMaskBackgroundColorChange(color));
        return null;
      }
      if (color!==undefined) return 'INVALID_PARAMETERS';
      if (action.startsWith('brush')) {
        const selection = prefs.activeTool==='select-brush';
        const settings = selection ? selectionAi.selectionToolSettings : prefs.toolSettings;
        const direction = action.endsWith('Increase') ? 'increase' : 'decrease';
        const patch = action.startsWith('brushSize') ? {brushSize:adjustBrushSize(settings.brushSize,direction)} :
          {brushHardness:adjustBrushHardness(settings.brushHardness,direction)};
        flushSync(()=>selection ? actions.handleUpdateSelectionSettingsPartial(patch) : prefs.setToolSettings(prev=>({...prev,...patch})));
        return null;
      }
      const controls:Record<string,()=>void> = {
        selectAll:selectionAi.handleSelectAll,deselect:selectionAi.handleDeselect,invertSelection:selectionAi.handleInvertSelection,
        swapMaskColors:layerOps.handleSwapMaskColors,resetMaskColors:layerOps.handleResetMaskColors,
        mirror:prefs.handleToggleMirror,resetView:prefs.handleResetViewTransform,fit:actions.handleFitToScreen,
        zoomIn:()=>requestZoomStep('in'),
        zoomOut:()=>requestZoomStep('out'),
        softProof:prefs.handleToggleSoftProof,gamutWarning:prefs.handleToggleGamutWarning,
        compareOriginal:prefs.handleToggleCompareOriginal,rawUnmanaged:prefs.handleToggleRawUnmanaged,
        snapToggle:()=>prefs.handleUpdateSnapConfig({enabled:!prefs.snapConfig.enabled}),
        smartGuides:()=>prefs.handleUpdateSnapConfig({smartGuides:!prefs.snapConfig.smartGuides}),
        gridToggle:()=>prefs.handleUpdateSnapConfig({showGrid:!prefs.snapConfig.showGrid}),
        compositionGuideCycle:prefs.handleCycleCompositionGuide,
      };
      if (!Object.hasOwn(controls,action)) return 'INVALID_PARAMETERS';
      flushSync(controls[action]);
      return null;
    }
    if (command === 'canvas.view') {
      flushSync(() => {
        if (typeof args.zoom === 'number') requestExternalZoom(args.zoom);
        if (typeof args.rotation === 'number') prefs.handleViewRotationChange(args.rotation);
        if (args.flipH !== undefined && args.flipH !== prefs.viewFlipH) prefs.handleToggleFlipView();
        if (args.flipV !== undefined && args.flipV !== prefs.viewFlipV) prefs.handleToggleFlipViewVertical();
      });
      return null;
    }
    if (command === 'canvas.transform') {
      if (!freeTransform?.active) return 'NO_TRANSFORM';
      let next = { ...freeTransform };
      if (typeof args.lockAspectRatio === 'boolean') next.lockAspectRatio = args.lockAspectRatio;
      if (next.lockAspectRatio && args.width !== undefined && args.height !== undefined) return 'LOCKED_RATIO';
      for (const axis of ['width','height'] as const) {
        const value = args[axis];
        if (typeof value === 'number') next = { ...next, ...resizeTransform(next, axis, Math.round(value)) };
      }
      if (typeof args.rotation === 'number') next = { ...next, ...rotateTransform(next, args.rotation) };
      if (args.x !== undefined || args.y !== undefined) {
        next = { ...next, ...translateTransform(next, Number(args.x ?? next.x) - next.x, Number(args.y ?? next.y) - next.y) };
      }
      if (Math.max(next.width, next.height) > 16384) return 'INVALID_SIZE';
      flushSync(() => actions.handleUpdateFreeTransformPartial(next));
      return null;
    }
    const action = args.action;
    if (typeof action === 'string' && action.startsWith('pen')) {
      if (!isPenDraftingTool(prefs.activeTool)) return 'WRONG_TOOL';
      flushSync(() => window.dispatchEvent(new CustomEvent('camaleon:pen-action',
        { detail: { action: action.slice(3).toLowerCase() } })));
      return null;
    }
    if ((action === 'applyTransform' || action === 'cancelTransform') && !freeTransform?.active) return 'NO_TRANSFORM';
    if (action === 'startTransform' && (!canTransform || layerLocked)) return 'INVALID_TARGET';
    if ((action === 'applyCrop' || action === 'cancelCrop') && prefs.activeTool !== 'crop') return 'WRONG_TOOL';
    flushSync(() => {
      switch (action) {
        case 'newLayer': return layerOps.handleAddEmptyLayer();
        case 'applyCrop': return layerOps.handleApplyCrop();
        case 'cancelCrop': return layerOps.handleCancelCrop();
        case 'startTransform': return layerOps.handleStartFreeTransform();
        case 'applyTransform': return layerOps.handleCommitFreeTransform();
        case 'cancelTransform': return layerOps.handleCancelFreeTransform();
        case 'escape': case 'enter':
          window.dispatchEvent(new KeyboardEvent('keydown', { key: action === 'escape' ? 'Escape' : 'Enter', bubbles: true }));
      }
    });
    return null;
  }
  const [recipe] = useState(() => new RecipeSession());
  const reference = useRef<Awaited<ReturnType<typeof captureProject>> | null>(null);
  const agentReference = useRef<Awaited<ReturnType<typeof captureProject>> | null>(null);
  const fileJob = useRef(false);
  const [,refreshAfterFile] = useReducer((n:number)=>n+1,0);
  const [session] = useState(() => new EditSession());
  const [agent] = useState(() => mcpWindow ?
    new McpSession(editorCommandRegistry, () => setDraftEffect(null)) : null);
  useEffect(() => agent ? connectMcp(agent) : undefined,[agent]);
  const canConnect = !isModalOpen(activeModal) && !effectPreview && !projectLifecycle.importProgress &&
    !freeTransform?.active && !recipe.active && !recipe.busy && !session.busy && !fileJob.current;
  // Register core editor commands and attach safe same-origin automation bridge
  React.useLayoutEffect(() => {
    const tabId = workspaceDocs.activeTabId;
    const available = () => !homeVisible && !!tabId && !projectLifecycle.importProgress &&
      tabId === workspaceDocs.activeTabIdRef.current && doc === docRef.current && layers === layersRef.current;
    let mounted = true;
    const context = session.update({
      tabId, documentId: doc.id, revision: historyState.mutationVersion, index: historyState.index,
      layers, active: activeLayerId, selected: selectedLayerIds, target: effectiveEditTarget,
      vector: selectedVectorObjectId, filter: layerOps.selectedSmartFilterId,
      selectionVersion: selectionAi.selectionState.surfaceVersion, locked: layerLocked,
      undo: selectCanUndo(historyState), redo: selectCanRedo(historyState),
      canvasInputs, runCanvas, runEffect,
      runEditing:async (command,p)=>{
        const result=flushSync(()=>editing().run(command,p));
        if(typeof result==='string') return result;
        if(result) {
          await result;
          // React publishes the state of asynchronous renderers after their promise resolves.
          await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
        }
        return null;
      },
      ready: (command, p) => !fileJob.current && mounted && available() && historyStateRef.current === historyState &&
        activeLayerIdRef.current === activeLayerId && !isModalOpen(activeModal) &&
        (!freeTransform?.active || command === 'canvas.transform' ||
          (command === 'canvas.action' && ['applyTransform','cancelTransform'].includes(String(p.action)))) &&
        !projectLifecycle.savingProgressByTabId[tabId] && !selectionAi.aiProcessingStatus && !selectionAi.aiDownloadPrompt && !liquifyPreview.liquifySession &&
        (!effectPreview || command === 'effects.resolve') &&
        canvasReady(command, p) &&
        !document.activeElement?.matches('input:not([type=range]),textarea,[contenteditable=true]'),
      apply: (command, p) => flushSync(() => {
        switch (command) {
          case 'layer.select': return layerOps.handleSelectLayer(String(p.layerId), { ctrlKey: p.mode === 'toggle' });
          case 'layer.duplicate': return layerOps.handleDuplicateSelectedLayers();
          case 'layer.rename': return renameLayer(layerOps.handleUpdateLayer, activeLayerId, String(p.name));
          case 'layer.opacity': return setLayerOpacity(layerOps.handleUpdateLayer, activeLayerId, Number(p.percent));
          case 'layer.visibility': return layerOps.handleToggleVisibility(activeLayerId);
          case 'layer.group': return layerOps.handleGroupSelectedLayers();
          case 'history.undo': return actions.handleUndo();
          case 'history.redo': return actions.handleRedo();
        }
      }),
    });
    agent?.update(available() ? {tab:tabId,doc:doc.id,context,transforming:!!freeTransform?.active,
      pixels:selectionAi.selectionClipboard,style:layerOps.copiedLayerStyle,ready:!isModalOpen(activeModal) &&
      !recipe.active && !recipe.busy && !fileJob.current && !freeTransform?.active} :
      homeVisible ? {tab:tabId,doc:doc.id,context,home:true,ready:canConnect} : undefined);
    const gradientOptions = prefs.gradientSettings;
    recipe.frame = {tab:tabId,context,doc,layers,active:activeLayerId,selected:selectedLayerIds,target:effectiveEditTarget,
      vector:selectedVectorObjectId,engine:rendererCapabilities.backend,tool:prefs.activeTool,
      options: prefs.activeTool === 'gradient' ? {...gradientOptions.data,gradientShape:gradientOptions.data.shape,
        targetMode:gradientOptions.targetMode,globalOpacity:gradientOptions.globalOpacity,
        colorStops:gradientOptions.data.colorStops.map(({color,position,midpoint}) => ({color,position,midpoint})),
        opacityStops:gradientOptions.data.opacityStops.map(({opacity,position}) => ({opacity,position}))} :
        {...prefs.toolSettings,shape:prefs.activeShape},
      selection:selectionAi.selectionState.hasSelection,preview:!!effectPreview};
    function inventoryContext() {
        const modal = activeModal.type;
        const pending = [
          ...(liquifyPreview.liquifySession ? ['liquify'] : []),
          ...(selectionAi.aiDownloadPrompt ? ['aiConsent'] : []),
          ...(fileJob.current ? ['file'] : []),
          ...(recipe.busy ? ['recipe'] : []),
          ...(effectPreview ? ['effectPreview'] : []),
          ...(projectLifecycle.importProgress ? ['import'] : []),
          ...(projectLifecycle.savingProgressByTabId[tabId] ? ['save'] : []),
          ...(selectionAi.aiProcessingStatus ? ['ai'] : []),
          ...(freeTransform?.active ? ['transform'] : []),
        ];
        const flags = { undo: selectCanUndo(historyState), redo: selectCanRedo(historyState),
          pixels: selectionAi.selectionState.hasSelection, transform: canTransform, merge: canMerge,
          copy: canCopyPixels(activeLayerObj), cut: canCutPixels(activeLayerObj) };
        return {modal,pending,blocked:restrictions(rendererCapabilities, activeLayerObj, layerLocked, flags, modal, pending)};
    }
    function fileReady(p?:Record<string,unknown>) {
      if (p && (!available() || p.context !== context)) throw Error('STALE_CONTEXT');
      if (!mounted || fileJob.current || recipe.active || recipe.busy || session.busy || effectPreview ||
        freeTransform?.active || isModalOpen(activeModal) || projectLifecycle.importProgress ||
        projectLifecycle.savingProgressByTabId[tabId] || selectionAi.aiProcessingStatus ||
        selectionAi.aiDownloadPrompt || liquifyPreview.liquifySession ||
        (!homeVisible && !canvasReady('files',{}))) throw Error('BUSY');
    }
    async function exclusive<T>(work:()=>Promise<T>) {
      fileJob.current = true;
      try { return await work(); } finally { fileJob.current = false; if (agent) flushSync(refreshAfterFile); }
    }
    async function importAsset(file:File,guard?:()=>boolean) {
      let layerId:string|undefined;
      await projectLifecycle.handleImportImage(file,{
        guard:()=>available() && activeModalRef.current.type==='none' && recipe.frame.context===context && (!guard || guard()),
        committed:id=>{ layerId=id; },
      });
      if (!layerId || recipe.frame.tab!==tabId) throw Error('IMPORT_PENDING_OR_FAILED');
      return layerId;
    }
    async function review(p:Record<string,unknown>,compare:boolean) {
      fileReady(p);
      const slot=agent?.reviewing() ? agentReference : reference;
      if (compare && !slot.current) throw Error('NO_REFERENCE');
      const png = p.png;
      if (png !== undefined && (!(png instanceof File) || png.type !== 'image/png')) throw Error('PNG_REQUIRED');
      return exclusive(async () => {
        await projectLifecycle.ensureDeferredLayersHydrated(undefined,tabId);
        if (recipe.frame.context !== context || !available()) throw Error('STALE_CONTEXT');
        const capture = await captureProject(recipe.frame,prefs.colorSettings);
        const result = compare ? await compareProject(slot.current!,capture,png) :
          {document:capture.spec,engine:capture.engine,layers:capture.tree.length};
        if (recipe.frame.context !== context || !available()) throw Error('STALE_CONTEXT');
        if (!compare) slot.current = capture;
        return result;
      });
    }
    const edit = (id:Parameters<EditSession['run']>[0],p:Record<string,unknown>) =>
      recipe.track(id,p,() => session.run(id,p));
    const unregister = registerEditorCommands(editorCommandRegistry, {
      'files.create': p => {
        fileReady();
        const {width,height,name,background='transparent'} = p;
        if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) ||
          typeof name !== 'string' || !name.trim() || name.length > 128 || /[\\/]/.test(name) ||
          typeof background !== 'string' || !/^(transparent|#[0-9a-fA-F]{6})$/.test(background)) throw Error('INVALID_DOCUMENT');
        const id = 'doc_' + crypto.randomUUID();
        flushSync(() => projectLifecycle.handleCreateDocument({...INITIAL_DOC,id,name:name.trim(),width,height,
          bitDepth:8,backgroundColor:background,blendColorPolicy:prefs.colorSettings.blendColorPolicy}));
        return {created:recipe.frame.doc.id === id && recipe.frame.tab !== tabId,tabId:recipe.frame.tab,documentId:id};
      },
      'files.open': async ({file}) => {
        fileReady();
        if (file === undefined) {
          actions.handleOpenProjectShortcut();
          return {pickerRequested:true};
        }
        if (!(file instanceof File) || !/\.(cami|camaleon|psd)$/i.test(file.name)) throw Error('FILE_REQUIRED');
        return exclusive(async () => {
          const opened = await projectLifecycle.handleOpenProjectFile(file);
          return {opened:!!opened && opened === recipe.frame.tab && opened !== tabId,tabId:opened ?? null};
        });
      },
      'selection.ai': p => {
        fileReady(p);
        return exclusive(async () => {
          if (p.action==='detect') {
            const count=await selectionAi.handleAiDetectObjects();
            if (count!==undefined) return {count};
          } else {
            if (!selectionAi.selectionState.hasSelection || layerLocked || selectedLayerIds.length!==1 ||
                effectiveEditTarget!=='layer') throw Error('INVALID_TARGET');
            if (await selectionAi.handleAiInpaintSelection()) return {filled:true};
          }
          throw Error('AI_CANCELLED_OR_FAILED');
        });
      },
      'files.importPng': p => {
        fileReady(p);
        const file=agentPng(p.png);
        if (layerLocked || selectedLayerIds.length!==1 || effectiveEditTarget!=='layer') throw Error('INVALID_TARGET');
        const guard=agent?.downloadGuard();
        return exclusive(async () => ({status:'confirmed',layerId:await importAsset(file,guard)}));
      },
      'files.atlas': p => {
        fileReady(p);
        const pluginId='camaleon-starter-sprite-atlas', id='sprite-atlas-json';
        const {rows,cols}=p;
        if (typeof rows!=='number' || typeof cols!=='number' || !Number.isInteger(rows) || !Number.isInteger(cols) ||
            rows>doc.height || cols>doc.width || !pluginSystem.registeredExporters.some(e=>e.pluginId===pluginId && e.exporter.id===id))
          throw Error('INVALID_ATLAS');
        return exclusive(async () => {
          await projectLifecycle.ensureDeferredLayersHydrated(undefined,tabId);
          if (!available() || recipe.frame.context!==context) throw Error('STALE_CONTEXT');
          const {rgba}=await captureProject(recipe.frame,prefs.colorSettings);
          const result=await pluginSystem.runPluginExporter(pluginId,id,rgba,doc.width,doc.height,'atlas',{cols,rows});
          if (!available() || recipe.frame.context!==context) throw Error('STALE_CONTEXT');
          const bytes=new Uint8Array(result.bytes);
          const atlas=JSON.parse(new TextDecoder().decode(bytes));
          if (atlas?.grid?.cols!==cols || atlas?.grid?.rows!==rows || atlas?.frames?.length!==rows*cols) throw Error('INVALID_ATLAS');
          const a=document.createElement('a');
          const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'}));
          try { a.href=url; a.download='atlas.json'; a.click(); } finally { setTimeout(()=>URL.revokeObjectURL(url),30000); }
          return {downloadRequested:true,frames:rows*cols};
        });
      },
      'files.recovery': async p => {
        if (p.action==='startup') {
          if (activeModal.type!=='recovery' || fileJob.current || recipe.active || recipe.busy || session.busy) throw Error('NO_RECOVERY');
          flushSync(()=>projectLifecycle.handleRecoverProject());
          if (!recipe.frame.tab || recipe.frame.tab===tabId) throw Error('RECOVERY_FAILED');
          return {opened:true,tabId:recipe.frame.tab};
        }
        fileReady();
        if (p.action==='list') return {drafts:projectLifecycle.recoveryDrafts.map(({sessionId,updatedAt,documentName})=>({sessionId,updatedAt,documentName}))};
        const draft=projectLifecycle.recoveryDrafts.find(d=>d.sessionId===p.sessionId && d.updatedAt===p.updatedAt);
        if (!draft) throw Error('UNKNOWN_DRAFT');
        return exclusive(async () => {
          const restored=await projectLifecycle.handleOpenRecoveryDraftSession(draft.sessionId,draft.updatedAt);
          if (!restored) throw Error('RECOVERY_FAILED');
          return {opened:true};
        });
      },
      'files.png': p => {
        fileReady(p);
        const guard = agent?.downloadGuard();
        const frame = recipe.frame;
        return exclusive(async () => {
          await projectLifecycle.ensureDeferredLayersHydrated(undefined,tabId);
          const check = () => {
            if (!available() || recipe.frame.context !== context || (guard && !guard())) throw Error('STALE_CONTEXT');
          };
          check();
          const blob = await renderProjectPng(recipe.frame,prefs.colorSettings);
          check();
          const a = document.createElement('a');
          a.download = (frame.doc.name.replace(/\.(cami|camaleon|png)$/i,'').replace(/[^\p{L}\p{N} _-]/gu,'_').trim().slice(0,100) || 'Camaleon')+'.png';
          const url = URL.createObjectURL(blob);
          try { a.href = url; a.click(); } finally { setTimeout(()=>URL.revokeObjectURL(url),30000); }
          return {downloadRequested:true,bytes:blob.size};
        });
      },
      'files.save': p => {
        fileReady(p);
        if (!window.confirm('¿Guardar el proyecto activo y sobrescribir el archivo vinculado si existe?')) throw Error('CANCELLED');
        return exclusive(async () => ({saved:await projectLifecycle.handleSaveProject()}));
      },
      'files.asset': p => {
        fileReady(p);
        const {file,kind} = p;
        if (!(file instanceof File) || !file.size) throw Error('FILE_REQUIRED');
        return exclusive(async () => {
          if (kind === 'font') {
            if (!/\.(otf|ttf|woff2?)$/i.test(file.name) || (selectedVectorObjectId && layerLocked)) throw Error('INVALID_FONT_TARGET');
            const family = await actions.handleInstallFontFile(file);
            if (!family) throw Error('FONT_FAILED');
            return {family};
          }
          if (kind === 'brush') {
            const {added} = await readBrushFiles([file]);
            if (!added.length || recipe.frame.context !== context) throw Error('BRUSH_FAILED');
            flushSync(()=>{ prefs.handleAddCustomBrushes(added); prefs.handleSelectBrushPreset(added[0]); });
            return {brushes:added.map(b=>b.id)};
          }
          if (kind !== 'image' || !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) throw Error('INVALID_IMAGE');
          if (layerLocked && activeLayerObj?.type==='empty') throw Error('INVALID_TARGET');
          return {layers:[await importAsset(file)]};
        });
      },
      'panel.closeMenu': p => {
        fileReady(p);
        const event = new CustomEvent('camaleon:close-layer-menu',{detail:p.menu,cancelable:true});
        if (flushSync(()=>window.dispatchEvent(event))) throw Error('MENU_NOT_OPEN');
        return {closed:p.menu};
      },
      'plugin.run': p => {
        fileReady(p);
        const {pluginId,id,kind,values} = p;
        if (typeof pluginId !== 'string' || typeof id !== 'string' || layerLocked || selectedLayerIds.length !== 1 ||
            effectiveEditTarget !== 'layer') throw Error('INVALID_TARGET');
        return exclusive(async () => {
          if (kind === 'command' && values === undefined && pluginSystem.registeredCommands.some(c=>c.pluginId===pluginId && c.command.id===id)) {
            if (await pluginSystem.runPluginCommand(pluginId,id)) return {executed:id};
          } else if (kind === 'filter' && activeLayerObj?.type === 'raster' &&
              pluginSystem.registeredFilters.some(c=>c.pluginId===pluginId && c.filter.id===id)) {
            if (values && Object.values(values).some(v=>!['string','boolean','number'].includes(typeof v))) throw Error('INVALID_VALUES');
            if (await pluginSystem.applyPluginFilterToActiveLayer(pluginId,id,values as Record<string,string|number|boolean>)) return {executed:id};
          }
          throw Error('PLUGIN_UNAVAILABLE');
        });
      },
      'files.copy': p => {
        fileReady(p);
        return exclusive(async () => ({downloadRequested:await projectLifecycle.handleSaveProjectCopy(agent?.downloadGuard())}));
      },
      'recipe.start': p => { fileReady(p); return recipe.start(); },
      'recipe.stop': p => {
        if (!p.discard && p.context !== context) throw Error('STALE_CONTEXT');
        const result = recipe.stop(p.discard === true);
        if (agent) flushSync(refreshAfterFile);
        return result;
      },
      'recipe.play': async p => {
        fileReady(p);
        try { return await recipe.play(p.recipe,editorCommandRegistry,agent?.recipeGuard()); }
        finally { if (agent) flushSync(refreshAfterFile); }
      },
      'review.preview': p => {
        fileReady(p);
        return exclusive(async()=>{
          await projectLifecycle.ensureDeferredLayersHydrated(undefined,tabId);
          if (recipe.frame.context!==context || !available()) throw Error('STALE_CONTEXT');
          const preview=await previewProject(recipe.frame,prefs.colorSettings);
          if (recipe.frame.context!==context || !available()) throw Error('STALE_CONTEXT');
          const {rgba,...image}=preview;
          const review=agent?.reviewFrame({width:image.width,height:image.height,rgba});
          return {...image,...review};
        });
      },
      'review.capture': p => review(p,false),
      'review.compare': p => review(p,true),

      'app.openExport': () => {
        if (effectPreview || recipe.active || recipe.busy || fileJob.current) return { opened:false };
        actions.handleOpenExportModal();
        return { opened: 'export' };
      },
      'app.openCameraRaw': () => {
        if (fileJob.current || recipe.active || recipe.busy || effectPreview || homeVisible || isModalOpen(activeModal) || freeTransform?.active) return { opened: false };
        return { opened: handleOpenCameraRaw(activeLayerId) };
      },
      'app.openMacros': () => {
        if (effectPreview || recipe.active || recipe.busy || fileJob.current) return { opened:false };
        openModal({ type: 'macros-batch' });
        return { opened: 'macros-batch' };
      },
      'app.openPbr3dPreview': () => {
        if (effectPreview || recipe.active || recipe.busy || fileJob.current) return { opened:false };
        openModal({ type: 'pbr-3d-preview' });
        return { opened: 'pbr-3d-preview' };
      },
      'app.openSettings': () => {
        if (effectPreview || recipe.active || recipe.busy || fileJob.current) return { opened:false };
        actions.handleOpenSettingsModal();
        return { opened: 'settings' };
      },
      'canvas.workspace': p => edit('canvas.workspace',p),
      'canvas.configure': p => edit('canvas.configure', p),
      'canvas.gesture': p => edit('canvas.gesture', p),
      'canvas.action': p => edit('canvas.action', p),
      'canvas.view': p => edit('canvas.view', p),
      'canvas.transform': p => edit('canvas.transform', p),
      'ui.inventory': () => {
        const {modal,pending,blocked} = inventoryContext();
        return inventory(shortcuts,{editing:editing().state,panels:panels().state,workspace:workspaceState,
          unavailable:available() ? undefined : 'Abrir un documento y esperar a que termine la carga.',
          busy:modal !== 'none' ? 'Resolver diálogo ' + modal : pending.length ? 'Resolver ' + pending.join(', ') : undefined,
          effectState:{smart:activeLayerObj?.type==='smart_object',
            typography:activeLayerObj?.type==='text' && activeLayerObj.objects?.filter(o=>o.type==='text').length===1 &&
              !layers.some(x=>x.smartObjectData?.textSourceId===activeLayerObj.objects?.find(o=>o.type==='text')?.id),
            trailIds:activeLayerObj?.type==='text' ? (activeLayerObj.objects??[]).filter(o=>o.type==='text' && o.textPathData &&
              !layers.some(x=>x.smartObjectData?.textSourceId===o.id || (x!==activeLayerObj && x.objects?.some(v=>v.id===o.id)))).map(o=>o.id) : []},
          filterState:{count:activeLayerObj?.type==='smart_object' ? activeLayerObj.smartFilters?.length??0 : 0,
            locked:layerLocked,single:selectedLayerIds.length===1,target:effectiveEditTarget},
          maskState:{target:effectiveEditTarget, clipboard:clipboardError(), canPaste:canLayerHaveMask(activeLayerObj),
            canApply:activeLayerObj?.type!=='group' && activeLayerObj?.type!=='adjustment', single:selectedLayerIds.length===1, locked:layerLocked,
            mask:!!activeLayerObj?.mask, filterMask:!!activeLayerObj?.smartFiltersMask},
          blocked, plugins:[
            ...pluginSystem.registeredPanels.map(({pluginId,pluginVersion,panel})=>({pluginId,pluginVersion,kind:'panel' as const,id:panel.id})),
            ...pluginSystem.registeredCommands.map(({pluginId,pluginVersion,command})=>({pluginId,pluginVersion,kind:'command' as const,id:command.id})),
            ...pluginSystem.registeredExporters.map(({pluginId,pluginVersion,exporter})=>({pluginId,pluginVersion,kind:'exporter' as const,id:exporter.id})),
            ...pluginSystem.registeredFilters.map(({pluginId,pluginVersion,filter})=>({pluginId,pluginVersion,kind:'filter' as const,id:filter.id})),
          ],
        });
      },
      'doc.thumbnail': ({ layerId }) => {
        if (!available()) throw Error('Se necesita un documento activo estable');
        return inspectorThumbnail(layers, activeLayerId, effectiveEditTarget, layerId);
      },
      'advanced.status': async () => {
        const models = await getAllModelsCacheStatus();
        if (!mounted) return { available:false, reason:'STALE_CONTEXT' };
        return { available:available(), models, renderer:{...rendererCapabilities}, modal:activeModal.type,
          busy:{ ai:!!selectionAi.aiProcessingStatus, importing:!!projectLifecycle.importProgress,
            saving:!!projectLifecycle.savingProgressByTabId[tabId] },
          panels:pluginSystem.registeredPanels.map(({pluginId,pluginVersion,panel}) => ({pluginId,pluginVersion,id:panel.id})),
          filters:pluginSystem.registeredFilters.map(({pluginId,pluginVersion,filter}) => ({pluginId,pluginVersion,id:filter.id})),
          commands:pluginSystem.registeredCommands.map(({pluginId,pluginVersion,command}) => ({pluginId,pluginVersion,id:command.id})) };
      },
      'effects.preview': p => edit('effects.preview',p),
      'effects.resolve': p => edit('effects.resolve',p),
      'smartFilter.remove': p => edit('smartFilter.remove',p),
      'smartFilter.clear': p => edit('smartFilter.clear',p),
      'smartFilter.copyTo': p => edit('smartFilter.copyTo',p),
      'smartFilter.select': p => edit('smartFilter.select',p),
      'smartFilter.duplicate': p => edit('smartFilter.duplicate',p),
      'smartFilter.move': p => edit('smartFilter.move',p),
      'smartFilter.visibility': p => edit('smartFilter.visibility',p),
      'smartFilter.stackVisibility': p => edit('smartFilter.stackVisibility',p),
      'smartFilter.collapse': p => edit('smartFilter.collapse',p),
      'mask.copy': p => edit('mask.copy',p),
      'mask.paste': p => edit('mask.paste',p),
      'mask.copyTo': p => edit('mask.copyTo',p),
      'mask.requestApply': p => edit('mask.requestApply',p),
      'mask.invert': p => edit('mask.invert',p),
      'mask.reset': p => edit('mask.reset',p),
      'mask.delete': p => edit('mask.delete',p),
      'mask.view': p => edit('mask.view',p),
      'effects.action': p => edit('effects.action',p),
      'panel.layers': p => edit('panel.layers',p),
      'panel.styles': p => edit('panel.styles',p),
      'panel.gradient': p => edit('panel.gradient',p),
      'panel.history': p => edit('panel.history',p),
      'editing.document': p => edit('editing.document',p),
      'editing.pixels': p => edit('editing.pixels',p),
      'editing.layers': p => edit('editing.layers',p),
      'editing.options': p => edit('editing.options',p),
      'editing.open': p => edit('editing.open',p),
      'advanced.open': p => edit('advanced.open',p),
      'panel.inspect': () => {
        if(!available()) throw Error('BUSY');
        return structuredClone({context,brushes:prefs.allBrushPresets.map(({id,name,isCustom})=>({id,name,custom:!!isCustom})),
          steps:historyState.entries.map(({name},index)=>({index,name})),
          comments:doc.comments??[],snapshots:doc.snapshots??[],styleCopied:layerOps.hasCopiedLayerStyle,
          presets:prefs.gradientPresets.map(({id,name,isBuiltin})=>({id,name,builtin:!!isBuiltin}))});
      },
      'doc.inspect': () => {
        const {modal,pending,blocked} = inventoryContext();
        if (!available()) return { available: false, modal, pending, reason: homeVisible ? 'Inicio' : 'Pestaña en transición' };
        return {
          available: true, context, tabId, effectPreview:effectPreview ?
            { layerId:activeLayerId, ...Object.fromEntries(Object.entries(effectPreview.params).filter(([k]) => k !== 'context' && k !== 'requestId')) } : null,
          revision: historyState.mutationVersion, modal, pending,
          editing:{detections:selectionAi.detectedObjects.length,autoUpdate:activeLayerObj?.technicalMapMeta?.autoUpdate??null,
            manualMap:activeLayerObj?.technicalMapMeta?.manuallyEdited??false,
            flare:flareData?{centerX:flareData.centerX,centerY:flareData.centerY,intensity:flareData.intensity}:null,
            guides:structuredClone(doc.guides??[]),sample:prefs.colorSettings.eyedropperTarget,
            clipboardReady:!!selectionAi.selectionClipboard,comparing:liquifyPreview.smartFilterCompareOriginal,
            smartTransform:activeLayerObj?.smartTransform?.enabled??null},
          history: { index: historyState.index, length: historyState.stack.length, dirty: historyState.hasUnsavedChanges },
          renderer: { ...rendererCapabilities }, tool: prefs.activeTool,
          canvas: { workspace:structuredClone(workspaceInfo), cloneSource: cloneSourceAnchor ? { ...cloneSourceAnchor } : null, interaction: canvasPort.current?.interaction,
            draftCount: canvasPort.current?.draftCount, view: canvasPort.current?.view(), shape: prefs.activeShape, crop: { ...prefs.cropBox },
            transform: freeTransform?.active ? { x: freeTransform.x, y: freeTransform.y, width: freeTransform.width,
              height: freeTransform.height, lockAspectRatio: freeTransform.lockAspectRatio, rotation: outlineAngle(freeTransform) } : null,
            settings: structuredClone(prefs.toolSettings), selection: { ...selectionAi.selectionToolSettings },
            gradient: structuredClone(prefs.gradientSettings) },
          ...inspectDocument(doc, selectionAi.selectionState), ...inspectLayers(layers),
          target: { activeLayerId, selectedLayerIds: [...selectedLayerIds], selectedVectorObjectId,
            selectedSmartFilterId: layerOps.selectedSmartFilterId, filtersCollapsed:!!activeLayerObj?.smartFiltersCollapsed, edit: effectiveEditTarget, maskViewMode },
          blocked,
        };
      },
      'doc.getInfo': () => ({
        id: docRef.current.id,
        name: docRef.current.name,
        width: docRef.current.width,
        height: docRef.current.height,
        dpi: docRef.current.dpi,
        layerCount: layersRef.current.length,
        snapshotCount: docRef.current.snapshots?.length ?? 0,
        commentCount: docRef.current.comments?.length ?? 0,
      }),
      'layer.select': p => edit('layer.select', p),
      'layer.duplicate': p => edit('layer.duplicate', p),
      'layer.rename': p => edit('layer.rename', p),
      'layer.opacity': p => edit('layer.opacity', p),
      'layer.visibility': p => edit('layer.visibility', p),
      'layer.group': p => edit('layer.group', p),
      'history.undo': p => edit('history.undo', p),
      'history.redo': p => edit('history.redo', p),
      'operations.list': () => session.list(),
      'operations.cancel': p => session.cancel(String(p.requestId)),
    });
    const detachBridge = attachWindowAutomationBridge(editorCommandRegistry);
    return () => {
      mounted = false;
      detachBridge();
      unregister();
    };
  });

  return (
    <div
      data-active-modal={activeModal.type}
      data-active-tool={prefs.activeTool}
      data-edit-target={effectiveEditTarget}
      data-mask-view-mode={maskViewMode}
      data-free-transform={freeTransform?.active ? 'active' : 'inactive'}
      data-view-rotation={Math.round(prefs.viewRotation)}
      data-view-flip-h={prefs.viewFlipH ? 'true' : 'false'}
      data-view-flip-v={prefs.viewFlipV ? 'true' : 'false'}
      data-has-selection={selectionAi.selectionState.hasSelection ? 'true' : 'false'}
      data-renderer-backend={rendererBackend}
      data-has-unsaved={historyState.hasUnsavedChanges ? 'true' : 'false'}
      data-selection-bounds={
        selectionAi.selectionState.bounds
          ? `${selectionAi.selectionState.bounds.x},${selectionAi.selectionState.bounds.y},${selectionAi.selectionState.bounds.width},${selectionAi.selectionState.bounds.height}`
          : ''
      }
      className="camaleon-ui-chrome flex flex-col h-screen w-screen bg-neutral-950 text-neutral-100 overflow-hidden font-sans"
    >
      {agent && <AgentPanel key={workspaceDocs.activeTabId} session={agent} name={homeVisible ? "" : doc.name} ready={canConnect}/>}
      {homeVisible ? (
        <HomeScreen
          workspace={workspaceDocs}
          projects={projectLifecycle}
          modalOpen={isModalOpen(activeModal)}
          onNew={(preset, image) => openModal({ type: 'new-doc', preset, image })}
          onOpenTemplate={templateId => {
            if (workspaceDocs.openStarterTemplate(templateId)) {
              setFitOnMount(true);
              setShowHome(false);
            }
          }}
          onReturn={id => {
            workspaceDocs.handleSelectTab(id);
            setShowHome(false);
          }}
          onSettings={actions.handleOpenSettingsModal}
          onError={setProjectStatusError}
        />
      ) : (
      <>
      <Navbar
        onHome={goHome}
        document={doc}
        onUpdateDocumentName={actions.handleUpdateDocumentName}
        hasUnsavedChanges={historyState.hasUnsavedChanges}
        canUndo={selectCanUndo(historyState)}
        canRedo={selectCanRedo(historyState)}
        onUndo={actions.handleUndo}
        onRedo={actions.handleRedo}
        onFitToScreen={actions.handleFitToScreen}
        onNewDocument={projectLifecycle.handleRequestNewDocument}
        onOpenProjectFile={projectLifecycle.handleRequestOpenProjectFile}
        onOpenProjectPicker={projectLifecycle.handleOpenProjectWithPicker}
        linkedFileName={projectLifecycle.linkedFileName}
        onSaveProject={actions.handleSaveProjectClick}
        onSaveProjectAs={projectLifecycle.handleSaveProjectAs}
        onSaveProjectCopy={actions.handleSaveProjectCopyClick}
        rendererCapabilities={rendererCapabilities}
        onImportFiles={projectLifecycle.handleImportMultipleFiles}
        onOpenExportModal={actions.handleOpenExportModal}
        onOpenPbrBatchExport={actions.handleOpenPbrBatchExportModal}
        onFileError={setProjectStatusError}
        activeLayerType={activeLayerObj?.type}
        selectedCount={selectedLayerIds.length}
        layerLocked={layerLocked}
        canMerge={canMerge}
        canTransform={canTransform}
        onDuplicateSelection={layerOps.handleDuplicateSelectionOrLayer}
        onGroupLayers={layerOps.handleGroupSelectedLayers}
        onMergeLayers={layerOps.handleMergeLayers}
        onOpenSettingsModal={actions.handleOpenSettingsModal}
        mirror={prefs.mirror}
        onToggleMirror={prefs.handleToggleMirror}
        accentColor={prefs.effectiveTheme.accentColor}
        surfaceColor={prefs.effectiveTheme.surfaceColor}
        onDuplicateActiveLayer={layerOps.handleDuplicateSelectedLayers}
        onDeleteActiveLayer={actions.handleDeleteActiveLayerShortcut}
        onFlipHorizontal={freeTransform?.active ? () => layerOps.handleTransformFlip('flip-h') : layerOps.handleFlipHorizontal}
        onFlipVertical={freeTransform?.active ? () => layerOps.handleTransformFlip('flip-v') : layerOps.handleFlipVertical}
        onOpenCurvesModal={layerOps.handleOpenCurvesModal}
        onApplyFastFilter={layerOps.handleApplyFastFilter}
        onOpenProfessionalFilter={layerOps.handleOpenProfessionalFilter}
        onFreeTransform={layerOps.handleStartFreeTransform}
        onOpenFontsModal={actions.handleOpenFontsModal}
        snapConfig={prefs.snapConfig}
        onUpdateSnapConfig={prefs.handleUpdateSnapConfig}
        onOpenSnapSettings={actions.handleOpenSnapSettingsModal}
        guides={doc.guides || []}
        onAddGuide={layerOps.handleAddGuide}
        onClearGuides={layerOps.handleClearGuides}
        onAddAdjustmentLayer={layerOps.handleAddAdjustmentLayer}
        onAddGradientLayer={actions.handleAddGradientLayerAction}
        onAddEmptyLayer={layerOps.handleAddEmptyLayer}
        onAddFolder={layerOps.handleAddFolder}
        onOpenPanel={setRequestedSidebarTab}
        shortcuts={shortcuts}
        hasSelection={selectionAi.selectionState.hasSelection}
        savedSelectionsCount={selectionAi.savedSelections.length}
        onSelectAll={selectionAi.handleSelectAll}
        onDeselect={selectionAi.handleDeselect}
        onInvertSelection={selectionAi.handleInvertSelection}
        onOpenModifySelection={actions.handleOpenModifySelectionModal}
        onSelectFromTransparency={selectionAi.handleSelectFromTransparency}
        onOpenSaveSelection={actions.handleOpenSaveSelectionModal}
        onOpenLoadSelection={actions.handleOpenLoadSelectionModal}
        onCopySelection={selectionAi.handleCopySelection}
        onCutSelection={selectionAi.handleCutSelection}
        onPasteSelection={selectionAi.handlePasteSelection}
        onPasteFromClipboardOrSelection={actions.handlePasteFromClipboardOrSelection}
        canCopySelection={canCopyPixels(activeLayerObj)}
        canCutSelection={canCutPixels(activeLayerObj)}
        viewFlipH={prefs.viewFlipH}
        viewFlipV={prefs.viewFlipV}
        viewRotation={prefs.viewRotation}
        onToggleFlipView={prefs.handleToggleFlipView}
        onToggleFlipViewVertical={prefs.handleToggleFlipViewVertical}
        onResetViewTransform={prefs.handleResetViewTransform}
        onActivateAiSelect={actions.handleActivateAiSelectTool}
        onAiDetectObjects={selectionAi.handleAiDetectObjects}
        onAiInpaintSelection={selectionAi.handleAiInpaintSelection}
        onApplyImageAdjustment={layerOps.handleApplyImageAdjustment}
        onOpenImageSize={actions.handleOpenImageSizeModal}
        onOpenCanvasSize={actions.handleOpenCanvasSizeModal}
        onRotateDocument={layerOps.handleRotateDocument}
        onChangeDocumentColorSpace={layerOps.handleChangeDocumentColorSpace}
        colorSettings={prefs.colorSettings}
        onOpenColorSettings={actions.handleOpenColorSettingsModal}
        onOpenAssignProfile={actions.handleOpenAssignProfileModal}
        onOpenConvertProfile={actions.handleOpenConvertProfileModal}
        onToggleSoftProof={prefs.handleToggleSoftProof}
        onOpenSoftProofSetup={actions.handleOpenSoftProofModal}
        onToggleGamutWarning={prefs.handleToggleGamutWarning}
        onToggleCompareOriginal={prefs.handleToggleCompareOriginal}
        onToggleRawUnmanaged={prefs.handleToggleRawUnmanaged}
        onToggleClippingMask={actions.handleToggleActiveClippingMask}
        clippingMenuState={getClippingMenuActionState(layers, activeLayerId, selectedLayerIds)}
        onReleaseClippingGroup={layerOps.handleReleaseClippingGroup}
        onMergeClippingGroup={layerOps.handleMergeClippingGroup}
        onOpenLayerStyles={actions.handleOpenActiveLayerStylesModal}
        recentProjects={projectLifecycle.recentProjects}
        recoveryDrafts={projectLifecycle.recoveryDrafts}
        onOpenRecoveryDraft={projectLifecycle.handleOpenRecoveryDraftSession}
        onDiscardDraft={projectLifecycle.handleDiscardDraftBySessionId}
        onClearRecentProjects={projectLifecycle.handleClearRecentProjects}
        pluginFilters={pluginSystem.registeredFilters}
        pluginCommands={pluginSystem.registeredCommands}
        pluginPanels={pluginSystem.registeredPanels}
        onOpenPluginsManager={pluginSystem.openPluginsManager}
        onRunPluginFilter={pluginSystem.openPluginFilter}
        onRunPluginCommand={pluginSystem.runPluginCommand}
        onOpenPluginPanel={pluginSystem.openPluginPanel}
        onOpenMacrosBatch={() => openModal({ type: 'macros-batch' })}
        onOpenPbr3dPreview={() => openModal({ type: 'pbr-3d-preview' })}
      />

      {/* 1.5 Multi-Document Workspace Tabs */}
      <DocumentTabsBar
        tabs={workspaceDocs.tabs}
        activeTabId={workspaceDocs.activeTabId}
        activeDocName={doc.name}
        activeDocWidth={doc.width}
        activeDocHeight={doc.height}
        activeHasUnsaved={historyState.hasUnsavedChanges}
        savingProgressByTabId={projectLifecycle.savingProgressByTabId}
        accentColor={prefs.effectiveTheme.accentColor}
        surfaceColor={prefs.effectiveTheme.surfaceColor}
        onSelectTab={workspaceDocs.handleSelectTab}
        onCloseTab={actions.handleRequestCloseDocTab}
        onNewTab={actions.handleNewTabFromBar}
      />

      {/* 2. Tool Options Bar */}
      {freeTransform?.active ? (
        <FreeTransformBar ft={freeTransform} update={actions.handleUpdateFreeTransformPartial}
          flip={layerOps.canFlipTransform ? layerOps.handleTransformFlip : undefined}
          apply={layerOps.handleCommitFreeTransform} cancel={layerOps.handleCancelFreeTransform}/>
      ) : <ToolOptionsBar
        activeTool={prefs.activeTool}
        settings={prefs.toolSettings}
        onUpdateSettings={prefs.handleUpdateToolSettingsPartial}
        activeShape={prefs.activeShape}
        onSelectShape={prefs.setActiveShape}
        selectedVectorObject={selectedVectorObject}
        onDeleteSelectedObject={actions.handleDeleteSelectedVectorObj}
        cropBox={prefs.cropBox}
        onUpdateCropBox={prefs.handleUpdateCropBoxPartial}
        onApplyCrop={layerOps.handleApplyCrop}
        onCancelCrop={layerOps.handleCancelCrop}
        onFlipHorizontal={layerOps.handleFlipHorizontal}
        onFlipVertical={layerOps.handleFlipVertical}
        customFonts={customFonts}
        onOpenFontsModal={actions.handleOpenFontsModal}
        onInstallFontFile={async file => { await actions.handleInstallFontFile(file); }}
        activeBrushPreset={prefs.activeBrushPreset}
        onOpenBrushesPanel={actions.handleOpenBrushesTab}
        isEditingMask={isAnyMaskEditing}
        maskForegroundColor={layerOps.maskForegroundColor}
        onMaskForegroundColorChange={layerOps.handleMaskForegroundColorChange}
        selectionSettings={selectionAi.selectionToolSettings}
        onUpdateSelectionSettings={actions.handleUpdateSelectionSettingsPartial}
        hasSelection={selectionAi.selectionState.hasSelection}
        onInvertSelection={selectionAi.handleInvertSelection}
        onDeselect={selectionAi.handleDeselect}
        onOpenModifySelection={actions.handleOpenModifySelectionExpandModal}
        viewRotation={prefs.viewRotation}
        onViewRotationChange={prefs.handleViewRotationChange}
        viewFlipH={prefs.viewFlipH}
        viewFlipV={prefs.viewFlipV}
        onToggleFlipView={prefs.handleToggleFlipView}
        onToggleFlipViewVertical={prefs.handleToggleFlipViewVertical}
        onResetViewTransform={prefs.handleResetViewTransform}
        onAiDetectObjects={selectionAi.handleAiDetectObjects}
        onAiRemoveSelectedObject={selectionAi.handleAiInpaintSelection}
        detectedObjectsCount={selectionAi.detectedObjects.length}
        onClearDetectedObjects={actions.handleClearDetectedObjects}
        isAiBusy={Boolean(selectionAi.aiProcessingStatus)}
        gradientSettings={prefs.gradientSettings}
        onUpdateGradientSettings={prefs.handleUpdateGradientSettings}
        gradientLayerLocked={activeLayerObj?.type === 'gradient' && layerLocked}
        activeGradientLayer={activeLayerObj?.type === 'gradient' ? activeLayerObj : null}
        onUpdateActiveGradientLayer={layerOps.handleUpdateGradientLayer}
        onApplyGradientTool={actions.handleApplyGradientTool}
        onResetGradientTool={actions.handleResetGradientTool}
        gradientPresets={prefs.gradientPresets}
        onSaveGradientPreset={prefs.handleSaveGradientPreset}
        onRenameGradientPreset={prefs.handleRenameGradientPreset}
        onDuplicateGradientPreset={prefs.handleDuplicateGradientPreset}
        onDeleteGradientPreset={prefs.handleDeleteGradientPreset}
        cloneSourceAnchor={cloneSourceAnchor}
        onClearCloneSource={actions.handleClearCloneSource}
        onUpdateSelectedVectorObject={actions.handleUpdateActiveVectorObject}
        snapConfig={prefs.snapConfig}
        onUpdateSnapConfig={prefs.handleUpdateSnapConfig}
        onSelectTool={prefs.handleSelectTool}
        onConvertPathToSelection={actions.handleConvertActiveVectorToSelection}
      />}

      {/* 3. Main Workspace Area: Left Toolbar + Central Canvas + Right Sidebar */}
      <div className="flex flex-1 overflow-hidden relative">
        <Toolbar
          activeTool={prefs.activeTool}
          onSelectTool={prefs.handleSelectTool}
          activeSelectionTool={selectionAi.activeSelectionTool}
          onSelectSelectionTool={selectionAi.setActiveSelectionTool}
          activePenTool={prefs.activePenTool}
          onSelectPenTool={prefs.setActivePenTool}
          activeShape={prefs.activeShape}
          onSelectShape={prefs.setActiveShape}
          accentColor={prefs.effectiveTheme.accentColor}
          surfaceColor={prefs.effectiveTheme.surfaceColor}
          shortcuts={shortcuts}
        />

        <CanvasWorkspace
          canvasPort={canvasPort}
          fitOnMount={fitOnMount}
          document={doc}
          layers={displayedLayers}
          activeLayerId={activeLayerId}
          activeEditTarget={effectiveEditTarget}
          maskForegroundColor={layerOps.maskForegroundColor}
          maskBackgroundColor={layerOps.maskBackgroundColor}
          maskViewMode={maskViewMode}
          onExitMaskPreview={actions.handleExitMaskPreview}
          onCommitMaskChange={layerOps.handleCommitMaskChange}
          onCommitFilterMaskChange={layerOps.handleCommitFilterMaskChange}
          activeTool={prefs.activeTool}
          onSelectTool={prefs.handleSelectTool}
          toolSettings={prefs.toolSettings}
          onUpdateToolSettings={prefs.handleUpdateToolSettingsPartial}
          activeShape={prefs.activeShape}
          generalPreferences={prefs.generalPreferences}
          themeConfig={prefs.effectiveTheme}
          snapConfig={prefs.snapConfig}
          onUpdateSnapConfig={prefs.handleUpdateSnapConfig}
          onImportImage={projectLifecycle.handleImportImage}
          onImportFiles={projectLifecycle.handleImportMultipleFiles}
          onCommitRasterChange={layerOps.handleCommitRasterChange}
          onAddVectorObject={layerOps.handleAddVectorObject}
          onUpdateVectorObject={layerOps.handleUpdateVectorObject}
          onBatchUpdateElements={layerOps.handleBatchUpdateElements}
          onDeleteVectorObject={layerOps.handleDeleteVectorObject}
          selectedVectorObjectId={selectedVectorObjectId}
          onSelectVectorObject={setSelectedVectorObjectId}
          colorView={prefs.colorView}
          eyedropperTarget={prefs.colorSettings.eyedropperTarget}
          onSampleColor={actions.handleSampleCanvasColor}
          compositeCanvasRef={compositeCanvasRef}
          cropBox={prefs.cropBox}
          onUpdateCropBox={prefs.handleUpdateCropBoxPartial}
          onApplyCrop={layerOps.handleApplyCrop}
          onCancelCrop={layerOps.handleCancelCrop}
          mirror={prefs.mirror}
          onUpdateMirror={prefs.handleUpdateMirrorPartial}
          onUpdateLayer={layerOps.handleUpdateLayer}
          freeTransform={freeTransform}
          onUpdateFreeTransform={actions.handleUpdateFreeTransformPartial}
          onStartFreeTransform={layerOps.handleStartFreeTransform}
          onCommitHistory={commitCurrentStateToHistory}
          onRequestRasterizeConfirm={actions.handleRequestRasterizeConfirmModal}
          selectedLayerIds={selectedLayerIds}
          onSelectLayers={setSelectedLayerIds}
          onSelectLayer={layerOps.handleSelectLayer}
          isBboxFocusStickyRef={layerOps.bboxFocusStickyRef}
          onAltDuplicateElements={layerOps.handleAltDuplicateElements}
          activeBrushPreset={prefs.activeBrushPreset}
          isModalOpen={
            isModalOpen(activeModal) ||
            Boolean(selectionAi.aiDownloadPrompt) ||
            Boolean(liquifyPreview.liquifySession)
          }
          selectionState={selectionAi.selectionState}
          selectionToolSettings={selectionAi.selectionToolSettings}
          selectionVersion={selectionAi.selectionVersion}
          onCommitSelectionChange={selectionAi.handleCommitSelectionChange}
          extraKeepSurfaceIds={extraKeepSurfaceIds}
          viewRotation={prefs.viewRotation}
          viewFlipH={prefs.viewFlipH}
          viewFlipV={prefs.viewFlipV}
          onViewRotationChange={prefs.handleViewRotationChange}
          onToggleFlipView={prefs.handleToggleFlipView}
          onToggleFlipViewVertical={prefs.handleToggleFlipViewVertical}
          onResetViewTransform={prefs.handleResetViewTransform}
          detectedObjects={selectionAi.detectedObjects}
          aiProcessingStatus={selectionAi.aiProcessingStatus}
          aiNotice={retouchNotice || selectionAi.aiNotice}
          onDismissAiNotice={actions.handleDismissAiNotice}
          onAiSelectPrompt={selectionAi.handleAiSelectPrompt}
          onAiSelectDetectedBox={selectionAi.handleAiSelectDetectedBox}
          onMarqueeSelect={selectionAi.handleMarqueeSelect}
          onMagicWandSelect={selectionAi.handleMagicWandSelect}
          onRendererBackendChange={actions.handleRendererBackendChange}
          gradientSettings={prefs.gradientSettings}
          onUpdateGradientSettings={prefs.handleUpdateGradientSettings}
          onAddGradientLayer={layerOps.handleAddGradientLayer}
          onUpdateGradientLayer={layerOps.handleUpdateGradientLayer}
          onApplyGradientToTargetSurface={layerOps.handleApplyGradientToTargetSurface}
          onApplyGradientTool={actions.handleApplyGradientTool}
          onResetGradientTool={actions.handleResetGradientTool}
          cloneSourceAnchor={cloneSourceAnchor}
          onChangeCloneSourceAnchor={setCloneSourceAnchor}
          onAddGuide={layerOps.handleAddGuide}
          onUpdateGuide={layerOps.handleUpdateGuide}
          onRemoveGuide={layerOps.handleRemoveGuide}
          onNotifyRetouch={actions.handleNotifyRetouch}
          externalLayerOverrides={liquifyPreview.externalLayerOverrides}
          externalLayerOverridesVersion={liquifyPreview.externalLayerOverridesVersion}
          activeMotionBlurOverlay={liquifyPreview.activeMotionBlurOverlay}
          activeCreativeOverlay={liquifyPreview.activeCreativeOverlay}
          activeLiquifySession={liquifyPreview.liquifySession}
          onLiquifyStrokeStart={liquifyPreview.handleLiquifyStrokeStart}
          onLiquifyDab={liquifyPreview.handleLiquifyDab}
          onLiquifyStrokeEnd={liquifyPreview.handleLiquifyStrokeEnd}
          onLiquifyChangeTool={liquifyPreview.handleLiquifyChangeTool}
          onLiquifyUpdateBrush={liquifyPreview.handleLiquifyUpdateBrush}
          onLiquifyUpdateData={liquifyPreview.handleLiquifyUpdateData}
          onLiquifyToggleMeshGrid={liquifyPreview.handleLiquifyToggleMeshGrid}
          onLiquifyToggleCompare={liquifyPreview.handleLiquifyToggleCompare}
          onLiquifyUndoStroke={liquifyPreview.handleLiquifyUndoStroke}
          onLiquifyResetDistortion={liquifyPreview.handleLiquifyResetDistortion}
          onLiquifyClearFreeze={liquifyPreview.handleLiquifyClearFreeze}
          onLiquifyApply={liquifyPreview.handleLiquifyApply}
          onLiquifyCancel={liquifyPreview.handleLiquifyCancel}
          onUndo={actions.handleUndo}
          onWebGLContextLostChange={setWebglContextLost}
        />

        {webglContextLost && (
          <div
            role="status"
            data-testid="webgl-context-lost-banner"
            className="absolute top-9 left-1/2 -translate-x-1/2 z-[65] max-w-md bg-amber-950/95 border border-amber-500/70 text-amber-100 px-3.5 py-2 rounded-lg shadow-xl flex items-center gap-2.5 text-[11px] backdrop-blur-sm"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
            <span>
              Contexto GPU pausado por el navegador. Restaurando texturas automáticamente…
            </span>
          </div>
        )}

        {rendererCapabilities.isFallback && !fallbackBannerDismissed && (
          <div
            role="status"
            data-testid="webgl2-fallback-banner"
            className="absolute top-9 left-1/2 -translate-x-1/2 z-[60] max-w-xl w-[calc(100%-6rem)] bg-amber-950/95 border border-amber-500/60 text-amber-100 px-3.5 py-2 rounded-lg shadow-xl flex items-start gap-2.5 text-[11px] backdrop-blur-sm"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-snug">
              <p className="font-semibold text-amber-200">
                Modo de compatibilidad Canvas 2D activo
              </p>
              <p className="text-amber-100/90 mt-0.5">
                {rendererCapabilities.limitationSummary}{' '}
                {rendererCapabilities.supportedSummary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFallbackBannerDismissed(true)}
              aria-label="Cerrar aviso de compatibilidad"
              className="p-1 text-amber-300 hover:text-white hover:bg-amber-900/60 rounded transition shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <RightSidebar
          layers={layers}
          activeLayerId={activeLayerId}
          activeEditTarget={effectiveEditTarget}
          maskViewMode={maskViewMode}
          hasCopiedMask={Boolean(layerOps.copiedMask)}
          hasSelection={selectionAi.selectionState.hasSelection}
          maskForegroundColor={layerOps.maskForegroundColor}
          maskBackgroundColor={layerOps.maskBackgroundColor}
          onMaskForegroundColorChange={layerOps.handleMaskForegroundColorChange}
          onMaskBackgroundColorChange={layerOps.handleMaskBackgroundColorChange}
          onSwapMaskColors={layerOps.handleSwapMaskColors}
          onResetMaskColors={layerOps.handleResetMaskColors}
          selectedLayerIds={selectedLayerIds}
          currentColor={activePanelColor}
          onColorChange={layerOps.handleGlobalColorChange}
          palettes={prefs.customPalettes}
          onOpenPaletteCustomizer={actions.handleOpenPaletteCustomizerModal}
          onSelectLayer={layerOps.handleSelectLayer}
          onAddLayer={layerOps.handleAddLayer}
          onAddEmptyLayer={layerOps.handleAddEmptyLayer}
          onAddFolder={layerOps.handleAddFolder}
          onDeleteLayer={layerOps.handleDeleteLayer}
          onDuplicateLayer={layerOps.handleDuplicateLayer}
          onToggleVisibility={layerOps.handleToggleVisibility}
          onToggleLock={layerOps.handleToggleLock}
          onUpdateLayer={layerOps.handleUpdateLayer}
          onMoveLayer={layerOps.handleMoveLayer}
          onSetLayerParent={layerOps.handleSetLayerParent}
          onReorderLayers={layerOps.handleReorderLayers}
          onDuplicateAndReorderLayers={layerOps.handleDuplicateAndReorderLayers}
          onExtractLayersFromFolder={layerOps.handleExtractLayersFromFolder}
          onRasterizeLayer={layerOps.handleRasterizeLayer}
          onConvertToSmartObject={layerOps.handleConvertToSmartObject}
          onUnpackSmartObject={layerOps.handleUnpackSmartObject}
          onMergeLayers={layerOps.handleMergeLayers}
          onGroupSelectedLayers={layerOps.handleGroupSelectedLayers}
          onDeleteSelectedLayers={layerOps.handleDeleteSelectedLayers}
          onDuplicateSelectedLayers={layerOps.handleDuplicateSelectedLayers}
          onAddAdjustmentLayer={layerOps.handleAddAdjustmentLayer}
          onAddLayerMask={layerOps.handleAddLayerMask}
          onDeleteLayerMask={layerOps.handleDeleteLayerMask}
          onUpdateLayerMask={layerOps.handleUpdateLayerMask}
          onToggleMaskLink={layerOps.handleToggleMaskLink}
          onToggleMaskEnabled={layerOps.handleToggleMaskEnabled}
          onInvertLayerMask={layerOps.handleInvertLayerMask}
          onResetLayerMask={layerOps.handleResetLayerMask}
          onCopyMask={layerOps.handleCopyMask}
          onPasteMask={layerOps.handlePasteMask}
          onCopyMaskToLayer={layerOps.handleCopyMaskToLayer}
          onToggleMaskPreview={layerOps.handleToggleMaskPreview}
          onRequestApplyMask={layerOps.handleRequestApplyMask}
          selectedVectorObject={selectedVectorObject}
          onUpdateVectorObject={actions.handleUpdateActiveVectorObject}
          onSeparateTrail={layerOps.handleSeparateTrail}
          onOpenCurvesModal={layerOps.handleOpenCurvesModal}
          history={historyState.entries}
          currentHistoryIndex={historyState.index}
          onJumpToHistoryStep={actions.handleJumpToHistory}
          onSaveVersionSnapshot={notes.snapshot}
          onDeleteVersionSnapshot={notes.deleteSnapshot}
          onAddDocumentComment={notes.comment}
          onToggleDocumentCommentResolved={notes.resolve}
          onDeleteDocumentComment={notes.deleteComment}
          customFonts={customFonts}
          onOpenFontsModal={actions.handleOpenFontsModal}
          maxHistorySteps={historyState.maxSteps}
          onCommitHistory={commitCurrentStateToHistory}
          brushPresets={prefs.allBrushPresets}
          activeBrushId={prefs.toolSettings.activeBrushId}
          onSelectBrush={prefs.handleSelectBrushPreset}
          onAddCustomBrushes={prefs.handleAddCustomBrushes}
          onDeleteCustomBrush={prefs.handleDeleteCustomBrush}
          requestedTopTab={requestedSidebarTab}
          onClearRequestedTopTab={actions.handleClearRequestedSidebarTab}
          rendererCapabilities={rendererCapabilities}
          selectedSmartFilterId={layerOps.selectedSmartFilterId}
          onSelectSmartFilter={layerOps.handleSelectSmartFilter}
          onAddSmartFilter={layerOps.handleAddSmartFilter}
          smartFilterCompareOriginal={liquifyPreview.smartFilterCompareOriginal}
          onCompareSmartFilterOriginal={liquifyPreview.setSmartFilterCompareOriginal}
              onOpenCameraRaw={layerOps.handleOpenCameraRaw}
          onOpenLiquifyWorkspace={liquifyPreview.handleOpenLiquifyWorkspaceFromPanel}
          onUpdateSmartFilter={layerOps.handleUpdateSmartFilter}
          onRemoveSmartFilter={layerOps.handleRemoveSmartFilter}
          onClearAllSmartFilters={layerOps.handleClearAllSmartFilters}
          onDuplicateSmartFilter={layerOps.handleDuplicateSmartFilter}
          onCopySmartFilterToLayer={layerOps.handleCopySmartFilterToLayer}
          onReorderSmartFilters={layerOps.handleReorderSmartFilters}
          onToggleAllSmartFilters={layerOps.handleToggleAllSmartFilters}
          onToggleSmartFiltersCollapsed={layerOps.handleToggleSmartFiltersCollapsed}
          onAddFilterMask={layerOps.handleAddFilterMask}
          onUpdateFilterMask={layerOps.handleUpdateFilterMask}
          onToggleFilterMaskLink={layerOps.handleToggleFilterMaskLink}
          onToggleFilterMaskEnabled={layerOps.handleToggleFilterMaskEnabled}
          onInvertFilterMask={layerOps.handleInvertFilterMask}
          onResetFilterMask={layerOps.handleResetFilterMask}
          onCopyFilterMask={layerOps.handleCopyFilterMask}
          onPasteFilterMask={layerOps.handlePasteFilterMask}
          onDeleteFilterMask={layerOps.handleDeleteFilterMask}
          onToggleFilterMaskPreview={layerOps.handleToggleFilterMaskPreview}
          onSmartTransform={layerOps.handleSmartTransform}
          onOpenEditSmartObject={layerOps.handleOpenEditSmartObject}
          onSelectPixelsFromThumbnail={selectionAi.handleSelectPixelsFromThumbnail}
          docWidth={doc.width}
          docHeight={doc.height}
          gradientPresets={prefs.gradientPresets}
          onUpdateGradientLayer={layerOps.handleUpdateGradientLayer}
          onSaveGradientPreset={prefs.handleSaveGradientPreset}
          onRenameGradientPreset={prefs.handleRenameGradientPreset}
          onDuplicateGradientPreset={prefs.handleDuplicateGradientPreset}
          onDeleteGradientPreset={prefs.handleDeleteGradientPreset}
          onOpenGradientEditor={actions.handleOpenGradientEditor}
          doc={doc}
          colorSettings={prefs.colorSettings}
          sampledColorDetail={sampledColorDetail}
          onChangeEyedropperTarget={prefs.handleChangeEyedropperTarget}
          onOpenColorSettings={actions.handleOpenColorSettingsModal}
          onOpenAssignProfile={actions.handleOpenAssignProfileModal}
          onOpenConvertProfile={actions.handleOpenConvertProfileModal}
          onConvertActiveLayerToWorking={actions.handleConvertActiveLayerToWorking}
          hasCopiedLayerStyle={layerOps.hasCopiedLayerStyle}
          onToggleClippingMask={layerOps.handleToggleClippingMask}
          onReleaseClippingGroup={layerOps.handleReleaseClippingGroup}
          onDuplicateClippingSet={layerOps.handleDuplicateClippingSet}
          onMergeClippingGroup={layerOps.handleMergeClippingGroup}
          onOpenLayerStyles={actions.handleOpenLayerStylesModal}
          onCopyLayerStyle={layerOps.handleCopyLayerStyle}
          onPasteLayerStyle={layerOps.handlePasteLayerStyle}
          onClearLayerStyles={layerOps.handleClearLayerStyles}
          onUpdateTechnicalLayer={layerOps.handleUpdateTechnicalLayer}
          onForceRecomputeTechnicalLayer={layerOps.handleForceRecomputeTechnicalLayer}
          onUpdateSpecialEffectLayer={layerOps.handleUpdateSpecialEffectLayer}
          onLocateBrightestFlare={liquifyPreview.handleLocateBrightestFlare}
          onSelectTool={prefs.handleSelectTool}
          activeTool={prefs.activeTool}
          onConvertPathToSelection={selectionAi.handleConvertPathToSelection}
        />
      </div>

      {/* 4. Bottom Status Bar */}
      <StatusBar
        document={doc}
        activeTool={prefs.activeTool}
        sampledColor={sampledColor}
        colorSettings={prefs.colorSettings}
        onOpenColorSettings={actions.handleOpenColorSettingsModal}
        shortcuts={shortcuts}
      />

      </>
      )}

      {/* Modals (Mutually Exclusive Modal State Machine, lazy-loaded on demand) */}
      <AppWorkspaceModals
        activeModal={activeModal}
        doc={doc}
        docRef={docRef}
        setDoc={setDoc}
        layers={layers}
        activeLayerId={activeLayerId}
        activeLayerObj={activeLayerObj}
        selectedVectorObjectId={selectedVectorObjectId}
        customFonts={customFonts}
        setCustomFonts={setCustomFonts}
        setToolSettings={prefs.setToolSettings}
        colorSettings={prefs.colorSettings}
        updateColorSettings={prefs.updateColorSettings}
        shortcuts={shortcuts}
        onSaveShortcuts={handleSaveShortcuts}
        maxHistorySteps={historyState.maxSteps}
        onUpdateMaxHistorySteps={handleUpdateMaxHistorySteps}
        generalPreferences={prefs.generalPreferences}
        onSavePreferences={prefs.handleSavePreferences}
        themeConfig={prefs.themeConfig}
        setThemePreview={prefs.setThemePreview}
        onSaveTheme={prefs.handleSaveTheme}
        snapConfig={prefs.snapConfig}
        onSaveSnapConfig={prefs.handleSaveSnapConfig}
        customPalettes={prefs.customPalettes}
        activePanelColor={activePanelColor}
        onSavePalettes={prefs.handleSavePalettes}
        openModal={openModal}
        closeModal={closeModal}
        openPbrBatchExportModal={actions.handleOpenPbrBatchExportModal}
        layerOps={layerOps}
        selectionAi={selectionAi}
        projectLifecycle={projectLifecycle}
        filterModalPreview={liquifyPreview.filterModalPreview}
        setFilterModalPreview={liquifyPreview.setFilterModalPreview}
        onAdjustmentPreview={liquifyPreview.handleAdjustmentPreview}
        onFilterModalPreviewChange={liquifyPreview.handleFilterModalPreviewChange}
        onLocateBrightestFlare={liquifyPreview.handleLocateBrightestFlare}
        onPreviewLayerStyles={actions.handlePreviewLayerStyles}
        onCommitLayerStyles={actions.handleCommitLayerStyles}
        pluginSystem={pluginSystem}
      />

      {projectLifecycle.saveNotice && (
        <div
          role="status"
          data-testid="save-in-progress-toast"
          className="fixed bottom-10 left-1/2 -translate-x-1/2 z-[125] pointer-events-none bg-neutral-900/95 border border-amber-500/70 text-amber-100 px-4 py-2 rounded-lg shadow-xl flex items-center gap-2 text-xs font-medium backdrop-blur-sm"
        >
          <span>{projectLifecycle.saveNotice}</span>
        </div>
      )}

      {projectLifecycle.recoveryError && (
        <div role="alert" data-testid="autosave-error"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[120] max-w-md bg-[#231a1a] border border-red-500/70 text-red-100 px-4 py-2.5 rounded-lg shadow-xl flex items-center gap-3 text-xs">
          <span>{projectLifecycle.recoveryError}</span>
          <button type="button" className="border rounded px-2 py-1"
            onClick={() => void projectLifecycle.retryRecovery()}>Reintentar</button>
        </div>
      )}
      {projectStatusError && (
        <div
          role="alert"
          data-testid="project-error-toast"
          className="fixed bottom-9 left-1/2 -translate-x-1/2 z-[120] max-w-md bg-[#231a1a] border border-red-500/70 text-red-100 px-4 py-2.5 rounded-lg shadow-xl flex items-center gap-3 text-xs"
        >
          <span className="flex-1">{projectStatusError}</span>
          <button
            type="button"
            onClick={() => setProjectStatusError(null)}
            aria-label="Cerrar error de proyecto"
            className="text-red-300 hover:text-white px-1.5 py-0.5 rounded border border-red-500/40 text-[11px]"
          >
            Cerrar
          </button>
        </div>
      )}
      <OfflineIndicator />
      <UpdateNotice
        workspace={workspaceDocs}
        hydrate={projectLifecycle.ensureDeferredLayersHydrated}
        blocked={isModalOpen(activeModal) || !!freeTransform?.active || !!projectLifecycle.importProgress ||
          Object.keys(projectLifecycle.savingProgressByTabId).length > 0}
      />
    </div>
  );
}
