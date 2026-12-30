/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DocumentSettings,
  Layer,
  ModifySelectionKind,
  Point,
  SavedSelectionEntry,
  SelectionClipboard,
  SelectionMode,
  SelectionState,
  SelectionToolSettings,
  SelectionToolType,
  SerializedSelectionSnapshot,
  ToolType,
  VectorObject,
} from '../types/editor';
import { ActiveModalState, LayerEditTarget, MaskViewMode } from '../state/editorMachines';
import { surfaceStore } from '../engine/SurfaceStore';
import { isLayerOrParentLocked } from '../utils/layerHitTest';
import { canCopyPixels, canCutPixels, extractLayerPixels, createCutMask, layerRect } from '../engine/selectionClipboard';
import { TiledSurface, TileSurfaceDelta } from '../engine/TiledSurface';
import {
  renderDocumentToCanvasSmart,
  renderDocumentToRgbaSmart,
} from '../engine/gpuExporter';
import { imageWorkerClient } from '../engine/workerClient';
import { isRasterBackedLayer } from '../utils/rasterBounds';
import { rasterizeLayerToCanvas } from '../utils/vector';
import { renderGradientBandToRgba } from '../utils/gradientEngine';
import { loadMaskRawCanvas, renderProcessedMaskToDocumentCanvas } from '../utils/maskEngine';
import {
  applyAlphaPatchToSelectionWithDelta,
  clearSelectionWithDelta,
  evaluateSelectionBounds,
  invertSelectionWithDelta,
  magicWandSelectRgba,
  modifySelectionWithDelta,
  rasterizeEllipseSelection,
  rasterizePolygonSelection,
  rasterizeRectSelection,
  selectAllWithDelta,
  selectFromAlphaBufferWithDelta,
  selectFromLayerTransparencyWithDelta,
} from '../engine/selectionEngine';
import {
  deleteSelectedPixelsWithDelta,
} from '../engine/selectionOps';
import { sampleBezierPathToPolygon } from '../utils/penGeometry';
import { convertShapeToPoints } from '../components/canvas/canvasHelpers';
import { rotatePoint } from '../utils/jointBoundingBox';
import { DetectedObjectBox, formatFriendlyAiError } from '../ai/aiGeometry';
import { AIModelId, DownloadProgressInfo, isModelDownloaded } from '../ai/aiModelManager';
import {
  detectObjectsOnCanvas,
  preloadLaMaModel,
  preloadObjectDetectionModel,
  preloadObjectSelectionModel,
  runLaMaInpaintOnCanvas,
  segmentObjectOnCanvas,
} from '../ai/aiRuntime';
import { INITIAL_DOC, SELECTION_SURFACE_ID } from '../constants/initialProject';
import { buildInternalClipboardMarker } from '../utils/dropAndPasteHelpers';

export interface AiDownloadPromptState {
  modelId: AIModelId;
  isDownloading: boolean;
  progress: DownloadProgressInfo | null;
  error: string | null;
}

