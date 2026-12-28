/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useRef, useState } from 'react';
import {
  FreeTransformState,
  Layer,
  VectorObject,
} from '../../types/editor';
import type { SelectionClipContext } from '../../engine/selectionOps';
import type { GradientToolSettings } from '../../types/gradient';
import { isPenTool } from '../../constants/shortcuts';
import { emitCursorPosition } from '../../engine/cursorBus';
import { LayerSpatialRect } from '../../engine/rasterSurfaceExpand';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface } from '../../engine/TiledSurface';
import { GuideLine } from '../../utils/guides';
import { resolveRectCornerRadii, resolveShapeVertexRadii, ShapeCornerHandle } from '../../utils/shapeGeometry';
import { SmartGuideLine } from '../../utils/snapping';
import { computeAdaptiveSnapTolerance } from '../../utils/viewportTransform';
import type { GradientHandleKind } from './GradientCanvasOverlay';
import { cloneGradientData } from '../../utils/gradientEngine';
import { resolveEffectivePointerPressure } from './canvasHelpers';
import { GradientDragState, GuideDragState, RotateDragState, TransformDragState } from './types';
import { usePenVectorController } from './usePenVectorController';
import {
  CanvasToolContextState,
  CanvasToolDispatchEvent,
  CanvasToolHandler,
  CornerRadiusDragState,
  TextBoxDragState,
  UseCanvasPointerHandlersParams,
} from './tools/types';
import { brushAndPaintToolHandler } from './tools/brushAndPaintToolHandler';
import { selectionToolHandler } from './tools/selectionToolHandler';
import { penToolHandler } from './tools/penToolHandler';
import { transformAndSelectToolHandler } from './tools/transformAndSelectToolHandler';
import { cropGradientShapeToolHandler } from './tools/cropGradientShapeToolHandler';
import { useCanvasLifecycleEffects } from './tools/useCanvasLifecycleEffects';
import { isLayerOrParentHiddenDeep, isLayerOrParentLocked } from '../../utils/layerHitTest';

export type { UseCanvasPointerHandlersParams } from './tools/types';

const DOWN_HANDLERS: readonly CanvasToolHandler[] = [
  brushAndPaintToolHandler,
  selectionToolHandler,
  penToolHandler,
  transformAndSelectToolHandler,
  cropGradientShapeToolHandler,
];

const MOVE_HANDLERS: readonly CanvasToolHandler[] = [
  cropGradientShapeToolHandler,
  brushAndPaintToolHandler,
  selectionToolHandler,
  transformAndSelectToolHandler,
  penToolHandler,
];

const UP_HANDLERS: readonly CanvasToolHandler[] = [
  selectionToolHandler,
  cropGradientShapeToolHandler,
  transformAndSelectToolHandler,
  brushAndPaintToolHandler,
  penToolHandler,
];

const DOUBLE_CLICK_HANDLERS: readonly CanvasToolHandler[] = [
  transformAndSelectToolHandler,
  penToolHandler,
  cropGradientShapeToolHandler,
  selectionToolHandler,
];

