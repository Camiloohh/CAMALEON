/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { DocumentSettings } from '../../types/editor';
import { createInitialHistoryState } from '../../state/historyMachine';
import { surfaceStore } from '../../engine/SurfaceStore';
import { imageWorkerClient } from '../../engine/workerClient';
import type { DeferredCamiLayerHydrator } from '../../utils/projectFile';
import { technicalMapStore } from '../../pbr/technicalMapStore';
import { RecentProjectEntry, recordRecentProject } from '../../utils/recentProjects';
import { mergeImportedCustomFonts } from '../../utils/fonts';
import { isolateCamiOpening } from '../../state/workspaceIsolation';
import { SELECTION_SURFACE_ID } from '../../constants/initialProject';
import { LocalFileHandle, isCamaleonProjectFileName } from '../../utils/localFileAccess';
import { classifyDroppedFile } from '../../utils/dropAndPasteHelpers';
import {
  applyImportProgressEvent,
  completeImportProgressState,
  createInitialImportProgress,
  failImportProgressState,
  ProjectImportProgressEvent,
  ProjectImportProgressState,
  resolveImportedProjectDocumentName,
} from '../../utils/projectImportProgress';
import type { UseProjectLifecycleParams } from './types';
import { yieldPaintFrame, installNativeMaps, activeOwner, captureProjectOwner } from './projectRuntime';

type Params = Pick<UseProjectLifecycleParams,
    'docRef' | 'layersRef' | 'historyStateRef' | 'setDoc' | 'setLayers'
    | 'setActiveLayerId' | 'setSelectedLayerIds' | 'setSelectedVectorObjectId'
    | 'setActiveEditTarget' | 'setMaskViewMode' | 'setFreeTransform' | 'setCustomFonts'
    | 'setSavedSelections' | 'setSelectionClipboard' | 'setProjectStatusError'
    | 'resetSoloVisibility' | 'syncSelectionFromSurface' | 'dispatchHistory'
    | 'fitDocumentToScreen' | 'onOpenNewDocumentTab' | 'getWorkspaceTabsState'
    | 'hasSiblingTabs'
>;

export function useProjectOpen(
  {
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
    setFreeTransform,
    setCustomFonts,
    setSavedSelections,
    setSelectionClipboard,
    setProjectStatusError,
    resetSoloVisibility,
    syncSelectionFromSurface,
    dispatchHistory,
    fitDocumentToScreen,
    onOpenNewDocumentTab,
    getWorkspaceTabsState,
    hasSiblingTabs,
  }: Params,
  {
    activeFileHandleRef,
    setLinkedFileName,
    clearLinkedFileHandle,
    setRecentProjects,
    clearActiveTabRecovery,
    pendingHydratorsRef,
  }: {
    activeFileHandleRef: React.RefObject<LocalFileHandle | null>;
    setLinkedFileName: (name: string | null) => void;
    clearLinkedFileHandle: () => void;
    setRecentProjects: React.Dispatch<React.SetStateAction<RecentProjectEntry[]>>;
    clearActiveTabRecovery: () => void;
    pendingHydratorsRef: React.RefObject<Map<string, DeferredCamiLayerHydrator>>;
  }
) {
  const [importProgress, setImportProgress] = useState<ProjectImportProgressState | null>(null);
  const importRunIdRef = useRef(0);
  const dismissImportProgress = useCallback(() => {
    importRunIdRef.current += 1;
    setImportProgress(null);
  }, []);

  const handleOpenProjectFile = useCallback(
    async (file: File, fileHandle?: LocalFileHandle | null) => {
      const runId = ++importRunIdRef.current;
      const sourceTab = captureProjectOwner(getWorkspaceTabsState);
      const canMount = () => {
        if (importRunIdRef.current !== runId) return false;
        if (sourceTab.isCurrent()) return true;
        setImportProgress(null);
        return false;
      };
      const isPsd = classifyDroppedFile(file) === 'psd';
      setImportProgress(createInitialImportProgress(file.name, isPsd ? 'psd' : 'cami'));

      const emitImportProgress = (event: ProjectImportProgressEvent) => {
        if (importRunIdRef.current !== runId) return;
        setImportProgress(prev => (prev ? applyImportProgressEvent(prev, event) : prev));
      };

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
          const { parsePsdBufferToProject } = await import('../../utils/psdBridge');
          const parsed = await parsePsdBufferToProject(buffer, file.name, {
            onProgress: emitImportProgress,
          });
          if (!canMount()) return;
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

        const { prepareOpenCamaleonProject } = await import('../../utils/projectFile');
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
        if (!canMount()) {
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
          if (!canMount()) {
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
          const owner = activeOwner(getWorkspaceTabsState);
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
        if (!canMount()) return;
        console.error(err);
        const msg = err?.message || 'Error al abrir el archivo de proyecto.';
        if (importRunIdRef.current === runId) {
          setImportProgress(prev => (prev ? failImportProgressState(prev, msg) : null));
        }
        setProjectStatusError(msg);
      }
    },
    [
      setRecentProjects,
      activeFileHandleRef,
      pendingHydratorsRef,
      setLinkedFileName,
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

  return { importProgress, dismissImportProgress, handleOpenProjectFile };
}
