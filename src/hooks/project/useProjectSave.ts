import { originalLayer } from '../../engine/smartTransform';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DocumentSettings, Layer, SavedSelectionEntry } from '../../types/editor';
import { applyHydratedPatchesToLayerList, cloneLayersLightweight } from '../../state/historyMachine';
import { SurfaceStore, surfaceStore } from '../../engine/SurfaceStore';
import { renderDocumentThumbnailCanvasSmart } from '../../engine/gpuExporter';
import { imageWorkerClient } from '../../engine/workerClient';
import { camiSaveCache } from '../../utils/camiTilesFormat';
import { getDefaultWorkerConcurrency, runWithConcurrency } from '../../utils/concurrency';
import type { Pbr16BitBufferPayload, SerializedSavedSelectionPayload } from '../../utils/projectFile';
import { technicalMapStore } from '../../pbr/technicalMapStore';
import { resolveSaveAsTarget, sanitizeProjectFileName } from '../../utils/projectSave';
import { getTabRecoverySessionId, makeWorkspaceTabRecoverySessionId } from '../../utils/projectRecovery';
import { RecentProjectEntry, recordRecentProject } from '../../utils/recentProjects';
import { assetsForCami, layersForCami } from '../../state/workspaceIsolation';
import {
  LocalFileHandle,
  isFileSystemAccessSupported,
  pickSaveLocalProjectHandle,
  streamToLocalFileHandle,
  stripProjectFileExtension,
} from '../../utils/localFileAccess';
import type { UseProjectLifecycleParams } from './types';
import { yieldPaintFrame, activeOwner } from './projectRuntime';
import type { useDeferredLayers } from './useDeferredLayers';

type Params = Pick<UseProjectLifecycleParams,
    'docRef' | 'layersRef' | 'customFontsRef' | 'savedSelectionsRef'
    | 'historyStateRef' | 'setDoc' | 'setProjectStatusError' | 'dispatchHistory'
    | 'openModal' | 'closeModal' | 'getWorkspaceTabsState' | 'onMarkTabSavedIfRevision'
    | 'onUpdateTabLinkedFile'
>;