export function useCanvasPointerHandlers(params: UseCanvasPointerHandlersParams) {
  const {
    containerRef,
    document,
    layers,
    activeLayerId,
    activeLayer,
    selectedVectorObjectId,
    activeTool,
    toolSettings,
    freeTransform,
    snapConfig,
    selectionState,
    getDocCoords,
    getContainerRect,
    startRotateViewGesture,
    panRef,
    zoomRef,
    startPanRef,
    setIsPanning,
    isPanningRef,
    isSpacePressedRef,
    isAltPressedRef,
    setIsAltPressed,
    mouseScreenPosRef,
    isDrawingRef,
    isEyedropperSamplingRef,
    syncCursorTransformNow,
    updatePointerOverlaysDom,
    schedulePointerOverlaysUpdate,
    contourDragRef,
    setSelectedPointIndex,
    setTransformDrag,
    transformDragRef,
    setRotateDrag,
    rotateDragRef,
    cropDrag,
    setActiveSnapGuides,
    setEditingTextId,
    onSelectLayers,
    onSelectLayer,
    onAddVectorObject,
    onUpdateVectorObject,
    onSelectVectorObject,
  } = params;

  const [shapeStart, setShapeStart] = useState<{ x: number; y: number } | null>(null);
  const [shapeCurrent, setShapeCurrent] = useState<{ x: number; y: number } | null>(null);
  const pen = usePenVectorController({
    activeTool,
    layers,
    activeLayerId,
    activeLayer,
    selectedVectorObjectId,
    toolSettings,
    onAddVectorObject,
    onUpdateVectorObject,
    onSelectVectorObject,
    onSelectLayer,
  });
  const {
    penPoints,
    penHoverDocPt,
    isPenDraggingHandle,
    curvatureDraftPoints,
    draggingCurvatureIdx,
    freeformRawPoints,
    penSegmentHover,
    penAnchorHover,
    penDraftPointCount,
    clearAllPenDrafts,
  } = pen;

  const [isDraggingMirrorAxis, setIsDraggingMirrorAxis] = useState(false);

  const resetCornerHandlesWrapperDom = useCallback(() => {
    const wrapper = params.cornerHandlesWrapperRef?.current;
    if (wrapper) {
      wrapper.style.transform = '';
      wrapper.style.transformOrigin = 'top left';
      wrapper.style.opacity = '';
    }
  }, [params.cornerHandlesWrapperRef]);

  const [gradientDrag, setGradientDrag] = useState<GradientDragState | null>(null);
  const gradientDragRef = useRef<GradientDragState | null>(null);
  const [guideDrag, setGuideDrag] = useState<GuideDragState | null>(null);
  const guideDragRef = useRef<GuideDragState | null>(null);
  const [textBoxDrag, setTextBoxDrag] = useState<TextBoxDragState | null>(null);
  const textBoxDragRef = useRef<TextBoxDragState | null>(null);
  const [cornerRadiusDrag, setCornerRadiusDrag] = useState<CornerRadiusDragState | null>(null);
  const cornerRadiusDragRef = useRef<CornerRadiusDragState | null>(null);

  const layersRef = useRef<Layer[]>(layers);
  layersRef.current = layers;
  const freeTransformRef = useRef<FreeTransformState | null>(freeTransform ?? null);
  freeTransformRef.current = freeTransform ?? null;
  const gradientSettingsRef = useRef<GradientToolSettings | undefined>(params.gradientSettings);
  gradientSettingsRef.current = params.gradientSettings;
  const mirrorRef = useRef(params.mirror);
  mirrorRef.current = params.mirror;
  const lastHandledPointerMoveEventRef = useRef<Event | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const tryCapturePointer = useCallback(
    (e: React.PointerEvent) => {
      activePointerIdRef.current = e.pointerId;
      try {
        containerRef.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic events without active browser pointer id
      }
    },
    [containerRef]
  );

  const releaseCapturedPointer = useCallback(
    (pointerId?: number) => {
      const pid = pointerId ?? activePointerIdRef.current;
      activePointerIdRef.current = null;
      if (pid === null || pid === undefined) return;
      try {
        if (containerRef.current?.hasPointerCapture?.(pid)) {
          containerRef.current.releasePointerCapture(pid);
        }
      } catch {
        // Ignore synthetic or already-released capture
      }
    },
    [containerRef]
  );

  const commitGradientDrag = useCallback((next: GradientDragState | null) => {
    gradientDragRef.current = next;
    setGradientDrag(next);
  }, []);

  const snapGradientAngle15 = useCallback(
    (cx: number, cy: number, px: number, py: number): { x: number; y: number } => {
      const dx = px - cx;
      const dy = py - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-3) return { x: px, y: py };
      const rad15 = (Math.round((Math.atan2(dy, dx) * 180) / Math.PI / 15) * 15 * Math.PI) / 180;
      return {
        x: Math.round((cx + Math.cos(rad15) * dist) * 10) / 10,
        y: Math.round((cy + Math.sin(rad15) * dist) * 10) / 10,
      };
    },
    []
  );

  const snapGradientPoint = useCallback(
    (pt: { x: number; y: number }, bypassSnap: boolean): { x: number; y: number } => {
      if (bypassSnap || !snapConfig?.enabled || !snapConfig.snapToCanvas) {
        return { x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 };
      }
      const tol = computeAdaptiveSnapTolerance(snapConfig.tolerance, zoomRef.current);
      const xCandidates = [0, document.width / 2, document.width];
      const yCandidates = [0, document.height / 2, document.height];
      let sx = pt.x;
      let sy = pt.y;
      const guides: SmartGuideLine[] = [];

      let bestDx = tol + 1;
      for (const xc of xCandidates) {
        const d = Math.abs(pt.x - xc);
        if (d < bestDx) {
          bestDx = d;
          sx = xc;
        }
      }
      if (bestDx <= tol && snapConfig.smartGuides) {
        guides.push({
          id: 'grad_snap_x',
          orientation: 'vertical',
          position: sx,
          start: 0,
          end: document.height,
          type: 'canvas',
        });
      }

      let bestDy = tol + 1;
      for (const yc of yCandidates) {
        const d = Math.abs(pt.y - yc);
        if (d < bestDy) {
          bestDy = d;
          sy = yc;
        }
      }
      if (bestDy <= tol && snapConfig.smartGuides) {
        guides.push({
          id: 'grad_snap_y',
          orientation: 'horizontal',
          position: sy,
          start: 0,
          end: document.width,
          type: 'canvas',
        });
      }

      setActiveSnapGuides(guides);
      return { x: Math.round(sx * 10) / 10, y: Math.round(sy * 10) / 10 };
    },
    [document.width, document.height, snapConfig, zoomRef, setActiveSnapGuides]
  );

  const handleGradientHandlePointerDown = useCallback(
    (e: React.PointerEvent, handle: GradientHandleKind) => {
      if (!e.isPrimary) return;
      if (e.button !== 0 || activeTool !== 'gradient') return;
      if (!activeLayer || activeLayer.type !== 'gradient' || !activeLayer.gradientData) return;
      if (isLayerOrParentLocked(layers, activeLayer) || isLayerOrParentHiddenDeep(layers, activeLayer)) return;
      e.stopPropagation();
      tryCapturePointer(e);
      const coords = getDocCoords(e);
      const cloned = cloneGradientData(activeLayer.gradientData);
      commitGradientDrag({
        kind: 'handle',
        handle,
        layerId: activeLayer.id,
        startX: coords.x,
        startY: coords.y,
        currentX: coords.x,
        currentY: coords.y,
        origData: cloned,
        previewData: cloneGradientData(cloned),
      });
    },
    [activeTool, activeLayer, layers, tryCapturePointer, getDocCoords, commitGradientDrag]
  );

  const commitTransformDrag = useCallback(
    (next: TransformDragState | null) => {
      transformDragRef.current = next;
      setTransformDrag(next);
    },
    [setTransformDrag, transformDragRef]
  );

  const commitRotateDrag = useCallback(
    (next: RotateDragState | null) => {
      rotateDragRef.current = next;
      setRotateDrag(next);
    },
    [setRotateDrag, rotateDragRef]
  );

  const startRulerGuideDrag = useCallback(
    (orientation: 'horizontal' | 'vertical', e: React.PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      if (snapConfig?.lockGuides) return;
      e.stopPropagation();
      tryCapturePointer(e);
      const coords = getDocCoords(e);
      const pos = Math.round((orientation === 'horizontal' ? coords.y : coords.x) * 10) / 10;
      const next: GuideDragState = {
        mode: 'create',
        orientation,
        position: pos,
        isOutsideDelete: false,
      };
      guideDragRef.current = next;
      setGuideDrag(next);
    },
    [getDocCoords, snapConfig?.lockGuides, tryCapturePointer]
  );

  const startExistingGuideDrag = useCallback(
    (guide: GuideLine, e: React.PointerEvent) => {
      if (!e.isPrimary || e.button !== 0) return;
      if (snapConfig?.lockGuides) return;
      e.stopPropagation();
      tryCapturePointer(e);
      const next: GuideDragState = {
        mode: 'move',
        guideId: guide.id,
        orientation: guide.orientation,
        position: guide.position,
        isOutsideDelete: false,
      };
      guideDragRef.current = next;
      setGuideDrag(next);
    },
    [snapConfig?.lockGuides, tryCapturePointer]
  );

  const startCornerRadiusDrag = useCallback(
    (
      layerId: string,
      obj: VectorObject,
      handle: ShapeCornerHandle,
      e: React.PointerEvent
    ) => {
      if (!e.isPrimary || e.button !== 0) return;
      const targetLayer = layersRef.current.find(l => l.id === layerId);
      if (
        !targetLayer ||
        isLayerOrParentLocked(layersRef.current, targetLayer) ||
        isLayerOrParentHiddenDeep(layersRef.current, targetLayer)
      ) {
        return;
      }
      e.stopPropagation();
      tryCapturePointer(e);
      const next: CornerRadiusDragState = {
        layerId,
        objId: obj.id,
        handle,
        currentRadius: handle.currentRadius,
        isSingleCorner: e.altKey,
        origCornerRadius: Number.isFinite(obj.cornerRadius) ? obj.cornerRadius! : 0,
        origInnerCornerRadius: Number.isFinite(obj.innerCornerRadius) ? obj.innerCornerRadius! : 0,
        origCornerRadiiLinked: obj.cornerRadiiLinked !== false,
        origCornerRadii: resolveRectCornerRadii(obj),
        origVertexRadii: resolveShapeVertexRadii(obj),
      };
      cornerRadiusDragRef.current = next;
      setCornerRadiusDrag(next);
    },
    [tryCapturePointer]
  );

  const resolveTargetSurface = useCallback(
    (layer: Layer, target: 'layer' | 'mask' | 'filter-mask'): TiledSurface => {
      if (target === 'mask' && layer.mask) {
        const mSurfId = layer.mask.surfaceId || `mask_${layer.id}`;
        const existingMask = surfaceStore.get(mSurfId);
        if (existingMask) return existingMask;
        const mW = Math.max(1, Math.round(layer.mask.width || document.width));
        const mH = Math.max(1, Math.round(layer.mask.height || document.height));
        const bgVal = layer.mask.backgroundValue ?? 255;
        return surfaceStore.create(mSurfId, mW, mH, [bgVal, bgVal, bgVal, 255], 1);
      }
      if (target === 'filter-mask' && layer.smartFiltersMask) {
        const fmSurfId = layer.smartFiltersMask.surfaceId || `fmask_${layer.id}`;
        const existingFm = surfaceStore.get(fmSurfId);
        if (existingFm) return existingFm;
        const fmW = Math.max(1, Math.round(layer.smartFiltersMask.width || document.width));
        const fmH = Math.max(1, Math.round(layer.smartFiltersMask.height || document.height));
        const bgVal = layer.smartFiltersMask.backgroundValue ?? 255;
        return surfaceStore.create(fmSurfId, fmW, fmH, [bgVal, bgVal, bgVal, 255], 1);
      }
      const lSurfId = layer.surfaceId || `layer_${layer.id}`;
      const existingLayer = surfaceStore.get(lSurfId);
      if (existingLayer) return existingLayer;
      const lW = Math.max(1, Math.round(layer.width || document.width));
      const lH = Math.max(1, Math.round(layer.height || document.height));
      return surfaceStore.create(lSurfId, lW, lH, [0, 0, 0, 0]);
    },
    [document.width, document.height]
  );

  const buildActiveSelectionClip = useCallback(
    (surfW: number, surfH: number, layerRect: LayerSpatialRect): SelectionClipContext | undefined => {
      if (!selectionState?.hasSelection || !selectionState.surfaceId) return undefined;
      const selSurf = surfaceStore.get(selectionState.surfaceId);
      if (!selSurf) return undefined;
      return { selSurface: selSurf, layerRect, surfWidth: surfW, surfHeight: surfH };
    },
    [selectionState?.hasSelection, selectionState?.surfaceId]
  );

  const toolContextState: CanvasToolContextState = {
    pen,
    shapeStart,
    setShapeStart,
    shapeCurrent,
    setShapeCurrent,
    isDraggingMirrorAxis,
    setIsDraggingMirrorAxis,
    gradientDragRef,
    commitGradientDrag,
    setGradientDrag,
    guideDragRef,
    setGuideDrag,
    textBoxDragRef,
    setTextBoxDrag,
    cornerRadiusDragRef,
    setCornerRadiusDrag,
    layersRef,
    freeTransformRef,
    gradientSettingsRef,
    mirrorRef,
    tryCapturePointer,
    releaseCapturedPointer,
    resolveTargetSurface,
    buildActiveSelectionClip,
    commitTransformDrag,
    commitRotateDrag,
    resetCornerHandlesWrapperDom,
    snapGradientAngle15,
    snapGradientPoint,
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ('isPrimary' in e && !e.isPrimary) return;

    if (e.button === 1 || activeTool === 'hand' || isSpacePressedRef.current) {
      tryCapturePointer(e);
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return;
    }

    if (e.button !== 0) return;

    if (activeTool === 'rotate-view') {
      tryCapturePointer(e);
      startRotateViewGesture(e);
      return;
    }

    const coords = getDocCoords(e);
    const pointerPressure = resolveEffectivePointerPressure(e.pointerType, e.pressure);
    const isInsideCanvas =
      coords.x >= 0 && coords.x <= document.width && coords.y >= 0 && coords.y <= document.height;

    const isTempEyedropper =
      activeTool === 'brush' &&
      (e.altKey || isAltPressedRef.current) &&
      !isDrawingRef.current &&
      !isPanningRef.current;
    const isEyedropperActive = activeTool === 'eyedropper' || isTempEyedropper;

    if (
      !freeTransformRef.current?.active &&
      !isInsideCanvas &&
      (isEyedropperActive ||
        (activeTool !== 'brush' &&
          activeTool !== 'eraser' &&
          activeTool !== 'clone-stamp' &&
          activeTool !== 'healing-brush' &&
          activeTool !== 'select-brush' &&
          activeTool !== 'marquee-rect' &&
          activeTool !== 'marquee-ellipse' &&
          activeTool !== 'gradient' &&
          !isPenTool(activeTool) &&
          !(activeTool === 'direct-select' && Boolean(selectedVectorObjectId))))
    ) {
      if (activeTool === 'select' || activeTool === 'direct-select') {
        onSelectVectorObject(null);
        setSelectedPointIndex(null);
        setEditingTextId(null);
        onSelectLayer?.(null);
        onSelectLayers?.([]);
      }
      return;
    }

    const ev: CanvasToolDispatchEvent = {
      coords,
      nativeEv: e.nativeEvent,
      rect: null,
      isInsideCanvas,
      pointerPressure,
    };

    if (freeTransformRef.current?.active) {
      transformAndSelectToolHandler.onDown(params, toolContextState, ev, e);
      return;
    }
    for (const handler of DOWN_HANDLERS) {
      if (handler.onDown(params, toolContextState, ev, e)) {
        return;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent | PointerEvent) => {
    if ('isPrimary' in e && !e.isPrimary) return;
    if (
      activePointerIdRef.current !== null &&
      'pointerId' in e &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }

    const nativeEv = ('nativeEvent' in e ? e.nativeEvent : e) as Event;
    if (lastHandledPointerMoveEventRef.current === nativeEv) return;
    lastHandledPointerMoveEventRef.current = nativeEv;

    syncCursorTransformNow?.(e.clientX, e.clientY);

    const rect = getContainerRect
      ? getContainerRect()
      : containerRef.current?.getBoundingClientRect() ?? null;
    if (rect) {
      mouseScreenPosRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    const coords = getDocCoords(e);
    if (schedulePointerOverlaysUpdate) {
      schedulePointerOverlaysUpdate({
        docPos: coords,
        screenPos: mouseScreenPosRef.current,
      });
    } else {
      emitCursorPosition({
        docPos: coords,
        screenPos: mouseScreenPosRef.current,
      });
      updatePointerOverlaysDom();
    }

    if (
      (activeTool === 'brush' || activeTool === 'clone-stamp' || activeTool === 'healing-brush') &&
      !isDrawingRef.current
    ) {
      if (e.altKey && !isAltPressedRef.current) {
        isAltPressedRef.current = true;
        setIsAltPressed(true);
      } else if (!e.altKey && isAltPressedRef.current && !isEyedropperSamplingRef.current) {
        isAltPressedRef.current = false;
        setIsAltPressed(false);
      }
    }

    if (
      !isDrawingRef.current &&
      !guideDragRef.current &&
      !textBoxDragRef.current &&
      !isEyedropperSamplingRef.current &&
      !isPanningRef.current &&
      !cropDrag &&
      !isDraggingMirrorAxis &&
      !contourDragRef.current &&
      !gradientDragRef.current &&
      !rotateDragRef.current &&
      !transformDragRef.current &&
      (activeTool === 'eraser' ||
        activeTool === 'brush' ||
        activeTool === 'clone-stamp' ||
        activeTool === 'healing-brush' ||
        activeTool === 'fill' ||
        activeTool === 'eyedropper')
    ) {
      return;
    }

    const ev: CanvasToolDispatchEvent = {
      coords,
      nativeEv,
      rect,
      isInsideCanvas:
        coords.x >= 0 && coords.x <= document.width && coords.y >= 0 && coords.y <= document.height,
      pointerPressure: resolveEffectivePointerPressure(
        'pointerType' in e && e.pointerType ? e.pointerType : 'mouse',
        'pressure' in e && typeof e.pressure === 'number' ? e.pressure : 0.5
      ),
    };

    for (const handler of MOVE_HANDLERS) {
      if (handler.onMove(params, toolContextState, ev, e)) {
        return;
      }
    }
  };

  const handlePointerUp = (e?: React.PointerEvent | PointerEvent) => {
    if (e && 'isPrimary' in e && !e.isPrimary) return;
    if (
      e &&
      'pointerId' in e &&
      activePointerIdRef.current !== null &&
      e.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    releaseCapturedPointer(e && 'pointerId' in e ? e.pointerId : undefined);

    params.lastSnapSigRef.current = '';
    setActiveSnapGuides([]);
    params.setActiveSpacingBadges([]);

    for (const handler of UP_HANDLERS) {
      if (handler.onUp(params, toolContextState, e)) {
        return;
      }
    }
  };

  const handlePointerCancel = (e?: React.PointerEvent | PointerEvent) => {
    handlePointerUp(e);
  };

  const handleCanvasDoubleClick = (e?: React.MouseEvent) => {
    for (const handler of DOUBLE_CLICK_HANDLERS) {
      if (handler.onDoubleClick?.(params, toolContextState, e)) {
        return;
      }
    }
  };

  const { activeInteraction, abortActiveTouchStroke } = useCanvasLifecycleEffects({
    params,
    state: toolContextState,
    draggingCurvatureIdx,
    hasFreeformRawPoints: freeformRawPoints.length > 0,
    isPenDraggingHandle,
    penDraftPointCount,
    clearAllPenDrafts,
    hasGuideDrag: Boolean(guideDrag),
    hasGradientDrag: Boolean(gradientDrag),
    hasTextBoxDrag: Boolean(textBoxDrag),
    hasCornerRadiusDrag: Boolean(cornerRadiusDrag),
    handlePointerMove,
    handlePointerUp,
  });

  const textBoxPreviewRect =
    textBoxDrag &&
    (Math.abs(textBoxDrag.curX - textBoxDrag.startX) >= 4 ||
      Math.abs(textBoxDrag.curY - textBoxDrag.startY) >= 4)
      ? {
          x: Math.min(textBoxDrag.startX, textBoxDrag.curX),
          y: Math.min(textBoxDrag.startY, textBoxDrag.curY),
          width: Math.abs(textBoxDrag.curX - textBoxDrag.startX),
          height: Math.abs(textBoxDrag.curY - textBoxDrag.startY),
        }
      : null;

  return {
    shapeStart,
    shapeCurrent,
    penPoints,
    penHoverDocPt,
    curvatureDraftPoints,
    freeformRawPoints,
    penSegmentHover,
    penAnchorHover,
    isDraggingMirrorAxis,
    setIsDraggingMirrorAxis,
    gradientDrag,
    guideDrag,
    textBoxPreviewRect,
    cornerRadiusDrag,
    startRulerGuideDrag,
    startExistingGuideDrag,
    startCornerRadiusDrag,
    handleGradientHandlePointerDown,
    activeInteraction,
    penDraftPointCount,
    pointerDown: () => activePointerIdRef.current !== null,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleCanvasDoubleClick,
    abortActiveTouchStroke,
  };
}
