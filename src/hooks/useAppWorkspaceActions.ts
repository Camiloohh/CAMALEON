/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useRef } from 'react';
import type { EyedropperSampleDetail } from '../components/CanvasWorkspace';
import type { ToolSettings } from '../components/ToolOptionsBar';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import { surfaceStore } from '../engine/SurfaceStore';
import type { RendererBackend } from '../engine/rendererCapabilities';
import { useLayerOperations } from './useLayerOperations';
import { useProjectLifecycle } from './useProjectLifecycle';
import { useSelectionAndAiController } from './useSelectionAndAiController';
import { useWorkspaceDocuments } from './useWorkspaceDocuments';
import {
  ActiveModalState,
  LayerEditTarget,
  MaskViewMode,
  resolveEffectiveEditTarget,
  sanitizeFreeTransformForLayers,
} from '../state/editorMachines';
import { requestExternalZoom } from '../state/editorUiStore';
import {
  applyHistoryTileTransition,
  cloneLayersLightweight,
  HistoryMachineAction,
  HistoryMachineState,
} from '../state/historyMachine';
import {
  CropBox,
  CustomFont,
  DocumentSettings,
  FreeTransformState,
  Layer,
  ModifySelectionKind,
  SelectionToolSettings,
  ToolType,
  VectorObject,
} from '../types/editor';
import type { GradientToolSettings } from '../types/gradient';
import type { ColorManagementSettings } from '../utils/colorManagement/types';
import { isMatchingInternalClipboardMarker, isSvgMarkupString } from '../utils/dropAndPasteHelpers';
import { installFontFile, loadStoredCustomFontsAsync } from '../utils/fonts';
import { cloneGradientData, createDefaultGradientData } from '../utils/gradientEngine';
import { recordRecentColorToStorage } from '../utils/recentColors';
import type { LayerStylesConfig } from '../utils/layerStyles';
import { hexToGrayscaleHex } from '../utils/maskEngine';
import { isRasterBackedLayer } from '../utils/rasterBounds';

export function fitDocumentToScreen(targetDoc: DocumentSettings): void {
  const availableWidth = window.innerWidth - 48 - 288 - 80;
  const availableHeight = window.innerHeight - 48 - 36 - 24 - 80;
  const scaleX = availableWidth / Math.max(1, targetDoc.width);
  const scaleY = availableHeight / Math.max(1, targetDoc.height);
  const fitZoom = Math.max(0.1, Math.min(1.5, Math.min(scaleX, scaleY)));
  requestExternalZoom(Number(fitZoom.toFixed(2)));
}

interface UseAppWorkspaceActionsParams {
  doc: DocumentSettings;
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeLayerIdRef: React.MutableRefObject<string>;
  selectedVectorObjectId: string | null;
  activeEditTargetRef: React.MutableRefObject<LayerEditTarget>;
  historyStateRef: React.MutableRefObject<HistoryMachineState>;
  colorSettingsRef: React.MutableRefObject<ColorManagementSettings>;
  isAnyMaskEditing: boolean;
  gradientSettings: GradientToolSettings;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setCropBox: React.Dispatch<React.SetStateAction<CropBox>>;
  setGradientSettings: React.Dispatch<React.SetStateAction<GradientToolSettings>>;
  setToolSettings: React.Dispatch<React.SetStateAction<ToolSettings>>;
  setCustomFonts: React.Dispatch<React.SetStateAction<CustomFont[]>>;
  setSampledColor: React.Dispatch<React.SetStateAction<string | undefined>>;
  setSampledColorDetail: React.Dispatch<React.SetStateAction<EyedropperSampleDetail | null>>;
  setCloneSourceAnchor: React.Dispatch<React.SetStateAction<{ docX: number; docY: number } | null>>;
  setRetouchNotice: React.Dispatch<
    React.SetStateAction<{ type: 'info' | 'error'; message: string } | null>
  >;
  setRendererBackend: React.Dispatch<React.SetStateAction<RendererBackend>>;
  setFallbackBannerDismissed: React.Dispatch<React.SetStateAction<boolean>>;
  setRequestedSidebarTab: React.Dispatch<
    React.SetStateAction<'properties' | 'color' | 'brushes' | 'history' | null>
  >;
  handleSelectTool: (nextTool: ToolType) => void;
  dispatchHistory: (action: HistoryMachineAction) => HistoryMachineState;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  layerOps: ReturnType<typeof useLayerOperations>;
  selectionAi: ReturnType<typeof useSelectionAndAiController>;
  projectLifecycle: ReturnType<typeof useProjectLifecycle>;
  workspaceDocs: ReturnType<typeof useWorkspaceDocuments>;
}

