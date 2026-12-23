import { installSource } from '../engine/highPrecision';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useRef, useState } from 'react';
import { DocumentSettings, Layer, MirrorConfig } from '../types/editor';
import { createInitialHistoryState } from '../state/historyMachine';
import { surfaceStore } from '../engine/SurfaceStore';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { getTabRecoverySessionId, makeWorkspaceTabRecoverySessionId } from '../utils/projectRecovery';
import { recordRecentProject } from '../utils/recentProjects';
import { buildImportedImageSmartObjectLayer } from '../utils/rasterBounds';
import { NewDocumentImagePayload } from '../utils/newDocumentFromImage';
import { getProfileDisplayName, toCanvasWorkingColorSpace } from '../utils/colorManagement/iccProfiles';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import { LocalFileHandle, pickOpenLocalProjectOrPsd } from '../utils/localFileAccess';
import type { UseProjectLifecycleParams } from './project/types';
import { useDeferredLayers } from './project/useDeferredLayers';
import { useProjectRecovery } from './project/useProjectRecovery';
import { useProjectOpen } from './project/useProjectOpen';
import { useProjectSave } from './project/useProjectSave';
import { useImageImport } from './project/useImageImport';

export type { UseProjectLifecycleParams } from './project/types';

export function useProjectLifecycle(params: UseProjectLifecycleParams) {
  const {
    docRef,
    layersRef,
    historyStateRef,
    activeModal,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setFreeTransform,
    setMirror,
    setSavedSelections,
    setSelectionClipboard,
    resetSoloVisibility,
    syncSelectionFromSurface,
    dispatchHistory,
    openModal,
    closeModal,
    fitDocumentToScreen,
    onOpenNewDocumentTab,
    hasSiblingTabs,
    onExecuteCloseTab,
  } = params;
  const activeFileHandleRef = useRef<LocalFileHandle | null>(null);
  const [linkedFileName, setLinkedFileName] = useState<string | null>(null);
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

  const { pendingHydratorsRef, ensureDeferredLayersHydrated } = useDeferredLayers(params);

  const {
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
  } = useProjectRecovery(params, { clearLinkedFileHandle, pendingHydratorsRef, ensureDeferredLayersHydrated });

  const {
    savingProgressByTabId,
    saveNotice,
    dismissSaveNotice,
    handleSaveProject,
    handleSaveProjectAs,
    handleConfirmSaveAs,
    handleSaveProjectCopy,
  } = useProjectSave(params, {
    activeFileHandleRef,
    setLinkedFileName,
    clearLinkedFileHandle,
    setRecentProjects,
    clearTabDraft,
    ensureDeferredLayersHydrated,
  });

  const { importProgress, dismissImportProgress, handleOpenProjectFile } = useProjectOpen(params, {
    activeFileHandleRef,
    setLinkedFileName,
    clearLinkedFileHandle,
    setRecentProjects,
    clearActiveTabRecovery,
    pendingHydratorsRef,
  });

  const handleCreateDocument = (
    settings: DocumentSettings,
    initialImage?: NewDocumentImagePayload | {
      fileName: string;
      generated: true;
      decoded: Pick<NewDocumentImagePayload['decoded'], 'rgba' | 'width' | 'height'>;
    } | null
  ) => {
    const chosenBg = initialImage ? 'transparent' : settings.backgroundColor;
    const resolvedWorkingProfile = settings.workingProfile || settings.colorSpace || 'srgb';
    const docWithTransparentBase: DocumentSettings = {
      ...settings,
      backgroundColor: 'transparent',
      workingProfile: resolvedWorkingProfile,
      workingProfileName:
        settings.workingProfileName || getProfileDisplayName(resolvedWorkingProfile),
    };

    if (!onOpenNewDocumentTab && !hasSiblingTabs?.()) {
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

      const source = 'generated' in initialImage ? undefined : initialImage;
      installSource(surf,initialImage.decoded.rgba,settings,source?.decoded);
      if (source) surfaceStore.registerDecodedSource(sid, source.dataUrl, canvasWorkingSpace);
      const thumb = surfaceStore.renderThumbnailDataUrl(sid);
      const contentBounds = surf.computeContentBounds();

      const imageLayer = buildImportedImageSmartObjectLayer({
        id: `layer_img_${uniqueSuffix}`,
        fileName: initialImage.fileName,
        dataUrl: source?.dataUrl ?? '',
        surfaceId: sid,
        thumbnailUrl: thumb,
        nativeWidth: initialImage.decoded.width,
        nativeHeight: initialImage.decoded.height,
        docWidth: docWithTransparentBase.width,
        docHeight: docWithTransparentBase.height,
        contentBounds,
        detectedColorProfile: source?.decoded.layerColorInfo.profileName,
        colorProfileInfo: source?.decoded.layerColorInfo,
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
    if (initialImage && 'generated' in initialImage) newHistory.hasUnsavedChanges = true;
    const nextMirror: MirrorConfig = {
      enabled: false,
      orientation: 'vertical',
      axisX: Math.round(settings.width / 2),
    };

    if (onOpenNewDocumentTab) {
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
        viewFlipV: false,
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
    if (!onOpenNewDocumentTab) {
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

  const handleRequestNewDocument = useCallback(() => {
    if (!onOpenNewDocumentTab && historyStateRef.current.hasUnsavedChanges) {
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
    const afterSave = async () => {
      closeModal();
      if (pendingAction === 'new-doc') {
        openModal({ type: 'new-doc' });
      } else if (pendingAction === 'open-project' && pendingFile) {
        await handleOpenProjectFile(pendingFile, pendingHandle);
      } else if (pendingAction === 'close-tab' && pendingTabId) {
        onExecuteCloseTab?.(pendingTabId);
      }
    };
    if (await handleSaveProject(undefined, undefined, { afterSave })) await afterSave();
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

  const {
    handleImportImage,
    handleImportMultipleFiles,
    handleResolveProfileMismatch,
    handleImportSvg,
  } = useImageImport(params, { handleRequestOpenProjectFile });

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