export interface UseSelectionAndAiControllerParams {
  getActiveTabId: () => string | undefined;
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  setProjectStatusError: (message: string | null) => void;
  historyIndex: number;
  activeModalType: ActiveModalState['type'];
  closeModal: () => void;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useSelectionAndAiController({
  getActiveTabId,
  docRef,
  layersRef,
  activeLayerId,
  setProjectStatusError,
  historyIndex,
  activeModalType,
  closeModal,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setActiveEditTarget,
  setMaskViewMode,
  setActiveTool,
  pushHistory,
}: UseSelectionAndAiControllerParams) {
  const [activeSelectionTool, setActiveSelectionTool] =
    useState<SelectionToolType>('select-brush');
  const [selectionToolSettings, setSelectionToolSettings] = useState<SelectionToolSettings>({
    mode: 'new',
    feather: 0,
    antialias: true,
    brushSize: 28,
    brushHardness: 80,
    magneticWidth: 20,
    magneticContrast: 20,
    magneticFrequency: 50,
    marqueeMode: 'free',
    marqueeWidth: 200,
    marqueeHeight: 200,
    wandTolerance: 32,
    wandContiguous: true,
    wandSampleAllLayers: false,
  });

  const [selectionState, setSelectionState] = useState<SelectionState>({
    surfaceId: SELECTION_SURFACE_ID,
    surfaceVersion: 0,
    hasSelection: false,
    bounds: null,
  });
  const selectionStateRef = useRef<SelectionState>(selectionState);
  selectionStateRef.current = selectionState;
  const [selectionVersion, setSelectionVersion] = useState<number>(0);

  const [savedSelections, setSavedSelections] = useState<SavedSelectionEntry[]>([]);
  const savedSelectionsRef = useRef<SavedSelectionEntry[]>(savedSelections);
  savedSelectionsRef.current = savedSelections;
  const [selectionClipboard, setSelectionClipboard] = useState<SelectionClipboard | null>(null);
  const selectionClipboardRef = useRef<SelectionClipboard | null>(selectionClipboard);
  selectionClipboardRef.current = selectionClipboard;
  const selectionClipboardIdRef = useRef<string | null>(null);

  const previewModifyDeltaRef = useRef<TileSurfaceDelta | null>(null);

  // Local AI State (Object Detection, Interactive Object Selection & LaMa Inpainting)
  const [detectedObjects, setDetectedObjects] = useState<DetectedObjectBox[]>([]);
  const [aiProcessingStatus, setAiProcessingStatus] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
  const aiNoticeTimerRef = useRef<number | null>(null);
  const [aiDownloadPrompt, setAiDownloadPrompt] = useState<AiDownloadPromptState | null>(null);
  const aiConsentResolverRef = useRef<((accepted: boolean) => void) | null>(null);
  const aiBusyRef = useRef<boolean>(false);

  const showAiNotice = useCallback(
    (type: 'info' | 'error', message: string, durationMs = 5500) => {
      if (aiNoticeTimerRef.current) {
        window.clearTimeout(aiNoticeTimerRef.current);
        aiNoticeTimerRef.current = null;
      }
      setAiNotice({ type, message });
      if (durationMs > 0) {
        aiNoticeTimerRef.current = window.setTimeout(() => {
          setAiNotice(null);
          aiNoticeTimerRef.current = null;
        }, durationMs);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (aiNoticeTimerRef.current) {
        window.clearTimeout(aiNoticeTimerRef.current);
        aiNoticeTimerRef.current = null;
      }
    };
  }, []);

  // Ensure initial sparse selection surface exists on mount
  useEffect(() => {
    surfaceStore.getOrCreate(
      SELECTION_SURFACE_ID,
      INITIAL_DOC.width,
      INITIAL_DOC.height,
      [255, 255, 255, 0]
    );
  }, []);

  const getSelectionSurface = useCallback(() => {
    const w = Math.max(1, Math.round(docRef.current.width));
    const h = Math.max(1, Math.round(docRef.current.height));
    const existing = surfaceStore.get(SELECTION_SURFACE_ID);
    if (existing && existing.width === w && existing.height === h) {
      return existing;
    }
    return surfaceStore.create(SELECTION_SURFACE_ID, w, h, [255, 255, 255, 0]);
  }, [docRef]);

  const syncSelectionFromSurface = useCallback(
    (selSurfOverride?: ReturnType<typeof surfaceStore.get>) => {
      const surf = selSurfOverride || getSelectionSurface();
      const evalRes = evaluateSelectionBounds(surf);
      const next: SelectionState = {
        surfaceId: SELECTION_SURFACE_ID,
        surfaceVersion: surf.version,
        hasSelection: evalRes.hasSelection,
        bounds: evalRes.bounds,
      };
      selectionStateRef.current = next;
      setSelectionState(next);
      setSelectionVersion(v => v + 1);
      return next;
    },
    [getSelectionSurface]
  );

  const createSelectionSnapshot = useCallback(
    (stateOverride?: SelectionState): SerializedSelectionSnapshot => {
      const s = stateOverride || selectionStateRef.current;
      return {
        surfaceId: s.surfaceId,
        hasSelection: s.hasSelection,
        bounds: s.bounds ? { ...s.bounds } : null,
      };
    },
    []
  );

  const handleCommitSelectionChange = useCallback(
    (payload: { delta: TileSurfaceDelta; actionName: string }) => {
      const nextSel = syncSelectionFromSurface();
      pushHistory(
        payload.actionName,
        layersRef.current,
        docRef.current,
        [payload.delta],
        createSelectionSnapshot(nextSel)
      );
    },
    [createSelectionSnapshot, docRef, layersRef, pushHistory, syncSelectionFromSurface]
  );

  const handleSelectAll = useCallback(() => {
    const selSurf = getSelectionSurface();
    const delta = selectAllWithDelta(selSurf);
    handleCommitSelectionChange({ delta, actionName: 'Seleccionar Todo' });
  }, [getSelectionSurface, handleCommitSelectionChange]);

  const handleDeselect = useCallback(() => {
    if (!selectionStateRef.current.hasSelection) return;
    const selSurf = getSelectionSurface();
    const delta = clearSelectionWithDelta(selSurf);
    handleCommitSelectionChange({ delta, actionName: 'Deseleccionar' });
  }, [getSelectionSurface, handleCommitSelectionChange]);

  const handleInvertSelection = useCallback(() => {
    const selSurf = getSelectionSurface();
    const delta = invertSelectionWithDelta(selSurf);
    handleCommitSelectionChange({ delta, actionName: 'Invertir Selección' });
  }, [getSelectionSurface, handleCommitSelectionChange]);

  const wandRgbaCacheRef = useRef<{
    sig: string;
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null>(null);

  const handleMarqueeSelect = useCallback(
    (
      shape: 'rect' | 'ellipse',
      rect: { x: number; y: number; width: number; height: number },
      mode: SelectionMode
    ) => {
      const selSurf = getSelectionSurface();
      const docW = Math.max(1, Math.round(docRef.current.width));
      const docH = Math.max(1, Math.round(docRef.current.height));
      const antialias = selectionToolSettings.antialias;
      const feather = selectionToolSettings.feather;
      const patch =
        shape === 'ellipse'
          ? rasterizeEllipseSelection(docW, docH, rect, antialias, feather)
          : rasterizeRectSelection(docW, docH, rect, antialias, feather);

      const actionName = shape === 'ellipse' ? 'Marco elíptico' : 'Marco rectangular';
      if (!patch) {
        if (mode === 'new' && selectionStateRef.current.hasSelection) {
          const clearDelta = clearSelectionWithDelta(selSurf);
          handleCommitSelectionChange({ delta: clearDelta, actionName: 'Deseleccionar' });
        }
        return;
      }
      const delta = applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, mode);
      handleCommitSelectionChange({ delta, actionName });
    },
    [
      docRef,
      getSelectionSurface,
      handleCommitSelectionChange,
      selectionToolSettings.antialias,
      selectionToolSettings.feather,
    ]
  );

  const handleMagicWandSelect = useCallback(
    async (docX: number, docY: number, mode: SelectionMode) => {
      const curDoc = docRef.current;
      const docW = Math.max(1, Math.round(curDoc.width));
      const docH = Math.max(1, Math.round(curDoc.height));
      if (docX < 0 || docY < 0 || docX >= docW || docY >= docH) return;

      const sampleAll = selectionToolSettings.wandSampleAllLayers ?? false;
      const tolerance = selectionToolSettings.wandTolerance ?? 32;
      const contiguous = selectionToolSettings.wandContiguous ?? true;
      const antialias = selectionToolSettings.antialias;
      const feather = selectionToolSettings.feather;

      const activeL = layersRef.current.find(l => l.id === activeLayerId);
      if (!sampleAll && !activeL) return;

      const collectSubtree = (pid: string): Layer[] => {
        const out: Layer[] = [];
        for (const cand of layersRef.current) {
          if (cand.parentId === pid) {
            out.push(cand);
            if (cand.type === 'group') out.push(...collectSubtree(cand.id));
          }
        }
        return out;
      };

      const sigLayers = sampleAll
        ? layersRef.current
        : activeL
        ? activeL.type === 'group'
          ? [activeL, ...collectSubtree(activeL.id)]
          : [activeL]
        : [];

      const targetLayersSig = sigLayers
        .map(l => {
          const objSig = l.objects
            ? l.objects.map(o => `${o.id}:${o.x}:${o.y}:${o.width}:${o.height}:${o.fill}:${o.rotation}`).join(',')
            : '';
          return `${l.id}:${l.visible ? 1 : 0}:${l.opacity}:${l.blendMode}:${l.clippingMask ? 1 : 0}:${l.x},${l.y},${l.width || 0},${l.height || 0},${l.rotation || 0}:${l.surfaceVersion || 0}:${l.mask?.surfaceVersion || 0}:${l.smartFilters?.length || 0}:${l.layerStyles?.enabled ? 1 : 0}:${objSig}:${l.gradientData ? 1 : 0}:${l.adjustmentData ? 1 : 0}`;
        })
        .join('|');
      const sig = `${docW}x${docH}:${curDoc.backgroundColor}:${curDoc.blendColorPolicy || 'srgb'}:${sampleAll ? 'all' : activeLayerId}:${historyIndex}:${targetLayersSig}`;

      let rgba: Uint8ClampedArray;
      const cached = wandRgbaCacheRef.current;
      if (cached && cached.sig === sig && cached.width === docW && cached.height === docH) {
        rgba = cached.rgba;
      } else {
        let renderLayers: Layer[] = layersRef.current;
        if (!sampleAll && activeL) {
          const normalizedRoot: Layer = {
            ...activeL,
            visible: true,
            opacity: 1,
            blendMode: 'normal',
            parentId: null,
            clippingMask: false,
          };
          renderLayers =
            activeL.type === 'group'
              ? [normalizedRoot, ...collectSubtree(activeL.id)]
              : [normalizedRoot];
        }
        rgba = await renderDocumentToRgbaSmart(
          sampleAll ? curDoc : { ...curDoc, backgroundColor: 'transparent' },
          renderLayers,
          surfaceStore,
          {
            includeBackground: sampleAll && curDoc.backgroundColor !== 'transparent',
            blendColorPolicy: curDoc.blendColorPolicy,
          }
        );
        wandRgbaCacheRef.current = { sig, rgba, width: docW, height: docH };
      }

      const patch = magicWandSelectRgba(rgba, docW, docH, docX, docY, {
        tolerance,
        contiguous,
        antialias,
        feather,
      });
      const selSurf = getSelectionSurface();
      if (!patch) {
        if (mode === 'new' && selectionStateRef.current.hasSelection) {
          const clearDelta = clearSelectionWithDelta(selSurf);
          handleCommitSelectionChange({ delta: clearDelta, actionName: 'Deseleccionar' });
        }
        return;
      }
      const delta = applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, mode);
      handleCommitSelectionChange({ delta, actionName: 'Varita mágica' });
    },
    [
      activeLayerId,
      docRef,
      getSelectionSurface,
      handleCommitSelectionChange,
      historyIndex,
      layersRef,
      selectionToolSettings.antialias,
      selectionToolSettings.feather,
      selectionToolSettings.wandContiguous,
      selectionToolSettings.wandSampleAllLayers,
      selectionToolSettings.wandTolerance,
    ]
  );