export function useAppWorkspaceActions({
  doc,
  docRef,
  layersRef,
  activeLayerId,
  activeLayerIdRef,
  selectedVectorObjectId,
  activeEditTargetRef,
  historyStateRef,
  colorSettingsRef,
  isAnyMaskEditing,
  gradientSettings,
  setDoc,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setActiveEditTarget,
  setMaskViewMode,
  setActiveTool,
  setFreeTransform,
  setCropBox,
  setGradientSettings,
  setToolSettings,
  setCustomFonts,
  setSampledColor,
  setSampledColorDetail,
  setCloneSourceAnchor,
  setRetouchNotice,
  setRendererBackend,
  setFallbackBannerDismissed,
  setRequestedSidebarTab,
  handleSelectTool,
  dispatchHistory,
  openModal,
  layerOps,
  selectionAi,
  projectLifecycle,
  workspaceDocs,
}: UseAppWorkspaceActionsParams) {
  const {
    resetSoloVisibility,
    handleSelectLayer,
    handleApplyGradientToTargetSurface,
    handleAddGradientLayer,
    handleUpdateGradientLayer,
    handleToggleClippingMask,
    handleUpdateLayerStyles,
    handleDeleteLayer,
    handleConvertToProfile,
    handleDeleteVectorObject,
    setMaskForegroundColor,
    handleUpdateVectorObject,
  } = layerOps;

  const {
    syncSelectionFromSurface,
    selectionClipboardIdRef,
    handlePasteSelection,
    handleConvertPathToSelection,
    setSelectionToolSettings,
    setDetectedObjects,
    setAiNotice,
  } = selectionAi;

  const {
    handleRequestNewDocument,
    handleRequestOpenProjectFile,
    handleOpenProjectWithPicker,
    handleImportSvg,
    handleImportMultipleFiles,
    handleSaveProject,
    handleSaveProjectCopy,
  } = projectLifecycle;

  const { tabsRef, activeTabIdRef, handleSelectTab, handleCloseTab } = workspaceDocs;

  const isAnyMaskEditingRef = useRef(isAnyMaskEditing);
  isAnyMaskEditingRef.current = isAnyMaskEditing;

  const applyRestoredSnapshot = useCallback(
    (
      targetDoc: DocumentSettings,
      targetLayers: Layer[],
      fromIdx: number,
      toIdx: number,
      stack: HistoryMachineState['stack']
    ) => {
      applyHistoryTileTransition(fromIdx, toIdx, stack, surfaceStore);
      resetSoloVisibility();

      const touchedSurfIds = new Set<string>();
      const lo = Math.min(fromIdx, toIdx);
      const hi = Math.max(fromIdx, toIdx);
      for (let i = lo + 1; i <= hi; i++) {
        const ds = stack[i]?.deltas;
        if (ds) {
          for (const d of ds) touchedSurfIds.add(d.surfaceId);
        }
      }

      const restoredLayers = cloneLayersLightweight(targetLayers).map(l => {
        let updated = l;
        if (updated.surfaceId && touchedSurfIds.has(updated.surfaceId)) {
          const restoredSurf = surfaceStore.get(updated.surfaceId);
          updated = {
            ...updated,
            thumbnailUrl: surfaceStore.renderThumbnailDataUrl(updated.surfaceId),
            contentBounds: restoredSurf ? restoredSurf.computeContentBounds() : updated.contentBounds,
          };
        } else if (isRasterBackedLayer(updated) && updated.contentBounds === undefined) {
          const restoredSurf = surfaceStore.get(updated.surfaceId || `layer_${updated.id}`);
          if (restoredSurf) {
            updated = {
              ...updated,
              contentBounds: restoredSurf.computeContentBounds(),
            };
          }
        }
        if (updated.mask?.surfaceId && touchedSurfIds.has(updated.mask.surfaceId)) {
          updated = {
            ...updated,
            mask: {
              ...updated.mask,
              thumbnailUrl: surfaceStore.renderThumbnailDataUrl(updated.mask.surfaceId),
            },
          };
        }
        if (
          updated.smartFiltersMask?.surfaceId &&
          touchedSurfIds.has(updated.smartFiltersMask.surfaceId)
        ) {
          updated = {
            ...updated,
            smartFiltersMask: {
              ...updated.smartFiltersMask,
              thumbnailUrl: surfaceStore.renderThumbnailDataUrl(
                updated.smartFiltersMask.surfaceId
              ),
            },
          };
        }
        return updated;
      });

      const restoredDoc: DocumentSettings = { ...targetDoc };
      docRef.current = restoredDoc;
      layersRef.current = restoredLayers;
      setDoc(restoredDoc);
      setLayers(restoredLayers);

      const curSelSurf = surfaceStore.get(SELECTION_SURFACE_ID);
      if (
        !curSelSurf ||
        curSelSurf.width !== restoredDoc.width ||
        curSelSurf.height !== restoredDoc.height
      ) {
        const recreated = surfaceStore.create(
          SELECTION_SURFACE_ID,
          restoredDoc.width,
          restoredDoc.height,
          [255, 255, 255, 0]
        );
        syncSelectionFromSurface(recreated);
      } else {
        syncSelectionFromSurface(curSelSurf);
      }

      let resolvedActiveId = activeLayerId;
      if (restoredLayers.length > 0 && !restoredLayers.some(l => l.id === activeLayerId)) {
        const fallbackId = restoredLayers[restoredLayers.length - 1].id;
        resolvedActiveId = fallbackId;
        setActiveLayerId(fallbackId);
        setSelectedLayerIds([fallbackId]);
        setSelectedVectorObjectId(null);
      } else if (selectedVectorObjectId) {
        const stillExists = restoredLayers.some(l =>
          l.objects?.some(o => o.id === selectedVectorObjectId)
        );
        if (!stillExists) setSelectedVectorObjectId(null);
      }

      const nextActiveLayer = restoredLayers.find(l => l.id === resolvedActiveId);
      const nextTarget = resolveEffectiveEditTarget(activeEditTargetRef.current, nextActiveLayer);
      setActiveEditTarget(nextTarget);
      const canPreviewMask =
        (nextTarget === 'mask' && Boolean(nextActiveLayer?.mask)) ||
        (nextTarget === 'filter-mask' && Boolean(nextActiveLayer?.smartFiltersMask));
      if (!canPreviewMask) {
        setMaskViewMode('normal');
      }

      setFreeTransform(prev => sanitizeFreeTransformForLayers(prev, restoredLayers, resolvedActiveId));
    },
    [
      activeEditTargetRef,
      activeLayerId,
      docRef,
      layersRef,
      resetSoloVisibility,
      selectedVectorObjectId,
      setActiveEditTarget,
      setActiveLayerId,
      setDoc,
      setFreeTransform,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
      syncSelectionFromSurface,
    ]
  );

  const handleUndo = useCallback(() => {
    const cur = historyStateRef.current;
    if (cur.index > 0) {
      const nextIdx = cur.index - 1;
      const targetState = cur.stack[nextIdx];
      applyRestoredSnapshot(targetState.doc, targetState.layers, cur.index, nextIdx, cur.stack);
      dispatchHistory({ type: 'UNDO' });
    }
  }, [applyRestoredSnapshot, dispatchHistory, historyStateRef]);

  const handleRedo = useCallback(() => {
    const cur = historyStateRef.current;
    if (cur.index < cur.stack.length - 1) {
      const nextIdx = cur.index + 1;
      const targetState = cur.stack[nextIdx];
      applyRestoredSnapshot(targetState.doc, targetState.layers, cur.index, nextIdx, cur.stack);
      dispatchHistory({ type: 'REDO' });
    }
  }, [applyRestoredSnapshot, dispatchHistory, historyStateRef]);

  const handleJumpToHistory = useCallback(
    (index: number) => {
      const cur = historyStateRef.current;
      if (index >= 0 && index < cur.stack.length && index !== cur.index) {
        const targetState = cur.stack[index];
        applyRestoredSnapshot(targetState.doc, targetState.layers, cur.index, index, cur.stack);
        dispatchHistory({ type: 'JUMP', index });
      }
    },
    [applyRestoredSnapshot, dispatchHistory, historyStateRef]
  );

  const handleFitToScreen = useCallback(() => {
    fitDocumentToScreen(doc);
  }, [doc]);

  const handleOpenGradientEditor = useCallback(
    (layerId: string) => {
      handleSelectLayer(layerId, { target: 'layer' });
      setGradientSettings(prev => ({ ...prev, targetMode: 'layer' }));
      setActiveTool('gradient');
      setRequestedSidebarTab('properties');
    },
    [handleSelectLayer, setActiveTool, setGradientSettings, setRequestedSidebarTab]
  );

  const handleApplyGradientTool = useCallback(() => {
    const curTarget = layersRef.current.find(l => l.id === activeLayerIdRef.current);
    const effTarget = resolveEffectiveEditTarget(activeEditTargetRef.current, curTarget);
    const isSurface =
      effTarget === 'mask' || effTarget === 'filter-mask' || gradientSettings.targetMode === 'raster';

    if (isSurface) {
      void handleApplyGradientToTargetSurface(gradientSettings.data, {
        globalOpacity: gradientSettings.globalOpacity / 100,
        blendMode: gradientSettings.blendMode,
      });
      return;
    }

    const baseData =
      curTarget?.type === 'gradient' && curTarget.gradientData
        ? cloneGradientData(curTarget.gradientData)
        : cloneGradientData(gradientSettings.data);
    handleAddGradientLayer(baseData, {
      opacity:
        curTarget?.type === 'gradient'
          ? curTarget.opacity
          : gradientSettings.globalOpacity / 100,
      blendMode:
        curTarget?.type === 'gradient' ? curTarget.blendMode : gradientSettings.blendMode,
    });
  }, [
    activeEditTargetRef,
    activeLayerIdRef,
    gradientSettings,
    handleAddGradientLayer,
    handleApplyGradientToTargetSurface,
    layersRef,
  ]);

  const handleResetGradientTool = useCallback(() => {
    const curDoc = docRef.current;
    const fresh = createDefaultGradientData(curDoc.width, curDoc.height);
    setGradientSettings(prev => ({
      ...prev,
      globalOpacity: 100,
      blendMode: 'normal',
      data: fresh,
    }));
    const curTarget = layersRef.current.find(l => l.id === activeLayerIdRef.current);
    if (curTarget?.type === 'gradient' && gradientSettings.targetMode === 'layer' &&
        resolveEffectiveEditTarget(activeEditTargetRef.current, curTarget) === 'layer') {
      handleUpdateGradientLayer(curTarget.id, fresh, {
        opacity: 1,
        blendMode: 'normal',
        actionName: 'Restablecer Degradado',
      });
    }
  }, [activeEditTargetRef, activeLayerIdRef, docRef, gradientSettings.targetMode, handleUpdateGradientLayer, layersRef, setGradientSettings]);

  const handleRequestCloseDocTab = useCallback(
    (tabId: string) => {
      if (tabsRef.current.length <= 1) return;
      const targetTab = tabsRef.current.find(t => t.tabId === tabId);
      const isActive = tabId === activeTabIdRef.current;
      const isDirty = isActive
        ? historyStateRef.current.hasUnsavedChanges
        : Boolean(targetTab?.historyState.hasUnsavedChanges);
      if (isDirty) {
        if (!isActive) {
          handleSelectTab(tabId);
        }
        openModal({
          type: 'unsaved-changes-confirm',
          pendingAction: 'close-tab',
          pendingTabId: tabId,
        });
        return;
      }
      handleCloseTab(tabId);
    },
    [activeTabIdRef, handleCloseTab, handleSelectTab, historyStateRef, openModal, tabsRef]
  );

  const openFallbackProjectFileInput = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.cami,.camaleon,.psd,application/zip,image/vnd.adobe.photoshop';
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) handleRequestOpenProjectFile(f);
    };
    input.click();
  }, [handleRequestOpenProjectFile]);

  const handleOpenProjectShortcut = useCallback(() => {
    void handleOpenProjectWithPicker(openFallbackProjectFileInput);
  }, [handleOpenProjectWithPicker, openFallbackProjectFileInput]);

  const handlePasteFromClipboardOrSelection = useCallback(async () => {
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.read === 'function'
      ) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/plain')) {
            const txtBlob = await item.getType('text/plain');
            const txt = await txtBlob.text();
            if (isMatchingInternalClipboardMarker(txt, selectionClipboardIdRef.current)) {
              handlePasteSelection();
              return;
            }
            if (isSvgMarkupString(txt)) {
              handleImportSvg(txt);
              return;
            }
          }
          const imgMime = item.types.find(t => t.startsWith('image/') && t !== 'image/svg+xml');
          if (imgMime) {
            const imgBlob = await item.getType(imgMime);
            const ext = imgMime.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
            const file = new File([imgBlob], `portapapeles.${ext}`, { type: imgMime });
            await handleImportMultipleFiles([file]);
            return;
          }
          if (item.types.includes('image/svg+xml')) {
            const svgBlob = await item.getType('image/svg+xml');
            handleImportSvg(await svgBlob.text());
            return;
          }
        }
      }
    } catch {
      // Clipboard API read may be denied or unsupported; fall back to internal selection clipboard
    }
    handlePasteSelection();
  }, [
    handleImportMultipleFiles,
    handleImportSvg,
    handlePasteSelection,
    selectionClipboardIdRef,
  ]);

  const handleInstallFontFile = useCallback(
    async (file: File) => {
      try {
        const installed = await installFontFile(file);
        const updated = await loadStoredCustomFontsAsync();
        setCustomFonts(updated);
        const newFamily = `'${installed.name}', sans-serif`;
        setToolSettings(prev => ({
          ...prev,
          fontFamily: newFamily,
        }));
        if (selectedVectorObjectId) {
          handleUpdateVectorObject(activeLayerId, selectedVectorObjectId, {
            fontFamily: newFamily,
          });
        }
      } catch (err: unknown) {
        console.error('Error al instalar fuente tipográfica:', err);
      }
    },
    [
      activeLayerId,
      handleUpdateVectorObject,
      selectedVectorObjectId,
      setCustomFonts,
      setToolSettings,
    ]
  );

  const handleUpdateDocumentName = useCallback(
    (name: string) => {
      const nextDoc = { ...docRef.current, name };
      docRef.current = nextDoc;
      setDoc(nextDoc);
    },
    [docRef, setDoc]
  );

  const handleSaveProjectClick = useCallback(() => {
    void handleSaveProject();
  }, [handleSaveProject]);

  const handleSaveProjectCopyClick = useCallback(() => {
    void handleSaveProjectCopy();
  }, [handleSaveProjectCopy]);

  const handleOpenExportModal = useCallback(() => {
    void projectLifecycle.ensureDeferredLayersHydrated().then(() => {
      openModal({ type: 'export' });
    });
  }, [openModal, projectLifecycle]);
  const handleOpenPbrBatchExportModal = useCallback(() => {
    void projectLifecycle.ensureDeferredLayersHydrated().then(() => {
      openModal({ type: 'pbr-batch-export' });
    });
  }, [openModal, projectLifecycle]);
  const handleOpenResearchModal = useCallback(() => openModal({ type: 'research' }), [openModal]);
  const handleOpenSettingsModal = useCallback(() => openModal({ type: 'settings' }), [openModal]);
  const handleOpenCurvesModal = useCallback(() => openModal({ type: 'curves' }), [openModal]);
  const handleOpenFontsModal = useCallback(() => openModal({ type: 'fonts' }), [openModal]);
  const handleOpenSnapSettingsModal = useCallback(
    () => openModal({ type: 'snap-settings' }),
    [openModal]
  );
  const handleOpenSaveSelectionModal = useCallback(
    () => openModal({ type: 'save-selection' }),
    [openModal]
  );
  const handleOpenLoadSelectionModal = useCallback(
    () => openModal({ type: 'load-selection' }),
    [openModal]
  );
  const handleOpenImageSizeModal = useCallback(() => openModal({ type: 'image-size' }), [openModal]);
  const handleOpenCanvasSizeModal = useCallback(
    () => openModal({ type: 'canvas-size' }),
    [openModal]
  );
  const handleOpenColorSettingsModal = useCallback(
    () => openModal({ type: 'color-settings' }),
    [openModal]
  );
  const handleOpenAssignProfileModal = useCallback(
    () => openModal({ type: 'assign-profile' }),
    [openModal]
  );
  const handleOpenConvertProfileModal = useCallback(
    () => openModal({ type: 'convert-profile' }),
    [openModal]
  );
  const handleOpenSoftProofModal = useCallback(() => openModal({ type: 'soft-proof' }), [openModal]);
  const handleOpenPaletteCustomizerModal = useCallback(
    () => openModal({ type: 'palette-customizer' }),
    [openModal]
  );
  const handleOpenModifySelectionModal = useCallback(
    (op: ModifySelectionKind) => openModal({ type: 'modify-selection', initialOp: op }),
    [openModal]
  );
  const handleOpenModifySelectionExpandModal = useCallback(
    () => openModal({ type: 'modify-selection', initialOp: 'expand' }),
    [openModal]
  );

  const handleOpenLayerStylesModal = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerIdRef.current;
      const target = layersRef.current.find(l => l.id === targetId);
      if (!target || target.type === 'group') return;
      openModal({ type: 'layer-styles', layerId: target.id });
    },
    [activeLayerIdRef, layersRef, openModal]
  );

  const handleOpenActiveLayerStylesModal = useCallback(() => {
    handleOpenLayerStylesModal();
  }, [handleOpenLayerStylesModal]);

  const handleToggleActiveClippingMask = useCallback(() => {
    handleToggleClippingMask();
  }, [handleToggleClippingMask]);

  const handlePreviewLayerStyles = useCallback(
    (layerId: string, styles: LayerStylesConfig | undefined) => {
      handleUpdateLayerStyles(layerId, styles, null);
    },
    [handleUpdateLayerStyles]
  );

  const handleCommitLayerStyles = useCallback(
    (layerId: string, styles: LayerStylesConfig | undefined) => {
      handleUpdateLayerStyles(layerId, styles, 'Estilos de capa');
    },
    [handleUpdateLayerStyles]
  );

  const handleDeleteActiveLayerShortcut = useCallback(
    () => handleDeleteLayer(activeLayerIdRef.current),
    [activeLayerIdRef, handleDeleteLayer]
  );

  const handleAddGradientLayerAction = useCallback(() => {
    handleAddGradientLayer(gradientSettings.data, {
      opacity: gradientSettings.globalOpacity / 100,
      blendMode: gradientSettings.blendMode,
    });
    setGradientSettings(prev => ({ ...prev, targetMode: 'layer' }));
    setActiveTool('gradient');
    setRequestedSidebarTab('properties');
  }, [
    setGradientSettings,
    gradientSettings.blendMode,
    gradientSettings.data,
    gradientSettings.globalOpacity,
    handleAddGradientLayer,
    setActiveTool,
    setRequestedSidebarTab,
  ]);

  const handleOpenBrushesTab = useCallback(
    () => setRequestedSidebarTab('brushes'),
    [setRequestedSidebarTab]
  );
  const handleClearRequestedSidebarTab = useCallback(
    () => setRequestedSidebarTab(null),
    [setRequestedSidebarTab]
  );
  const handleActivateAiSelectTool = useCallback(
    () => handleSelectTool('ai-select'),
    [handleSelectTool]
  );

  const handleConvertActiveLayerToWorking = useCallback(() => {
    const working = docRef.current.workingProfile || docRef.current.colorSpace || 'srgb';
    const customRec = colorSettingsRef.current.customProfiles.find(p => p.id === working);
    void handleConvertToProfile(
      'layer',
      working,
      colorSettingsRef.current.renderingIntent,
      colorSettingsRef.current.blackPointCompensation,
      customRec
    );
  }, [colorSettingsRef, docRef, handleConvertToProfile]);

  const handleDeleteSelectedVectorObj = useCallback(() => {
    if (selectedVectorObjectId) {
      handleDeleteVectorObject(activeLayerIdRef.current, selectedVectorObjectId);
    }
  }, [activeLayerIdRef, handleDeleteVectorObject, selectedVectorObjectId]);

  const handleConvertActiveVectorToSelection = useCallback(() => {
    const layer = layersRef.current.find(l => l.id === activeLayerIdRef.current);
    const targetObj =
      (selectedVectorObjectId
        ? layer?.objects?.find(o => o.id === selectedVectorObjectId)
        : undefined) || (layer?.objects?.length === 1 ? layer.objects[0] : undefined);
    if (!targetObj) return;
    handleConvertPathToSelection(targetObj, layer);
  }, [activeLayerIdRef, handleConvertPathToSelection, layersRef, selectedVectorObjectId]);

  const handleUpdateCropBoxPartial = useCallback(
    (upd: Partial<CropBox>) => setCropBox(prev => ({ ...prev, ...upd })),
    [setCropBox]
  );

  const handleUpdateSelectionSettingsPartial = useCallback(
    (upd: Partial<SelectionToolSettings>) =>
      setSelectionToolSettings(prev => ({ ...prev, ...upd })),
    [setSelectionToolSettings]
  );

  const handleClearDetectedObjects = useCallback(
    () => setDetectedObjects([]),
    [setDetectedObjects]
  );

  const handleExitMaskPreview = useCallback(() => setMaskViewMode('normal'), [setMaskViewMode]);

  const handleSampleCanvasColor = useCallback(
    (hex: string, detail?: EyedropperSampleDetail, options?: { commitRecent?: boolean }) => {
      if (isAnyMaskEditingRef.current) {
        const grayHex = hexToGrayscaleHex(hex);
        setSampledColor(grayHex);
        setMaskForegroundColor(grayHex);
      } else {
        setSampledColor(hex);
        setToolSettings(s => ({ ...s, brushColor: hex }));
        if (options?.commitRecent) {
          recordRecentColorToStorage(hex);
        }
      }
      if (detail) {
        setSampledColorDetail(detail);
      }
    },
    [setMaskForegroundColor, setSampledColor, setSampledColorDetail, setToolSettings]
  );

  const handleUpdateFreeTransformPartial = useCallback(
    (upd: Partial<FreeTransformState>) =>
      setFreeTransform(prev => (prev ? { ...prev, ...upd } : null)),
    [setFreeTransform]
  );

  const handleRequestRasterizeConfirmModal = useCallback(
    (layerId: string, layerName: string, layerType: string) =>
      openModal({ type: 'rasterize-confirm', layerId, layerName, layerType }),
    [openModal]
  );

  const handleDismissAiNotice = useCallback(() => {
    setAiNotice(null);
    setRetouchNotice(null);
  }, [setAiNotice, setRetouchNotice]);

  const handleClearCloneSource = useCallback(() => {
    setCloneSourceAnchor(null);
  }, [setCloneSourceAnchor]);

  const handleNotifyRetouch = useCallback(
    (notice: { type: 'info' | 'error'; message: string }) => {
      setRetouchNotice(notice);
    },
    [setRetouchNotice]
  );

  const handleRendererBackendChange = useCallback(
    (backend: RendererBackend) => {
      setRendererBackend(backend);
      if (backend === 'webgl2') setFallbackBannerDismissed(false);
    },
    [setFallbackBannerDismissed, setRendererBackend]
  );

  const handleUpdateActiveVectorObject = useCallback(
    (objId: string, updates: Partial<VectorObject>, actionName?: string | null) =>
      handleUpdateVectorObject(activeLayerIdRef.current, objId, updates, actionName),
    [activeLayerIdRef, handleUpdateVectorObject]
  );

  return {
    handleUndo,
    handleRedo,
    handleJumpToHistory,
    handleFitToScreen,
    handleOpenGradientEditor,
    handleApplyGradientTool,
    handleResetGradientTool,
    handleRequestCloseDocTab,
    handleNewTabFromBar: handleRequestNewDocument,
    openFallbackProjectFileInput,
    handleOpenProjectShortcut,
    handlePasteFromClipboardOrSelection,
    handleInstallFontFile,
    handleUpdateDocumentName,
    handleSaveProjectClick,
    handleSaveProjectCopyClick,
    handleOpenExportModal,
    handleOpenPbrBatchExportModal,
    handleOpenResearchModal,
    handleOpenSettingsModal,
    handleOpenCurvesModal,
    handleOpenFontsModal,
    handleOpenSnapSettingsModal,
    handleOpenSaveSelectionModal,
    handleOpenLoadSelectionModal,
    handleOpenImageSizeModal,
    handleOpenCanvasSizeModal,
    handleOpenColorSettingsModal,
    handleOpenAssignProfileModal,
    handleOpenConvertProfileModal,
    handleOpenSoftProofModal,
    handleOpenPaletteCustomizerModal,
    handleOpenModifySelectionModal,
    handleOpenModifySelectionExpandModal,
    handleOpenLayerStylesModal,
    handleOpenActiveLayerStylesModal,
    handleToggleActiveClippingMask,
    handlePreviewLayerStyles,
    handleCommitLayerStyles,
    handleDeleteActiveLayerShortcut,
    handleAddGradientLayerAction,
    handleOpenBrushesTab,
    handleClearRequestedSidebarTab,
    handleActivateAiSelectTool,
    handleConvertActiveLayerToWorking,
    handleDeleteSelectedVectorObj,
    handleConvertActiveVectorToSelection,
    handleUpdateCropBoxPartial,
    handleUpdateSelectionSettingsPartial,
    handleClearDetectedObjects,
    handleExitMaskPreview,
    handleSampleCanvasColor,
    handleUpdateFreeTransformPartial,
    handleRequestRasterizeConfirmModal,
    handleDismissAiNotice,
    handleClearCloneSource,
    handleNotifyRetouch,
    handleRendererBackendChange,
    handleUpdateActiveVectorObject,
  };
}