export function useProjectSave(
  {
    docRef,
    layersRef,
    customFontsRef,
    savedSelectionsRef,
    historyStateRef,
    setDoc,
    setProjectStatusError,
    dispatchHistory,
    openModal,
    closeModal,
    getWorkspaceTabsState,
    onMarkTabSavedIfRevision,
    onUpdateTabLinkedFile,
  }: Params,
  {
    activeFileHandleRef,
    setLinkedFileName,
    clearLinkedFileHandle,
    setRecentProjects,
    clearTabDraft,
    ensureDeferredLayersHydrated,
  }: {
    activeFileHandleRef: React.RefObject<LocalFileHandle | null>;
    setLinkedFileName: (name: string | null) => void;
    clearLinkedFileHandle: () => void;
    setRecentProjects: React.Dispatch<React.SetStateAction<RecentProjectEntry[]>>;
    clearTabDraft: (id: string) => Promise<void>;
    ensureDeferredLayersHydrated: ReturnType<typeof useDeferredLayers>['ensureDeferredLayersHydrated'];
  }
) {
  const [savingProgressByTabId, setSavingProgressByTabId] = useState<Record<string, number>>({});
  const savingTabsRef = useRef<Set<string>>(new Set());
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const saveNoticeTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (saveNoticeTimerRef.current !== null) window.clearTimeout(saveNoticeTimerRef.current);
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
        cloneSurfaceIfPresent(layer.transformSource?.surfaceId);
        cloneSurfaceIfPresent(layer.transformSource?.mask?.surfaceId);
        cloneSurfaceIfPresent(layer.transformSource?.smartFiltersMask?.surfaceId);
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
        import('../../utils/projectFile'),
        import('../../engine/DocumentExporter'),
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
        snap.layersSnapshot.map(originalLayer),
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
    (tabId: string, saveStartMutationVersion: number, savedDoc: DocumentSettings, handle?: LocalFileHandle) => {
      if (onMarkTabSavedIfRevision) {
        onMarkTabSavedIfRevision(tabId, saveStartMutationVersion, savedDoc.name);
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
      setRecentProjects(recordRecentProject(savedDoc, { source: 'file', handle }));
    },
    [
      setRecentProjects,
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
      options?: { saveAs?: boolean; skipPicker?: boolean; afterSave?: () => void }
    ): Promise<boolean> => {
      const currentTabId = () => activeOwner(getWorkspaceTabsState);
      const tabId = currentTabId();
      if (savingTabsRef.current.has(tabId)) {
        showSaveInProgressNotice('El proyecto aún se está guardando...');
        return false;
      }

      const saveAs = options?.saveAs === true;
      const linked = activeFileHandleRef.current;
      const captureTarget = () => ({
        doc: docOverride ?? docRef.current,
        layers: layersOverride ?? layersRef.current,
        revision: historyStateRef.current.mutationVersion ?? 0,
      });
      const initial = captureTarget();
      const onProgress = (pct: number) => setTabSaveProgress(tabId, pct);

      async function writeProject(
        target: ReturnType<typeof captureTarget>,
        destination: { kind: 'linked' | 'picked'; handle: LocalFileHandle } | { kind: 'download' }
      ): Promise<boolean> {
        const savedDoc = destination.kind !== 'download'
          ? { ...target.doc, name: stripProjectFileExtension(destination.handle.name) }
          : target.doc;
        onProgress(0);
        await yieldPaintFrame();
        if (destination.kind === 'download') {
          const blob = await buildCamaleonProjectArchive(savedDoc, target.layers, tabId, { onProgress });
          onProgress(99);
          triggerDownloadBlob(blob, `${sanitizeProjectFileName(savedDoc.name)}.cami`);
          if (onUpdateTabLinkedFile) onUpdateTabLinkedFile(tabId, null, null);
          else if (currentTabId() === tabId) clearLinkedFileHandle();
        } else {
          const { handle } = destination;
          const result = await streamToLocalFileHandle(handle, async writeChunk => {
            await buildCamaleonProjectArchive(savedDoc, target.layers, tabId, {
              onProgress, onStreamChunk: writeChunk,
            });
          });
          if (result !== 'ok') return false;
          if (destination.kind === 'picked') {
            if (onUpdateTabLinkedFile) onUpdateTabLinkedFile(tabId, handle, handle.name);
            else if (currentTabId() === tabId) {
              activeFileHandleRef.current = handle;
              setLinkedFileName(handle.name);
            }
          }
        }
        if (!onMarkTabSavedIfRevision && currentTabId() === tabId) {
          docRef.current = { ...docRef.current, name: savedDoc.name };
          setDoc(docRef.current);
        }
        onProgress(100);
        finalizeSavedTabIfStillCurrentRevision(
          tabId, target.revision, savedDoc, destination.kind === 'download' ? undefined : destination.handle
        );
        return true;
      }

      savingTabsRef.current.add(tabId);
      try {
        if (!saveAs && linked && !options?.skipPicker) {
          if (await writeProject(initial, { kind: 'linked', handle: linked })) return true;
          if (currentTabId() === tabId) clearLinkedFileHandle();
          onUpdateTabLinkedFile?.(tabId, null, null);
        }
        if (!options?.skipPicker && isFileSystemAccessSupported()) {
          const picked = await pickSaveLocalProjectHandle(initial.doc.name);
          if (picked.status === 'cancelled') return false;
          if (picked.status === 'ok') {
            if (saveAs && currentTabId() !== tabId) return false;
            // Save As selects a name first. Save keeps the initial revision.
            const target = saveAs ? captureTarget() : initial;
            if (await writeProject(target, { kind: 'picked', handle: picked.handle })) return true;
          }
        }
        // Downloads cannot report a rename made in the browser's save dialog.
        if (!options?.skipPicker) {
          if (currentTabId() === tabId) openModal({ type: 'save-as', afterSave: options?.afterSave });
          return false;
        }
        return await writeProject(initial, { kind: 'download' });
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
      activeFileHandleRef,
      setLinkedFileName,
      buildCamaleonProjectArchive,
      clearLinkedFileHandle,
      clearTabSaveProgress,
      docRef,
      finalizeSavedTabIfStillCurrentRevision,
      getWorkspaceTabsState,
      historyStateRef,
      layersRef,
      onUpdateTabLinkedFile,
      onMarkTabSavedIfRevision,
      openModal,
      setDoc,
      setProjectStatusError,
      setTabSaveProgress,
      showSaveInProgressNotice,
      triggerDownloadBlob,
    ]
  );

  const handleSaveProjectAs = useCallback(async () => {
    await handleSaveProject(undefined, undefined, { saveAs: true });
  }, [handleSaveProject]);

  const handleConfirmSaveAs = useCallback(
    async (rawName: string, afterSave?: () => void) => {
      const tabId = activeOwner(getWorkspaceTabsState);
      if (savingTabsRef.current.has(tabId)) {
        showSaveInProgressNotice('El proyecto aún se está guardando...');
        return;
      }
      const resolved = resolveSaveAsTarget(docRef.current, rawName);
      if (!resolved) return;
      closeModal();
      const doc = { ...resolved.nextDoc, name: stripProjectFileExtension(resolved.downloadFileName) };
      const saved = await handleSaveProject(doc, layersRef.current, { skipPicker: true });
      if (saved && tabId === activeOwner(getWorkspaceTabsState) && !historyStateRef.current.hasUnsavedChanges) {
        afterSave?.();
      }
    },
    [
      closeModal,
      docRef,
      getWorkspaceTabsState,
      handleSaveProject,
      historyStateRef,
      layersRef,
      showSaveInProgressNotice,
    ]
  );

  const handleSaveProjectCopy = useCallback(async (canDownload?:()=>boolean) => {
    const targetDoc = docRef.current;
    const targetLayers = layersRef.current;
    try {
      const owner = activeOwner(getWorkspaceTabsState);
      const blob = await buildCamaleonProjectArchive(targetDoc, targetLayers, owner);
      if (canDownload && !canDownload()) return false;
      const cleanName = `${targetDoc.name.trim()}_Copia`.replace(/[\\/:*?"<>|]/g, '_');
      triggerDownloadBlob(blob, `${cleanName}.cami`);
      return true;
    } catch (err) {
      console.error(err);
      setProjectStatusError('Error al guardar copia de proyecto.');
      return false;
    }
  }, [buildCamaleonProjectArchive, docRef, getWorkspaceTabsState, layersRef, setProjectStatusError, triggerDownloadBlob]);

  return {
    savingProgressByTabId,
    saveNotice,
    dismissSaveNotice,
    handleSaveProject,
    handleSaveProjectAs,
    handleConfirmSaveAs,
    handleSaveProjectCopy,
  };
}
