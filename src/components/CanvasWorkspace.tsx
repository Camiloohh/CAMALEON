import { createCanvasPort } from './canvas/canvasPort';
import { SurfaceStore as ViewStore } from '../engine/SurfaceStore';
import React, { Suspense, useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { ToolType } from '../types/editor';
import { computeCompositionGuideGeometry } from '../utils/compositionGuides';
import { isRasterBackedLayer } from '../utils/rasterBounds';
import { computeTransparencyGridMetrics, docToScreen } from '../utils/viewportTransform';
import { isLayerOrParentLocked } from '../utils/layerHitTest';
import {
  computeHandleInverseScale,
  resolveBrushCursorMode,
  resolveEyedropperCursorMode,
} from '../state/canvasInteractionMachine';
import { resolveEffectiveEditTarget } from '../state/editorMachines';
import { publishHistogram, useEditorUiSelector } from '../state/editorUiStore';
import { surfaceStore } from '../engine/SurfaceStore';
import {
  ActiveStrokeRenderInfo,
  WebGL2Compositor,
} from '../engine/WebGL2Compositor';
import { registerGpuExporterCompositor } from '../engine/gpuExporter';
import {
  CompositorQualityMode,
  surfaceDirtyRectToDocRect,
} from '../engine/compositorCache';
import { emitCursorPosition } from '../engine/cursorBus';
import {
  isLayerOrParentHiddenInList,
  resolveCanvasCursorClass,
} from './canvas/canvasHelpers';
import { CanvasWorkspaceProps } from './canvas/types';
import { useCanvasViewport } from './canvas/useCanvasViewport';
import { useSelectionOverlayController } from './canvas/useSelectionOverlayController';
import { useBrushPaintEngine } from './canvas/useBrushPaintEngine';
import { useTransformSystem } from './canvas/useTransformSystem';
import { useCanvasPointerHandlers } from './canvas/useCanvasPointerHandlers';
import { CanvasRulers } from './canvas/CanvasRulers';
import { CanvasGuidesAndOverlays } from './canvas/CanvasGuidesAndOverlays';
import { CanvasBoundingBox } from './canvas/CanvasBoundingBox';
import { CanvasCropOverlay } from './canvas/CanvasCropOverlay';
import { CanvasStatusAndCursors } from './canvas/CanvasStatusAndCursors';
import { SplitCompareOverlay } from './Modals/SplitCompareOverlay';
import { buildSvgColorMatrixValues } from '../utils/colorManagement/colorProofing';
import { Check, RotateCcw, Upload } from 'lucide-react';

const GradientCanvasOverlay = React.lazy(() =>
  import('./canvas/GradientCanvasOverlay').then(m => ({ default: m.GradientCanvasOverlay }))
);
const MotionBlurCenterOverlay = React.lazy(() =>
  import('./canvas/MotionBlurCenterOverlay').then(m => ({ default: m.MotionBlurCenterOverlay }))
);
const CreativeFilterOverlay = React.lazy(() =>
  import('./canvas/CreativeFilterOverlay').then(m => ({ default: m.CreativeFilterOverlay }))
);
const LiquifyCanvasOverlay = React.lazy(() =>
  import('./canvas/LiquifyWorkspaceOverlay').then(m => ({ default: m.LiquifyCanvasOverlay }))
);
const LiquifyFloatingPalette = React.lazy(() =>
  import('./canvas/LiquifyWorkspaceOverlay').then(m => ({ default: m.LiquifyFloatingPalette }))
);
const BrushQuickHud = React.lazy(() =>
  import('./canvas/BrushQuickHud').then(m => ({ default: m.BrushQuickHud }))
);

export { getCssGradientString } from './canvas/canvasHelpers';
export type {
  TransformedElement,
  RasterCommitPayload,
  MaskCommitPayload,
  EyedropperSampleDetail,
} from './canvas/types';

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = React.memo(({
  canvasPort,
  document,
  layers,
  activeLayerId,
  selectedLayerIds,
  onSelectLayers,
  onSelectLayer,
  isBboxFocusStickyRef,
  onAltDuplicateElements,
  activeTool,
  onSelectTool,
  toolSettings,
  onUpdateToolSettings,
  activeShape,
  onImportImage,
  onImportFiles,
  onCommitRasterChange,
  onAddVectorObject,
  onUpdateVectorObject,
  onBatchUpdateElements,
  onDeleteVectorObject,
  selectedVectorObjectId,
  onSelectVectorObject,
  onSampleColor,
  colorView,
  eyedropperTarget = 'composited',
  compositeCanvasRef,
  fitOnMount,
  cropBox,
  onUpdateCropBox,
  onApplyCrop,
  onCancelCrop,
  mirror,
  onUpdateMirror,
  freeTransform,
  onUpdateFreeTransform,
  onCommitHistory,
  onRequestRasterizeConfirm,
  generalPreferences,
  themeConfig,
  snapConfig,
  onUpdateSnapConfig,
  activeBrushPreset,
  activeEditTarget = 'layer',
  maskForegroundColor = '#000000',
  maskBackgroundColor = '#ffffff',
  maskViewMode = 'normal',
  onExitMaskPreview,
  onCommitMaskChange,
  onCommitFilterMaskChange,
  isModalOpen = false,
  selectionState,
  selectionToolSettings,
  selectionVersion = 0,
  onCommitSelectionChange,
  extraKeepSurfaceIds = [],
  viewRotation = 0,
  viewFlipH = false,
  viewFlipV = false,
  onViewRotationChange,
  onToggleFlipView,
  onToggleFlipViewVertical,
  onResetViewTransform,
  detectedObjects = [],
  aiProcessingStatus = null,
  aiNotice = null,
  onDismissAiNotice,
  onAiSelectPrompt,
  onAiSelectDetectedBox,
  onMarqueeSelect,
  onMagicWandSelect,
  onRendererBackendChange,
  gradientSettings,
  onUpdateGradientSettings,
  onAddGradientLayer,
  onUpdateGradientLayer,
  onApplyGradientToTargetSurface,
  onApplyGradientTool,
  onResetGradientTool,
  cloneSourceAnchor,
  onChangeCloneSourceAnchor,
  onAddGuide,
  onUpdateGuide,
  onRemoveGuide,
  onNotifyRetouch,
  externalLayerOverrides,
  externalLayerOverridesVersion,
  activeMotionBlurOverlay,
  activeCreativeOverlay,
  activeLiquifySession,
  onLiquifyStrokeStart,
  onLiquifyDab,
  onLiquifyStrokeEnd,
  onLiquifyChangeTool,
  onLiquifyUpdateBrush,
  onLiquifyUpdateData,
  onLiquifyToggleMeshGrid,
  onLiquifyToggleCompare,
  onLiquifyUndoStroke,
  onLiquifyResetDistortion,
  onLiquifyClearFreeze,
  onLiquifyApply,
  onLiquifyCancel,
  onUndo,
  onWebGLContextLostChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const compositorRef = useRef<WebGL2Compositor | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const artboardRef = useRef<HTMLDivElement>(null);

  // Inline text editing state
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState<string>('');
  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Shared drawing state bridged across viewport, selection, brush & pointer hooks
  const [isDrawing, setIsDrawing] = useState(false);
  const isDrawingRef = useRef(false);
  const strokeTargetTypeRef = useRef<'layer' | 'mask' | 'filter-mask' | 'selection'>('layer');
  const nudgePendingRef = useRef<boolean>(false);
  const [isFileDragActive, setIsFileDragActive] = useState(false);
  const dragFileDepthRef = useRef(0);
  const [brushQuickHudPos, setBrushQuickHudPos] = useState<{ x: number; y: number } | null>(null);
  const [isBrushHudHovered, setIsBrushHudHovered] = useState(false);

  // Latest prop refs for zero-stale closures
  const docRef = useRef(document);
  docRef.current = document;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const activeLayerIdRef = useRef(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const maskViewModeRef = useRef(maskViewMode);
  maskViewModeRef.current = maskViewMode;
  const editingTextIdRef = useRef(editingTextId);
  editingTextIdRef.current = editingTextId;
  const commitInlineTextEdit = useCallback(() => {
    if (!editingTextIdRef.current) return;
    editingTextIdRef.current = null;
    setEditingTextId(null);
    onCommitHistory?.('Editar Texto');
  }, [onCommitHistory]);
  const freeTransformRef = useRef(freeTransform);
  freeTransformRef.current = freeTransform;
  const toolSettingsRef = useRef(toolSettings);
  toolSettingsRef.current = toolSettings;
  const mirrorRef = useRef(mirror);
  mirrorRef.current = mirror;
  const activeBrushPresetRef = useRef(activeBrushPreset);
  activeBrushPresetRef.current = activeBrushPreset;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const selectionStateRef = useRef(selectionState);
  selectionStateRef.current = selectionState;
  const selectionToolSettingsRef = useRef(selectionToolSettings);
  selectionToolSettingsRef.current = selectionToolSettings;
  const extraKeepSurfaceIdsRef = useRef(extraKeepSurfaceIds);
  extraKeepSurfaceIdsRef.current = extraKeepSurfaceIds;
  const onCommitSelectionChangeRef = useRef(onCommitSelectionChange);
  onCommitSelectionChangeRef.current = onCommitSelectionChange;
  const onRendererBackendChangeRef = useRef(onRendererBackendChange);
  onRendererBackendChangeRef.current = onRendererBackendChange;
  const colorViewRef = useRef(colorView);
  colorViewRef.current = colorView;
  const eyedropperTargetRef = useRef(eyedropperTarget);
  eyedropperTargetRef.current = eyedropperTarget;
  const externalLayerOverridesRef = useRef(externalLayerOverrides);
  externalLayerOverridesRef.current = externalLayerOverrides;

  const activeLayer = layers.find(l => l.id === activeLayerId);
  const isActiveLayerLocked = isLayerOrParentLocked(layers, activeLayer);
  const effectiveEditTarget = resolveEffectiveEditTarget(activeEditTarget, activeLayer);
  const lineAnchorRef = useRef<{ x: number; y: number; pressure?: number } | null>(null);
  useEffect(() => {
    lineAnchorRef.current = null;
  }, [activeTool, activeLayerId, effectiveEditTarget, document]);
  const effectiveEditTargetRef = useRef(effectiveEditTarget);
  effectiveEditTargetRef.current = effectiveEditTarget;
  const isEditingMaskActive = effectiveEditTarget === 'mask' && Boolean(activeLayer?.mask);
  const isEditingFilterMaskActive =
    effectiveEditTarget === 'filter-mask' && Boolean(activeLayer?.smartFiltersMask);

  const isLayerOrParentHidden = useCallback(
    (l?: (typeof layers)[number] | null) => isLayerOrParentHiddenInList(layers, l),
    [layers]
  );

  // Bridge refs to break circular dependencies cleanly between composed hooks
  const drawMarchingAntsBridgeRef = useRef<(() => void) | null>(null);
  const scheduleCompositorRenderBridgeRef = useRef<
    (previewScale?: number, qualityMode?: CompositorQualityMode) => void
  >(() => {});
  const renderCompositorNowBridgeRef = useRef<
    (previewScale?: number, qualityMode?: CompositorQualityMode) => void
  >(() => {});
  const refreshMarchingAntsBridgeRef = useRef<() => void>(() => {});
  const windowBlurResetBridgeRef = useRef<() => void>(() => {});

  const scheduleCompositorRenderStable = useCallback(
    (previewScale?: number, qualityMode?: CompositorQualityMode) => {
      scheduleCompositorRenderBridgeRef.current(previewScale, qualityMode);
    },
    []
  );
  const renderCompositorNowStable = useCallback(
    (previewScale?: number, qualityMode?: CompositorQualityMode) => {
      renderCompositorNowBridgeRef.current(previewScale, qualityMode);
    },
    []
  );
  const refreshMarchingAntsStable = useCallback(() => {
    refreshMarchingAntsBridgeRef.current();
  }, []);

  const abortTouchStrokeBridgeRef = useRef<(() => void) | null>(null);
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;
  const onWebGLContextLostChangeRef = useRef(onWebGLContextLostChange);
  onWebGLContextLostChangeRef.current = onWebGLContextLostChange;

  const zoom = useEditorUiSelector(s => s.settledZoom);
  const isSliderAdjusting = useEditorUiSelector(s => s.isSliderAdjusting);

  // 1. Viewport Manager (pan, zoom, view rotation/flip, rulers, space/alt/capslock, multi-touch)
  const viewport = useCanvasViewport({
    fitOnMount,
    containerRef,
    backdropRef,
    artboardRef,
    docRef,
    document,
    activeTool,
    viewRotation,
    viewFlipH,
    viewFlipV,
    onViewRotationChange,
    renderCompositorNow: renderCompositorNowStable,
    scheduleCompositorRender: scheduleCompositorRenderStable,
    drawMarchingAntsNowRef: drawMarchingAntsBridgeRef,
    onWindowBlurReset: () => windowBlurResetBridgeRef.current(),
    onTwoFingerUndo: () => onUndoRef.current?.(),
    onAbortTouchStroke: () => abortTouchStrokeBridgeRef.current?.(),
  });

  // 2. Selection Overlay Controller (marching ants, lassos, magnetic live-wire, AI box, contour drag)
  const selectionCtrl = useSelectionOverlayController({
    docRef,
    document,
    layers,
    activeTool,
    pan: viewport.pan,
    zoom,
    viewRotation,
    viewFlipH,
    viewFlipV,
    workspaceSize: viewport.workspaceSize,
    panRef: viewport.panRef,
    zoomRef: viewport.zoomRef,
    viewRotationRef: viewport.viewRotationRef,
    viewFlipHRef: viewport.viewFlipHRef,
    viewFlipVRef: viewport.viewFlipVRef,
    workspaceSizeRef: viewport.workspaceSizeRef,
    selectionState,
    selectionVersion,
    selectionStateRef,
    selectionToolSettingsRef,
    onCommitSelectionChangeRef,
    isModalOpen,
    isDrawingRef,
    strokeTargetTypeRef,
    docToScreen,
  });

  drawMarchingAntsBridgeRef.current = () => selectionCtrl.drawMarchingAntsNowRef.current?.();
  refreshMarchingAntsBridgeRef.current = selectionCtrl.refreshMarchingAntsPolylines;

  // Dynamic cursor state derived from canonical interaction state machine
  const eyedropperCursorMode = resolveEyedropperCursorMode({
    activeTool,
    isAltPressed: viewport.isAltPressed,
    isDrawing,
    capsLockActive: viewport.capsLockActive,
    isPanning: viewport.isPanning,
    isSpacePressed: viewport.isSpacePressedRef.current,
  });
  const brushCursorMode = resolveBrushCursorMode({
    activeTool,
    capsLockActive: viewport.capsLockActive,
    isPanning: viewport.isPanning,
    isSpacePressed: viewport.isSpacePressedRef.current,
    isAltPressed: viewport.isAltPressed,
    isDrawing,
    isLayerLocked: isActiveLayerLocked,
  });
  const isBrushCircleActive = brushCursorMode === 'circle' && !isBrushHudHovered;
  const effectiveActiveTool: ToolType = eyedropperCursorMode !== 'none' ? 'eyedropper' : activeTool;
  const activeCursorMode = eyedropperCursorMode !== 'none' ? eyedropperCursorMode : brushCursorMode;
  const uiInvScale = computeHandleInverseScale(zoom);

  // 3. Brush Paint Engine (tiled strokes, custom tips, eyedropper readback, DOM cursor overlays)
  const brushEngine = useBrushPaintEngine({
    containerRef,
    getContainerRect: viewport.getContainerRect,
    compositorRef,
    docRef,
    activeTool,
    activeToolRef,
    toolSettings,
    toolSettingsRef,
    selectionToolSettings,
    selectionToolSettingsRef,
    activeBrushPreset,
    activeBrushPresetRef,
    mirrorRef,
    zoom,
    zoomRef: viewport.zoomRef,
    isEditingMaskActive,
    isEditingFilterMaskActive,
    maskForegroundColor,
    isBrushCircleActive,
    eyedropperCursorMode,
    renderCompositorNow: renderCompositorNowStable,
    refreshMarchingAntsPolylines: refreshMarchingAntsStable,
    lastAntsStrokeRefreshRef: selectionCtrl.lastAntsStrokeRefreshRef,
    isDrawing,
    setIsDrawing,
    isDrawingRef,
    strokeTargetTypeRef,
    activeLayerIdRef,
    eyedropperTargetRef,
  });

  // 4. Transform System (bounding box, joint transform, smart guides, arrow-key nudging, direct-select anchor edit)
  const transformSys = useTransformSystem({
    document,
    docRef,
    layers,
    layersRef,
    activeLayerId,
    activeLayer,
    selectedLayerIds,
    selectedVectorObjectId,
    activeTool,
    activeToolRef,
    isEditingMaskActive,
    isEditingFilterMaskActive,
    isLayerOrParentHidden,
    freeTransform,
    freeTransformRef,
    editingTextIdRef,
    isDrawingRef,
    snapConfig,
    isModalOpen,
    cropBox,
    panRef: viewport.panRef,
    startPanRef: viewport.startPanRef,
    setIsPanning: viewport.setIsPanning,
    getDocCoords: viewport.getDocCoords,
    scheduleCompositorRender: scheduleCompositorRenderStable,
    onBatchUpdateElements,
    onUpdateVectorObject,
    onDeleteVectorObject,
    onSelectVectorObject,
    onUpdateFreeTransform,
    selectionStateRef,
    onCommitSelectionChangeRef,
    cachedAntsPolylinesRef: selectionCtrl.cachedAntsPolylinesRef,
    drawMarchingAntsNowRef: selectionCtrl.drawMarchingAntsNowRef,
    externalLayerOverridesRef,
  });

  windowBlurResetBridgeRef.current = () => {
    brushEngine.liveSampledColorRef.current = null;
    brushEngine.updatePointerOverlaysDom();
  };

  // ---------- COMPOSITOR RENDER SCHEDULING ----------
  const compositorRafRef = useRef<number | null>(null);
  const pendingPreviewScaleRef = useRef<number>(1);
  const pendingQualityModeRef = useRef<CompositorQualityMode>('settled');

  const precisionView=useRef<{doc:typeof document;layers:typeof layers;store:ViewStore;flat:typeof layers}|null>(null);
  const renderCompositorNow = useCallback(
    (previewScaleOverride?: number, qualityModeOverride?: CompositorQualityMode) => {
      const comp = compositorRef.current;
      if (!comp) return;
      const doc = docRef.current;
      const ws = viewport.workspaceSizeRef.current;
      const pScale = previewScaleOverride ?? pendingPreviewScaleRef.current;
      const qMode = qualityModeOverride ?? pendingQualityModeRef.current;
      const maskPreviewLayerId =
        maskViewModeRef.current === 'grayscale-preview' ? activeLayerIdRef.current : null;

      let activeStrokeInfo: ActiveStrokeRenderInfo | null = null;
      const curSession = brushEngine.brushSessionRef.current;
      const curTargetType = strokeTargetTypeRef.current;
      const curStrokeLayer = brushEngine.strokeLayerRef.current;
      const curStrokeRect = brushEngine.strokeLayerRectRef.current;
      if (
        isDrawingRef.current &&
        curSession &&
        curStrokeLayer &&
        curStrokeRect &&
        curTargetType !== 'selection'
      ) {
        const frameSurfDirty = curSession.consumeFrameDirtyRect();
        const strokeSurfDirty = curSession.getStrokeDirtyRect();
        const effLayerRect = {
          x: curStrokeRect.x,
          y: curStrokeRect.y,
          width: curStrokeRect.width,
          height: curStrokeRect.height,
          rotation: curStrokeRect.rotation,
        };
        activeStrokeInfo = {
          strokeId: curSession.strokeId,
          layerId: curStrokeLayer.id,
          surfaceId: curSession.surface.id,
          mode:
            curTargetType === 'mask' || curTargetType === 'filter-mask'
              ? 'mask'
              : curSession.mode === 'eraser'
              ? 'eraser'
              : 'brush',
          frameDirtyDocRect: frameSurfDirty
            ? surfaceDirtyRectToDocRect(
                frameSurfDirty,
                effLayerRect,
                curSession.surface.width,
                curSession.surface.height
              )
            : null,
          strokeDirtyDocRect: strokeSurfDirty
            ? surfaceDirtyRectToDocRect(
                strokeSurfDirty,
                effLayerRect,
                curSession.surface.width,
                curSession.surface.height
              )
            : null,
          isActive: true,
        };
      }

      const overrides=transformSys.buildEffectiveOverrides();
      const view=precisionView.current;
      const native=view && view.doc===doc && view.layers===layersRef.current && !activeStrokeInfo &&
        !maskPreviewLayerId && !overrides?.size ? view:null;
      comp.render({
        document: doc,
        layers: native?.flat??layersRef.current,
        surfaceStore:native?.store??surfaceStore,
        pan: viewport.panRef.current,
        zoom: viewport.zoomRef.current,
        viewRotation: viewport.viewRotationRef.current,
        viewFlipH: viewport.viewFlipHRef.current,
        viewFlipV: viewport.viewFlipVRef.current,
        viewportWidth: Math.max(1, ws.width),
        viewportHeight: Math.max(1, ws.height),
        dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        previewScale: pScale,
        qualityMode: qMode,
        activeLayerId: activeLayerIdRef.current,
        activeStroke: activeStrokeInfo,
        maskPreviewLayerId,
        maskPreviewTarget:
          effectiveEditTargetRef.current === 'filter-mask' ? 'filter-mask' : 'mask',
        transformOverrides: overrides,
        colorView: colorViewRef.current,
      });
    },
    [
      brushEngine.brushSessionRef,
      brushEngine.strokeLayerRectRef,
      brushEngine.strokeLayerRef,
      transformSys,
      viewport.panRef,
      viewport.viewFlipHRef,
      viewport.viewFlipVRef,
      viewport.viewRotationRef,
      viewport.workspaceSizeRef,
      viewport.zoomRef,
    ]
  );

  const scheduleCompositorRender = useCallback(
    (previewScale = 1, qualityMode?: CompositorQualityMode) => {
      pendingPreviewScaleRef.current = previewScale;
      pendingQualityModeRef.current =
        qualityMode ?? (previewScale < 0.999 ? 'interactive' : 'settled');
      if (compositorRafRef.current !== null) return;
      compositorRafRef.current = window.requestAnimationFrame(() => {
        compositorRafRef.current = null;
        renderCompositorNow();
      });
    },
    [renderCompositorNow]
  );

  // Preserve detail up to 100% zoom, with a bounded display buffer on large canvases.
  const previewScale = Math.min(1, Math.max(zoom, 2048 / Math.max(document.width, document.height)),
    Math.sqrt(8388608 / (document.width * document.height)));
  // WebGL still owns navigation and overlays. Only the display proxy is
  // quantized, after linear blending and document exposure.
  useEffect(()=>{
    precisionView.current=null;
    if(document.bitDepth!==16&&document.bitDepth!==32)return;
    const abort=new AbortController();
    const timer=window.setTimeout(async()=>{
      try{
        const {renderPreview}=await import('../engine/linearComposite');
        const scale=previewScale;
        const w=Math.max(1,Math.round(document.width*scale)),h=Math.max(1,Math.round(document.height*scale));
        const pixels=await renderPreview(document,layers,surfaceStore,{width:w,height:h,signal:abort.signal});
        if(abort.signal.aborted)return;
        const store=new ViewStore();
        const id='hdr_'+crypto.randomUUID();
        const surface=store.create(id,w,h,[0,0,0,0]);
        surface.loadFromFullRgba(pixels);
        precisionView.current={doc:document,layers,store,flat:[{id,name:'HDR',type:'raster',surfaceId:id,
          surfaceVersion:surface.version,visible:true,opacity:1,locked:true,blendMode:'normal',
          x:0,y:0,width:document.width,height:document.height}]};
        scheduleCompositorRenderBridgeRef.current?.();
      }catch(err){if(!abort.signal.aborted)console.error('Vista HDR',err);}
    },24);
    return ()=>{abort.abort();window.clearTimeout(timer);};
  },[document,layers,previewScale]);

  renderCompositorNowBridgeRef.current = renderCompositorNow;
  scheduleCompositorRenderBridgeRef.current = scheduleCompositorRender;

  // Mount WebGL2Compositor once & expose read-only test metrics hook
  useEffect(() => {
    const canvas = webglCanvasRef.current;
    if (!canvas) return;
    const comp = new WebGL2Compositor(canvas, {
      onContextLostChange: lost => {
        onWebGLContextLostChangeRef.current?.(lost);
      },
    });
    compositorRef.current = comp;
    registerGpuExporterCompositor(comp);
    onRendererBackendChangeRef.current?.(
      comp.isWebGL2Available() ? 'webgl2' : 'canvas2d-fallback'
    );

    window.__CAMALEON_ENGINE_METRICS__ = () => ({
      compositor: comp.getStats(),
      surfaceStore: surfaceStore.getStats(),
    });

    renderCompositorNowBridgeRef.current(1, 'settled');

    return () => {
      if (compositorRafRef.current !== null) {
        cancelAnimationFrame(compositorRafRef.current);
        compositorRafRef.current = null;
      }
      registerGpuExporterCompositor(null);
      comp.releaseAllGpuResources();
      compositorRef.current = null;
      if (window.__CAMALEON_ENGINE_METRICS__) {
        delete window.__CAMALEON_ENGINE_METRICS__;
      }
    };
  }, []);

  // Re-render WebGL2Compositor on scene or settled external viewport changes (without overwriting active gesture refs)
  useEffect(() => {
    const isViewportOrTransformBusy =
      viewport.isGestureBusy ||
      Boolean(transformSys.transformDragRef.current || transformSys.rotateDragRef.current);
    if (viewport.isGestureBusy) return;
    scheduleCompositorRenderStable(
      isViewportOrTransformBusy ? pendingPreviewScaleRef.current : 1,
      isViewportOrTransformBusy ? 'interactive' : 'settled'
    );
  }, [
    document,
    layers,
    viewport.pan,
    zoom,
    viewRotation,
    viewFlipH,
    viewFlipV,
    viewport.workspaceSize,
    viewport.isGestureBusy,
    maskViewMode,
    activeLayerId,
    freeTransform,
    editingTextId,
    colorView,
    externalLayerOverrides,
    externalLayerOverridesVersion,
    scheduleCompositorRenderStable,
    transformSys.transformDragRef,
    transformSys.rotateDragRef,
  ]);

  // Hydrate legacy imageDataUrl layers / masks & prune unused GPU textures
  useEffect(() => {
    const activeSurfaceIds = new Set<string>();
    const activeLayerIds = new Set<string>();

    for (const l of layers) {
      activeLayerIds.add(l.id);
      const pendingOv = transformSys.transformOverridesRef.current.get(l.id);
      if (pendingOv?.surfaceId) {
        if (l.surfaceId === pendingOv.surfaceId) {
          transformSys.transformOverridesRef.current.delete(l.id);
        } else {
          activeSurfaceIds.add(pendingOv.surfaceId);
        }
      }
      if (pendingOv?.mask?.surfaceId) {
        if (l.mask?.surfaceId === pendingOv.mask.surfaceId) {
          transformSys.transformOverridesRef.current.delete(l.id);
        } else {
          activeSurfaceIds.add(pendingOv.mask.surfaceId);
        }
      }
      if (pendingOv?.filterMask?.surfaceId) {
        if (l.smartFiltersMask?.surfaceId === pendingOv.filterMask.surfaceId) {
          transformSys.transformOverridesRef.current.delete(l.id);
        } else {
          activeSurfaceIds.add(pendingOv.filterMask.surfaceId);
        }
      }

      const layerSurfId = l.surfaceId || `layer_${l.id}`;
      if (isRasterBackedLayer(l)) {
        activeSurfaceIds.add(layerSurfId);
        const lW = Math.max(1, Math.round(l.width || document.width));
        const lH = Math.max(1, Math.round(l.height || document.height));
        const existingSurf = surfaceStore.get(layerSurfId);
        const effUrl =
          l.imageDataUrl ||
          (l.type === 'smart_object' ? l.smartObjectData?.originalImageDataUrl : undefined);
        const docSpace = document.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
        const cacheKey = transformSys.getRasterBoundsCacheKey(l, existingSurf);
        if (!existingSurf && effUrl) {
          surfaceStore.ensureFromDataUrl(
            layerSurfId,
            lW,
            lH,
            effUrl,
            [0, 0, 0, 0],
            surf => {
              const bounds = surf.computeContentBounds();
              transformSys.rasterBoundsMapRef.current.set(
                transformSys.getRasterBoundsCacheKey(l, surf),
                bounds
              );
              transformSys.setRasterBoundsVersion(v => v + 1);
              scheduleCompositorRender(1);
            },
            docSpace
          );
        } else if (
          existingSurf &&
          l.contentBounds === undefined &&
          !transformSys.rasterBoundsMapRef.current.has(cacheKey)
        ) {
          const bounds = existingSurf.computeContentBounds();
          transformSys.rasterBoundsMapRef.current.set(cacheKey, bounds);
          transformSys.setRasterBoundsVersion(v => v + 1);
        } else if (l.contentBounds !== undefined) {
          transformSys.rasterBoundsMapRef.current.set(cacheKey, l.contentBounds);
        }
      }

      if (l.mask) {
        const mSurfId = l.mask.surfaceId || `mask_${l.id}`;
        activeSurfaceIds.add(mSurfId);
        if (!surfaceStore.get(mSurfId) && l.mask.imageDataUrl) {
          const bgVal = l.mask.backgroundValue ?? 255;
          surfaceStore.ensureFromDataUrl(
            mSurfId,
            Math.max(1, Math.round(l.mask.width || document.width)),
            Math.max(1, Math.round(l.mask.height || document.height)),
            l.mask.imageDataUrl,
            [bgVal, bgVal, bgVal, 255],
            () => scheduleCompositorRender(1),
            document.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
            1
          );
        }
      }

      if (l.smartFiltersMask) {
        const fmSurfId = l.smartFiltersMask.surfaceId || `fmask_${l.id}`;
        activeSurfaceIds.add(fmSurfId);
        if (!surfaceStore.get(fmSurfId) && l.smartFiltersMask.imageDataUrl) {
          const bgVal = l.smartFiltersMask.backgroundValue ?? 255;
          surfaceStore.ensureFromDataUrl(
            fmSurfId,
            Math.max(1, Math.round(l.smartFiltersMask.width || document.width)),
            Math.max(1, Math.round(l.smartFiltersMask.height || document.height)),
            l.smartFiltersMask.imageDataUrl,
            [bgVal, bgVal, bgVal, 255],
            () => scheduleCompositorRender(1),
            document.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
            1
          );
        }
      }
    }

    if (selectionState?.surfaceId) activeSurfaceIds.add(selectionState.surfaceId);
    if (freeTransform?.cutoutSurfaceId) activeSurfaceIds.add(freeTransform.cutoutSurfaceId);
    if (freeTransform?.baseSurfaceId) activeSurfaceIds.add(freeTransform.baseSurfaceId);
    if (freeTransform?.origLayerSurfaceId) activeSurfaceIds.add(freeTransform.origLayerSurfaceId);
    for (const extraId of extraKeepSurfaceIds) {
      if (extraId) activeSurfaceIds.add(extraId);
    }

    compositorRef.current?.pruneUnusedTextures(activeSurfaceIds, activeLayerIds);
  }, [
    layers,
    document.width,
    document.height,
    document.colorSpace,
    scheduleCompositorRender,
    selectionState?.surfaceId,
    freeTransform?.cutoutSurfaceId,
    freeTransform?.baseSurfaceId,
    freeTransform?.origLayerSurfaceId,
    extraKeepSurfaceIds,
    transformSys,
  ]);

  // Throttled live histogram computation when active layer is an adjustment layer (deferred while dragging sliders)
  const histogramTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (activeLayer?.type !== 'adjustment' || isSliderAdjusting) {
      if (histogramTimerRef.current !== null) {
        window.clearTimeout(histogramTimerRef.current);
        histogramTimerRef.current = null;
      }
      return;
    }
    if (histogramTimerRef.current !== null) window.clearTimeout(histogramTimerRef.current);
    histogramTimerRef.current = window.setTimeout(() => {
      histogramTimerRef.current = null;
      const hist = compositorRef.current?.computePreviewHistogram();
      if (hist) publishHistogram(hist);
    }, 140);
    return () => {
      if (histogramTimerRef.current !== null) window.clearTimeout(histogramTimerRef.current);
    };
  }, [activeLayer?.id, activeLayer?.type, activeLayer?.adjustmentData, layers, isSliderAdjusting]);

  // Auto-focus inline text editor when entering editing mode
  useEffect(() => {
    if (editingTextId && inlineTextareaRef.current) {
      inlineTextareaRef.current.focus();
      const len = inlineTextareaRef.current.value.length;
      inlineTextareaRef.current.setSelectionRange(len, len);
    }
  }, [editingTextId]);

  // Flush pending arrow-nudge history on unmount
  useEffect(() => {
    return () => {
      if (nudgePendingRef.current) {
        nudgePendingRef.current = false;
      }
    };
  }, []);

  // 5. Pointer Event Orchestrator
  const pointerHandlers = useCanvasPointerHandlers({
    containerRef,
    document,
    layers,
    activeLayerId,
    activeLayer,
    selectedLayerIds,
    selectedVectorObjectId,
    activeTool,
    onSelectTool,
    activeShape,
    toolSettings,
    cropBox,
    freeTransform,
    snapConfig,
    mirror,
    isEditingMaskActive,
    isEditingFilterMaskActive,
    maskForegroundColor,
    maskBackgroundColor,
    isLayerOrParentHidden,
    effectiveLayerIds: transformSys.effectiveLayerIds,
    selectionBox: transformSys.selectionBox,
    selectionState,
    selectionToolSettingsRef,
    getDocCoords: viewport.getDocCoords,
    getDocCoordsFromClient: viewport.getDocCoordsFromClient,
    getContainerRect: viewport.getContainerRect,
    startRotateViewGesture: viewport.startRotateViewGesture,
    handleZoomClick: viewport.handleZoomClick,
    panRef: viewport.panRef,
    setPan: viewport.setPan,
    zoomRef: viewport.zoomRef,
    startPanRef: viewport.startPanRef,
    isPanning: viewport.isPanning,
    setIsPanning: viewport.setIsPanning,
    isPanningRef: viewport.isPanningRef,
    isSpacePressedRef: viewport.isSpacePressedRef,
    isAltPressedRef: viewport.isAltPressedRef,
    setIsAltPressed: viewport.setIsAltPressed,
    mouseScreenPosRef: brushEngine.mouseScreenPosRef,
    isDrawing,
    setIsDrawing,
    isDrawingRef,
    strokeTargetTypeRef,
    brushSessionRef: brushEngine.brushSessionRef,
    retouchSessionRef: brushEngine.retouchSessionRef,
    retouchAlignedOffsetRef: brushEngine.retouchAlignedOffsetRef,
    strokeSelectionBrushModeRef: brushEngine.strokeSelectionBrushModeRef,
    pendingSelectionClearDeltaRef: brushEngine.pendingSelectionClearDeltaRef,
    strokeLayerRef: brushEngine.strokeLayerRef,
    strokeLayerRectRef: brushEngine.strokeLayerRectRef,
    pendingExpandedRectRef: brushEngine.pendingExpandedRectRef,
    expandCounterRef: brushEngine.expandCounterRef,
    strokeModeRef: brushEngine.strokeModeRef,
    stabilizedPtRef: brushEngine.stabilizedPtRef,
    curveMidPtRef: brushEngine.curveMidPtRef,
    lineAnchorRef,
    lastRawPtRef: brushEngine.lastRawPtRef,
    carryDistRef: brushEngine.carryDistRef,
    dabCountRef: brushEngine.dabCountRef,
    pendingStrokeDocPtsRef: brushEngine.pendingStrokeDocPtsRef,
    strokeRafRef: brushEngine.strokeRafRef,
    buildRetouchSourceSnapshot: brushEngine.buildRetouchSourceSnapshot,
    stampInitialDabOnSession: brushEngine.stampInitialDabOnSession,
    stampInitialRetouchDab: brushEngine.stampInitialRetouchDab,
    processStrokePoints: brushEngine.processStrokePoints,
    processRetouchStrokePoints: brushEngine.processRetouchStrokePoints,
    scheduleStrokeFlush: brushEngine.scheduleStrokeFlush,
    isEyedropperSampling: brushEngine.isEyedropperSampling,
    setIsEyedropperSampling: brushEngine.setIsEyedropperSampling,
    isEyedropperSamplingRef: brushEngine.isEyedropperSamplingRef,
    liveSampledColorRef: brushEngine.liveSampledColorRef,
    sampleColorAtDocCoords: brushEngine.sampleColorAtDocCoords,
    sampleColorDetailAtDocCoords: brushEngine.sampleColorDetailAtDocCoords,
    syncCursorTransformNow: brushEngine.syncCursorTransformNow,
    updatePointerOverlaysDom: brushEngine.updatePointerOverlaysDom,
    schedulePointerOverlaysUpdate: brushEngine.schedulePointerOverlaysUpdate,
    cachedAntsPolylinesRef: selectionCtrl.cachedAntsPolylinesRef,
    drawMarchingAntsNow: selectionCtrl.drawMarchingAntsNow,
    refreshMarchingAntsPolylines: selectionCtrl.refreshMarchingAntsPolylines,
    lastAntsStrokeRefreshRef: selectionCtrl.lastAntsStrokeRefreshRef,
    setLiveSelectionBrushActive: selectionCtrl.setLiveSelectionBrushActive,
    contourDragRef: selectionCtrl.contourDragRef,
    isContourDragging: selectionCtrl.isContourDragging,
    setIsContourDragging: selectionCtrl.setIsContourDragging,
    lassoDragRef: selectionCtrl.lassoDragRef,
    lassoPreviewPoints: selectionCtrl.lassoPreviewPoints,
    setLassoPreviewPoints: selectionCtrl.setLassoPreviewPoints,
    polyLassoState: selectionCtrl.polyLassoState,
    setPolyLassoState: selectionCtrl.setPolyLassoState,
    setPolyHoverPt: selectionCtrl.setPolyHoverPt,
    magneticState: selectionCtrl.magneticState,
    setMagneticState: selectionCtrl.setMagneticState,
    setMagneticPreviewSeg: selectionCtrl.setMagneticPreviewSeg,
    aiBoxDragRef: selectionCtrl.aiBoxDragRef,
    setAiBoxPreview: selectionCtrl.setAiBoxPreview,
    marqueeDragRef: selectionCtrl.marqueeDragRef,
    marqueePreview: selectionCtrl.marqueePreview,
    setMarqueePreview: selectionCtrl.setMarqueePreview,
    getEffectiveSelectionMode: selectionCtrl.getEffectiveSelectionMode,
    commitPolygonSelection: selectionCtrl.commitPolygonSelection,
    snapDocPtToEdge: selectionCtrl.snapDocPtToEdge,
    computeLiveWireDocSegment: selectionCtrl.computeLiveWireDocSegment,
    hasFreshMagneticEdgeMap: selectionCtrl.hasFreshMagneticEdgeMap,
    ensureMagneticEdgeMap: selectionCtrl.ensureMagneticEdgeMap,
    bboxDivRef: transformSys.bboxDivRef,
    bboxDimTextRef: transformSys.bboxDimTextRef,
    bboxRotTextRef: transformSys.bboxRotTextRef,
    cornerHandlesWrapperRef: transformSys.cornerHandlesWrapperRef,
    rasterBoundsMapRef: transformSys.rasterBoundsMapRef,
    setRasterBoundsVersion: transformSys.setRasterBoundsVersion,
    getRasterBoundsCacheKey: transformSys.getRasterBoundsCacheKey,
    getEffectiveRasterBounds: transformSys.getEffectiveRasterBounds,
    transformOverridesRef: transformSys.transformOverridesRef,
    pendingDragCommitRef: transformSys.pendingDragCommitRef,
    lastSnapSigRef: transformSys.lastSnapSigRef,
    selectedPointIndex: transformSys.selectedPointIndex,
    setSelectedPointIndex: transformSys.setSelectedPointIndex,
    draggingPointTarget: transformSys.draggingPointTarget,
    setDraggingPointTarget: transformSys.setDraggingPointTarget,
    transformDrag: transformSys.transformDrag,
    setTransformDrag: transformSys.setTransformDrag,
    transformDragRef: transformSys.transformDragRef,
    rotateDrag: transformSys.rotateDrag,
    setRotateDrag: transformSys.setRotateDrag,
    rotateDragRef: transformSys.rotateDragRef,
    cropDrag: transformSys.cropDrag,
    setCropDrag: transformSys.setCropDrag,
    setActiveSnapGuides: transformSys.setActiveSnapGuides,
    setActiveSpacingBadges: transformSys.setActiveSpacingBadges,
    collectLinkedMasksForSelection: transformSys.collectLinkedMasksForSelection,
    collectLinkedFilterMasksForSelection: transformSys.collectLinkedFilterMasksForSelection,
    getSnapTargets: transformSys.getSnapTargets,
    editingTextId,
    editingTextIdRef,
    setEditingTextId,
    setEditingContent,
    onCommitInlineTextEdit: commitInlineTextEdit,
    renderCompositorNow: renderCompositorNowStable,
    scheduleCompositorRender: scheduleCompositorRenderStable,
    onSelectLayers,
    onSelectLayer,
    isBboxFocusStickyRef,
    onAltDuplicateElements,
    onCommitRasterChange,
    onAddVectorObject,
    onUpdateVectorObject,
    onBatchUpdateElements,
    onDeleteVectorObject,
    onSelectVectorObject,
    onSampleColor,
    onUpdateCropBox,
    onUpdateMirror,
    onUpdateFreeTransform,
    onCommitHistory,
    onRequestRasterizeConfirm,
    onCommitMaskChange,
    onCommitFilterMaskChange,
    onCommitSelectionChange,
    onViewRotationChange,
    onAiSelectPrompt,
    onMarqueeSelect,
    onMagicWandSelect,
    gradientSettings,
    onUpdateGradientSettings,
    onAddGradientLayer,
    onUpdateGradientLayer,
    onApplyGradientToTargetSurface,
    cloneSourceAnchor,
    onChangeCloneSourceAnchor,
    onAddGuide,
    onUpdateGuide,
    onRemoveGuide,
    onNotifyRetouch,
  });

  abortTouchStrokeBridgeRef.current = pointerHandlers.abortActiveTouchStroke;
  const automationMove = useRef(pointerHandlers.handlePointerMove);
  React.useLayoutEffect(() => {
    if (!canvasPort || !containerRef.current) return;
    automationMove.current = pointerHandlers.handlePointerMove;
    canvasPort.current = createCanvasPort(containerRef.current, document.width, document.height, viewport, inlineTextareaRef,
      { interaction: pointerHandlers.activeInteraction, pointerDown: pointerHandlers.pointerDown, draftCount: pointerHandlers.penDraftPointCount },
      commitInlineTextEdit, event => automationMove.current(event));
    return () => { canvasPort.current = null; };
  });

  const closeBrushQuickHud = useCallback(() => {
    setBrushQuickHudPos(null);
    setIsBrushHudHovered(false);
  }, []);

  useEffect(() => {
    if ((activeTool !== 'brush' && activeTool !== 'eraser') || isModalOpen) {
      setBrushQuickHudPos(null);
      setIsBrushHudHovered(false);
    }
  }, [activeTool, isModalOpen]);

  const canvasCursorClass = resolveCanvasCursorClass({
    isContourDragging: selectionCtrl.isContourDragging,
    isPanning: viewport.isPanning,
    isRotatingView: viewport.isRotatingView,
    activeTool,
    eyedropperCursorMode,
    isBrushCircleActive,
    isActiveLayerLocked,
  });

  const effectiveCursorBrushSize =
    activeTool === 'select-brush'
      ? (selectionToolSettings?.brushSize ?? 24)
      : toolSettings.brushSize;
  const brushCircleSize = Math.max(4, effectiveCursorBrushSize * zoom);
  const brushCircleH = Math.max(
    4,
    brushCircleSize * (activeTool === 'select-brush' ? 1 : (activeBrushPreset?.roundness ?? 1))
  );
  const brushPad = 4;
  const brushSvgW = Math.ceil(brushCircleSize + brushPad * 2);
  const brushSvgH = Math.ceil(brushCircleH + brushPad * 2);
  const accent = themeConfig?.accentColor || '#90de4d';

  const compositionGuideGeo = useMemo(
    () =>
      computeCompositionGuideGeometry(
        snapConfig?.compositionGuide || 'none',
        document.width,
        document.height
      ),
    [snapConfig?.compositionGuide, document.width, document.height]
  );

  const isViewTransformed = Math.abs(viewRotation) >= 0.01 || viewFlipH || viewFlipV;
  const cvdMode = colorView?.colorVisionSimulation ?? 'none';
  const cvdMatrixValues = useMemo(() => buildSvgColorMatrixValues(cvdMode), [cvdMode]);

  const [splitCompareState, setSplitCompareState] = useState<{ active: boolean; beforeDataUrl: string | null }>({
    active: false,
    beforeDataUrl: null,
  });

  useEffect(() => {
    const onSplitEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ active?: boolean }>).detail;
      if (!detail?.active) {
        setSplitCompareState({ active: false, beforeDataUrl: null });
        return;
      }
      renderCompositorNowStable(1, 'settled');
      const glCanvas = webglCanvasRef.current;
      let snap: string | null = null;
      if (glCanvas && glCanvas.width > 0 && glCanvas.height > 0) {
        try {
          snap = glCanvas.toDataURL('image/png');
        } catch {
          snap = null;
        }
      }
      setSplitCompareState({ active: Boolean(snap), beforeDataUrl: snap });
    };
    window.addEventListener('camaleon-split-compare', onSplitEvent);
    return () => window.removeEventListener('camaleon-split-compare', onSplitEvent);
  }, [renderCompositorNowStable]);

  return (
    <div
      ref={containerRef}
      onPointerEnter={() => {
        viewport.refreshContainerRect();
      }}
      onMouseDown={e => {
        // Pointer-down may just have focused the inline editor. Do not let the
        // following compatibility mouse event transfer focus back to the canvas.
        if (activeTool === 'text' && editingTextIdRef.current && e.target !== inlineTextareaRef.current) {
          e.preventDefault();
        }
      }}
      onPointerDown={e => {
        if (viewport.handleTouchPointerDown(e)) {
          return;
        }
        if (viewport.isMultiTouchGestureRef.current) return;
        if (brushQuickHudPos && e.button === 0) {
          closeBrushQuickHud();
        }
        pointerHandlers.handlePointerDown(e);
      }}
      onContextMenu={e => {
        if (
          (activeTool === 'brush' || activeTool === 'eraser') &&
          !viewport.isPanning &&
          !isDrawing &&
          !isModalOpen
        ) {
          e.preventDefault();
          e.stopPropagation();
          const rect = containerRef.current?.getBoundingClientRect();
          if (!rect) return;
          const hudW = 256;
          const hudH = 212;
          const pad = 12;
          const relX = e.clientX - rect.left;
          const relY = e.clientY - rect.top;
          const maxLeft = Math.max(pad, rect.width - hudW - pad);
          const maxTop = Math.max(pad, rect.height - hudH - pad);
          setBrushQuickHudPos({
            x: Math.max(pad, Math.min(maxLeft, relX)),
            y: Math.max(pad, Math.min(maxTop, relY)),
          });
        }
      }}
      onPointerMove={e => {
        if (viewport.isMultiTouchGestureRef.current) return;
        pointerHandlers.handlePointerMove(e);
      }}
      onPointerUp={e => {
        if (viewport.isMultiTouchGestureRef.current) return;
        pointerHandlers.handlePointerUp(e);
      }}
      onPointerCancel={e => {
        if (viewport.isMultiTouchGestureRef.current) return;
        pointerHandlers.handlePointerCancel(e);
      }}
      onDoubleClick={pointerHandlers.handleCanvasDoubleClick}
      onPointerLeave={() => {
        brushEngine.mouseScreenPosRef.current = null;
        brushEngine.hideCursorOverlaysNow();
        if (brushEngine.schedulePointerOverlaysUpdate) {
          brushEngine.schedulePointerOverlaysUpdate({ docPos: null, screenPos: null });
        } else {
          emitCursorPosition({ docPos: null, screenPos: null });
          brushEngine.updatePointerOverlaysDom();
        }
        transformSys.setActiveSnapGuides([]);
        transformSys.setActiveSpacingBadges([]);
      }}
      onDragEnter={e => {
        const hasFiles = e.dataTransfer?.types
          ? Array.from(e.dataTransfer.types).includes('Files')
          : false;
        if (!hasFiles) return;
        e.preventDefault();
        dragFileDepthRef.current += 1;
        setIsFileDragActive(true);
      }}
      onDragOver={e => {
        const hasFiles = e.dataTransfer?.types
          ? Array.from(e.dataTransfer.types).includes('Files')
          : false;
        if (!hasFiles && (!e.dataTransfer?.files || e.dataTransfer.files.length === 0)) return;
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'copy';
        }
        if (!isFileDragActive) setIsFileDragActive(true);
      }}
      onDragLeave={e => {
        if (dragFileDepthRef.current > 0) {
          dragFileDepthRef.current -= 1;
        }
        if (dragFileDepthRef.current <= 0) {
          dragFileDepthRef.current = 0;
          setIsFileDragActive(false);
        }
        if (e.currentTarget === e.target) {
          dragFileDepthRef.current = 0;
          setIsFileDragActive(false);
        }
      }}
      onDrop={e => {
        e.preventDefault();
        dragFileDepthRef.current = 0;
        setIsFileDragActive(false);
        const droppedFiles = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
        if (droppedFiles.length === 0) return;
        const dropDocPos = viewport.getDocCoordsFromClient(e.clientX, e.clientY);
        if (onImportFiles) {
          onImportFiles(droppedFiles, dropDocPos);
        } else {
          for (const file of droppedFiles) {
            if (file.type.startsWith('image/')) {
              onImportImage?.(file);
            }
          }
        }
      }}
      className={`relative flex-1 overflow-hidden select-none ${canvasCursorClass}`}
      style={{
        touchAction: 'none',
        overscrollBehavior: 'contain',
        backgroundColor: themeConfig?.workspaceBackground || '#18181b',
        backgroundImage:
          themeConfig?.workspaceGrid ?? true
            ? `radial-gradient(circle, ${themeConfig?.workspaceGridColor || '#27272a'} 1px, transparent 1px)`
            : 'none',
        backgroundSize: '24px 24px',
      }}
    >
      {compositeCanvasRef && <canvas ref={compositeCanvasRef} className="hidden" />}

      {/* 1. Artboard Backdrop (outline: 1px solid transparent + boxShadow avoids CSS border aliasing when rotated) */}
      <div
        ref={backdropRef}
        className="absolute origin-top-left pointer-events-none z-0 overflow-hidden"
        style={{
          transform: viewport.artboardCssTransform,
          width: document.width,
          height: document.height,
          willChange: 'transform',
          contain: 'strict',
          outline: '1px solid transparent',
          backfaceVisibility: 'hidden',
          boxShadow: `0 0 0 1px ${themeConfig?.canvasBorderColor || '#3f3f46'}, 0 25px 50px -12px rgba(0, 0, 0, 0.6)`,
        }}
      >
        {(generalPreferences?.showTransparencyGrid ?? true) ? (() => {
          const grid = computeTransparencyGridMetrics(document.width, document.height);
          return (
            <div
              data-testid="transparency-grid"
              data-tile-size={grid.tileSize}
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage: `
                  linear-gradient(45deg, #2b2b2b 25%, transparent 25%),
                  linear-gradient(-45deg, #2b2b2b 25%, transparent 25%),
                  linear-gradient(45deg, transparent 75%, #2b2b2b 75%),
                  linear-gradient(-45deg, transparent 75%, #2b2b2b 75%)
                `,
                backgroundSize: `${grid.tileSize}px ${grid.tileSize}px`,
                backgroundPosition: `0 0, 0 ${grid.halfSize}px, ${grid.halfSize}px -${grid.halfSize}px, -${grid.halfSize}px 0px`,
                backgroundColor: '#1f1f1f',
              }}
            />
          );
        })() : (
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: '#1f1f1f' }} />
        )}
      </div>

      {/* 2. WebGL 2 GPU Compositor Canvas */}
      {cvdMode !== 'none' && (
        <svg className="absolute w-0 h-0 pointer-events-none" aria-hidden="true">
          <defs>
            <filter id="camaleon-cvd-filter">
              <feColorMatrix type="matrix" values={cvdMatrixValues} />
            </filter>
          </defs>
        </svg>
      )}
      <canvas
        ref={webglCanvasRef}
        data-testid="webgl-compositor-canvas"
        data-cvd-mode={cvdMode}
        className="absolute inset-0 w-full h-full pointer-events-none z-[5]"
        style={cvdMode !== 'none' ? { filter: 'url(#camaleon-cvd-filter)' } : undefined}
      />

      {/* 2a. Before / After Split Comparison Overlay */}
      <SplitCompareOverlay
        active={splitCompareState.active}
        beforeDataUrl={splitCompareState.beforeDataUrl}
      />

      {/* 2b. Animated Marching Ants Overlay Canvas */}
      <canvas
        ref={selectionCtrl.marchingAntsCanvasRef}
        data-testid="marching-ants-canvas"
        className="absolute inset-0 w-full h-full pointer-events-none z-[15]"
      />

      {/* 3. Dynamic Rulers */}
      <CanvasRulers
        visible={(generalPreferences?.showRulers ?? true) && !isViewTransformed}
        document={document}
        workspaceSize={viewport.workspaceSize}
        accent={accent}
        themeConfig={themeConfig}
        topRulerHairlineRef={brushEngine.topRulerHairlineRef}
        leftRulerHairlineRef={brushEngine.leftRulerHairlineRef}
        onStartRulerGuideDrag={pointerHandlers.startRulerGuideDrag}
      />

      {/* 4. Interactive Artboard Overlay Layer */}
      <div
        ref={artboardRef}
        data-testid="canvas-artboard"
        data-doc-canvas="true"
        data-interaction={pointerHandlers.activeInteraction}
        data-active-tool={activeTool}
        data-effective-tool={effectiveActiveTool}
        data-cursor-mode={activeCursorMode}
        data-layer-locked={isActiveLayerLocked ? 'true' : 'false'}
        className={`absolute origin-top-left z-10 pointer-events-none ${canvasCursorClass}`}
        style={{
          transform: viewport.artboardCssTransform,
          width: document.width,
          height: document.height,
          contain: 'layout style',
        }}
      >
        <CanvasGuidesAndOverlays
          document={document}
          layers={layers}
          activeLayer={activeLayer}
          activeTool={activeTool}
          onSelectTool={onSelectTool}
          activeShape={activeShape}
          toolSettings={toolSettings}
          zoom={zoom}
          uiInvScale={uiInvScale}
          accent={accent}
          snapConfig={snapConfig}
          compositionGuideGeo={compositionGuideGeo}
          generalPreferences={generalPreferences}
          themeConfig={themeConfig}
          mirror={mirror}
          isLayerOrParentHidden={isLayerOrParentHidden}
          editingTextId={editingTextId}
          setEditingTextId={setEditingTextId}
          editingContent={editingContent}
          setEditingContent={setEditingContent}
          inlineTextareaRef={inlineTextareaRef}
          onSelectLayer={onSelectLayer}
          onSelectVectorObject={onSelectVectorObject}
          onUpdateVectorObject={onUpdateVectorObject}
          onCommitInlineTextEdit={commitInlineTextEdit}
          onCommitHistory={onCommitHistory}
          shapeStart={pointerHandlers.shapeStart}
          shapeCurrent={pointerHandlers.shapeCurrent}
          penPoints={pointerHandlers.penPoints}
          penHoverDocPt={pointerHandlers.penHoverDocPt}
          curvatureDraftPoints={pointerHandlers.curvatureDraftPoints}
          freeformRawPoints={pointerHandlers.freeformRawPoints}
          penSegmentHover={pointerHandlers.penSegmentHover}
          penAnchorHover={pointerHandlers.penAnchorHover}
          cornerHandlesWrapperRef={transformSys.cornerHandlesWrapperRef}
          lassoPreviewPoints={selectionCtrl.lassoPreviewPoints}
          polyLassoState={selectionCtrl.polyLassoState}
          polyHoverPt={selectionCtrl.polyHoverPt}
          aiBoxPreview={selectionCtrl.aiBoxPreview}
          marqueePreview={selectionCtrl.marqueePreview}
          detectedObjects={detectedObjects}
          onAiSelectDetectedBox={onAiSelectDetectedBox}
          magneticState={selectionCtrl.magneticState}
          magneticPreviewSeg={selectionCtrl.magneticPreviewSeg}
          selectedObject={transformSys.selectedObject}
          selectedPointIndex={transformSys.selectedPointIndex}
          setSelectedPointIndex={transformSys.setSelectedPointIndex}
          setDraggingPointTarget={transformSys.setDraggingPointTarget}
          panRef={viewport.panRef}
          startPanRef={viewport.startPanRef}
          setIsPanning={viewport.setIsPanning}
          activeSnapGuides={transformSys.activeSnapGuides}
          activeSpacingBadges={transformSys.activeSpacingBadges}
          setIsDraggingMirrorAxis={pointerHandlers.setIsDraggingMirrorAxis}
          guideDrag={pointerHandlers.guideDrag}
          textBoxDrag={pointerHandlers.textBoxPreviewRect}
          cloneSourceAnchor={cloneSourceAnchor}
          onStartGuideDrag={pointerHandlers.startExistingGuideDrag}
          onRemoveGuide={onRemoveGuide}
          cornerRadiusDrag={pointerHandlers.cornerRadiusDrag}
          onStartCornerRadiusDrag={pointerHandlers.startCornerRadiusDrag}
        />

        <CanvasBoundingBox
          selectionBox={transformSys.selectionBox}
          activeTool={activeTool}
          uiInvScale={uiInvScale}
          rotateDrag={transformSys.rotateDrag}
          freeTransform={freeTransform}
          bboxDivRef={transformSys.bboxDivRef}
          bboxDimTextRef={transformSys.bboxDimTextRef}
          bboxRotTextRef={transformSys.bboxRotTextRef}
          startMove={transformSys.startMove}
          startScale={transformSys.startScale}
          startRotate={transformSys.startRotate}
        />

        <CanvasCropOverlay
          activeTool={activeTool}
          cropBox={cropBox}
          document={document}
          uiInvScale={uiInvScale}
          snapConfig={snapConfig}
          onUpdateSnapConfig={onUpdateSnapConfig}
          startCropDrag={transformSys.startCropDrag}
          onApplyCrop={onApplyCrop}
          onCancelCrop={onCancelCrop}
        />

        {activeTool === 'gradient' &&
          (() => {
            const overlayGradData = pointerHandlers.gradientDrag
              ? pointerHandlers.gradientDrag.previewData
              : effectiveEditTarget === 'layer' && gradientSettings?.targetMode !== 'raster' &&
                !isActiveLayerLocked && activeLayer?.visible && activeLayer.type === 'gradient' &&
                activeLayer.gradientData
              ? activeLayer.gradientData
              : null;
            if (!overlayGradData) return null;
            return (
              <svg
                viewBox={`0 0 ${document.width} ${document.height}`}
                className="absolute inset-0 w-full h-full pointer-events-none z-40 overflow-visible"
              >
                <Suspense fallback={null}>
                  <GradientCanvasOverlay
                    data={overlayGradData}
                    zoom={zoom}
                    isLiveDragging={Boolean(pointerHandlers.gradientDrag)}
                    onHandlePointerDown={pointerHandlers.handleGradientHandlePointerDown}
                  />
                </Suspense>
              </svg>
            );
          })()}

        {activeMotionBlurOverlay && !activeLiquifySession && (
          <svg
            viewBox={`0 0 ${document.width} ${document.height}`}
            className="absolute inset-0 w-full h-full pointer-events-none z-40 overflow-visible"
          >
            <Suspense fallback={null}>
              <MotionBlurCenterOverlay
                docWidth={document.width}
                docHeight={document.height}
                zoom={zoom}
                state={activeMotionBlurOverlay}
                clientToDoc={viewport.getDocCoordsFromClient}
              />
            </Suspense>
          </svg>
        )}

        {activeCreativeOverlay && !activeLiquifySession && (
          <svg
            viewBox={`0 0 ${document.width} ${document.height}`}
            className="absolute inset-0 w-full h-full pointer-events-none z-40 overflow-visible"
          >
            <Suspense fallback={null}>
              <CreativeFilterOverlay
                docWidth={document.width}
                docHeight={document.height}
                zoom={zoom}
                state={activeCreativeOverlay}
                clientToDoc={viewport.getDocCoordsFromClient}
              />
            </Suspense>
          </svg>
        )}

        {activeLiquifySession &&
          onLiquifyStrokeStart &&
          onLiquifyDab &&
          onLiquifyStrokeEnd && (
            <Suspense fallback={null}>
              <LiquifyCanvasOverlay
                docWidth={document.width}
                docHeight={document.height}
                zoom={zoom}
                session={activeLiquifySession}
                clientToDoc={viewport.getDocCoordsFromClient}
                onBrushStrokeStart={onLiquifyStrokeStart}
                onBrushDab={onLiquifyDab}
                onBrushStrokeEnd={onLiquifyStrokeEnd}
              />
            </Suspense>
          )}
      </div>

      {activeLiquifySession &&
        onLiquifyStrokeStart &&
        onLiquifyDab &&
        onLiquifyStrokeEnd &&
        onLiquifyChangeTool &&
        onLiquifyUpdateBrush &&
        onLiquifyUpdateData &&
        onLiquifyToggleMeshGrid &&
        onLiquifyToggleCompare &&
        onLiquifyUndoStroke &&
        onLiquifyResetDistortion &&
        onLiquifyClearFreeze &&
        onLiquifyApply &&
        onLiquifyCancel && (
          <Suspense fallback={null}>
            <LiquifyFloatingPalette
              docWidth={document.width}
              docHeight={document.height}
              zoom={zoom}
              session={activeLiquifySession}
              clientToDoc={viewport.getDocCoordsFromClient}
              onBrushStrokeStart={onLiquifyStrokeStart}
              onBrushDab={onLiquifyDab}
              onBrushStrokeEnd={onLiquifyStrokeEnd}
              onChangeTool={onLiquifyChangeTool}
              onUpdateBrush={onLiquifyUpdateBrush}
              onUpdateData={onLiquifyUpdateData}
              onToggleMeshGrid={onLiquifyToggleMeshGrid}
              onToggleCompareOriginal={onLiquifyToggleCompare}
              onUndoStroke={onLiquifyUndoStroke}
              onResetDistortion={onLiquifyResetDistortion}
              onClearFreeze={onLiquifyClearFreeze}
              onApply={onLiquifyApply}
              onCancel={onLiquifyCancel}
            />
          </Suspense>
        )}

      {activeTool === 'gradient' &&
        effectiveEditTarget === 'layer' &&
        activeLayer?.type === 'gradient' && gradientSettings?.targetMode !== 'raster' &&
        !isActiveLayerLocked && !pointerHandlers.gradientDrag &&
        (onApplyGradientTool || onResetGradientTool) && (
          <div
            data-testid="gradient-floating-hud"
            onPointerDown={e => e.stopPropagation()}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[65] flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-900/95 border border-neutral-700/90 shadow-2xl backdrop-blur-md text-[11px] select-none"
          >
            <span className="text-neutral-300 font-medium pr-1">{activeLayer.name}</span>
            {onApplyGradientTool && (
              <button
                type="button"
                onClick={onApplyGradientTool}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold transition cursor-pointer"
                title="Crear una nueva capa de degradado con estos ajustes"
              >
                <Check className="w-3 h-3 stroke-[2.5]" />
                <span>Nueva capa</span>
              </button>
            )}
            {onResetGradientTool && (
              <button
                type="button"
                onClick={onResetGradientTool}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 transition cursor-pointer"
                title="Restablecer degradado al valor predeterminado"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restablecer</span>
              </button>
            )}
          </div>
        )}

      {brushQuickHudPos &&
        (activeTool === 'brush' || activeTool === 'eraser') &&
        onUpdateToolSettings && (
          <Suspense fallback={null}>
            <BrushQuickHud
              tool={activeTool}
              position={brushQuickHudPos}
              toolSettings={toolSettings}
              onUpdateToolSettings={onUpdateToolSettings}
              onClose={closeBrushQuickHud}
              onHoverChange={setIsBrushHudHovered}
            />
          </Suspense>
        )}

      {/* 5. Floating Status Pills, Banners & Custom Cursors */}
      <CanvasStatusAndCursors
        aiProcessingStatus={aiProcessingStatus}
        aiNotice={aiNotice}
        onDismissAiNotice={onDismissAiNotice}
        isViewTransformed={isViewTransformed}
        viewRotation={viewRotation}
        viewFlipH={viewFlipH}
        viewFlipV={viewFlipV}
        onToggleFlipView={onToggleFlipView}
        onToggleFlipViewVertical={onToggleFlipViewVertical}
        onResetViewTransform={onResetViewTransform}
        maskViewMode={maskViewMode}
        activeEditTarget={effectiveEditTarget}
        activeLayer={activeLayer}
        onExitMaskPreview={onExitMaskPreview}
        isBrushCircleActive={isBrushCircleActive}
        brushCursorRef={brushEngine.brushCursorRef}
        mouseScreenPosRef={brushEngine.mouseScreenPosRef}
        brushSvgW={brushSvgW}
        brushSvgH={brushSvgH}
        brushCircleSize={brushCircleSize}
        brushCircleH={brushCircleH}
        eyedropperCursorMode={eyedropperCursorMode}
        eyedropperCursorRef={brushEngine.eyedropperCursorRef}
        eyedropperLivePreviewRef={brushEngine.eyedropperLivePreviewRef}
        eyedropperRingRef={brushEngine.eyedropperRingRef}
        eyedropperSwatchRef={brushEngine.eyedropperSwatchRef}
        eyedropperHexRef={brushEngine.eyedropperHexRef}
        eyedropperBarrelFillRef={brushEngine.eyedropperBarrelFillRef}
        brushColor={toolSettings.brushColor}
      />

      {isFileDragActive && (
        <div
          data-testid="canvas-drop-overlay"
          className="pointer-events-none absolute inset-3 z-[80] rounded-xl border-2 border-dashed border-[var(--camaleon-accent)] bg-neutral-950/75 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-center shadow-2xl"
        >
          <div className="w-11 h-11 rounded-full bg-[var(--camaleon-accent)]/15 border border-[var(--camaleon-accent)]/40 flex items-center justify-center text-[var(--camaleon-accent)]">
            <Upload className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white">
            Suelta imágenes, SVG, PSD o .cami
          </p>
          <p className="text-xs text-neutral-300">
            Se colocarán sobre el punto del lienzo donde sueltes los archivos
          </p>
        </div>
      )}
    </div>
  );
});