  const handlePreviewModifySelection = useCallback(
    (operation: ModifySelectionKind, radius: number) => {
      const selSurf = getSelectionSurface();
      if (previewModifyDeltaRef.current) {
        selSurf.applyDeltaBackward(previewModifyDeltaRef.current);
        previewModifyDeltaRef.current = null;
      }
      const delta = modifySelectionWithDelta(selSurf, operation, radius);
      if (delta) {
        previewModifyDeltaRef.current = delta;
      }
      syncSelectionFromSurface(selSurf);
    },
    [getSelectionSurface, syncSelectionFromSurface]
  );

  const handleCancelModifySelectionPreview = useCallback(() => {
    if (previewModifyDeltaRef.current) {
      const selSurf = getSelectionSurface();
      selSurf.applyDeltaBackward(previewModifyDeltaRef.current);
      previewModifyDeltaRef.current = null;
      syncSelectionFromSurface(selSurf);
    }
  }, [getSelectionSurface, syncSelectionFromSurface]);

  useEffect(() => {
    if (activeModalType !== 'modify-selection' && previewModifyDeltaRef.current) {
      handleCancelModifySelectionPreview();
    }
  }, [activeModalType, handleCancelModifySelectionPreview]);

  const handleApplyModifySelection = useCallback(
    (operation: ModifySelectionKind, radius: number) => {
      const selSurf = getSelectionSurface();
      if (previewModifyDeltaRef.current) {
        selSurf.applyDeltaBackward(previewModifyDeltaRef.current);
        previewModifyDeltaRef.current = null;
      }
      closeModal();
      const delta = modifySelectionWithDelta(selSurf, operation, radius);
      if (!delta) {
        syncSelectionFromSurface(selSurf);
        return;
      }
      const labels: Record<ModifySelectionKind, string> = {
        expand: 'Expandir Selección',
        contract: 'Contraer Selección',
        smooth: 'Suavizar Selección',
        feather: 'Desvanecer Selección',
      };
      handleCommitSelectionChange({ delta, actionName: `${labels[operation]} (${radius}px)` });
    },
    [closeModal, getSelectionSurface, handleCommitSelectionChange, syncSelectionFromSurface]
  );

  const thumbnailSelectQueueRef = useRef<Promise<void>>(Promise.resolve());

  const runSelectPixelsFromThumbnail = useCallback(
    async (
      layerId: string,
      targetKind: 'layer' | 'mask' | 'filter-mask' = 'layer',
      mode: SelectionMode = 'new'
    ) => {
      const targetLayer = layersRef.current.find(l => l.id === layerId);
      if (!targetLayer) return;

      const selSurf = getSelectionSurface();
      const doc = docRef.current;
      const sourceLayers=layersRef.current, selectionVersion=selectionStateRef.current.surfaceVersion;
      const stale=()=>docRef.current!==doc || layersRef.current!==sourceLayers ||
        selectionStateRef.current.surfaceVersion!==selectionVersion;
      const docW = Math.max(1, Math.round(doc.width));
      const docH = Math.max(1, Math.round(doc.height));
      let delta: TileSurfaceDelta | null = null;

      if (targetKind === 'mask' || targetKind === 'filter-mask') {
        const mask = targetKind === 'mask' ? targetLayer.mask : targetLayer.smartFiltersMask;
        if (!mask) return;

        const maskSurf = mask.surfaceId ? surfaceStore.get(mask.surfaceId) : undefined;
        const density = mask.density ?? 100;
        const feather = mask.feather ?? 0;
        const expandContract = mask.expandContract ?? 0;
        const smooth = mask.smooth ?? 0;
        const bgVal = mask.backgroundValue ?? 255;

        // O(1) fast path for untouched uniform white/black mask
        if (
          maskSurf &&
          maskSurf.tiles.size === 0 &&
          !mask.imageDataUrl &&
          Math.abs(feather) <= 0.25 &&
          Math.abs(expandContract) <= 0.25 &&
          smooth <= 0.25 &&
          density >= 99.5 &&
          Math.abs((mask.rotation || 0) % 360) < 0.001 &&
          (mask.x || 0) === 0 &&
          (mask.y || 0) === 0 &&
          (mask.width || docW) === docW &&
          (mask.height || docH) === docH
        ) {
          const uniformLum = maskSurf.defaultFill[0];
          if (uniformLum >= 255 && bgVal >= 255) {
            if (mode === 'new') {
              delta = selectAllWithDelta(selSurf);
            } else if (mode === 'subtract') {
              delta = evaluateSelectionBounds(selSurf).hasSelection
                ? clearSelectionWithDelta(selSurf)
                : null;
            } else if (mode === 'add') {
              delta = selectAllWithDelta(selSurf);
            } else {
              delta = null;
            }
          } else if (uniformLum === 0 && bgVal === 0) {
            delta =
              (mode === 'new' || mode === 'intersect') &&
              evaluateSelectionBounds(selSurf).hasSelection
                ? clearSelectionWithDelta(selSurf)
                : null;
          } else {
            const buf = new Uint8ClampedArray(docW * docH).fill(uniformLum);
            if (stale()) return;
            delta = selectFromAlphaBufferWithDelta(selSurf, buf, docW, docH, mode);
          }
        } else {
          let rawCanvas: HTMLCanvasElement | null = maskSurf
            ? surfaceStore.toCanvas(maskSurf.id)
            : null;
          if (!rawCanvas && mask.imageDataUrl) {
            rawCanvas = await loadMaskRawCanvas(mask, docW, docH);
          }
          if (!rawCanvas) {
            rawCanvas = window.document.createElement('canvas');
            rawCanvas.width = Math.max(1, Math.round(mask.width || docW));
            rawCanvas.height = Math.max(1, Math.round(mask.height || docH));
            const rCtx = rawCanvas.getContext('2d');
            if (rCtx) {
              rCtx.fillStyle = bgVal === 0 ? '#000000' : '#ffffff';
              rCtx.fillRect(0, 0, rawCanvas.width, rawCanvas.height);
            }
          }
          const { alphaBuffer } = renderProcessedMaskToDocumentCanvas(rawCanvas, mask, docW, docH);
          if (stale()) return;
          delta = selectFromAlphaBufferWithDelta(selSurf, alphaBuffer, docW, docH, mode);
        }

        if (delta) {
          const actionLabel =
            targetKind === 'filter-mask'
              ? `Seleccionar máscara de filtros de ${targetLayer.name}`
              : `Seleccionar máscara de ${targetLayer.name}`;
          handleCommitSelectionChange({ delta, actionName: actionLabel });
        }
        return;
      }

      // Layer Thumbnail selection
      if (targetLayer.type === 'empty') {
        if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurf).hasSelection) {
          const clearD = clearSelectionWithDelta(selSurf);
          handleCommitSelectionChange({ delta: clearD, actionName: 'Deseleccionar' });
        }
        return;
      }

