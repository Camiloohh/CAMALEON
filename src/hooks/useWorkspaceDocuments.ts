import { reloadWithWorkspace } from '../utils/updateWorkspace';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  SavedSelectionEntry,
  SelectionClipboard,
  SelectionState,
} from '../types/editor';
import { LayerEditTarget, MaskViewMode } from '../state/editorMachines';
import {
  applyHydratedPatchesToLayerList,
  HistoryMachineAction,
  HistoryMachineState,
  historyReducer,
  HydratedLayerHistoryPatch,
} from '../state/historyMachine';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { surfaceStore } from '../engine/SurfaceStore';
import { TiledSurface } from '../engine/TiledSurface';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import { buildStarterTemplateDocument } from '../constants/starterTemplates';
import { LocalFileHandle } from '../utils/localFileAccess';
import {
  captureSelectionSurfaceSnapshot,
  cloneTabSnapshot,
  computeNextActiveTabAfterClose,
  createWorkspaceTabId,
  restoreSelectionSurfaceSnapshot,
  WorkspaceDocumentTab,
} from '../state/workspaceDocuments';
import { getEditorZoom, requestExternalZoom } from '../state/editorUiStore';

export interface UseWorkspaceDocumentsParams {
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
  maskViewMode: MaskViewMode;
  savedSelections: SavedSelectionEntry[];
  selectionClipboard: SelectionClipboard | null;
  historyState: HistoryMachineState;
  linkedFileName: string | null;
  getLinkedFileHandle: () => LocalFileHandle | null;
  setLinkedFileHandle: (handle: LocalFileHandle | null, fileName?: string | null) => void;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV: boolean;
  mirror: MirrorConfig;

  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  historyStateRef: React.MutableRefObject<HistoryMachineState>;

  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setSavedSelections: React.Dispatch<React.SetStateAction<SavedSelectionEntry[]>>;
  setSelectionClipboard: React.Dispatch<React.SetStateAction<SelectionClipboard | null>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setViewRotation: React.Dispatch<React.SetStateAction<number>>;
  setViewFlipH: React.Dispatch<React.SetStateAction<boolean>>;
  setViewFlipV: React.Dispatch<React.SetStateAction<boolean>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  resetSoloVisibility: () => void;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  dispatchHistory: (action: HistoryMachineAction) => HistoryMachineState;
}

