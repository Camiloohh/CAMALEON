/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isUpdateReload, pendingUpdate } from '../../utils/updateWorkspace';
import { createRecoveryScheduler } from './recoveryScheduler';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialHistoryState } from '../../state/historyMachine';
import { surfaceStore } from '../../engine/SurfaceStore';
import type { DeferredCamiLayerHydrator } from '../../utils/projectFile';
import { technicalMapStore } from '../../pbr/technicalMapStore';
import {
  clearAllRecoveryForBrowserSession,
  clearRecoverySnapshot,
  getTabRecoverySessionId,
  listRecoverySessions,
  loadAllRecoverySnapshotsForBrowserSession,
  loadRecoverySnapshot,
  makeWorkspaceTabRecoverySessionId,
  prepareRestoredRecoveryProject,
  RecoverySessionSummary,
  resetRecoveryTracker,
  saveRecoveryIncremental,
} from '../../utils/projectRecovery';
import {
  clearRecentProjectsList,
  loadRecentProjects,
  RecentProjectEntry,
  recordRecentProject,
} from '../../utils/recentProjects';
import {
  captureSelectionSurfaceSnapshot,
  collectDirtyWorkspaceTabsForRecovery,
  hasAnyUnsavedWorkspaceTab,
} from '../../state/workspaceDocuments';
import { isolateRecoveryOpening } from '../../state/workspaceIsolation';
import { SELECTION_SURFACE_ID } from '../../constants/initialProject';
import type { UseProjectLifecycleParams } from './types';
import { installNativeMaps, captureProjectOwner } from './projectRuntime';
import type { useDeferredLayers } from './useDeferredLayers';

type Params = Pick<UseProjectLifecycleParams,
    'doc' | 'layers' | 'docRef' | 'layersRef' | 'activeLayerId' | 'activeLayerIdRef'
    | 'savedSelections' | 'savedSelectionsRef' | 'historyStateRef' | 'hasUnsavedChanges'
    | 'activeModal' | 'activeModalRef' | 'setDoc' | 'setLayers' | 'setActiveLayerId'
    | 'setSelectedLayerIds' | 'setSelectedVectorObjectId' | 'setActiveEditTarget'
    | 'setMaskViewMode' | 'setFreeTransform' | 'setSavedSelections' | 'setSelectionClipboard'
    | 'setProjectStatusError' | 'resetSoloVisibility' | 'syncSelectionFromSurface'
    | 'dispatchHistory' | 'openModal' | 'closeModal' | 'fitDocumentToScreen'
    | 'onOpenNewDocumentTab' | 'onAppendBackgroundDocumentTab' | 'getWorkspaceTabsState'
    | 'hasSiblingTabs'
>;

export function useProjectRecovery(
  {
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    activeLayerIdRef,
    savedSelections,
    savedSelectionsRef,
    historyStateRef,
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
    setSavedSelections,
    setSelectionClipboard,
    setProjectStatusError,
    resetSoloVisibility,
    syncSelectionFromSurface,
    dispatchHistory,
    openModal,
    closeModal,
    fitDocumentToScreen,
    onOpenNewDocumentTab,
    onAppendBackgroundDocumentTab,
    getWorkspaceTabsState,
    hasSiblingTabs,
  }: Params,
  { clearLinkedFileHandle, pendingHydratorsRef, ensureDeferredLayersHydrated }: {
    clearLinkedFileHandle: () => void;
    pendingHydratorsRef: React.RefObject<Map<string, DeferredCamiLayerHydrator>>;
    ensureDeferredLayersHydrated: ReturnType<typeof useDeferredLayers>['ensureDeferredLayersHydrated'];
  }
) {
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(() =>
    loadRecentProjects()
  );
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  // Keep each startup draft until the replacement commits, including after retries.
  const restoredSources = useRef(new Map<string, string>());
  const [recoveryDrafts, setRecoveryDrafts] = useState<RecoverySessionSummary[]>([]);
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

  const mountRecoveredSnapshot = useCallback(
    (prepared: ReturnType<typeof prepareRestoredRecoveryProject>) => {
      if (onOpenNewDocumentTab) {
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
          viewFlipV: false,
          mirror: {
            enabled: false,
            orientation: 'vertical',
            axisX: Math.round(prepared.document.width / 2),
          },
        });
      }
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
      pendingHydratorsRef,
      historyStateRef,
      onOpenNewDocumentTab,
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
          viewFlipV: false,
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
    async (sessionId: string, expectedTime?:number) => {
      const owner = captureProjectOwner(getWorkspaceTabsState);
      const snap = await loadRecoverySnapshot(sessionId);
      if (!owner.isCurrent() || (expectedTime!==undefined && snap?.updatedAt!==expectedTime)) return;
      if (!snap) {
        setProjectStatusError('No se pudo leer el borrador. Puede estar incompleto o haber sido eliminado.');
        void refreshRecentAndDrafts();
        return;
      }
      const prepared = isolateRecoveryOpening(prepareRestoredRecoveryProject(snap, SELECTION_SURFACE_ID));
      mountRecoveredSnapshot(prepared);
      return true;
    },
    [
      mountRecoveredSnapshot,
      getWorkspaceTabsState,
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
      if (pendingUpdate()) return;
      void loadAllRecoverySnapshotsForBrowserSession(sessionId, () => {
        if (!cancelled) setProjectStatusError('No se pudo leer un borrador. Se conserva para volver a intentarlo.');
      }).then(snapshots => {
        if (cancelled || snapshots.length === 0 || getWorkspaceTabsState?.()?.tabs.length) return;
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
  }, [activeModalRef, getWorkspaceTabsState, historyStateRef, openModal, refreshRecentAndDrafts, setProjectStatusError]);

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
  }, [collectDirtyTabs, ensureDeferredLayersHydrated, pendingHydratorsRef]);

  // Callback proxies can change on unrelated renders. Do not postpone the timer
  // or start another autosave just because the recent drafts list refreshed.
  const persistRef = useRef(persistAllDirtyWorkspaceTabs);
  persistRef.current = persistAllDirtyWorkspaceTabs;

  const scheduler = useMemo(() => createRecoveryScheduler(() => {
    void persistRef.current();
  }), []);
  useEffect(() => () => scheduler.cancel(), [scheduler]);

  // Reset only the quiet period on edit. The first pending edit owns the deadline.
  useEffect(() => {
    const tabsState = getWorkspaceTabsState?.();
    const hasAnyUnsaved = hasAnyUnsavedWorkspaceTab(
      tabsState?.tabs ?? [],
      tabsState?.activeTabId ?? '',
      hasUnsavedChanges
    );
    if (!hasAnyUnsaved) {
      scheduler.cancel();
      setRecoveryError(null);
      return;
    }
    scheduler.schedule();
  }, [
    scheduler,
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
      if (isUpdateReload()) return;
      scheduler.cancel();
      void persistRef.current();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isUpdateReload()) return;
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
  }, [getWorkspaceTabsState, historyStateRef, scheduler]);

  return {
    recentProjects,
    setRecentProjects,
    recoveryError,
    recoveryDrafts,
    getActiveTabRecoverySessionId,
    refreshRecentAndDrafts,
    clearTabDraft,
    clearActiveTabRecovery,
    handleRecoverProject,
    handleOpenRecoveryDraftSession,
    handleDiscardRecovery,
    handleDiscardDraftBySessionId,
    handleClearRecentProjects,
    persistAllDirtyWorkspaceTabs,
  };
}