      if (targetLayer.type === 'adjustment') {
        const adjType = targetLayer.adjustmentData?.type;
        if (adjType === 'color-fill') {
          if (mode === 'new' || mode === 'add') {
            delta = selectAllWithDelta(selSurf);
          } else if (mode === 'subtract') {
            delta = evaluateSelectionBounds(selSurf).hasSelection
              ? clearSelectionWithDelta(selSurf)
              : null;
          }
        } else if (adjType === 'gradient-fill') {
          const rgba = await renderDocumentToRgbaSmart(
            { ...doc, backgroundColor: 'transparent' },
            [
              {
                ...targetLayer,
                visible: true,
                opacity: 1,
                blendMode: 'normal',
                mask: undefined,
                parentId: null,
              },
            ],
            surfaceStore,
            { includeBackground: false }
          );
          const alpha = new Uint8ClampedArray(docW * docH);
          for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
          if (stale()) return;
          delta = selectFromAlphaBufferWithDelta(selSurf, alpha, docW, docH, mode);
        } else {
          return;
        }
      } else if (targetLayer.type === 'group') {
        const collectSubtree = (parentId: string): Layer[] => {
          const out: Layer[] = [];
          for (const candidate of layersRef.current) {
            if (candidate.parentId === parentId && candidate.visible && candidate.opacity > 0) {
              out.push(candidate);
              if (candidate.type === 'group') {
                out.push(...collectSubtree(candidate.id));
              }
            }
          }
          return out;
        };
        const subtree = collectSubtree(targetLayer.id);
        if (subtree.length === 0) {
          if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurf).hasSelection) {
            const clearD = clearSelectionWithDelta(selSurf);
            handleCommitSelectionChange({ delta: clearD, actionName: 'Deseleccionar' });
          }
          return;
        }
        const rgba = await renderDocumentToRgbaSmart(
          { ...doc, backgroundColor: 'transparent' },
          [
            {
              ...targetLayer,
              visible: true,
              opacity: 1,
              blendMode: 'normal',
              mask: undefined,
              parentId: null,
            },
            ...subtree,
          ],
          surfaceStore,
          { includeBackground: false }
        );
        const alpha = new Uint8ClampedArray(docW * docH);
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
        if (stale()) return;
        delta = selectFromAlphaBufferWithDelta(selSurf, alpha, docW, docH, mode);
      } else if (targetLayer.type === 'gradient' && targetLayer.gradientData) {
        const rgba = new Uint8ClampedArray(docW * docH * 4);
        renderGradientBandToRgba(rgba, docW, 0, docH, targetLayer.gradientData);
        const alpha = new Uint8ClampedArray(docW * docH);
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
        if (stale()) return;
        delta = selectFromAlphaBufferWithDelta(selSurf, alpha, docW, docH, mode);
      } else if (
        targetLayer.type === 'smart_object' &&
        targetLayer.smartObjectData?.originalType === 'gradient'
      ) {
        const rgba = await renderDocumentToRgbaSmart(
          { ...doc, backgroundColor: 'transparent' },
          [
            {
              ...targetLayer,
              visible: true,
              opacity: 1,
              blendMode: 'normal',
              mask: undefined,
              parentId: null,
            },
          ],
          surfaceStore,
          { includeBackground: false }
        );
        const alpha = new Uint8ClampedArray(docW * docH);
        for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
        if (stale()) return;
        delta = selectFromAlphaBufferWithDelta(selSurf, alpha, docW, docH, mode);
      } else if (isRasterBackedLayer(targetLayer)) {
        const w = Math.max(1, Math.round(targetLayer.surfaceWidth || targetLayer.width || docW));
        const h = Math.max(1, Math.round(targetLayer.surfaceHeight || targetLayer.height || docH));
        const sid = targetLayer.surfaceId || `surf_${targetLayer.id}`;
        const effImgUrl =
          targetLayer.imageDataUrl ||
          (targetLayer.type === 'smart_object'
            ? targetLayer.smartObjectData?.originalImageDataUrl
            : undefined);
        let srcSurf = surfaceStore.get(sid);
        if (!srcSurf && effImgUrl) {
          const sw = Math.max(
            1,
            Math.round(
              (targetLayer.type === 'smart_object'
                ? targetLayer.smartObjectData?.originalWidth
                : undefined) || w
            )
          );
          const sh = Math.max(
            1,
            Math.round(
              (targetLayer.type === 'smart_object'
                ? targetLayer.smartObjectData?.originalHeight
                : undefined) || h
            )
          );
          const rgba = await imageWorkerClient.decodeDataUrlToRgba(effImgUrl, sw, sh);
          srcSurf = surfaceStore.create(sid, sw, sh, [0, 0, 0, 0]);
          srcSurf.loadFromFullRgba(rgba);
        }
        if (stale()) return;
        delta = selectFromLayerTransparencyWithDelta(selSurf, targetLayer, srcSurf, docW, docH, mode);
      } else {
        // Shape, vector, text, SVG, or vector/SVG-backed smart_object
        const canvas = await rasterizeLayerToCanvas(targetLayer, docW, docH);
        const rCtx = canvas?.getContext('2d', { willReadFrequently: true });
        if (rCtx) {
          const rgba = rCtx.getImageData(0, 0, docW, docH).data;
          const alpha = new Uint8ClampedArray(docW * docH);
          for (let i = 0; i < alpha.length; i++) {
            alpha[i] = rgba[i * 4 + 3];
          }
          if (stale()) return;
          delta = selectFromAlphaBufferWithDelta(selSurf, alpha, docW, docH, mode);
        }
      }

      if (delta) {
        handleCommitSelectionChange({ delta, actionName: `Selección desde ${targetLayer.name}` });
      }
    },
    [docRef, getSelectionSurface, handleCommitSelectionChange, layersRef, selectionStateRef]
  );

  const handleSelectPixelsFromThumbnail = useCallback(
    (
      layerId: string,
      targetKind: 'layer' | 'mask' | 'filter-mask' = 'layer',
      mode: SelectionMode = 'new'
    ) => {
      const next = thumbnailSelectQueueRef.current
        .catch(() => undefined)
        .then(() => runSelectPixelsFromThumbnail(layerId, targetKind, mode));
      thumbnailSelectQueueRef.current = next;
      return next;
    },
    [runSelectPixelsFromThumbnail]
  );

  const handleSelectFromTransparency = useCallback(async () => {
    await handleSelectPixelsFromThumbnail(activeLayerId, 'layer', 'new');
  }, [activeLayerId, handleSelectPixelsFromThumbnail]);

  const handleSaveSelection = useCallback(
    (name: string) => {
      closeModal();
      if (!selectionStateRef.current.hasSelection) return;
      const selSurf = getSelectionSurface();
      const id = `saved_sel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const surfaceId = `surf_${id}`;
      surfaceStore.clone(selSurf.id, surfaceId);
      const thumbnailUrl = surfaceStore.renderThumbnailDataUrl(surfaceId);
      const entry: SavedSelectionEntry = {
        id,
        name,
        width: selSurf.width,
        height: selSurf.height,
        surfaceId,
        thumbnailUrl,
        createdAt: Date.now(),
      };
      setSavedSelections(prev => [...prev, entry]);
    },
    [closeModal, getSelectionSurface]
  );

  const handleLoadSelection = useCallback(
    (selectionId: string, mode: SelectionMode) => {
      closeModal();
      const entry = savedSelections.find(s => s.id === selectionId);
      if (!entry) return;
      const srcSurf = surfaceStore.get(entry.surfaceId);
      if (!srcSurf) return;
      const selSurf = getSelectionSurface();
      const rw = Math.min(selSurf.width, srcSurf.width);
      const rh = Math.min(selSurf.height, srcSurf.height);
      const rgba = srcSurf.readRect(0, 0, rw, rh);
      const alpha = new Uint8ClampedArray(rw * rh);
      for (let i = 0; i < alpha.length; i++) {
        alpha[i] = rgba[i * 4 + 3];
      }
      const delta = applyAlphaPatchToSelectionWithDelta(
        selSurf,
        { x: 0, y: 0, width: rw, height: rh },
        alpha,
        mode
      );
      handleCommitSelectionChange({ delta, actionName: `Cargar Selección (${entry.name})` });
    },
    [closeModal, savedSelections, getSelectionSurface, handleCommitSelectionChange]
  );

  const handleDeleteSavedSelection = useCallback((selectionId: string) => {
    setSavedSelections(prev => prev.filter(s => s.id !== selectionId));
  }, []);

  const syncSelectionToSystemClipboard = useCallback(
    async (surfaceId: string, clipId: string) => {
      selectionClipboardIdRef.current = clipId;
      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.clipboard ||
          typeof navigator.clipboard.write !== 'function' ||
          typeof ClipboardItem === 'undefined'
        ) {
          return;
        }
        const cs = docRef.current.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
        const pngBlob = await surfaceStore.toPngBlobAsync(surfaceId, cs);
        if (!pngBlob || selectionClipboardIdRef.current !== clipId) return;
        const textBlob = new Blob([buildInternalClipboardMarker(clipId)], {
          type: 'text/plain',
        });
        await navigator.clipboard.write([
          new ClipboardItem({
            'image/png': pngBlob,
            'text/plain': textBlob,
          }),
        ]);
      } catch {
        // Clipboard API may be unavailable or denied in background/sandbox contexts; keep internal clipboard working
      }
    },
    [docRef]
  );

  const clipboardRequest = useRef(0);
  const transferSelection = useCallback(async (cut: boolean, internal=false) => {
    const layers = layersRef.current;
    const layer = layers.find(item => item.id === activeLayerId);
    if (!canCopyPixels(layer) || (cut && (!canCutPixels(layer) || isLayerOrParentLocked(layers, layer)))) return;
    const doc = docRef.current;
    const selectionVersion=selectionStateRef.current.surfaceVersion;
    const request = ++clipboardRequest.current;
    const clipId = `surf_clip_sel_${Date.now()}_${request}`;
    const selection = selectionStateRef.current.hasSelection
      ? getSelectionSurface().clone('clipboard-selection')
      : new TiledSurface('clipboard-all', doc.width, doc.height, [255, 255, 255, 255]);
    const isCurrent = () => request === clipboardRequest.current &&
      docRef.current === doc && layersRef.current.includes(layer) && selectionStateRef.current.surfaceVersion===selectionVersion;
    try {
      const clip = await extractLayerPixels(layer, layers, doc, selection, clipId);
      if (!clip || !isCurrent()) {
        if (clip) surfaceStore.delete(clipId);
        if (isCurrent()) setProjectStatusError('La zona seleccionada no contiene píxeles.');
        return;
      }
      if (cut) {
        const surface = layer.type === 'raster' && surfaceStore.get(layer.surfaceId || `surf_${layer.id}`);
        let updated: Layer;
        let delta: TileSurfaceDelta | null = null;
        if (surface) {
          delta = deleteSelectedPixelsWithDelta(surface, selection, layerRect(layer, doc));
          if (!delta) {
            surfaceStore.delete(clipId);
            return;
          }
          updated = {
            ...layer, surfaceId: surface.id, surfaceVersion: surface.version,
            thumbnailUrl: surfaceStore.renderThumbnailDataUrl(surface.id), imageDataUrl: '',
            contentBounds: surface.computeContentBounds(),
          };
        } else {
          const mask = await createCutMask(layer, selection);
          if (!isCurrent()) {
            if (mask.surfaceId) surfaceStore.delete(mask.surfaceId);
            surfaceStore.delete(clipId);
            return;
          }
          updated = { ...layer, mask };
        }
        const next = layersRef.current.map(item => item.id === layer.id ? updated : item);
        layersRef.current = next;
        setLayers(next);
        pushHistory('Cortar selección', next, doc, delta ? [delta] : undefined);
      }
      const entry = { surfaceId: clipId, ...clip.bounds, sourceLayerName: layer.name };
      selectionClipboardRef.current = entry;
      setSelectionClipboard(entry);
      if (!internal) void syncSelectionToSystemClipboard(clipId, clipId);
    } catch {
      surfaceStore.delete(clipId);
      if (isCurrent()) setProjectStatusError(cut ? 'No se pudo cortar la selección.' : 'No se pudo copiar la selección.');
    }
  }, [activeLayerId, docRef, getSelectionSurface, layersRef, pushHistory, setLayers, setProjectStatusError, syncSelectionToSystemClipboard,selectionStateRef]);

  const handleCopySelection = useCallback(() => transferSelection(false), [transferSelection]);
  const handleCutSelection = useCallback(() => transferSelection(true), [transferSelection]);

  const handlePasteSelection = useCallback(() => {
    const clip = selectionClipboardRef.current;
    if (!clip) return;
    const srcSurf = surfaceStore.get(clip.surfaceId);
    if (!srcSurf) return;
    const newId = `layer_paste_${Date.now()}`;
    const newSurfId = `surf_${newId}`;
    const cloned = surfaceStore.clone(srcSurf.id, newSurfId);
    if (!cloned) return;
    const thumb = surfaceStore.renderThumbnailDataUrl(newSurfId);
    const newLayer: Layer = {
      id: newId,
      name: clip.sourceLayerName ? `${clip.sourceLayerName} (Pegado)` : 'Selección Pegada',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: clip.x,
      y: clip.y,
      width: clip.width,
      height: clip.height,
      rotation: 0,
      surfaceId: newSurfId,
      surfaceVersion: cloned.version,
      thumbnailUrl: thumb,
      imageDataUrl: '',
      contentBounds: {
        x: 0,
        y: 0,
        width: clip.width,
        height: clip.height,
      },
    };
    const idx = layersRef.current.findIndex(l => l.id === activeLayerId);
    const nextLayers =
      idx !== -1
        ? [...layersRef.current.slice(0, idx + 1), newLayer, ...layersRef.current.slice(idx + 1)]
        : [...layersRef.current, newLayer];
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(newLayer.id);
    setSelectedLayerIds([newLayer.id]);
    setSelectedVectorObjectId(null);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory('Pegar Selección', nextLayers);
  }, [
    activeLayerId,
    layersRef,
    pushHistory,
    setActiveEditTarget,
    setActiveLayerId,
    setLayers,
    setMaskViewMode,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
  ]);

  const handleDeleteSelectionPixels = useCallback(async (): Promise<boolean> => {
    if (!selectionStateRef.current.hasSelection) return false;
    const activeL = layersRef.current.find(l => l.id === activeLayerId);
    if (!activeL || activeL.type !== 'raster' || activeL.locked) return false;
    const docW = docRef.current.width;
    const docH = docRef.current.height;
    const lW = Math.max(1, Math.round(activeL.width || docW));
    const lH = Math.max(1, Math.round(activeL.height || docH));
    const sid = activeL.surfaceId || `surf_${activeL.id}`;
    let surf = surfaceStore.get(sid);
    if (!surf && activeL.imageDataUrl) {
      const decoded = await imageWorkerClient.decodeDataUrlToRgba(activeL.imageDataUrl, lW, lH);
      surf = surfaceStore.create(sid, lW, lH, [0, 0, 0, 0]);
      surf.loadFromFullRgba(decoded);
    }
    if (!surf) return false;
    const delta = deleteSelectedPixelsWithDelta(surf, getSelectionSurface(), {
      x: activeL.x,
      y: activeL.y,
      width: lW,
      height: lH,
      rotation: activeL.rotation || 0,
    });
    if (!delta) return false;
    const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
    const bounds = surf.computeContentBounds();
    const nextLayers = layersRef.current.map(l =>
      l.id === activeL.id
        ? {
            ...l,
            surfaceId: surf!.id,
            surfaceVersion: surf!.version,
            thumbnailUrl: thumb,
            imageDataUrl: '',
            contentBounds: bounds,
          }
        : l
    );
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    pushHistory('Eliminar Píxeles Seleccionados', nextLayers, docRef.current, [delta]);
    return true;
  }, [activeLayerId, docRef, getSelectionSurface, layersRef, pushHistory, setLayers]);

  // ---------------------------------------------------------------------------
  // Local AI Orchestration (Consent Gating + YOLOS + SlimSAM + LaMa Inpainting)
  // ---------------------------------------------------------------------------
  const ensureModelReadyWithConsent = useCallback(async (modelId: AIModelId): Promise<boolean> => {
    const alreadyCached = await isModelDownloaded(modelId);
    if (alreadyCached) {
      return true;
    }

    return new Promise<boolean>(resolve => {
      if (aiConsentResolverRef.current) {
        aiConsentResolverRef.current(false);
      }
      aiConsentResolverRef.current = resolve;
      setAiDownloadPrompt({
        modelId,
        isDownloading: false,
        progress: null,
        error: null,
      });
    });
  }, []);

  const handleConfirmAiDownload = useCallback(async () => {
    if (!aiDownloadPrompt || aiDownloadPrompt.isDownloading) return;
    const { modelId } = aiDownloadPrompt;
    setAiDownloadPrompt(prev =>
      prev
        ? {
            ...prev,
            isDownloading: true,
            error: null,
            progress: {
              loadedBytes: 0,
              totalBytes: 1,
              percent: 0,
              statusText: 'Conectando con HuggingFace...',
            },
          }
        : null
    );

    const onProgress = (info: DownloadProgressInfo) => {
      setAiDownloadPrompt(prev => (prev ? { ...prev, progress: info } : null));
    };

    try {
      if (modelId === 'object-detection') {
        await preloadObjectDetectionModel(onProgress);
      } else if (modelId === 'object-selection') {
        await preloadObjectSelectionModel(onProgress);
      } else {
        await preloadLaMaModel(onProgress);
      }
      setAiDownloadPrompt(null);
      const resolver = aiConsentResolverRef.current;
      aiConsentResolverRef.current = null;
      resolver?.(true);
    } catch (err: any) {
      setAiDownloadPrompt(prev =>
        prev
          ? {
              ...prev,
              isDownloading: false,
              error: err?.message || 'Error al descargar o inicializar el modelo local.',
            }
          : null
      );
    }
  }, [aiDownloadPrompt]);

  const handleCancelAiDownload = useCallback(() => {
    if (aiDownloadPrompt?.isDownloading) return;
    setAiDownloadPrompt(null);
    const resolver = aiConsentResolverRef.current;
    aiConsentResolverRef.current = null;
    resolver?.(false);
  }, [aiDownloadPrompt?.isDownloading]);

  const flattenCompositeForAI = useCallback(async (): Promise<HTMLCanvasElement> => {
    const curDoc = docRef.current;
    const exported = await renderDocumentToCanvasSmart(curDoc, layersRef.current, surfaceStore, {
      includeBackground: true,
    });
    const out = document.createElement('canvas');
    out.width = curDoc.width;
    out.height = curDoc.height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(exported, 0, 0);
    }
    return out;
  }, [docRef, layersRef]);

  const handleAiSelectPrompt = useCallback(
    async (prompt: {
      point?: { x: number; y: number; label: 1 | 0 };
      box?: { x: number; y: number; width: number; height: number };
      mode: SelectionMode;
    }): Promise<boolean> => {
      if (aiBusyRef.current) return false;
      const tabId = getActiveTabId();
      if (!tabId) return false;
      const doc = docRef.current;
      const layers = layersRef.current;
      const stillCurrent = () =>
        getActiveTabId() === tabId && docRef.current === doc && layersRef.current === layers;
      const ready = await ensureModelReadyWithConsent('object-selection');
      if (!ready || !stillCurrent() || aiBusyRef.current) return false;

      setDetectedObjects([]);
      setAiNotice(null);
      aiBusyRef.current = true;
      setAiProcessingStatus(
        prompt.box
          ? 'Identificando objeto y trazando contorno (IA)...'
          : 'Segmentando figura seleccionada (SlimSAM)...'
      );
      try {
        const composite = await flattenCompositeForAI();
        if (!stillCurrent()) return false;
        const seg = await segmentObjectOnCanvas(
          composite,
          tabId,
          {
            points: prompt.point ? [prompt.point] : undefined,
            box: prompt.box,
          },
          info => {
            if (info.statusText) setAiProcessingStatus(info.statusText);
          },
          {
            feather: selectionToolSettings.feather,
            antialias: selectionToolSettings.antialias,
          }
        );

        if (!stillCurrent()) return false;
        let selectedPixels = 0;
        for (let i = 0; i < seg.alphaMask.length; i++) {
          if (seg.alphaMask[i] >= 64) selectedPixels++;
        }
        if (selectedPixels < 4) {
          showAiNotice(
            'info',
            'No se identificó una figura definida en esa zona. Prueba rodeando el objeto con más margen.'
          );
          return false;
        }

        const selSurf = getSelectionSurface();
        const delta = applyAlphaPatchToSelectionWithDelta(
          selSurf,
          { x: 0, y: 0, width: seg.width, height: seg.height },
          seg.alphaMask,
          prompt.mode
        );
        handleCommitSelectionChange({
          delta,
          actionName: 'Selección Inteligente (IA)',
        });
        return true;
      } catch (err) {
        console.error('Error en segmentación SlimSAM:', err);
        showAiNotice('error', formatFriendlyAiError(err));
        return false;
      } finally {
        aiBusyRef.current = false;
        setAiProcessingStatus(null);
      }
    },
    [
      ensureModelReadyWithConsent,
      flattenCompositeForAI,
      getActiveTabId,
      docRef,
      layersRef,
      getSelectionSurface,
      handleCommitSelectionChange,
      selectionToolSettings.feather,
      selectionToolSettings.antialias,
      showAiNotice,
    ]
  );

  const handleAiDetectObjects = useCallback(async () => {
    if (aiBusyRef.current) return;
    const ready = await ensureModelReadyWithConsent('object-detection');
    if (!ready) return;

    setAiNotice(null);
    aiBusyRef.current = true;
    setActiveTool('ai-select');
    setActiveSelectionTool('ai-select');
    setAiProcessingStatus('Detectando objetos con IA...');
    let foundBoxes: DetectedObjectBox[] = [];
    try {
      const composite = await flattenCompositeForAI();
      foundBoxes = await detectObjectsOnCanvas(composite, info => {
        if (info.statusText) setAiProcessingStatus(info.statusText);
      });
    } catch (err) {
      console.error('Error en detección automática de objetos:', err);
      showAiNotice('error', formatFriendlyAiError(err));
      aiBusyRef.current = false;
      setAiProcessingStatus(null);
      return;
    }

    aiBusyRef.current = false;
    setAiProcessingStatus(null);

    if (foundBoxes.length === 0) {
      setDetectedObjects([]);
      showAiNotice(
        'info',
        'No se detectaron objetos COCO automáticos. Arrastra una zona o haz clic sobre cualquier figura para enmarcarla con IA.'
      );
      return 0;
    }

    if (foundBoxes.length === 1) {
      const framed = await handleAiSelectPrompt({
        box: foundBoxes[0].box,
        mode: selectionToolSettings.mode,
      });
      if (framed) {
        showAiNotice(
          'info',
          `Objeto detectado (${foundBoxes[0].label}) y enmarcado con IA.`
        );
      }
      return framed ? 1 : undefined;
    }

    setDetectedObjects(foundBoxes);
    showAiNotice(
      'info',
      `Se detectaron ${foundBoxes.length} objetos. Haz clic en cualquiera para enmarcar su figura.`
    );
    return foundBoxes.length;
  }, [
    ensureModelReadyWithConsent,
    flattenCompositeForAI,
    handleAiSelectPrompt,
    selectionToolSettings.mode,
    setActiveTool,
    showAiNotice,
  ]);

  const handleAiSelectDetectedBox = useCallback(
    async (obj: DetectedObjectBox) => {
      await handleAiSelectPrompt({
        box: obj.box,
        mode: selectionToolSettings.mode,
      });
    },
    [handleAiSelectPrompt, selectionToolSettings.mode]
  );

  const runLaMaInpaintCore = useCallback(async () => {
    const selSurf = getSelectionSurface();
    const boundsEval = evaluateSelectionBounds(selSurf);
    if (!boundsEval.hasSelection || !boundsEval.bounds) return;

    const ready = await ensureModelReadyWithConsent('lama-inpaint');
    if (!ready) return;

    aiBusyRef.current = true;
    setAiProcessingStatus('Eliminando objeto con LaMa...');
    try {
      const curDoc = docRef.current;
      const docW = curDoc.width;
      const docH = curDoc.height;
      const composite = await flattenCompositeForAI();
      const result = await runLaMaInpaintOnCanvas(composite, selSurf, docW, docH, info => {
        if (info.statusText) setAiProcessingStatus(info.statusText);
      });
      if (!result) return;

      const { cropRect, patchedRgba, featherAlpha } = result;
      const cw = cropRect.width;
      const ch = cropRect.height;

      const activeL = layersRef.current.find(l => l.id === activeLayerId);
      let patchedIntoExisting = false;
      const deltas: TileSurfaceDelta[] = [];
      let nextLayers = layersRef.current;
      let nextActiveId = activeLayerId;

      if (activeL && activeL.type === 'raster' && activeL.visible && !activeL.locked) {
        const lW = Math.max(1, Math.round(activeL.width || docW));
        const lH = Math.max(1, Math.round(activeL.height || docH));
        const sid = activeL.surfaceId || `surf_${activeL.id}`;
        let surf = surfaceStore.get(sid);
        if (!surf && activeL.imageDataUrl) {
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(activeL.imageDataUrl, lW, lH);
          surf = surfaceStore.create(sid, lW, lH, [0, 0, 0, 0]);
          surf.loadFromFullRgba(decoded);
        }

        if (surf) {
          const selB = boundsEval.bounds;
          const rot = activeL.rotation || 0;
          const exactAligned =
            Math.abs(rot) < 0.01 &&
            Math.abs(lW - surf.width) < 1 &&
            Math.abs(lH - surf.height) < 1;

          const layerMinX = activeL.x;
          const layerMinY = activeL.y;
          const layerMaxX = activeL.x + lW;
          const layerMaxY = activeL.y + lH;
          const selectionInsideLayer =
            exactAligned &&
            selB.x >= layerMinX - 2 &&
            selB.y >= layerMinY - 2 &&
            selB.x + selB.width <= layerMaxX + 2 &&
            selB.y + selB.height <= layerMaxY + 2;

          if (selectionInsideLayer) {
            const rx0 = Math.max(0, Math.round(cropRect.x - activeL.x));
            const ry0 = Math.max(0, Math.round(cropRect.y - activeL.y));
            const rx1 = Math.min(surf.width, Math.round(cropRect.x + cw - activeL.x));
            const ry1 = Math.min(surf.height, Math.round(cropRect.y + ch - activeL.y));
            const rw = rx1 - rx0;
            const rh = ry1 - ry0;

            if (rw > 0 && rh > 0) {
              const existingRgba = surf.readRect(rx0, ry0, rw, rh);
              const blended = new Uint8ClampedArray(existingRgba);
              for (let ly = 0; ly < rh; ly++) {
                const cy = ry0 + ly + Math.round(activeL.y) - cropRect.y;
                if (cy < 0 || cy >= ch) continue;
                for (let lx = 0; lx < rw; lx++) {
                  const cx = rx0 + lx + Math.round(activeL.x) - cropRect.x;
                  if (cx < 0 || cx >= cw) continue;
                  const ci = cy * cw + cx;
                  const alpha = featherAlpha[ci];
                  if (alpha <= 0) continue;
                  const sp = (ly * rw + lx) * 4;
                  const cp = ci * 4;
                  if (alpha >= 255) {
                    blended[sp] = patchedRgba[cp];
                    blended[sp + 1] = patchedRgba[cp + 1];
                    blended[sp + 2] = patchedRgba[cp + 2];
                    blended[sp + 3] = 255;
                  } else {
                    const t = alpha / 255;
                    const inv = 1 - t;
                    blended[sp] = Math.round(existingRgba[sp] * inv + patchedRgba[cp] * t);
                    blended[sp + 1] = Math.round(existingRgba[sp + 1] * inv + patchedRgba[cp + 1] * t);
                    blended[sp + 2] = Math.round(existingRgba[sp + 2] * inv + patchedRgba[cp + 2] * t);
                    blended[sp + 3] = Math.max(existingRgba[sp + 3], alpha);
                  }
                }
              }

              const delta = surf.beginDelta();
              surf.writeRect(rx0, ry0, rw, rh, blended, delta);
              const layerDelta = surf.commitDelta(delta);
              deltas.push(layerDelta);

              const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
              const bounds = surf.computeContentBounds();
              nextLayers = layersRef.current.map(l =>
                l.id === activeL.id
                  ? {
                      ...l,
                      surfaceId: surf!.id,
                      surfaceVersion: surf!.version,
                      thumbnailUrl: thumb,
                      imageDataUrl: '',
                      contentBounds: bounds,
                    }
                  : l
              );
              patchedIntoExisting = true;
            }
          }
        }
      }

      if (!patchedIntoExisting) {
        const newId = `layer_lama_${Date.now()}`;
        const newSurfId = `surf_${newId}`;
        const patchSurf = surfaceStore.create(newSurfId, cw, ch, [0, 0, 0, 0]);
        const maskedPatch = new Uint8ClampedArray(cw * ch * 4);
        for (let i = 0; i < cw * ch; i++) {
          const a = featherAlpha[i];
          if (a <= 0) continue;
          const p = i * 4;
          maskedPatch[p] = patchedRgba[p];
          maskedPatch[p + 1] = patchedRgba[p + 1];
          maskedPatch[p + 2] = patchedRgba[p + 2];
          maskedPatch[p + 3] = a;
        }
        patchSurf.loadFromFullRgba(maskedPatch);
        const thumb = surfaceStore.renderThumbnailDataUrl(newSurfId);
        const bounds = patchSurf.computeContentBounds();

        const newLayer: Layer = {
          id: newId,
          name: 'Relleno IA (LaMa)',
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: cropRect.x,
          y: cropRect.y,
          width: cw,
          height: ch,
          rotation: 0,
          surfaceId: newSurfId,
          surfaceVersion: patchSurf.version,
          thumbnailUrl: thumb,
          imageDataUrl: '',
          contentBounds: bounds,
        };
        nextLayers = [...layersRef.current, newLayer];
        nextActiveId = newId;
        setActiveLayerId(newId);
        setSelectedLayerIds([newId]);
        setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
      }

      const clearDelta = clearSelectionWithDelta(selSurf);
      deltas.push(clearDelta);
      const nextSel = syncSelectionFromSurface(selSurf);

      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setDetectedObjects([]);
      pushHistory(
        'Eliminar Objeto con IA (LaMa)',
        nextLayers,
        curDoc,
        deltas,
        createSelectionSnapshot(nextSel)
      );
      if (nextActiveId !== activeLayerId) {
        setActiveLayerId(nextActiveId);
      }
      return true;
    } catch (err) {
      console.error('Error ejecutando relleno inteligente LaMa:', err);
      showAiNotice('error', formatFriendlyAiError(err));
    } finally {
      aiBusyRef.current = false;
      setAiProcessingStatus(null);
    }
  }, [
    activeLayerId,
    createSelectionSnapshot,
    docRef,
    ensureModelReadyWithConsent,
    flattenCompositeForAI,
    getSelectionSurface,
    layersRef,
    pushHistory,
    setActiveEditTarget,
    setActiveLayerId,
    setLayers,
    setMaskViewMode,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    showAiNotice,
    syncSelectionFromSurface,
  ]);

  const handleAiInpaintSelection = useCallback(async () => {
    if (aiBusyRef.current || !selectionStateRef.current.hasSelection) return;
    return runLaMaInpaintCore();
  }, [runLaMaInpaintCore]);

  const handleConvertPathToSelection = useCallback(
    (obj: VectorObject, layer?: Layer, mode: SelectionMode = 'new') => {
      const curDoc = docRef.current;
      let localPts: Point[] = [];
      if (obj.type === 'path' && obj.points && obj.points.length >= 2) {
        let pts = obj.points;
        if (obj.rotation) {
          const cx = obj.x + obj.width / 2;
          const cy = obj.y + obj.height / 2;
          pts = obj.points.map(pt => ({
            ...rotatePoint(pt.x, pt.y, cx, cy, obj.rotation),
            handleIn: pt.handleIn ? rotatePoint(pt.handleIn.x, pt.handleIn.y, cx, cy, obj.rotation) : undefined,
            handleOut: pt.handleOut ? rotatePoint(pt.handleOut.x, pt.handleOut.y, cx, cy, obj.rotation) : undefined,
          }));
        }
        localPts = sampleBezierPathToPolygon(pts, obj.closed !== false, 18);
      } else if (obj.type === 'shape' && obj.shapeType !== 'line') {
        const shapePts = convertShapeToPoints(obj);
        localPts = sampleBezierPathToPolygon(shapePts, true, 18);
      }
      if (localPts.length < 3) return;

      const lx = layer?.x || 0;
      const ly = layer?.y || 0;
      const lRot = layer?.rotation || 0;
      const lCx = lx + (layer?.width || 0) / 2;
      const lCy = ly + (layer?.height || 0) / 2;

      const docPolygon = localPts.map(pt => {
        const shifted = { x: pt.x + lx, y: pt.y + ly };
        return lRot ? rotatePoint(shifted.x, shifted.y, lCx, lCy, lRot) : shifted;
      });

      const patch = rasterizePolygonSelection(curDoc.width, curDoc.height, docPolygon, true, 0);
      if (!patch) return;

      const selSurf = getSelectionSurface();
      const delta = applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, mode);
      handleCommitSelectionChange({ delta, actionName: 'Trazado a Selección' });
    },
    [docRef, getSelectionSurface, handleCommitSelectionChange]
  );

  return {
    activeSelectionTool,
    setActiveSelectionTool,
    selectionToolSettings,
    setSelectionToolSettings,
    selectionState,
    selectionStateRef,
    selectionVersion,
    savedSelections,
    savedSelectionsRef,
    setSavedSelections,
    selectionClipboard,
    selectionClipboardRef,
    selectionClipboardIdRef,
    setSelectionClipboard,
    detectedObjects,
    setDetectedObjects,
    aiProcessingStatus,
    aiNotice,
    setAiNotice,
    aiDownloadPrompt,
    ensureModelReadyWithConsent,
    getSelectionSurface,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    handleCommitSelectionChange,
    handleSelectAll,
    handleDeselect,
    handleInvertSelection,
    handleMarqueeSelect,
    handleMagicWandSelect,
    handlePreviewModifySelection,
    handleCancelModifySelectionPreview,
    handleApplyModifySelection,
    handleSelectPixelsFromThumbnail,
    handleSelectFromTransparency,
    handleSaveSelection,
    handleLoadSelection,
    handleDeleteSavedSelection,
    transferInternal:(cut:boolean)=>transferSelection(cut,true),
    handleCopySelection,
    handleCutSelection,
    handlePasteSelection,
    handleDeleteSelectionPixels,
    handleConfirmAiDownload,
    handleCancelAiDownload,
    handleAiSelectPrompt,
    handleAiDetectObjects,
    handleAiSelectDetectedBox,
    handleAiInpaintSelection,
    handleConvertPathToSelection,
  };
}
