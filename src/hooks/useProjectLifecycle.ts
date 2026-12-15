/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CustomFont,
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  Point,
  SavedSelectionEntry,
  SelectionClipboard,
  SelectionState,
  ToolType,
} from '../types/editor';
import {
  ActiveModalState,
  LayerEditTarget,
  MaskViewMode,
} from '../state/editorMachines';
import {
  applyHydratedPatchesToLayerList,
  cloneLayersLightweight,
  createInitialHistoryState,
  HistoryMachineAction,
  HistoryMachineState,
  HydratedLayerHistoryPatch,
} from '../state/historyMachine';
import { SurfaceStore, surfaceStore } from '../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../engine/TiledSurface';
import { renderDocumentThumbnailCanvasSmart } from '../engine/gpuExporter';
import { imageWorkerClient } from '../engine/workerClient';
import { camiSaveCache } from '../utils/camiTilesFormat';
import { getDefaultWorkerConcurrency, runWithConcurrency } from '../utils/concurrency';
import { isLayerEffectivelyVisible } from '../utils/layerVisibility';
import { PROJECT_IMPORT_LIMITS } from '../utils/projectLimits';
import type {
  DeferredCamiLayerHydrator,
  HydratedDeferredLayerPatch,
  Pbr16BitBufferPayload,
  PreparedOpenProject,
  SerializedSavedSelectionPayload,
} from '../utils/projectFile';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { resolveSaveAsTarget } from '../utils/projectSave';
import {
  clearAllRecoveryForBrowserSession,
  clearRecoverySnapshot,
  getTabRecoverySessionId,
  listRecoverySessions,
  loadAllRecoverySnapshotsForBrowserSession,
  loadRecoverySnapshot,
  makeWorkspaceTabRecoverySessionId,
  prepareRestoredRecoveryProject,
  RECOVERY_DEBOUNCE_MS,
  RecoverySessionSummary,
  resetRecoveryTracker,
  saveRecoveryIncremental,
} from '../utils/projectRecovery';
import {
  clearRecentProjectsList,
  loadRecentProjects,
  RecentProjectEntry,
  recordRecentProject,
} from '../utils/recentProjects';
import {
  captureSelectionSurfaceSnapshot,
  collectDirtyWorkspaceTabsForRecovery,
  hasAnyUnsavedWorkspaceTab,
  WorkspaceDocumentTab,
} from '../state/workspaceDocuments';
import { buildImportedImageSmartObjectLayer, hasSameAspectRatio } from '../utils/rasterBounds';
import { NewDocumentImagePayload } from '../utils/newDocumentFromImage';
import { mergeImportedCustomFonts } from '../utils/fonts';
import {
  ColorManagementSettings,
  ProfileImportDecision,
} from '../utils/colorManagement/types';
import {
  DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  loadColorManagementSettings,
  resolveCustomProfileBytes,
} from '../utils/colorManagement/colorSettingsStore';
import {
  getProfileDisplayName,
  toCanvasWorkingColorSpace,
} from '../utils/colorManagement/iccProfiles';
import {
  decodeImageBlobWithColorAudit,
  DecodedColorManagedResult,
} from '../utils/decodeColorManagedRgba';
import {
  assetsForCami,
  isolateCamiOpening,
  isolateRecoveryOpening,
  layersForCami,
} from '../state/workspaceIsolation';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import {
  LocalFileHandle,
  isCamaleonProjectFileName,
  isFileSystemAccessSupported,
  pickOpenLocalProjectOrPsd,
  pickSaveLocalProjectHandle,
  streamToLocalFileHandle,
  stripProjectFileExtension,
} from '../utils/localFileAccess';
import { classifyDroppedFile, computePlacedAssetRect } from '../utils/dropAndPasteHelpers';
import {
  applyImportProgressEvent,
  completeImportProgressState,
  createInitialImportProgress,
  failImportProgressState,
  ProjectImportProgressEvent,
  ProjectImportProgressState,
  resolveImportedProjectDocumentName,
} from '../utils/projectImportProgress';

export interface UseProjectLifecycleParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeLayerIdRef: React.MutableRefObject<string>;
  selectedLayerIds?: string[];
  customFontsRef: React.MutableRefObject<CustomFont[]>;
  savedSelections: SavedSelectionEntry[];
  savedSelectionsRef: React.MutableRefObject<SavedSelectionEntry[]>;
  historyStateRef: React.MutableRefObject<HistoryMachineState>;
  colorSettingsRef?: React.MutableRefObject<ColorManagementSettings>;
  hasUnsavedChanges: boolean;
  activeModal: ActiveModalState;
  activeModalRef: React.MutableRefObject<ActiveModalState>;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setCustomFonts: React.Dispatch<React.SetStateAction<CustomFont[]>>;
  setSavedSelections: React.Dispatch<React.SetStateAction<SavedSelectionEntry[]>>;
  setSelectionClipboard: React.Dispatch<React.SetStateAction<SelectionClipboard | null>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  resetSoloVisibility: () => void;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  dispatchHistory: (action: HistoryMachineAction) => HistoryMachineState;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[]
  ) => void;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  fitDocumentToScreen: (targetDoc: DocumentSettings) => void;
  onOpenNewDocumentTab?: (tab: Omit<WorkspaceDocumentTab, 'tabId'>) => void;
  onAppendBackgroundDocumentTab?: (tab: Omit<WorkspaceDocumentTab, 'tabId'>) => string | undefined;
  getWorkspaceTabsState?: () => { tabs: WorkspaceDocumentTab[]; activeTabId: string } | null;
  hasSiblingTabs?: () => boolean;
  onExecuteCloseTab?: (tabId: string) => void;
  onMarkTabSavedIfRevision?: (tabId: string, mutationVersion: number) => void;
  onUpdateTabLinkedFile?: (
    tabId: string,
    handle: LocalFileHandle | null,
    fileName: string | null
  ) => void;
  onPatchWorkspaceTabsHydratedLayers?: (
    patches: ReadonlyMap<string, HydratedLayerHistoryPatch>
  ) => void;
}

function installNativeMaps(project: Pick<PreparedOpenProject, 'pbr16BitBuffers'>) {
  for (const [id, buf] of project.pbr16BitBuffers) {
    technicalMapStore.set(id, buf.width, buf.height, buf.channels, buf.bitDepth, buf.u16);
  }
}