export function useWorkspaceDocuments(params: UseWorkspaceDocumentsParams) {
  const initialTabIdRef = useRef<string>(createWorkspaceTabId());

  // The initial document is an optional example, not an open project.
  const [tabs, setTabs] = useState<WorkspaceDocumentTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>(initialTabIdRef.current);
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;

  const {
    docRef,
    layersRef,
    activeLayerId: currentActiveLayerId,
    selectedLayerIds: currentSelectedLayerIds,
    selectedVectorObjectId: currentSelectedVectorObjectId,
    activeEditTarget: currentActiveEditTarget,
    maskViewMode: currentMaskViewMode,
    savedSelections: currentSavedSelections,
    selectionClipboard: currentSelectionClipboard,
    historyStateRef,
    getLinkedFileHandle,
    linkedFileName,
    viewRotation,
    viewFlipH,
    viewFlipV,
    mirror,
  } = params;

  const snapshotCurrentActiveTab = useCallback((): WorkspaceDocumentTab => {
    const selectionSnapshot = captureSelectionSurfaceSnapshot(
      surfaceStore,
      SELECTION_SURFACE_ID
    );
    return cloneTabSnapshot({
      tabId: activeTabIdRef.current,
      doc: docRef.current,
      layers: layersRef.current,
      activeLayerId: currentActiveLayerId,
      selectedLayerIds: currentSelectedLayerIds,
      selectedVectorObjectId: currentSelectedVectorObjectId,
      activeEditTarget: currentActiveEditTarget,
      maskViewMode: currentMaskViewMode,
      savedSelections: currentSavedSelections,
      selectionClipboard: currentSelectionClipboard,
      selectionSnapshot,
      historyState: historyStateRef.current,
      linkedFileHandle: getLinkedFileHandle(),
      linkedFileName,
      zoom: getEditorZoom(),
      viewRotation,
      viewFlipH,
      viewFlipV,
      mirror,
    });
  }, [
    currentActiveEditTarget,
    currentActiveLayerId,
    docRef,
    getLinkedFileHandle,
    historyStateRef,
    layersRef,
    linkedFileName,
    currentMaskViewMode,
    mirror,
    currentSavedSelections,
    currentSelectedLayerIds,
    currentSelectedVectorObjectId,
    currentSelectionClipboard,
    viewFlipH,
    viewFlipV,
    viewRotation,
  ]);

  const openExample = useCallback(() => {
    if (tabsRef.current.length) return;
    tabsRef.current = [snapshotCurrentActiveTab()];
    setTabs(tabsRef.current);
  }, [snapshotCurrentActiveTab]);

  const openStarterTemplate = useCallback(
    (templateId: string): boolean => {
      const built = buildStarterTemplateDocument(templateId);
      if (!built) return false;

      // Allocate tiled surfaces for procedural PBR starter maps if present
      const finalLayers = built.layers.map(layer => {
        if (!built.pbrBuffers) return layer;
        const { size, albedo, normal, roughness, height } = built.pbrBuffers;
        const role = layer.technicalMapMeta?.role;
        const buffer =
          role === 'normal'
            ? normal
            : role === 'roughness'
              ? roughness
              : role === 'height'
                ? height
                : albedo;
        const sid = `surf_${layer.id}`;
        const surf = surfaceStore.create(sid, size, size, [0, 0, 0, 255]);
        surf.loadFromFullRgba(buffer);
        return {
          ...layer,
          surfaceId: sid,
          surfaceWidth: size,
          surfaceHeight: size,
          width: built.doc.width,
          height: built.doc.height,
        };
      });

      const currentSaved = tabsRef.current.length ? snapshotCurrentActiveTab() : null;
      const tabId = createWorkspaceTabId();
      const historyState = historyReducer(historyStateRef.current, {
        type: 'RESET',
        doc: built.doc,
        layers: finalLayers,
        entryName: `Plantilla: ${built.doc.name}`,
        hasUnsavedChanges: false,
      });
      const newTab: WorkspaceDocumentTab = {
        tabId,
        doc: built.doc,
        layers: finalLayers,
        activeLayerId: built.activeLayerId,
        selectedLayerIds: [built.activeLayerId],
        selectedVectorObjectId: null,
        activeEditTarget: 'layer',
        maskViewMode: 'normal',
        savedSelections: [],
        selectionClipboard: null,
        selectionSnapshot: null,
        historyState,
        linkedFileHandle: null,
        linkedFileName: null,
        zoom: 1,
        viewRotation: 0,
        viewFlipH: false,
        viewFlipV: false,
        mirror: { ...params.mirror, enabled: false },
      };

      const nextTabs = currentSaved
        ? [...tabsRef.current.map(t => (t.tabId === currentSaved.tabId ? currentSaved : t)), newTab]
        : [newTab];
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
      activeTabIdRef.current = tabId;
      setActiveTabId(tabId);
      params.docRef.current = built.doc;
      params.layersRef.current = finalLayers;
      params.setDoc(built.doc);
      params.setLayers(finalLayers);
      params.setActiveLayerId(built.activeLayerId);
      params.setSelectedLayerIds([built.activeLayerId]);
      params.setSelectedVectorObjectId(null);
      params.setActiveEditTarget('layer');
      params.setMaskViewMode('normal');
      params.setSavedSelections([]);
      params.setSelectionClipboard(null);
      params.setLinkedFileHandle(null, null);
      params.setViewRotation(0);
      params.setViewFlipH(false);
      params.setViewFlipV(false);
      params.setFreeTransform(null);
      params.resetSoloVisibility();
      params.dispatchHistory({ type: 'RESTORE_TAB_STATE', state: historyState });
      return true;
    },
    [historyStateRef, params, snapshotCurrentActiveTab]
  );

  // Keep active tab metadata synced in tabs array for instant tab bar indicator rendering
  useEffect(() => {
    setTabs(prev =>
      prev.map(t =>
        t.tabId === activeTabId
          ? {
              ...t,
              doc: params.doc,
              layers: params.layers,
              activeLayerId: params.activeLayerId,
              selectedLayerIds: params.selectedLayerIds,
              selectedVectorObjectId: params.selectedVectorObjectId,
              activeEditTarget: params.activeEditTarget,
              maskViewMode: params.maskViewMode,
              savedSelections: params.savedSelections,
              selectionClipboard: params.selectionClipboard,
              historyState: params.historyState,
              linkedFileName: params.linkedFileName,
              zoom: getEditorZoom(),
              viewRotation: params.viewRotation,
              viewFlipH: params.viewFlipH,
              viewFlipV: params.viewFlipV,
              mirror: params.mirror,
            }
          : t
      )
    );
  }, [
    activeTabId,
    params.doc,
    params.layers,
    params.activeLayerId,
    params.selectedLayerIds,
    params.selectedVectorObjectId,
    params.activeEditTarget,
    params.maskViewMode,
    params.savedSelections,
    params.selectionClipboard,
    params.historyState,
    params.linkedFileName,
    params.viewRotation,
    params.viewFlipH,
    params.viewFlipV,
    params.mirror,
  ]);

  const mountTabIntoWorkspace = useCallback(
    (target: WorkspaceDocumentTab) => {
      params.setFreeTransform(null);
      params.resetSoloVisibility();

      params.docRef.current = target.doc;
      params.layersRef.current = target.layers;
      params.setDoc(target.doc);
      params.setLayers(target.layers);
      params.setActiveLayerId(target.activeLayerId);
      params.setSelectedLayerIds(target.selectedLayerIds);
      params.setSelectedVectorObjectId(target.selectedVectorObjectId);
      params.setActiveEditTarget(target.activeEditTarget);
      params.setMaskViewMode(target.maskViewMode);
      params.setSavedSelections(target.savedSelections);
      params.setSelectionClipboard(target.selectionClipboard);
      params.setLinkedFileHandle(target.linkedFileHandle, target.linkedFileName);
      requestExternalZoom(target.zoom);
      params.setViewRotation(target.viewRotation);
      params.setViewFlipH(target.viewFlipH);
      params.setViewFlipV(Boolean(target.viewFlipV));
      params.setMirror(target.mirror);

      const selSurf = restoreSelectionSurfaceSnapshot(
        surfaceStore,
        SELECTION_SURFACE_ID,
        target.doc.width,
        target.doc.height,
        target.selectionSnapshot
      );
      params.syncSelectionFromSurface(selSurf);

      // Replace entire history machine state for target tab
      params.dispatchHistory({
        type: 'RESTORE_TAB_STATE',
        state: target.historyState,
      });
    },
    [params]
  );

  const handleSelectTab = useCallback(
    (targetTabId: string) => {
      if (targetTabId === activeTabIdRef.current) return;
      const currentSaved = snapshotCurrentActiveTab();
      const targetTab = tabsRef.current.find(t => t.tabId === targetTabId);
      if (!targetTab) return;

      const nextTabs = tabsRef.current.map(t =>
        t.tabId === currentSaved.tabId ? currentSaved : t
      );
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
      activeTabIdRef.current = targetTabId;
      setActiveTabId(targetTabId);
      mountTabIntoWorkspace(targetTab);
    },
    [mountTabIntoWorkspace, snapshotCurrentActiveTab]
  );

  const handleOpenNewTabEntry = useCallback(
    (newTab: Omit<WorkspaceDocumentTab, 'tabId'>): string => {
      const currentSaved = snapshotCurrentActiveTab();
      const tabId = createWorkspaceTabId();
      const fullNewTab = cloneTabSnapshot({ ...newTab, tabId });
      const nextTabs = [
        ...tabsRef.current.map(t => (t.tabId === currentSaved.tabId ? currentSaved : t)),
        fullNewTab,
      ];
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
      activeTabIdRef.current = tabId;
      setActiveTabId(tabId);
      return tabId;
    },
    [snapshotCurrentActiveTab]
  );

  const handleAppendBackgroundTabEntry = useCallback(
    (newTab: Omit<WorkspaceDocumentTab, 'tabId'>): string => {
      const tabId = createWorkspaceTabId();
      const fullNewTab = cloneTabSnapshot({ ...newTab, tabId });
      const nextTabs = [...tabsRef.current, fullNewTab];
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
      return tabId;
    },
    []
  );

  const handleCloseTab = useCallback(
    (closingTabId: string) => {
      if (tabsRef.current.length <= 1) return;
      const currentSaved = snapshotCurrentActiveTab();
      const updatedList = tabsRef.current.map(t =>
        t.tabId === currentSaved.tabId ? currentSaved : t
      );
      const { remainingTabs, nextActiveTab } = computeNextActiveTabAfterClose(
        updatedList,
        closingTabId,
        activeTabIdRef.current
      );
      if (!nextActiveTab || remainingTabs.length === 0) return;

      const closed = updatedList.find(tab => tab.tabId === closingTabId);
      if (closed) {
        for (const layer of closed.layers) {
          if (layer.technicalMapMeta) technicalMapStore.delete(layer.id);
        }
      }
      tabsRef.current = remainingTabs;
      setTabs(remainingTabs);
      if (closingTabId === activeTabIdRef.current) {
        activeTabIdRef.current = nextActiveTab.tabId;
        setActiveTabId(nextActiveTab.tabId);
        mountTabIntoWorkspace(nextActiveTab);
      }
    },
    [mountTabIntoWorkspace, snapshotCurrentActiveTab]
  );

  const markTabSavedIfRevision = useCallback(
    (tabId: string, mutationVersion: number, name: string) => {
      if (tabId === activeTabIdRef.current) {
        if (params.docRef.current.name !== name) {
          params.docRef.current = { ...params.docRef.current, name };
          params.setDoc(params.docRef.current);
        }
        params.dispatchHistory({
          type: 'MARK_SAVED',
          ifMutationVersion: mutationVersion,
        });
      }
      const nextTabs = tabsRef.current.map(t => {
        if (t.tabId !== tabId) return t;
        const nextHistory = historyReducer(t.historyState, {
          type: 'MARK_SAVED',
          ifMutationVersion: mutationVersion,
        });
        return { ...t, doc: { ...t.doc, name }, historyState: nextHistory };
      });
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
    },
    [params]
  );

  const updateTabLinkedFile = useCallback(
    (tabId: string, handle: LocalFileHandle | null, fileName: string | null) => {
      if (tabId === activeTabIdRef.current) {
        params.setLinkedFileHandle(handle, fileName);
      }
      const nextTabs = tabsRef.current.map(t =>
        t.tabId === tabId ? { ...t, linkedFileHandle: handle, linkedFileName: fileName } : t
      );
      tabsRef.current = nextTabs;
      setTabs(nextTabs);
    },
    [params]
  );

  const getWorkspaceTabsState = useCallback(
    () => ({ tabs: tabsRef.current, activeTabId: activeTabIdRef.current }),
    []
  );

  const patchWorkspaceTabsHydratedLayers = useCallback(
    (patches: ReadonlyMap<string, HydratedLayerHistoryPatch>) => {
      if (patches.size === 0) return;
      let changedAny = false;
      const nextTabs = tabsRef.current.map(tab => {
        const nextLayers = applyHydratedPatchesToLayerList(tab.layers, patches);
        const nextHistory = historyReducer(tab.historyState, {
          type: 'PATCH_HYDRATED_LAYERS',
          patches,
        });
        if (nextLayers === tab.layers && nextHistory === tab.historyState) {
          return tab;
        }
        changedAny = true;
        return {
          ...tab,
          layers: nextLayers,
          historyState: nextHistory,
        };
      });
      if (changedAny) {
        tabsRef.current = nextTabs;
        setTabs(nextTabs);
      }
    },
    []
  );

  return {
    tabs,
    tabsRef,
    openExample,
    openStarterTemplate,
    activeTabId,
    activeTabIdRef,
    getWorkspaceTabsState,
    snapshotCurrentActiveTab,
    restoreTabs(restored: WorkspaceDocumentTab[], active: WorkspaceDocumentTab) {
      tabsRef.current = restored;
      setTabs(restored);
      activeTabIdRef.current = active.tabId;
      setActiveTabId(active.tabId);
      mountTabIntoWorkspace(active);
    },
    reloadForUpdate() {
      const current = tabsRef.current;
      const active = activeTabIdRef.current;
      const revision = historyStateRef.current.mutationVersion;
      const snapshot = current.map(tab => tab.tabId === active ? snapshotCurrentActiveTab() : tab);
      return reloadWithWorkspace(snapshot, active, () =>
        tabsRef.current === current && activeTabIdRef.current === active &&
        historyStateRef.current.mutationVersion === revision && navigator.onLine
      );
    },
    markTabSavedIfRevision,
    updateTabLinkedFile,
    patchWorkspaceTabsHydratedLayers,
    handleSelectTab,
    handleOpenNewTabEntry,
    handleAppendBackgroundTabEntry,
    handleCloseTab,
  };
}
