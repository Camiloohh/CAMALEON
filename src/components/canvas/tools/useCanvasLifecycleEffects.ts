/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  CanvasInteractionFlags,
  getEscapeCancellationTarget,
  needsWindowMouseUpCapture,
  resolveCanvasInteraction,
  resolveToolSwitchCleanup,
} from '../../../state/canvasInteractionMachine';
import { ToolType } from '../../../types/editor';
import { CanvasToolContextState, UseCanvasPointerHandlersParams } from './types';

interface UseCanvasLifecycleEffectsArgs {
  params: UseCanvasPointerHandlersParams;
  state: CanvasToolContextState;
  draggingCurvatureIdx: number | null;
  hasFreeformRawPoints: boolean;
  isPenDraggingHandle: boolean;
  penDraftPointCount: number;
  clearAllPenDrafts: () => void;
  hasGuideDrag: boolean;
  hasGradientDrag: boolean;
  hasTextBoxDrag: boolean;
  hasCornerRadiusDrag: boolean;
  handlePointerMove: (e: React.PointerEvent | PointerEvent) => void;
  handlePointerUp: (e?: React.PointerEvent | PointerEvent) => void;
}

export function useCanvasLifecycleEffects({
  params,
  state,
  draggingCurvatureIdx,
  hasFreeformRawPoints,
  isPenDraggingHandle,
  penDraftPointCount,
  clearAllPenDrafts,
  hasGuideDrag,
  hasGradientDrag,
  hasTextBoxDrag,
  hasCornerRadiusDrag,
  handlePointerMove,
  handlePointerUp,
}: UseCanvasLifecycleEffectsArgs) {
  const {
    activeTool,
    isPanning,
    isDrawing,
    setIsDrawing,
    isDrawingRef,
    isEyedropperSampling,
    setIsEyedropperSampling,
    isEyedropperSamplingRef,
    brushSessionRef,
    retouchSessionRef,
    pendingSelectionClearDeltaRef,
    strokeLayerRef,
    strokeLayerRectRef,
    pendingExpandedRectRef,
    pendingStrokeDocPtsRef,
    strokeRafRef,
    refreshMarchingAntsPolylines,
    drawMarchingAntsNow,
    setLiveSelectionBrushActive,
    isContourDragging,
    setIsContourDragging,
    contourDragRef,
    lassoDragRef,
    lassoPreviewPoints,
    setLassoPreviewPoints,
    polyLassoState,
    setPolyLassoState,
    setPolyHoverPt,
    magneticState,
    setMagneticState,
    setMagneticPreviewSeg,
    aiBoxDragRef,
    setAiBoxPreview,
    marqueeDragRef,
    marqueePreview,
    setMarqueePreview,
    transformOverridesRef,
    pendingDragCommitRef,
    lastSnapSigRef,
    setSelectedPointIndex,
    draggingPointTarget,
    setDraggingPointTarget,
    transformDrag,
    rotateDrag,
    cropDrag,
    setCropDrag,
    setActiveSnapGuides,
    setActiveSpacingBadges,
    editingTextId,
    setEditingTextId,
    scheduleCompositorRender,
  } = params;

  const {
    pen: { setPenHoverDocPt, setPenSegmentHover, setPenAnchorHover, convertAnchorDragRef },
    shapeStart,
    setShapeStart,
    setShapeCurrent,
    isDraggingMirrorAxis,
    setIsDraggingMirrorAxis,
    gradientDragRef,
    commitGradientDrag,
    guideDragRef,
    setGuideDrag,
    commitTransformDrag,
    commitRotateDrag,
    resetCornerHandlesWrapperDom,
  } = state;

  const hasShapeDrag = Boolean(shapeStart);
  const isPenDraggingHandleOrCurvature =
    isPenDraggingHandle || draggingCurvatureIdx !== null || hasFreeformRawPoints;
  const hasDraggingNode = Boolean(draggingPointTarget) || Boolean(convertAnchorDragRef.current);
  const hasTransformDrag = Boolean(transformDrag);
  const hasRotateDrag = Boolean(rotateDrag);
  const hasCropDrag = Boolean(cropDrag);
  const isEditingText = Boolean(editingTextId);

  const interactionFlags: CanvasInteractionFlags = useMemo(
    () => ({
      isPanning,
      isDrawing,
      isEyedropperSampling,
      hasShapeDrag,
      penPointsCount: penDraftPointCount,
      isPenDraggingHandle: isPenDraggingHandleOrCurvature,
      hasDraggingNode,
      hasTransformDrag,
      hasRotateDrag,
      hasCropDrag,
      isDraggingMirrorAxis,
      hasGradientDrag,
      isDraggingGuide: hasGuideDrag,
      isEditingText,
    }),
    [
      isPanning,
      isDrawing,
      isEyedropperSampling,
      hasShapeDrag,
      penDraftPointCount,
      isPenDraggingHandleOrCurvature,
      hasDraggingNode,
      hasTransformDrag,
      hasRotateDrag,
      hasCropDrag,
      isDraggingMirrorAxis,
      hasGradientDrag,
      hasGuideDrag,
      isEditingText,
    ]
  );

  const interactionFlagsRef = useRef(interactionFlags);
  interactionFlagsRef.current = interactionFlags;
  const activeInteraction = resolveCanvasInteraction(interactionFlags);

  const requiresWindowPointerUp =
    needsWindowMouseUpCapture(interactionFlags) ||
    isContourDragging ||
    Boolean(lassoPreviewPoints) ||
    Boolean(marqueePreview) ||
    hasTextBoxDrag ||
    hasCornerRadiusDrag ||
    draggingCurvatureIdx !== null ||
    hasFreeformRawPoints ||
    hasDraggingNode;

  const handlePointerMoveRef = useRef(handlePointerMove);
  handlePointerMoveRef.current = handlePointerMove;

  const handlePointerUpRef = useRef(handlePointerUp);
  handlePointerUpRef.current = handlePointerUp;

  useEffect(() => {
    if (!requiresWindowPointerUp) return;
    const onWinPointerMove = (ev: PointerEvent) => {
      handlePointerMoveRef.current(ev);
    };
    const onWinPointerUp = (ev: PointerEvent) => {
      handlePointerUpRef.current(ev);
    };
    window.addEventListener('pointermove', onWinPointerMove);
    window.addEventListener('pointerup', onWinPointerUp);
    window.addEventListener('pointercancel', onWinPointerUp);
    return () => {
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerUp);
      window.removeEventListener('pointercancel', onWinPointerUp);
    };
  }, [requiresWindowPointerUp]);

  const prevToolRef = useRef<ToolType>(activeTool);
  const polyLassoActiveRef = useRef(Boolean(polyLassoState));
  polyLassoActiveRef.current = Boolean(polyLassoState);
  const magneticActiveRef = useRef(Boolean(magneticState));
  magneticActiveRef.current = Boolean(magneticState);

  useEffect(() => {
    const prev = prevToolRef.current;
    if (prev !== activeTool) {
      const cleanup = resolveToolSwitchCleanup(prev, activeTool);
      setPenHoverDocPt(null);
      setPenSegmentHover(null);
      setPenAnchorHover(null);
      if (cleanup.clearShapeDrag) {
        setShapeStart(null);
        setShapeCurrent(null);
      }
      if (cleanup.clearPenPath) {
        clearAllPenDrafts();
      }
      if (cleanup.clearNodeDrag) {
        setDraggingPointTarget(null);
        convertAnchorDragRef.current = null;
      }
      if (cleanup.clearNodeSelection) setSelectedPointIndex(null);
      if (cleanup.clearCropDrag) {
        setCropDrag(null);
        lastSnapSigRef.current = '';
        setActiveSnapGuides([]);
      }
      if (cleanup.clearTextEdit) setEditingTextId(null);
      if (cleanup.clearTransformDrag) {
        transformOverridesRef.current.clear();
        pendingDragCommitRef.current = null;
        resetCornerHandlesWrapperDom();
        commitTransformDrag(null);
        setActiveSnapGuides([]);
        setActiveSpacingBadges([]);
      }
      if (cleanup.clearRotateDrag) {
        transformOverridesRef.current.clear();
        pendingDragCommitRef.current = null;
        resetCornerHandlesWrapperDom();
        commitRotateDrag(null);
      }
      if (cleanup.clearGradientDrag && gradientDragRef.current) {
        if (gradientDragRef.current.layerId) {
          transformOverridesRef.current.delete(gradientDragRef.current.layerId);
        }
        commitGradientDrag(null);
        setActiveSnapGuides([]);
      }
      if (activeTool !== 'lasso') {
        lassoDragRef.current = null;
        setLassoPreviewPoints(null);
      }
      if (activeTool !== 'marquee-rect' && activeTool !== 'marquee-ellipse') {
        marqueeDragRef.current = null;
        setMarqueePreview(null);
      }
      if (activeTool !== 'poly-lasso' && polyLassoActiveRef.current) {
        setPolyLassoState(null);
        setPolyHoverPt(null);
      }
      if (activeTool !== 'magnetic-lasso' && magneticActiveRef.current) {
        setMagneticState(null);
        setMagneticPreviewSeg(null);
      }
      if (contourDragRef.current) {
        contourDragRef.current = null;
        setIsContourDragging(false);
        drawMarchingAntsNow();
      }
      prevToolRef.current = activeTool;
    }
  }, [
    activeTool,
    clearAllPenDrafts,
    commitGradientDrag,
    commitRotateDrag,
    commitTransformDrag,
    contourDragRef,
    convertAnchorDragRef,
    drawMarchingAntsNow,
    gradientDragRef,
    lassoDragRef,
    lastSnapSigRef,
    marqueeDragRef,
    pendingDragCommitRef,
    resetCornerHandlesWrapperDom,
    setActiveSnapGuides,
    setActiveSpacingBadges,
    setCropDrag,
    setDraggingPointTarget,
    setEditingTextId,
    setIsContourDragging,
    setLassoPreviewPoints,
    setMagneticPreviewSeg,
    setMagneticState,
    setMarqueePreview,
    setPenAnchorHover,
    setPenHoverDocPt,
    setPenSegmentHover,
    setPolyHoverPt,
    setPolyLassoState,
    setSelectedPointIndex,
    setShapeCurrent,
    setShapeStart,
    transformOverridesRef,
  ]);

  useEffect(() => {
    if (activeInteraction === 'idle') return;
    const onEscapeKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = getEscapeCancellationTarget(interactionFlagsRef.current);
      switch (target) {
        case 'editing-text':
          setEditingTextId(null);
          break;
        case 'transforming':
          transformOverridesRef.current.clear();
          pendingDragCommitRef.current = null;
          resetCornerHandlesWrapperDom();
          commitTransformDrag(null);
          setActiveSnapGuides([]);
          setActiveSpacingBadges([]);
          scheduleCompositorRender(1);
          break;
        case 'rotating':
          transformOverridesRef.current.clear();
          pendingDragCommitRef.current = null;
          resetCornerHandlesWrapperDom();
          commitRotateDrag(null);
          scheduleCompositorRender(1);
          break;
        case 'cropping':
          setCropDrag(null);
          lastSnapSigRef.current = '';
          setActiveSnapGuides([]);
          break;
        case 'dragging-mirror-axis':
          setIsDraggingMirrorAxis(false);
          break;
        case 'dragging-guide':
          guideDragRef.current = null;
          setGuideDrag(null);
          break;
        case 'dragging-gradient':
          if (gradientDragRef.current?.layerId) {
            transformOverridesRef.current.delete(gradientDragRef.current.layerId);
          }
          commitGradientDrag(null);
          setActiveSnapGuides([]);
          scheduleCompositorRender(1);
          break;
        case 'dragging-node':
          setDraggingPointTarget(null);
          convertAnchorDragRef.current = null;
          break;
        case 'shaping':
          setShapeStart(null);
          setShapeCurrent(null);
          break;
        case 'pen-building':
          clearAllPenDrafts();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onEscapeKey);
    return () => window.removeEventListener('keydown', onEscapeKey);
  }, [
    activeInteraction,
    clearAllPenDrafts,
    commitGradientDrag,
    commitRotateDrag,
    commitTransformDrag,
    convertAnchorDragRef,
    gradientDragRef,
    guideDragRef,
    lastSnapSigRef,
    pendingDragCommitRef,
    resetCornerHandlesWrapperDom,
    scheduleCompositorRender,
    setActiveSnapGuides,
    setActiveSpacingBadges,
    setCropDrag,
    setDraggingPointTarget,
    setEditingTextId,
    setGuideDrag,
    setIsDraggingMirrorAxis,
    setShapeCurrent,
    setShapeStart,
    transformOverridesRef,
  ]);

  const abortActiveTouchStroke = useCallback(() => {
    if (brushSessionRef.current) {
      try {
        brushSessionRef.current.abort();
      } catch {
        // Ignore abort cleanup errors on already-disposed sessions
      }
      brushSessionRef.current = null;
    }
    retouchSessionRef.current = null;
    pendingSelectionClearDeltaRef.current = null;
    strokeLayerRef.current = null;
    strokeLayerRectRef.current = null;
    pendingExpandedRectRef.current = null;
    pendingStrokeDocPtsRef.current = [];
    if (strokeRafRef.current !== null) {
      cancelAnimationFrame(strokeRafRef.current);
      strokeRafRef.current = null;
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      setIsDrawing(false);
    }
    setLiveSelectionBrushActive(false);
    marqueeDragRef.current = null;
    setMarqueePreview(null);
    lassoDragRef.current = null;
    setLassoPreviewPoints(null);
    aiBoxDragRef.current = null;
    setAiBoxPreview(null);
    setShapeStart(null);
    setShapeCurrent(null);
    setIsEyedropperSampling(false);
    isEyedropperSamplingRef.current = false;
    refreshMarchingAntsPolylines();
    scheduleCompositorRender(1, 'settled');
  }, [
    aiBoxDragRef,
    brushSessionRef,
    isDrawingRef,
    isEyedropperSamplingRef,
    lassoDragRef,
    marqueeDragRef,
    pendingExpandedRectRef,
    pendingSelectionClearDeltaRef,
    pendingStrokeDocPtsRef,
    refreshMarchingAntsPolylines,
    retouchSessionRef,
    scheduleCompositorRender,
    setAiBoxPreview,
    setIsDrawing,
    setIsEyedropperSampling,
    setLassoPreviewPoints,
    setLiveSelectionBrushActive,
    setMarqueePreview,
    setShapeCurrent,
    setShapeStart,
    strokeLayerRectRef,
    strokeLayerRef,
    strokeRafRef,
  ]);

  return {
    activeInteraction,
    abortActiveTouchStroke,
  };
}