export function useProjectLifecycle({
  doc,
  layers,
  docRef,
  layersRef,
  activeLayerId,
  activeLayerIdRef,
  selectedLayerIds,
  customFontsRef,
  savedSelections,
  savedSelectionsRef,
  historyStateRef,
  colorSettingsRef,
  hasUnsavedChanges,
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
  setMirror,
  setActiveTool,
  setCustomFonts,
  setSavedSelections,
  setSelectionClipboard,
  setProjectStatusError,
  resetSoloVisibility,
  syncSelectionFromSurface,
  dispatchHistory,
  pushHistory,
  openModal,
  closeModal,
  fitDocumentToScreen,
  onOpenNewDocumentTab,
  onAppendBackgroundDocumentTab,
  getWorkspaceTabsState,
  hasSiblingTabs,
  onExecuteCloseTab,
  onMarkTabSavedIfRevision,
  onUpdateTabLinkedFile,
  onPatchWorkspaceTabsHydratedLayers,
}: UseProjectLifecycleParams) {
  const activeFileHandleRef = useRef<LocalFileHandle | null>(null);
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState<ProjectImportProgressState | null>(null);
  const importRunIdRef = useRef(0);
  const forceCreateInNewTabRef = useRef(false);
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(() =>
    loadRecentProjects()
  );
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  // Keep each startup draft until the replacement commits, including after retries.
  const restoredSources = useRef(new Map<string, string>());
  const [recoveryDrafts, setRecoveryDrafts] = useState<RecoverySessionSummary[]>([]);
  const [savingProgressByTabId, setSavingProgressByTabId] = useState<Record<string, number>>({});
  const savingTabsRef = useRef<Set<string>>(new Set());
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const saveNoticeTimerRef = useRef<number | null>(null);
  const pendingHydratorsRef = useRef(new Map<string, DeferredCamiLayerHydrator>());

  useEffect(() => {
    const state = getWorkspaceTabsState?.();
    if (!state) return;
    for (const [id, reader] of pendingHydratorsRef.current) {
      if (state.tabs.some(tab => tab.tabId === id)) continue;
      pendingHydratorsRef.current.delete(id);
      void reader.dispose();
    }
  });

  useEffect(() => {
    const hydrators = pendingHydratorsRef.current;
    return () => {
      if (saveNoticeTimerRef.current !== null) {
        window.clearTimeout(saveNoticeTimerRef.current);
      }
      for (const hydrator of hydrators.values()) {
        void hydrator.dispose();
      }
      hydrators.clear();
    };
  }, []);

  const showSaveInProgressNotice = useCallback(
    (msg: string = 'El proyecto aún se está guardando...') => {
      setSaveNotice(msg);
      if (saveNoticeTimerRef.current !== null) {
        window.clearTimeout(saveNoticeTimerRef.current);
      }
      saveNoticeTimerRef.current = window.setTimeout(() => {
        setSaveNotice(null);
        saveNoticeTimerRef.current = null;
      }, 2600);
    },
    []
  );

  const dismissSaveNotice = useCallback(() => {
    if (saveNoticeTimerRef.current !== null) {
      window.clearTimeout(saveNoticeTimerRef.current);
      saveNoticeTimerRef.current = null;
    }
    setSaveNotice(null);
  }, []);

  const setTabSaveProgress = useCallback((tabId: string, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    setSavingProgressByTabId(prev =>
      prev[tabId] === clamped ? prev : { ...prev, [tabId]: clamped }
    );
  }, []);

  const clearTabSaveProgress = useCallback((tabId: string) => {
    setSavingProgressByTabId(prev => {
      if (!(tabId in prev)) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }, []);

  const getActiveTabRecoverySessionId = useCallback(() => {
    const browserSessionId = getTabRecoverySessionId();
    const activeTabId = getWorkspaceTabsState?.()?.activeTabId;
    return activeTabId
      ? makeWorkspaceTabRecoverySessionId(browserSessionId, activeTabId)
      : browserSessionId;
  }, [getWorkspaceTabsState]);

  const refreshRecentAndDrafts = useCallback(async () => {
    setRecentProjects(loadRecentProjects());
    const drafts = await listRecoverySessions();
    setRecoveryDrafts(drafts);
  }, []);

  const clearTabDraft = useCallback(async (id: string) => {
    const source = restoredSources.current.get(id);
    restoredSources.current.delete(id);
    await clearRecoverySnapshot(id);
    if (source && source !== id) await clearRecoverySnapshot(source);
  }, []);

  const clearActiveTabRecovery = useCallback(() => {
    void clearTabDraft(getActiveTabRecoverySessionId());
  }, [clearTabDraft, getActiveTabRecoverySessionId]);

  const dismissImportProgress = useCallback(() => {
    importRunIdRef.current += 1;
    setImportProgress(null);
  }, []);

  const clearLinkedFileHandle = useCallback(() => {
    activeFileHandleRef.current = null;
    setLinkedFileName(null);
  }, []);

  const setLinkedFileHandleState = useCallback(
    (handle: LocalFileHandle | null, fileName?: string | null) => {
      activeFileHandleRef.current = handle;
      setLinkedFileName(fileName ?? handle?.name ?? null);
    },
    []
  );

  const getLinkedFileHandle = useCallback(() => activeFileHandleRef.current, []);

  const handleCreateDocument = (
    settings: DocumentSettings,
    initialImage?: NewDocumentImagePayload | null
  ) => {
    const openAsNewTab = Boolean(
      onOpenNewDocumentTab &&
        (forceCreateInNewTabRef.current ||
          historyStateRef.current.hasUnsavedChanges ||
          hasSiblingTabs?.())
    );
    forceCreateInNewTabRef.current = false;

    const chosenBg = initialImage ? 'transparent' : settings.backgroundColor;
    const resolvedWorkingProfile = settings.workingProfile || settings.colorSpace || 'srgb';
    const docWithTransparentBase: DocumentSettings = {
      ...settings,
      backgroundColor: 'transparent',
      workingProfile: resolvedWorkingProfile,
      workingProfileName:
        settings.workingProfileName || getProfileDisplayName(resolvedWorkingProfile),
    };

    if (!openAsNewTab && !hasSiblingTabs?.()) {
      for (const hydrator of pendingHydratorsRef.current.values()) {
        void hydrator.dispose();
      }
      pendingHydratorsRef.current.clear();
      surfaceStore.pruneExcept(new Set());
      technicalMapStore.clear();
    }

    const newLayers: Layer[] = [];
    let primaryLayerId = '';

    if (initialImage) {
      const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const sid = `surf_img_${uniqueSuffix}`;
      const canvasWorkingSpace = toCanvasWorkingColorSpace(resolvedWorkingProfile);
      const surf = surfaceStore.create(
        sid,
        initialImage.decoded.width,
        initialImage.decoded.height,
        [0, 0, 0, 0]
      );
      surf.loadFromFullRgba(initialImage.decoded.rgba);
      surfaceStore.registerDecodedSource(sid, initialImage.dataUrl, canvasWorkingSpace);
      const thumb = surfaceStore.renderThumbnailDataUrl(sid);
      const contentBounds = surf.computeContentBounds();

      const imageLayer = buildImportedImageSmartObjectLayer({
        id: `layer_img_${uniqueSuffix}`,
        fileName: initialImage.fileName,
        dataUrl: initialImage.dataUrl,
        surfaceId: sid,
        thumbnailUrl: thumb,
        nativeWidth: initialImage.decoded.width,
        nativeHeight: initialImage.decoded.height,
        docWidth: docWithTransparentBase.width,
        docHeight: docWithTransparentBase.height,
        contentBounds,
        detectedColorProfile: initialImage.decoded.layerColorInfo.profileName,
        colorProfileInfo: initialImage.decoded.layerColorInfo,
        placementOverride: {
          x: 0,
          y: 0,
          width: docWithTransparentBase.width,
          height: docWithTransparentBase.height,
        },
      });
      newLayers.push(imageLayer);
      primaryLayerId = imageLayer.id;
    } else {
      if (chosenBg && chosenBg !== 'transparent') {
        newLayers.push({
          id: `layer_bg_${Date.now()}`,
          name: 'Color uniforme (Fondo)',
          type: 'adjustment',
          adjustmentData: {
            type: 'color-fill',
            color: chosenBg,
          },
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
        });
      }

      const drawingLayer: Layer = {
        id: `layer_${Date.now()}_1`,
        name: settings.mode === 'vector' ? 'Capa Vectorial 1' : 'Capa 1',
        type: settings.mode === 'vector' ? 'vector' : 'empty',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        objects: [],
      };
      newLayers.push(drawingLayer);
      primaryLayerId = drawingLayer.id;
    }

    const newHistory = createInitialHistoryState(
      docWithTransparentBase,
      newLayers,
      historyStateRef.current.maxSteps,
      `Proyecto "${settings.name}"`,
      historyStateRef.current.maxMemoryBytes
    );
    const nextMirror: MirrorConfig = {
      enabled: false,
      orientation: 'vertical',
      axisX: Math.round(settings.width / 2),
    };

    if (openAsNewTab && onOpenNewDocumentTab) {
      onOpenNewDocumentTab({
        doc: docWithTransparentBase,
        layers: newLayers,
        activeLayerId: primaryLayerId,
        selectedLayerIds: [primaryLayerId],
        selectedVectorObjectId: null,
        activeEditTarget: 'layer',
        maskViewMode: 'normal',
        savedSelections: [],
        selectionClipboard: null,
        selectionSnapshot: null,
        historyState: newHistory,
        linkedFileHandle: null,
        linkedFileName: null,
        zoom: 1,
        viewRotation: 0,
        viewFlipH: false,
        mirror: nextMirror,
      });
    }

    clearLinkedFileHandle();
    docRef.current = docWithTransparentBase;
    setDoc(docWithTransparentBase);
    setMirror(nextMirror);
    layersRef.current = newLayers;
    setLayers(newLayers);
    setActiveLayerId(primaryLayerId);
    setSelectedLayerIds([primaryLayerId]);
    setSelectedVectorObjectId(null);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    setFreeTransform(null);
    resetSoloVisibility();

    const initSelSurf = surfaceStore.create(
      SELECTION_SURFACE_ID,
      docWithTransparentBase.width,
      docWithTransparentBase.height,
      [255, 255, 255, 0]
    );
    syncSelectionFromSurface(initSelSurf);
    setSavedSelections([]);
    setSelectionClipboard(null);
    dispatchHistory({
      type: 'RESTORE_TAB_STATE',
      state: newHistory,
    });
    if (!openAsNewTab) {
      clearActiveTabRecovery();
    }
    setRecentProjects(
      recordRecentProject(docWithTransparentBase, {
        source: 'new',
        sessionId: getActiveTabRecoverySessionId(),
      })
    );
    fitDocumentToScreen(docWithTransparentBase);
  };

  const captureIsolatedSaveSnapshot = useCallback(
    (targetDoc: DocumentSettings, targetLayers: Layer[], selections: SavedSelectionEntry[]) => {
      const docSnapshot: DocumentSettings = {
        ...targetDoc,
        guides: targetDoc.guides ? targetDoc.guides.map(g => ({ ...g })) : undefined,
      };
      const layersSnapshot = cloneLayersLightweight(targetLayers);
      const savedSelectionsSnapshot = selections.map(s => ({ ...s }));
      const fontsSnapshot = customFontsRef.current.map(f => ({ ...f }));
      const isolatedStore = new SurfaceStore();

      const cloneSurfaceIfPresent = (sid?: string) => {
        if (!sid || isolatedStore.has(sid)) return;
        const srcSurf = surfaceStore.get(sid);
        if (srcSurf) {
          isolatedStore.set(srcSurf.clone(sid));
        }
      };

      for (const layer of layersSnapshot) {
        cloneSurfaceIfPresent(layer.surfaceId);
        cloneSurfaceIfPresent(layer.mask?.surfaceId);
        cloneSurfaceIfPresent(layer.smartFiltersMask?.surfaceId);
      }
      for (const sel of savedSelectionsSnapshot) {
        cloneSurfaceIfPresent(sel.surfaceId);
      }

      const pbr16BitBuffers = new Map<string, Pbr16BitBufferPayload>();
      for (const layer of layersSnapshot) {
        if (!layer.technicalMapMeta) continue;
        const buf = technicalMapStore.get(layer.id);
        if (buf) {
          pbr16BitBuffers.set(layer.id, {
            width: buf.width,
            height: buf.height,
            channels: buf.channels,
            bitDepth: buf.bitDepth,
            u16: new Uint16Array(buf.u16),
          });
        }
      }

      return {
        docSnapshot,
        layersSnapshot,
        savedSelectionsSnapshot,
        fontsSnapshot,
        isolatedStore,
        pbr16BitBuffers,
      };
    },
    [customFontsRef]
  );

  const applyHydratedPatches = useCallback(
    (patches: HydratedDeferredLayerPatch[]) => {
      if (patches.length === 0) return;
      const patchByLayerId = new Map<string, HydratedDeferredLayerPatch>();
      for (const patch of patches) {
        surfaceStore.mergeFrom(patch.hydratedStore);
        if (patch.pbr16Bit) {
          technicalMapStore.set(
            patch.layerId,
            patch.pbr16Bit.width,
            patch.pbr16Bit.height,
            patch.pbr16Bit.channels,
            patch.pbr16Bit.bitDepth,
            patch.pbr16Bit.u16
          );
        }
        patchByLayerId.set(patch.layerId, patch);
      }

      layersRef.current = applyHydratedPatchesToLayerList(layersRef.current, patchByLayerId);
      setLayers(prev => applyHydratedPatchesToLayerList(prev, patchByLayerId));
      dispatchHistory({ type: 'PATCH_HYDRATED_LAYERS', patches: patchByLayerId });
      onPatchWorkspaceTabsHydratedLayers?.(patchByLayerId);
    },
    [dispatchHistory, layersRef, onPatchWorkspaceTabsHydratedLayers, setLayers]
  );

  // A save must wait for any in-flight visibility change, including its history patch.
  const hydrationQueues = useRef(new WeakMap<DeferredCamiLayerHydrator, Promise<void>>());
  const ensureDeferredLayersHydrated = useCallback(
    async (layerIds?: readonly string[], owner = getWorkspaceTabsState?.()?.activeTabId || 'default') => {
      const reader = pendingHydratorsRef.current.get(owner);
      if (!reader) return [];
      const previous = hydrationQueues.current.get(reader) ?? Promise.resolve();
      const task = previous.then(async () => {
        if (pendingHydratorsRef.current.get(owner) !== reader) return [];
        const patches = layerIds ? await reader.hydrateLayers(layerIds) : await reader.hydrateAll();
        if (pendingHydratorsRef.current.get(owner) !== reader) return [];
        if (patches.length) applyHydratedPatches(patches);
        if (!reader.hasPending()) pendingHydratorsRef.current.delete(owner);
        return patches;
      });
      // Propagate the error to this caller but allow the next request to retry.
      hydrationQueues.current.set(reader, task.then(() => undefined, () => undefined));
      return task;
    },
    [applyHydratedPatches, getWorkspaceTabsState]
  );

  // Hydrate deferred hidden layers seamlessly when they become visible, soloed, or selected
  useEffect(() => {
    const reader = pendingHydratorsRef.current.get(getWorkspaceTabsState?.()?.activeTabId || 'default');
    if (!reader) return;
    const layerById = new Map(layers.map(l => [l.id, l]));
    const neededIds = new Set<string>();
    if (activeLayerId) neededIds.add(activeLayerId);
    if (selectedLayerIds) {
      for (const id of selectedLayerIds) neededIds.add(id);
    }
    for (const layer of layers) {
      if (isLayerEffectivelyVisible(layer, layerById)) {
        neededIds.add(layer.id);
      }
    }
    const pendingToHydrate = [...neededIds].filter(id => reader.isLayerPending(id));
    if (pendingToHydrate.length > 0) {
      void ensureDeferredLayersHydrated(pendingToHydrate);
    }
  }, [activeLayerId, ensureDeferredLayersHydrated, getWorkspaceTabsState, layers, selectedLayerIds]);

  const buildCamaleonProjectArchive = useCallback(
    async (
      targetDoc: DocumentSettings,
      targetLayers: Layer[],
      owner: string,
      options?: {
        onProgress?: (pct: number) => void;
        onStreamChunk?: (chunk: Uint8Array) => Promise<void> | void;
      }
    ): Promise<Blob> => {
      const onProgress = options?.onProgress;
      const patches = await ensureDeferredLayersHydrated(undefined, owner);
      const state = getWorkspaceTabsState?.();
      const tab = state?.tabs.find(t => t.tabId === owner);
      if (state && !tab) throw new Error('Se cerró la pestaña durante el guardado.');
      const active = !state || state.activeTabId === owner;
      const current = active ? layersRef.current : tab!.layers;
      const sameLayers = current.length === targetLayers.length &&
        targetLayers.every((layer, i) => current[i]?.id === layer.id);
      const hydrated = sameLayers ? current : applyHydratedPatchesToLayerList(
        targetLayers, new Map(patches.map(patch => [patch.layerId, patch]))
      );
      const snap = captureIsolatedSaveSnapshot(
        targetDoc, hydrated, active ? savedSelectionsRef.current : tab!.savedSelections
      );
      onProgress?.(4);

      const [
        { createBrandedThumbnailDataUrl, encodePbrU16Binary, exportCamaleonProject },
        { materializeLayersForProjectSaveBinary },
      ] = await Promise.all([
        import('../utils/projectFile'),
        import('../engine/DocumentExporter'),
      ]);

      const pbr16Bit = new Map<string, Uint8Array>();
      for (const [layerId, buf] of snap.pbr16BitBuffers.entries()) {
        pbr16Bit.set(layerId, encodePbrU16Binary(buf));
      }

      const thumbCanvas = await renderDocumentThumbnailCanvasSmart(
        snap.docSnapshot,
        snap.layersSnapshot,
        snap.isolatedStore,
        {
          includeBackground: snap.docSnapshot.backgroundColor !== 'transparent',
          maxSize: 256,
        }
      );
      const thumb = await createBrandedThumbnailDataUrl(thumbCanvas);
      onProgress?.(10);

      const { layers: materialized, binaryAssets } = await materializeLayersForProjectSaveBinary(
        snap.layersSnapshot,
        snap.isolatedStore,
        snap.docSnapshot.colorSpace,
        p01 => onProgress?.(10 + p01 * 45)
      );
      onProgress?.(55);

      const selectionBinaryMap = new Map<string, Blob | Uint8Array>();
      const selectionEntriesWithSurf = snap.savedSelectionsSnapshot.filter(entry =>
        Boolean(snap.isolatedStore.get(entry.surfaceId))
      );
      const encodedSelections = await runWithConcurrency(
        selectionEntriesWithSurf,
        getDefaultWorkerConcurrency(),
        async entry => {
          const surf = snap.isolatedStore.get(entry.surfaceId)!;
          const encoded = await camiSaveCache.encodeSurfaceIncremental(surf, jobs =>
            imageWorkerClient.encodeTileBatchOffThread(jobs)
          );
          selectionBinaryMap.set(entry.id, encoded.bytes);
          return {
            id: entry.id,
            name: entry.name,
            width: surf.width,
            height: surf.height,
            createdAt: new Date(entry.createdAt).toISOString(),
            imageDataUrl: '',
          } satisfies SerializedSavedSelectionPayload;
        }
      );
      onProgress?.(60);

      return exportCamaleonProject(
        snap.docSnapshot,
        layersForCami(materialized),
        thumb,
        encodedSelections,
        snap.fontsSnapshot,
        {
          ...assetsForCami(materialized, { ...binaryAssets, pbr16Bit }),
          savedSelections: selectionBinaryMap,
        },
        {
          onProgress: p01 => onProgress?.(60 + p01 * 38),
          onStreamChunk: options?.onStreamChunk,
        }
      );
    },
    [captureIsolatedSaveSnapshot, ensureDeferredLayersHydrated, getWorkspaceTabsState, layersRef, savedSelectionsRef]
  );

  const finalizeSavedTabIfStillCurrentRevision = useCallback(
    (tabId: string, saveStartMutationVersion: number, savedDoc: DocumentSettings) => {
      if (onMarkTabSavedIfRevision) {
        onMarkTabSavedIfRevision(tabId, saveStartMutationVersion);
      } else {
        dispatchHistory({
          type: 'MARK_SAVED',
          ifMutationVersion: saveStartMutationVersion,
        });
      }
      const tabsState = getWorkspaceTabsState?.();
      const targetTab = tabsState?.tabs.find(t => t.tabId === tabId);
      const currentMutationVersion =
        tabsState?.activeTabId === tabId
          ? (historyStateRef.current.mutationVersion ?? 0)
          : (targetTab?.historyState.mutationVersion ?? 0);

      if (currentMutationVersion === saveStartMutationVersion) {
        const browserSessionId = getTabRecoverySessionId();
        const tabSessionId = tabId
          ? makeWorkspaceTabRecoverySessionId(browserSessionId, tabId)
          : browserSessionId;
        void clearTabDraft(tabSessionId);
      }
      setRecentProjects(recordRecentProject(savedDoc, { source: 'file' }));
    },
    [
      clearTabDraft,
      dispatchHistory,
      getWorkspaceTabsState,
      historyStateRef,
      onMarkTabSavedIfRevision,
    ]
  );

  const triggerDownloadBlob = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = filename;
    window.document.body.appendChild(a);
    a.click();
    window.document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleSaveProject = useCallback(
    async (
      docOverride?: DocumentSettings,
      layersOverride?: Layer[],
      options?: { forcePickHandle?: boolean; skipPicker?: boolean }
    ): Promise<boolean> => {
      const tabId = getWorkspaceTabsState?.()?.activeTabId || 'default';
      if (savingTabsRef.current.has(tabId)) {
        showSaveInProgressNotice('El proyecto aún se está guardando...');
        return false;
      }

      const targetDoc = docOverride ?? docRef.current;
      const targetLayers = layersOverride ?? layersRef.current;
      const saveStartMutationVersion = historyStateRef.current.mutationVersion ?? 0;
      const startLinkedHandle = activeFileHandleRef.current;
      savingTabsRef.current.add(tabId);

      const yieldPaintFrame = () =>
        new Promise<void>(resolve => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => resolve());
          } else {
            setTimeout(resolve, 0);
          }
        });

      try {
        // 1. Overwrite already-linked local file handle via streaming chunks directly to disk
        if (!options?.forcePickHandle && startLinkedHandle) {
          setTabSaveProgress(tabId, 0);
          await yieldPaintFrame();
          const writeRes = await streamToLocalFileHandle(startLinkedHandle, async writeChunk => {
            await buildCamaleonProjectArchive(targetDoc, targetLayers, tabId, {
              onProgress: pct => setTabSaveProgress(tabId, pct),
              onStreamChunk: writeChunk,
            });
          });
          if (writeRes === 'ok') {
            setTabSaveProgress(tabId, 100);
            finalizeSavedTabIfStillCurrentRevision(tabId, saveStartMutationVersion, targetDoc);
            return true;
          }
          // Permission revoked or broken handle: clear and fall through to picker/download
          if (getWorkspaceTabsState?.()?.activeTabId === tabId) {
            clearLinkedFileHandle();
          }
          onUpdateTabLinkedFile?.(tabId, null, null);
        }

        // 2. Ask user where to save via native File System Access picker and stream directly to disk
        if (!options?.skipPicker && isFileSystemAccessSupported()) {
          const picked = await pickSaveLocalProjectHandle(targetDoc.name);
          if (picked.status === 'cancelled') {
            return false;
          }
          if (picked.status === 'ok') {
            const nextName = stripProjectFileExtension(picked.handle.name);
            const nextDoc: DocumentSettings = { ...targetDoc, name: nextName };
            setTabSaveProgress(tabId, 0);
            await yieldPaintFrame();
            const writeRes = await streamToLocalFileHandle(picked.handle, async writeChunk => {
              await buildCamaleonProjectArchive(nextDoc, targetLayers, tabId, {
                onProgress: pct => setTabSaveProgress(tabId, pct),
                onStreamChunk: writeChunk,
              });
            });
            if (writeRes === 'ok') {
              setTabSaveProgress(tabId, 100);
              if (onUpdateTabLinkedFile) {
                onUpdateTabLinkedFile(tabId, picked.handle, picked.handle.name);
              } else {
                activeFileHandleRef.current = picked.handle;
                setLinkedFileName(picked.handle.name);
              }
              if (!docOverride && getWorkspaceTabsState?.()?.activeTabId === tabId) {
                docRef.current = nextDoc;
                setDoc(nextDoc);
              }
              finalizeSavedTabIfStillCurrentRevision(tabId, saveStartMutationVersion, nextDoc);
              return true;
            }
          }
          // If 'unsupported' (e.g. iframe SecurityError) or write failed, fall back to download
        }

        // 3. Fallback standard browser download
        setTabSaveProgress(tabId, 0);
        await yieldPaintFrame();
        const blob = await buildCamaleonProjectArchive(targetDoc, targetLayers, tabId, {
          onProgress: pct => setTabSaveProgress(tabId, pct),
        });
        setTabSaveProgress(tabId, 99);
        const cleanName = targetDoc.name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'proyecto';
        triggerDownloadBlob(blob, `${cleanName}.cami`);
        setTabSaveProgress(tabId, 100);
        finalizeSavedTabIfStillCurrentRevision(tabId, saveStartMutationVersion, targetDoc);
        return true;
      } catch (err) {
        console.error(err);
        setProjectStatusError('Error al guardar el archivo .cami.');
        return false;
      } finally {
        savingTabsRef.current.delete(tabId);
        clearTabSaveProgress(tabId);
      }
    },
    [
      buildCamaleonProjectArchive,
      clearLinkedFileHandle,
      clearTabSaveProgress,
      docRef,
      finalizeSavedTabIfStillCurrentRevision,
      getWorkspaceTabsState,
      historyStateRef,
      layersRef,
      onUpdateTabLinkedFile,
      setDoc,
      setProjectStatusError,
      setTabSaveProgress,
      showSaveInProgressNotice,
      triggerDownloadBlob,
    ]
  );

  const handleSaveProjectAs = useCallback(async () => {
    const tabId = getWorkspaceTabsState?.()?.activeTabId || 'default';
    if (savingTabsRef.current.has(tabId)) {
      showSaveInProgressNotice('El proyecto aún se está guardando...');
      return;
    }

    if (isFileSystemAccessSupported()) {
      savingTabsRef.current.add(tabId);
      let handledOrFailed = false;
      try {
        const picked = await pickSaveLocalProjectHandle(docRef.current.name);
        if (picked.status === 'cancelled') {
          handledOrFailed = true;
          return;
        }
        if (picked.status === 'ok') {
          if (tabId !== (getWorkspaceTabsState?.()?.activeTabId || 'default')) return;
          const targetDoc = docRef.current;
          const targetLayers = layersRef.current;
          const saveStartMutationVersion = historyStateRef.current.mutationVersion ?? 0;
          const nextName = stripProjectFileExtension(picked.handle.name);
          const nextDoc: DocumentSettings = { ...targetDoc, name: nextName };
          setTabSaveProgress(tabId, 0);
          const writeRes = await streamToLocalFileHandle(picked.handle, async writeChunk => {
            await buildCamaleonProjectArchive(nextDoc, targetLayers, tabId, {
              onProgress: pct => setTabSaveProgress(tabId, pct),
              onStreamChunk: writeChunk,
            });
          });
          if (writeRes === 'ok') {
            setTabSaveProgress(tabId, 100);
            if (onUpdateTabLinkedFile) {
              onUpdateTabLinkedFile(tabId, picked.handle, picked.handle.name);
            } else {
              activeFileHandleRef.current = picked.handle;
              setLinkedFileName(picked.handle.name);
            }
            if (getWorkspaceTabsState?.()?.activeTabId === tabId) {
              docRef.current = nextDoc;
              setDoc(nextDoc);
            }
            finalizeSavedTabIfStillCurrentRevision(tabId, saveStartMutationVersion, nextDoc);
            handledOrFailed = true;
            return;
          }
        }
      } catch (err) {
        console.error(err);
        setProjectStatusError('Error al guardar el archivo .cami.');
        handledOrFailed = true;
        return;
      } finally {
        savingTabsRef.current.delete(tabId);
        clearTabSaveProgress(tabId);
      }
      if (handledOrFailed) return;
    }
    openModal({ type: 'save-as' });
  }, [
    buildCamaleonProjectArchive,
    clearTabSaveProgress,
    docRef,
    finalizeSavedTabIfStillCurrentRevision,
    getWorkspaceTabsState,
    historyStateRef,
    layersRef,
    onUpdateTabLinkedFile,
    openModal,
    setDoc,
    setProjectStatusError,
    setTabSaveProgress,
    showSaveInProgressNotice,
  ]);

  const handleConfirmSaveAs = useCallback(
    async (rawName: string) => {
      const tabId = getWorkspaceTabsState?.()?.activeTabId || 'default';
      if (savingTabsRef.current.has(tabId)) {
        showSaveInProgressNotice('El proyecto aún se está guardando...');
        return;
      }
      const resolved = resolveSaveAsTarget(docRef.current, rawName);
      if (!resolved) return;
      clearLinkedFileHandle();
      docRef.current = resolved.nextDoc;
      setDoc(resolved.nextDoc);
      closeModal();
      await handleSaveProject(resolved.nextDoc, layersRef.current, { skipPicker: true });
    },
    [
      clearLinkedFileHandle,
      closeModal,
      docRef,
      getWorkspaceTabsState,
      handleSaveProject,
      layersRef,
      setDoc,
      showSaveInProgressNotice,
    ]
  );

  const handleSaveProjectCopy = useCallback(async () => {
    const targetDoc = docRef.current;
    const targetLayers = layersRef.current;
    try {
      const owner = getWorkspaceTabsState?.()?.activeTabId || 'default';
      const blob = await buildCamaleonProjectArchive(targetDoc, targetLayers, owner);
      const cleanName = `${targetDoc.name.trim()}_Copia`.replace(/[\\/:*?"<>|]/g, '_');
      triggerDownloadBlob(blob, `${cleanName}.cami`);
    } catch (err) {
      console.error(err);
      setProjectStatusError('Error al guardar copia de proyecto.');
    }
  }, [buildCamaleonProjectArchive, docRef, getWorkspaceTabsState, layersRef, setProjectStatusError, triggerDownloadBlob]);

  const handleOpenProjectFile = useCallback(
    async (file: File, fileHandle?: LocalFileHandle | null) => {
      const runId = ++importRunIdRef.current;
      const isPsd = classifyDroppedFile(file) === 'psd';
      setImportProgress(createInitialImportProgress(file.name, isPsd ? 'psd' : 'cami'));

      const emitImportProgress = (event: ProjectImportProgressEvent) => {
        if (importRunIdRef.current !== runId) return;
        setImportProgress(prev => (prev ? applyImportProgressEvent(prev, event) : prev));
      };

      const yieldPaintFrame = () =>
        new Promise<void>(resolve => {
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => resolve());
          } else {
            setTimeout(resolve, 0);
          }
        });

      try {
        setProjectStatusError(null);
        await yieldPaintFrame();

        if (isPsd) {
          emitImportProgress({
            stepId: 'read-file',
            label: 'Leyendo archivo PSD',
            detail: `${(file.size / 1024).toFixed(1)} KB`,
            percent: 10,
          });
          const buffer = await file.arrayBuffer();
          const { parsePsdBufferToProject } = await import('../utils/psdBridge');
          const parsed = await parsePsdBufferToProject(buffer, file.name, {
            onProgress: emitImportProgress,
          });
          if (importRunIdRef.current !== runId) return;
          const importedDoc: DocumentSettings = {
            ...parsed.document,
            name: resolveImportedProjectDocumentName(parsed.document.name, file.name),
          };
          emitImportProgress({
            stepId: 'mount-canvas',
            label: 'Cargando capas en el lienzo',
            detail: `${importedDoc.name} · ${parsed.layers.length} capas`,
            percent: 97,
          });

          const curHistory = historyStateRef.current;
          const openAsNewTab = Boolean(
            onOpenNewDocumentTab &&
              (curHistory.hasUnsavedChanges || hasSiblingTabs?.())
          );
          const topIdx = Math.max(0, parsed.layers.length - 1);
          const nextActiveId = parsed.layers[topIdx]?.id || '';
          const nextHistory = createInitialHistoryState(
            importedDoc,
            parsed.layers,
            curHistory.maxSteps,
            `Abierto PSD: ${file.name}`,
            curHistory.maxMemoryBytes
          );

          if (openAsNewTab && onOpenNewDocumentTab) {
            onOpenNewDocumentTab({
              doc: importedDoc,
              layers: parsed.layers,
              activeLayerId: nextActiveId,
              selectedLayerIds: nextActiveId ? [nextActiveId] : [],
              selectedVectorObjectId: null,
              activeEditTarget: 'layer',
              maskViewMode: 'normal',
              savedSelections: [],
              selectionClipboard: null,
              selectionSnapshot: null,
              historyState: nextHistory,
              linkedFileHandle: null,
              linkedFileName: null,
              zoom: 1,
              viewRotation: 0,
              viewFlipH: false,
              mirror: {
                enabled: false,
                orientation: 'vertical',
                axisX: Math.round(importedDoc.width / 2),
              },
            });
            surfaceStore.mergeFrom(parsed.stagedStore);
          } else {
            for (const reader of pendingHydratorsRef.current.values()) void reader.dispose();
            pendingHydratorsRef.current.clear();
            surfaceStore.replaceAllFrom(parsed.stagedStore);
            technicalMapStore.clear();
          }

          clearLinkedFileHandle();
          docRef.current = importedDoc;
          layersRef.current = parsed.layers;
          resetSoloVisibility();

          const selSurf = surfaceStore.create(
            SELECTION_SURFACE_ID,
            importedDoc.width,
            importedDoc.height,
            [255, 255, 255, 0]
          );
          syncSelectionFromSurface(selSurf);
          setSavedSelections([]);
          setSelectionClipboard(null);
          setFreeTransform(null);

          setDoc(importedDoc);
          setLayers(parsed.layers);
          if (nextActiveId) {
            setActiveLayerId(nextActiveId);
            setSelectedLayerIds([nextActiveId]);
          }
          setSelectedVectorObjectId(null);
          setActiveEditTarget('layer');
          setMaskViewMode('normal');

          dispatchHistory({
            type: 'RESTORE_TAB_STATE',
            state: nextHistory,
          });
          if (!openAsNewTab) {
            clearActiveTabRecovery();
          }
          setRecentProjects(recordRecentProject(importedDoc, { source: 'psd' }));
          fitDocumentToScreen(importedDoc);

          if (importRunIdRef.current === runId) {
            setImportProgress(prev =>
              prev
                ? completeImportProgressState(prev, `${importedDoc.name} (${parsed.layers.length} capas)`)
                : prev
            );
            await new Promise<void>(resolve => setTimeout(resolve, 320));
            if (importRunIdRef.current === runId) {
              setImportProgress(null);
            }
          }
          return;
        }

        const { prepareOpenCamaleonProject } = await import('../utils/projectFile');
        const prepared = isolateCamiOpening(await prepareOpenCamaleonProject(
          file,
          (dataUrl, w, h, colorSpaceOrOptions) =>
            imageWorkerClient.decodeDataUrlToRgba(dataUrl, w, h, colorSpaceOrOptions),
          SELECTION_SURFACE_ID,
          {
            decodeBytes: (bytes, mime, w, h, colorSpaceOrOptions) =>
              imageWorkerClient.decodeBytesToRgba(bytes, mime, w, h, colorSpaceOrOptions),
            onProgress: emitImportProgress,
            lazyHiddenLayers: true,
          }
        ));
        if (importRunIdRef.current !== runId) {
          await prepared.deferredHydrator?.dispose();
          return;
        }

        const importedDoc: DocumentSettings = {
          ...prepared.document,
          name: resolveImportedProjectDocumentName(prepared.document.name, file.name),
        };

        if (prepared.customFonts && prepared.customFonts.length > 0) {
          emitImportProgress({
            stepId: 'install-fonts',
            label: 'Instalando fuentes personalizadas',
            detail: `${prepared.customFonts.length} fuentes`,
            percent: 95,
          });
          const mergedFonts = await mergeImportedCustomFonts(prepared.customFonts);
          if (importRunIdRef.current !== runId) {
            await prepared.deferredHydrator?.dispose();
            return;
          }
          setCustomFonts(mergedFonts);
        }

        emitImportProgress({
          stepId: 'mount-canvas',
          label: 'Actualizando capas y estado del editor',
          detail: `${importedDoc.name} · ${prepared.layers.length} capas`,
          percent: 96,
        });

        const curHistory = historyStateRef.current;
        const openAsNewTab = Boolean(
          onOpenNewDocumentTab &&
            (curHistory.hasUnsavedChanges || hasSiblingTabs?.())
        );
        const nextActiveId =
          prepared.layers.find(l => l.visible)?.id || prepared.layers[0]?.id || '';
        const nextHistory = createInitialHistoryState(
          importedDoc,
          prepared.layers,
          curHistory.maxSteps,
          `Abierto: ${file.name}`,
          curHistory.maxMemoryBytes
        );
        const resolvedHandle =
          fileHandle && isCamaleonProjectFileName(file.name) ? fileHandle : null;

        if (openAsNewTab && onOpenNewDocumentTab) {
          onOpenNewDocumentTab({
            doc: importedDoc,
            layers: prepared.layers,
            activeLayerId: nextActiveId,
            selectedLayerIds: nextActiveId ? [nextActiveId] : [],
            selectedVectorObjectId: null,
            activeEditTarget: 'layer',
            maskViewMode: 'normal',
            savedSelections: prepared.savedSelections,
            selectionClipboard: null,
            selectionSnapshot: null,
            historyState: nextHistory,
            linkedFileHandle: resolvedHandle,
            linkedFileName: resolvedHandle ? resolvedHandle.name : null,
            zoom: 1,
            viewRotation: 0,
            viewFlipH: false,
            mirror: {
              enabled: false,
              orientation: 'vertical',
              axisX: Math.round(importedDoc.width / 2),
            },
          });
          // handleOpenNewTabEntry snapshots the outgoing selection before this merge.
          surfaceStore.mergeFrom(prepared.stagedStore);
        } else {
          for (const hydrator of pendingHydratorsRef.current.values()) {
            void hydrator.dispose();
          }
          pendingHydratorsRef.current.clear();
          surfaceStore.replaceAllFrom(prepared.stagedStore);
          technicalMapStore.clear();
        }

        if (prepared.deferredHydrator?.hasPending()) {
          const owner = getWorkspaceTabsState?.()?.activeTabId || 'default';
          pendingHydratorsRef.current.set(owner, prepared.deferredHydrator);
        }

        installNativeMaps(prepared);
        docRef.current = importedDoc;
        layersRef.current = prepared.layers;
        resetSoloVisibility();

        syncSelectionFromSurface(prepared.selectionSurface);
        setSavedSelections(prepared.savedSelections);
        setSelectionClipboard(null);
        setFreeTransform(null);

        if (resolvedHandle) {
          activeFileHandleRef.current = resolvedHandle;
          setLinkedFileName(resolvedHandle.name);
        } else {
          clearLinkedFileHandle();
        }

        setDoc(importedDoc);
        setLayers(prepared.layers);
        if (nextActiveId) {
          setActiveLayerId(nextActiveId);
          setSelectedLayerIds([nextActiveId]);
        }
        setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');

        dispatchHistory({
          type: 'RESTORE_TAB_STATE',
          state: nextHistory,
        });
        if (!openAsNewTab) {
          clearActiveTabRecovery();
        }
        setRecentProjects(recordRecentProject(importedDoc, { source: 'file' }));
        fitDocumentToScreen(importedDoc);

        if (importRunIdRef.current === runId) {
          setImportProgress(prev =>
            prev
              ? completeImportProgressState(prev, `${importedDoc.name} (${prepared.layers.length} capas)`)
              : prev
          );
          await new Promise<void>(resolve => setTimeout(resolve, 320));
          if (importRunIdRef.current === runId) {
            setImportProgress(null);
          }
        }
      } catch (err: any) {
        console.error(err);
        const msg = err?.message || 'Error al abrir el archivo de proyecto.';
        if (importRunIdRef.current === runId) {
          setImportProgress(prev => (prev ? failImportProgressState(prev, msg) : null));
        }
        setProjectStatusError(msg);
      }
    },
    [
      clearActiveTabRecovery,
      clearLinkedFileHandle,
      dispatchHistory,
      docRef,
      fitDocumentToScreen,
      getWorkspaceTabsState,
      hasSiblingTabs,
      historyStateRef,
      layersRef,
      onOpenNewDocumentTab,
      resetSoloVisibility,
      setActiveEditTarget,
      setActiveLayerId,
      setCustomFonts,
      setDoc,
      setFreeTransform,
      setLayers,
      setMaskViewMode,
      setProjectStatusError,
      setSavedSelections,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
      setSelectionClipboard,
      syncSelectionFromSurface,
    ]
  );

  const handleRequestNewDocument = useCallback((options?: { openInNewTab?: boolean }) => {
    forceCreateInNewTabRef.current = Boolean(options?.openInNewTab);
    if (!options?.openInNewTab && !onOpenNewDocumentTab && historyStateRef.current.hasUnsavedChanges) {
      openModal({ type: 'unsaved-changes-confirm', pendingAction: 'new-doc' });
      return;
    }
    openModal({ type: 'new-doc' });
  }, [historyStateRef, onOpenNewDocumentTab, openModal]);

  const handleRequestOpenProjectFile = useCallback(
    (file: File, fileHandle?: LocalFileHandle | null) => {
      if (!onOpenNewDocumentTab && historyStateRef.current.hasUnsavedChanges) {
        openModal({
          type: 'unsaved-changes-confirm',
          pendingAction: 'open-project',
          pendingFile: file,
          pendingHandle: fileHandle ?? null,
        });
        return;
      }
      void handleOpenProjectFile(file, fileHandle);
    },
    [handleOpenProjectFile, historyStateRef, onOpenNewDocumentTab, openModal]
  );

  const handleOpenProjectWithPicker = useCallback(
    async (fallbackOpenInput?: () => void) => {
      const picked = await pickOpenLocalProjectOrPsd();
      if (picked.status === 'ok') {
        handleRequestOpenProjectFile(picked.file, picked.handle);
        return;
      }
      if (picked.status === 'unsupported') {
        fallbackOpenInput?.();
      }
    },
    [handleRequestOpenProjectFile]
  );

  const handleConfirmUnsavedChangesSave = useCallback(async () => {
    if (activeModal.type !== 'unsaved-changes-confirm') return;
    const { pendingAction, pendingFile, pendingHandle, pendingTabId } = activeModal;
    const saved = await handleSaveProject();
    if (!saved) return;
    closeModal();
    if (pendingAction === 'new-doc') {
      openModal({ type: 'new-doc' });
    } else if (pendingAction === 'open-project' && pendingFile) {
      await handleOpenProjectFile(pendingFile, pendingHandle);
    } else if (pendingAction === 'close-tab' && pendingTabId) {
      onExecuteCloseTab?.(pendingTabId);
    }
  }, [activeModal, closeModal, handleOpenProjectFile, handleSaveProject, onExecuteCloseTab, openModal]);

  const handleConfirmUnsavedChangesDiscard = useCallback(() => {
    if (activeModal.type !== 'unsaved-changes-confirm') return;
    const { pendingAction, pendingFile, pendingHandle, pendingTabId } = activeModal;
    closeModal();
    if (pendingAction === 'close-tab' && pendingTabId) {
      onExecuteCloseTab?.(pendingTabId);
      void clearTabDraft(
        makeWorkspaceTabRecoverySessionId(getTabRecoverySessionId(), pendingTabId)
      ).then(() => refreshRecentAndDrafts());
      return;
    }
    clearActiveTabRecovery();
    if (pendingAction === 'new-doc') {
      openModal({ type: 'new-doc' });
    } else if (pendingAction === 'open-project' && pendingFile) {
      void handleOpenProjectFile(pendingFile, pendingHandle);
    }
  }, [
    activeModal,
    clearTabDraft,
    clearActiveTabRecovery,
    closeModal,
    handleOpenProjectFile,
    onExecuteCloseTab,
    openModal,
    refreshRecentAndDrafts,
  ]);

  const mountRecoveredSnapshot = useCallback(
    (prepared: ReturnType<typeof prepareRestoredRecoveryProject>) => {
      clearLinkedFileHandle();
      if (hasSiblingTabs?.()) {
        surfaceStore.mergeFrom(prepared.stagedStore);
      } else {
        for (const hydrator of pendingHydratorsRef.current.values()) {
          void hydrator.dispose();
        }
        pendingHydratorsRef.current.clear();
        surfaceStore.replaceAllFrom(prepared.stagedStore);
        technicalMapStore.clear();
      }
      installNativeMaps(prepared);
      docRef.current = prepared.document;
      layersRef.current = prepared.layers;
      resetSoloVisibility();
      setFreeTransform(null);

      syncSelectionFromSurface(prepared.selectionSurface);
      setSavedSelections(prepared.savedSelections);
      setSelectionClipboard(null);

      setDoc(prepared.document);
      setLayers(prepared.layers);
      setActiveLayerId(prepared.activeLayerId);
      setSelectedLayerIds(prepared.activeLayerId ? [prepared.activeLayerId] : []);
      setSelectedVectorObjectId(null);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      closeModal();

      resetRecoveryTracker(getActiveTabRecoverySessionId());
      dispatchHistory({
        type: 'RESET',
        doc: prepared.document,
        layers: prepared.layers,
        entryName: `Recuperado: ${prepared.document.name}`,
        hasUnsavedChanges: true,
      });
      fitDocumentToScreen(prepared.document);
    },
    [
      clearLinkedFileHandle,
      closeModal,
      dispatchHistory,
      docRef,
      fitDocumentToScreen,
      getActiveTabRecoverySessionId,
      hasSiblingTabs,
      layersRef,
      resetSoloVisibility,
      setActiveEditTarget,
      setActiveLayerId,
      setDoc,
      setFreeTransform,
      setLayers,
      setMaskViewMode,
      setSavedSelections,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
      setSelectionClipboard,
      syncSelectionFromSurface,
    ]
  );

  const handleRecoverProject = useCallback(() => {
    if (activeModal.type !== 'recovery') return;
    const primary = activeModal.snapshot;
    const additional = activeModal.additionalSnapshots ?? [];
    mountRecoveredSnapshot(isolateRecoveryOpening(prepareRestoredRecoveryProject(primary, SELECTION_SURFACE_ID)));
    restoredSources.current.set(getActiveTabRecoverySessionId(), primary.sessionId || primary.id);

    if (onAppendBackgroundDocumentTab && additional.length > 0) {
      for (const extraSnap of additional) {
        const prepared = isolateRecoveryOpening(prepareRestoredRecoveryProject(extraSnap, SELECTION_SURFACE_ID));
        const selectionSnapshot = captureSelectionSurfaceSnapshot(
          prepared.stagedStore,
          SELECTION_SURFACE_ID
        );
        prepared.stagedStore.delete(SELECTION_SURFACE_ID);
        surfaceStore.mergeFrom(prepared.stagedStore);

        const recoveredHistory = createInitialHistoryState(
          prepared.document,
          prepared.layers,
          historyStateRef.current.maxSteps,
          `Recuperado: ${prepared.document.name}`,
          historyStateRef.current.maxMemoryBytes
        );
        recoveredHistory.hasUnsavedChanges = true;
        installNativeMaps(prepared);
        const tabId = onAppendBackgroundDocumentTab({
          doc: prepared.document,
          layers: prepared.layers,
          activeLayerId: prepared.activeLayerId,
          selectedLayerIds: prepared.activeLayerId ? [prepared.activeLayerId] : [],
          selectedVectorObjectId: null,
          activeEditTarget: 'layer',
          maskViewMode: 'normal',
          savedSelections: prepared.savedSelections,
          selectionClipboard: null,
          selectionSnapshot,
          historyState: recoveredHistory,
          linkedFileHandle: null,
          linkedFileName: null,
          zoom: 1,
          viewRotation: 0,
          viewFlipH: false,
          mirror: {
            enabled: false,
            orientation: 'vertical',
            axisX: Math.round(prepared.document.width / 2),
          },
        });
        if (tabId) {
          const target = makeWorkspaceTabRecoverySessionId(getTabRecoverySessionId(), tabId);
          restoredSources.current.set(target, extraSnap.sessionId || extraSnap.id);
        }
      }
    }
  }, [
    activeModal,
    getActiveTabRecoverySessionId,
    historyStateRef,
    mountRecoveredSnapshot,
    onAppendBackgroundDocumentTab,
  ]);

  const handleOpenRecoveryDraftSession = useCallback(
    async (sessionId: string) => {
      const snap = await loadRecoverySnapshot(sessionId);
      if (!snap) {
        setProjectStatusError('No se pudo leer el borrador. Puede estar incompleto o haber sido eliminado.');
        void refreshRecentAndDrafts();
        return;
      }
      const prepared = isolateRecoveryOpening(prepareRestoredRecoveryProject(snap, SELECTION_SURFACE_ID));
      if (onOpenNewDocumentTab && (historyStateRef.current.hasUnsavedChanges || hasSiblingTabs?.())) {
        const recoveredHistory = createInitialHistoryState(
          prepared.document,
          prepared.layers,
          historyStateRef.current.maxSteps,
          `Borrador: ${prepared.document.name}`,
          historyStateRef.current.maxMemoryBytes
        );
        recoveredHistory.hasUnsavedChanges = true;
        onOpenNewDocumentTab({
          doc: prepared.document,
          layers: prepared.layers,
          activeLayerId: prepared.activeLayerId,
          selectedLayerIds: prepared.activeLayerId ? [prepared.activeLayerId] : [],
          selectedVectorObjectId: null,
          activeEditTarget: 'layer',
          maskViewMode: 'normal',
          savedSelections: prepared.savedSelections,
          selectionClipboard: null,
          selectionSnapshot: null,
          historyState: recoveredHistory,
          linkedFileHandle: null,
          linkedFileName: null,
          zoom: 1,
          viewRotation: 0,
          viewFlipH: false,
          mirror: {
            enabled: false,
            orientation: 'vertical',
            axisX: Math.round(prepared.document.width / 2),
          },
        });
      }
      mountRecoveredSnapshot(prepared);
    },
    [
      hasSiblingTabs,
      historyStateRef,
      mountRecoveredSnapshot,
      onOpenNewDocumentTab,
      refreshRecentAndDrafts,
      setProjectStatusError,
    ]
  );

  const handleDiscardRecovery = useCallback(() => {
    closeModal();
    void clearAllRecoveryForBrowserSession(getTabRecoverySessionId()).then(() =>
      refreshRecentAndDrafts()
    );
  }, [closeModal, refreshRecentAndDrafts]);

  const handleDiscardDraftBySessionId = useCallback(
    async (sessionId: string) => {
      await clearRecoverySnapshot(sessionId);
      await refreshRecentAndDrafts();
    },
    [refreshRecentAndDrafts]
  );

  const handleClearRecentProjects = useCallback(() => {
    setRecentProjects(clearRecentProjectsList());
  }, []);

  // Check for unclosed/unsaved recovery snapshots after first paint (covers active & background workspace tabs)
  useEffect(() => {
    let cancelled = false;
    let rafId: number | null = null;
    let timerId: number | null = null;
    const sessionId = getTabRecoverySessionId();

    const runStartupRecoveryScan = () => {
      if (cancelled) return;
      void refreshRecentAndDrafts();
      void loadAllRecoverySnapshotsForBrowserSession(sessionId, () => {
        if (!cancelled) setProjectStatusError('No se pudo leer un borrador. Se conserva para volver a intentarlo.');
      }).then(snapshots => {
        if (cancelled || snapshots.length === 0) return;
        if (
          !historyStateRef.current.hasUnsavedChanges &&
          activeModalRef.current.type === 'none'
        ) {
          const [primary, ...additional] = snapshots;
          openModal({
            type: 'recovery',
            snapshot: primary,
            additionalSnapshots: additional.length > 0 ? additional : undefined,
          });
        }
      });
    };

    rafId = window.requestAnimationFrame(() => {
      timerId = window.setTimeout(runStartupRecoveryScan, 80);
    });

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [activeModalRef, historyStateRef, openModal, refreshRecentAndDrafts, setProjectStatusError]);

  const collectDirtyTabs = useCallback(() => {
    const state = getWorkspaceTabsState?.();
    return collectDirtyWorkspaceTabsForRecovery({
      tabs: state?.tabs ?? [],
      activeTabId: state?.activeTabId ?? '',
      activeHasUnsavedChanges: historyStateRef.current.hasUnsavedChanges,
      activeDoc: docRef.current,
      activeLayers: layersRef.current,
      activeLayerId: activeLayerIdRef.current,
      activeSavedSelections: savedSelectionsRef.current,
    });
  }, [activeLayerIdRef, docRef, getWorkspaceTabsState, historyStateRef, layersRef, savedSelectionsRef]);

  const persistAllDirtyWorkspaceTabs = useCallback(async () => {
    const browserId = getTabRecoverySessionId();
    const results = await Promise.all(collectDirtyTabs().map(async initial => {
      const owner = initial.tabId;
      const sessionId = owner === 'default' ? browserId : makeWorkspaceTabRecoverySessionId(browserId, owner);
      try {
        let current = initial;
        if (pendingHydratorsRef.current.has(owner)) {
          await ensureDeferredLayersHydrated(undefined, owner);
          // Hydration may have patched a background tab or the user may have closed it.
          const latest = collectDirtyTabs().find(tab => tab.tabId === owner);
          if (!latest) return null;
          current = latest;
        }
        const result = await saveRecoveryIncremental({
          sessionId,
          replacesSessionId: restoredSources.current.get(sessionId),
          document: current.doc,
          layers: current.layers,
          activeLayerId: current.activeLayerId,
          savedSelections: current.savedSelections,
          surfaceStore,
          hasUnsavedChanges: true,
          selectionSurfaceId: SELECTION_SURFACE_ID,
          selectionSnapshotOverride: current.isActive ? undefined : current.selectionSnapshot,
        });
        if (!result.ok) throw result.error;
        restoredSources.current.delete(sessionId);
        setRecentProjects(recordRecentProject(current.doc, { source: 'autosave', sessionId }));
        return null;
      } catch (error) {
        const quota = error instanceof DOMException && error.name === 'QuotaExceededError';
        return `No se pudo autoguardar «${initial.doc.name}». ${quota ? 'Falta espacio. ' : ''}Guarda una copia .cami o reintenta.`;
      }
    }));
    setRecoveryError(results.find(message => message !== null) ?? null);
    if (results.length) setRecoveryDrafts(await listRecoverySessions());
  }, [collectDirtyTabs, ensureDeferredLayersHydrated]);

  // Callback proxies can change on unrelated renders. Do not postpone the timer
  // or start another autosave just because the recent drafts list refreshed.
  const persistRef = useRef(persistAllDirtyWorkspaceTabs);
  persistRef.current = persistAllDirtyWorkspaceTabs;

  // Debounced incremental off-thread auto-recovery persistence for all dirty workspace tabs
  useEffect(() => {
    const tabsState = getWorkspaceTabsState?.();
    const hasAnyUnsaved = hasAnyUnsavedWorkspaceTab(
      tabsState?.tabs ?? [],
      tabsState?.activeTabId ?? '',
      hasUnsavedChanges
    );
    if (!hasAnyUnsaved) {
      setRecoveryError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void persistRef.current();
    }, RECOVERY_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [
    hasUnsavedChanges,
    doc,
    layers,
    activeLayerId,
    savedSelections,
    getWorkspaceTabsState,
  ]);

  // Warn before closing browser tab/reloading if ANY workspace tab (active or background) has unsaved changes
  useEffect(() => {
    const flushRecoveryIfDirty = () => {
      void persistRef.current();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const tabsState = getWorkspaceTabsState?.();
      const anyUnsaved = hasAnyUnsavedWorkspaceTab(
        tabsState?.tabs ?? [],
        tabsState?.activeTabId ?? '',
        historyStateRef.current.hasUnsavedChanges
      );
      if (!anyUnsaved) return;
      flushRecoveryIfDirty();
      e.preventDefault();
      e.returnValue = '';
    };

    const handleVisibilityChange = () => {
      if (window.document.visibilityState === 'hidden') {
        flushRecoveryIfDirty();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', flushRecoveryIfDirty);
    window.document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', flushRecoveryIfDirty);
      window.document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [getWorkspaceTabsState, historyStateRef]);

  const commitDecodedImageLayer = useCallback(
    (
      fileName: string,
      dataUrl: string,
      decoded: DecodedColorManagedResult,
      placementOpts?: { dropDocPos?: Point | null; staggerIndex?: number }
    ) => {
      const currentLayers = layersRef.current;
      const currentDoc = docRef.current;
      const workingProfile = currentDoc.workingProfile || currentDoc.colorSpace || 'srgb';
      const canvasWorkingSpace = toCanvasWorkingColorSpace(workingProfile);
      const activeL = currentLayers.find(l => l.id === activeLayerIdRef.current);
      const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const sid = `surf_img_${uniqueSuffix}`;

      const surf = surfaceStore.create(sid, decoded.width, decoded.height, [0, 0, 0, 0]);
      surf.loadFromFullRgba(decoded.rgba);
      surfaceStore.registerDecodedSource(sid, dataUrl, canvasWorkingSpace);
      const thumb = surfaceStore.renderThumbnailDataUrl(sid);
      const contentBounds = surf.computeContentBounds();
      const detectedColorProfile = decoded.layerColorInfo.profileName;
      const staggerIndex = placementOpts?.staggerIndex ?? 0;
      const isAspectCanvasMatch = hasSameAspectRatio(
        decoded.width,
        decoded.height,
        currentDoc.width,
        currentDoc.height
      );
      const placementOverride = isAspectCanvasMatch
        ? { x: 0, y: 0, width: Math.round(currentDoc.width), height: Math.round(currentDoc.height) }
        : placementOpts?.dropDocPos || staggerIndex > 0
          ? computePlacedAssetRect(
              decoded.width,
              decoded.height,
              currentDoc.width,
              currentDoc.height,
              placementOpts?.dropDocPos,
              staggerIndex
            )
          : undefined;

      if (activeL && activeL.type === 'empty' && staggerIndex === 0) {
        const smartLayer = buildImportedImageSmartObjectLayer({
          id: activeL.id,
          fileName,
          dataUrl,
          surfaceId: sid,
          thumbnailUrl: thumb,
          nativeWidth: decoded.width,
          nativeHeight: decoded.height,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
          contentBounds,
          detectedColorProfile,
          colorProfileInfo: decoded.layerColorInfo,
          baseLayer: activeL,
          placementOverride,
        });
        const nextLayers = layersRef.current.map(l => (l.id === activeL.id ? smartLayer : l));
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        setSelectedLayerIds([activeL.id]);
        setSelectedVectorObjectId(null);
        setActiveTool('select');
        pushHistory(`Importar Objeto Inteligente: ${smartLayer.name}`, nextLayers);
        return;
      }

      const newLayer = buildImportedImageSmartObjectLayer({
        id: `layer_img_${uniqueSuffix}`,
        fileName,
        dataUrl,
        surfaceId: sid,
        thumbnailUrl: thumb,
        nativeWidth: decoded.width,
        nativeHeight: decoded.height,
        docWidth: currentDoc.width,
        docHeight: currentDoc.height,
        contentBounds,
        detectedColorProfile,
        colorProfileInfo: decoded.layerColorInfo,
        placementOverride,
      });
      const nextLayers = [...layersRef.current, newLayer];
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(newLayer.id);
      setSelectedLayerIds([newLayer.id]);
      setSelectedVectorObjectId(null);
      setActiveTool('select');
      pushHistory(`Importar Objeto Inteligente: ${newLayer.name}`, nextLayers);
    },
    [
      activeLayerIdRef,
      docRef,
      layersRef,
      pushHistory,
      setActiveLayerId,
      setActiveTool,
      setLayers,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
    ]
  );

  // Import SVG with full sanitization and style/transform resolution (lazy-loaded on demand)
  const handleImportSvg = useCallback(
    (svgString: string, options?: { dropDocPos?: Point | null; staggerIndex?: number }) => {
      void (async () => {
        try {
          setProjectStatusError(null);
          const { importSvgDocument } = await import('../utils/svgSecurity');
          const curDoc = docRef.current;
          const curLayers = layersRef.current;
          const imported = importSvgDocument(svgString);
          const placement = computePlacedAssetRect(
            imported.width,
            imported.height,
            curDoc.width,
            curDoc.height,
            options?.dropDocPos,
            options?.staggerIndex ?? 0
          );
          const posX = Math.round(placement.x);
          const posY = Math.round(placement.y);

          const useSvgUrl = imported.useSvgDataUrlLayer;
          const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const newLayer: Layer = {
            id: `layer_svg_${uniqueSuffix}`,
            name: useSvgUrl
              ? 'SVG Vectorial (Compuesto)'
              : `SVG (${imported.vectorObjects.length} elementos)`,
            type: 'vector',
            visible: true,
            locked: false,
            opacity: 1,
            blendMode: 'normal',
            x: posX,
            y: posY,
            width: imported.width,
            height: imported.height,
            svgDataUrl: useSvgUrl ? imported.sanitizedSvgDataUrl : undefined,
            objects: useSvgUrl ? [] : imported.vectorObjects,
          };

          const nextLayers = [...curLayers, newLayer];
          layersRef.current = nextLayers;
          setLayers(nextLayers);
          setActiveLayerId(newLayer.id);
          setSelectedLayerIds([newLayer.id]);
          if (!useSvgUrl && imported.vectorObjects.length > 0) {
            setSelectedVectorObjectId(imported.vectorObjects[0].id);
          } else {
            setSelectedVectorObjectId(null);
          }
          pushHistory('Importar SVG Vectorial', nextLayers);
        } catch (err: any) {
          console.error('Error al importar SVG:', err);
          setProjectStatusError(err?.message || 'Error al procesar o validar el archivo SVG.');
        }
      })();
    },
    [
      docRef,
      layersRef,
      pushHistory,
      setActiveLayerId,
      setLayers,
      setProjectStatusError,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
    ]
  );

  // Import external raster image at full native resolution with color-managed decode & profile policy
  const handleImportImage = useCallback(
    async (
      file: File,
      options?: { dropDocPos?: Point | null; staggerIndex?: number }
    ): Promise<void> => {
      if (classifyDroppedFile(file) === 'svg') {
        try {
          if (file.size > 15 * 1024 * 1024) {
            setProjectStatusError('El archivo SVG excede el límite de 15 MB.');
            return;
          }
          const svgText = await file.text();
          handleImportSvg(svgText, options);
        } catch (err: any) {
          console.error('Error al leer SVG:', err);
          setProjectStatusError(err?.message || 'No se pudo cargar el archivo SVG.');
        }
        return;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          resolve(typeof reader.result === 'string' ? reader.result : '');
        };
        reader.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
        reader.readAsDataURL(file);
      }).catch(err => {
        setProjectStatusError(err?.message || 'No se pudo cargar la imagen seleccionada.');
        return '';
      });

      if (!dataUrl) return;

      try {
        setProjectStatusError(null);
        const currentDoc = docRef.current;
        const settings =
          colorSettingsRef?.current ||
          (typeof window !== 'undefined'
            ? loadColorManagementSettings()
            : DEFAULT_COLOR_MANAGEMENT_SETTINGS);
        const workingProfile =
          currentDoc.workingProfile || settings.workingRgbProfile || currentDoc.colorSpace || 'srgb';
        const workingProfileName =
          currentDoc.workingProfileName || settings.workingProfileName;
        const targetIccBytes = resolveCustomProfileBytes(
          workingProfile,
          settings.customProfiles,
          currentDoc.workingCustomIccBase64
        );

        const decoded = await decodeImageBlobWithColorAudit(file, 0, 0, {
          workingProfile,
          workingProfileName,
          targetIccBytes,
          rgbImportPolicy: settings.rgbImportPolicy,
          missingProfilePolicy: settings.missingProfilePolicy,
          cicpBt709Treatment: settings.cicpBt709Treatment,
          intent: settings.renderingIntent,
          blackPointCompensation: settings.blackPointCompensation,
        });

        if (
          decoded.width > PROJECT_IMPORT_LIMITS.maxImageDimension ||
          decoded.height > PROJECT_IMPORT_LIMITS.maxImageDimension ||
          decoded.width * decoded.height > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface
        ) {
          setProjectStatusError(
            `La imagen (${decoded.width}×${decoded.height}px) excede el límite máximo permitido (${PROJECT_IMPORT_LIMITS.maxImageDimension}px).`
          );
          return;
        }

        const shouldPromptMismatch =
          (settings.askOnProfileMismatch && decoded.isProfileMismatch) ||
          (settings.warnOnMissingProfile &&
            settings.missingProfilePolicy === 'ask' &&
            decoded.isMissingProfile);

        if (shouldPromptMismatch) {
          openModal({
            type: 'profile-mismatch',
            file,
            dataUrl,
            rgba: decoded.rgba,
            nativeW: decoded.width,
            nativeH: decoded.height,
            metadata: decoded.metadata,
            detectedProfileId: decoded.detectedSourceProfileId,
            detectedProfileName:
              decoded.layerColorInfo.embeddedProfileName || decoded.layerColorInfo.profileName,
            targetProfileName: getProfileDisplayName(workingProfile, workingProfileName),
            isMissingProfile: decoded.isMissingProfile,
            cicpSummary: decoded.layerColorInfo.cicpSummary,
            dropDocPos: options?.dropDocPos ?? null,
            staggerIndex: options?.staggerIndex ?? 0,
          });
          return;
        }

        commitDecodedImageLayer(file.name, dataUrl, decoded, options);
      } catch (err: any) {
        console.error('Error al importar imagen:', err);
        setProjectStatusError(err?.message || 'Error al decodificar la imagen importada.');
      }
    },
    [colorSettingsRef, commitDecodedImageLayer, docRef, handleImportSvg, openModal, setProjectStatusError]
  );

  const handleImportMultipleFiles = useCallback(
    async (files: File[], dropDocPos?: Point | null): Promise<void> => {
      if (!files || files.length === 0) return;

      const projectOrPsd = files.find(f => {
        const kind = classifyDroppedFile(f);
        return kind === 'project' || kind === 'psd';
      });
      if (projectOrPsd) {
        handleRequestOpenProjectFile(projectOrPsd);
        return;
      }

      const importableAssets = files.filter(f => {
        const kind = classifyDroppedFile(f);
        return kind === 'image' || kind === 'svg';
      });

      if (importableAssets.length === 0) {
        setProjectStatusError(
          'Formato no soportado. Usa PNG, JPG, WebP, SVG, PSD o .cami.'
        );
        return;
      }

      for (let i = 0; i < importableAssets.length; i++) {
        await handleImportImage(importableAssets[i], {
          dropDocPos,
          staggerIndex: i,
        });
      }
    },
    [handleImportImage, handleRequestOpenProjectFile, setProjectStatusError]
  );

  const handleResolveProfileMismatch = useCallback(
    async (decision: ProfileImportDecision) => {
      const m = activeModalRef.current;
      if (m.type !== 'profile-mismatch') return;
      if (decision === 'cancel') {
        closeModal();
        return;
      }

      try {
        const currentDoc = docRef.current;
        const settings =
          colorSettingsRef?.current ||
          (typeof window !== 'undefined'
            ? loadColorManagementSettings()
            : DEFAULT_COLOR_MANAGEMENT_SETTINGS);
        const workingProfile =
          currentDoc.workingProfile || settings.workingRgbProfile || currentDoc.colorSpace || 'srgb';
        const workingProfileName =
          currentDoc.workingProfileName || settings.workingProfileName;
        const targetIccBytes = resolveCustomProfileBytes(
          workingProfile,
          settings.customProfiles,
          currentDoc.workingCustomIccBase64
        );

        // Re-decode cleanly from original file blob when user switches policy so we never double-apply transforms
        const resolved = await decodeImageBlobWithColorAudit(m.file, m.nativeW, m.nativeH, {
          workingProfile,
          workingProfileName,
          targetIccBytes,
          rgbImportPolicy:
            decision === 'convert-to-working' ? 'convert-to-working' : 'preserve-embedded',
          missingProfilePolicy:
            decision === 'assign-srgb' ? 'treat-as-srgb' : 'treat-as-working',
          overrideSourceProfileId: decision === 'assign-srgb' ? 'srgb' : undefined,
          cicpBt709Treatment: settings.cicpBt709Treatment,
          intent: settings.renderingIntent,
          blackPointCompensation: settings.blackPointCompensation,
        });

        const dropDocPos = m.dropDocPos;
        const staggerIndex = m.staggerIndex;
        closeModal();
        commitDecodedImageLayer(m.file.name, m.dataUrl, resolved, {
          dropDocPos,
          staggerIndex,
        });
      } catch (err: any) {
        console.error('Error al resolver perfil de imagen:', err);
        setProjectStatusError(err?.message || 'Error al aplicar política de color.');
        closeModal();
      }
    },
    [
      activeModalRef,
      closeModal,
      colorSettingsRef,
      commitDecodedImageLayer,
      docRef,
      setProjectStatusError,
    ]
  );

  return {
    linkedFileName,
    getLinkedFileHandle,
    setLinkedFileHandleState,
    savingProgressByTabId,
    saveNotice,
    dismissSaveNotice,
    importProgress,
    dismissImportProgress,
    ensureDeferredLayersHydrated,
    recentProjects,
    recoveryError,
    retryRecovery: persistAllDirtyWorkspaceTabs,
    recoveryDrafts,
    refreshRecentAndDrafts,
    handleOpenRecoveryDraftSession,
    handleDiscardDraftBySessionId,
    handleClearRecentProjects,
    handleCreateDocument,
    handleSaveProject,
    handleSaveProjectAs,
    handleConfirmSaveAs,
    handleSaveProjectCopy,
    handleOpenProjectFile,
    handleOpenProjectWithPicker,
    handleRequestNewDocument,
    handleRequestOpenProjectFile,
    handleConfirmUnsavedChangesSave,
    handleConfirmUnsavedChangesDiscard,
    handleRecoverProject,
    handleDiscardRecovery,
    handleImportImage,
    handleImportMultipleFiles,
    handleResolveProfileMismatch,
    handleImportSvg,
  };
}
