/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isSelectionTool } from '../../../constants/shortcuts';
import { computeAutoAnchorIntervalPx } from '../../../engine/magneticLasso';
import { extractAdaptiveMarchingAntsPolylines } from '../../../engine/marchingAnts';
import {
  clearSelectionWithDelta,
  getSelectionAlphaAt,
  translateSelectionMaskWithDelta,
} from '../../../engine/selectionEngine';
import { surfaceStore } from '../../../engine/SurfaceStore';
import { TiledBrushSession } from '../../../engine/tiledBrushRunner';
import {
  getLassoCaptureMinStep,
  smoothClosedLassoPolygon,
  smoothLiveLassoPreview,
} from '../../../engine/lassoSmoothing';
import { extractCoalescedClientSamples } from '../canvasHelpers';
import { CanvasToolHandler } from './types';

export const selectionToolHandler: CanvasToolHandler = {
  id: 'selection',

  onDown(params, state, ev, e) {
    const {
      document,
      activeTool,
      selectionState,
      selectionToolSettingsRef,
      zoomRef,
      setIsDrawing,
      isDrawingRef,
      strokeTargetTypeRef,
      brushSessionRef,
      strokeSelectionBrushModeRef,
      pendingSelectionClearDeltaRef,
      strokeLayerRef,
      strokeLayerRectRef,
      pendingExpandedRectRef,
      strokeModeRef,
      stabilizedPtRef,
      curveMidPtRef,
      lastRawPtRef,
      carryDistRef,
      dabCountRef,
      pendingStrokeDocPtsRef,
      stampInitialDabOnSession,
      drawMarchingAntsNow,
      refreshMarchingAntsPolylines,
      lastAntsStrokeRefreshRef,
      setLiveSelectionBrushActive,
      contourDragRef,
      setIsContourDragging,
      lassoDragRef,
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
      setMarqueePreview,
      getEffectiveSelectionMode,
      commitPolygonSelection,
      snapDocPtToEdge,
      computeLiveWireDocSegment,
      hasFreshMagneticEdgeMap,
      ensureMagneticEdgeMap,
      onMagicWandSelect,
    } = params;
    const { tryCapturePointer } = state;
    const { coords } = ev;

    if (!isSelectionTool(activeTool)) return false;

    const effSelMode = getEffectiveSelectionMode(e);
    const selId = selectionState?.surfaceId || 'surf_selection_active';
    const selSurf = surfaceStore.getOrCreate(selId, document.width, document.height, [255, 255, 255, 0]);

    if (activeTool === 'select-brush') {
      if (effSelMode === 'new' && selectionState?.hasSelection) {
        pendingSelectionClearDeltaRef.current = clearSelectionWithDelta(selSurf);
      } else {
        pendingSelectionClearDeltaRef.current = null;
      }
      const session = new TiledBrushSession(
        selSurf,
        'selection',
        [255, 255, 255],
        255,
        100,
        undefined,
        effSelMode
      );
      brushSessionRef.current = session;
      strokeModeRef.current = effSelMode === 'subtract' ? 'eraser' : 'brush';
      strokeTargetTypeRef.current = 'selection';
      strokeSelectionBrushModeRef.current = effSelMode;
      strokeLayerRef.current = null;
      strokeLayerRectRef.current = {
        x: 0,
        y: 0,
        width: document.width,
        height: document.height,
        rotation: 0,
      };
      pendingExpandedRectRef.current = null;

      tryCapturePointer(e);
      isDrawingRef.current = true;
      setIsDrawing(true);
      setLiveSelectionBrushActive(true);
      stabilizedPtRef.current = coords;
      curveMidPtRef.current = coords;
      lastRawPtRef.current = coords;
      carryDistRef.current = 0;
      dabCountRef.current = 0;
      pendingStrokeDocPtsRef.current = [];
      lastAntsStrokeRefreshRef.current = performance.now();

      stampInitialDabOnSession(session, coords, coords, 0, 0, document.width, document.height, 0);
      refreshMarchingAntsPolylines();
      return true;
    }

    if (activeTool === 'ai-select') {
      tryCapturePointer(e);
      const clampedX = Math.max(0, Math.min(document.width, coords.x));
      const clampedY = Math.max(0, Math.min(document.height, coords.y));
      aiBoxDragRef.current = {
        startX: clampedX,
        startY: clampedY,
        curX: clampedX,
        curY: clampedY,
        mode: effSelMode,
      };
      setAiBoxPreview(null);
      return true;
    }

    if (activeTool === 'magic-wand') {
      onMagicWandSelect?.(coords.x, coords.y, effSelMode);
      return true;
    }

    if (
      (activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') &&
      selectionToolSettingsRef.current?.marqueeMode === 'fixed-size'
    ) {
      const shape = activeTool === 'marquee-ellipse' ? 'ellipse' : 'rect';
      const fw = Math.max(1, Math.round(selectionToolSettingsRef.current?.marqueeWidth ?? 200));
      const fh = Math.max(1, Math.round(selectionToolSettingsRef.current?.marqueeHeight ?? 200));
      tryCapturePointer(e);
      marqueeDragRef.current = {
        shape,
        anchorX: coords.x,
        anchorY: coords.y,
        curX: coords.x,
        curY: coords.y,
        mode: effSelMode,
        fixedWidth: fw,
        fixedHeight: fh,
      };
      setMarqueePreview({
        shape,
        x: Math.round(coords.x - fw / 2),
        y: Math.round(coords.y - fh / 2),
        width: fw,
        height: fh,
      });
      return true;
    }

    const canStartContourMove =
      !polyLassoState &&
      !magneticState &&
      effSelMode === 'new' &&
      !e.shiftKey &&
      !e.altKey &&
      Boolean(selectionState?.hasSelection) &&
      getSelectionAlphaAt(selSurf, coords.x, coords.y) >= 128;

    if (canStartContourMove) {
      tryCapturePointer(e);
      contourDragRef.current = { startX: coords.x, startY: coords.y, dx: 0, dy: 0 };
      setIsContourDragging(true);
      drawMarchingAntsNow();
      return true;
    }

    if (activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') {
      const shape = activeTool === 'marquee-ellipse' ? 'ellipse' : 'rect';
      tryCapturePointer(e);
      marqueeDragRef.current = {
        shape,
        anchorX: coords.x,
        anchorY: coords.y,
        curX: coords.x,
        curY: coords.y,
        mode: effSelMode,
      };
      setMarqueePreview(null);
      return true;
    }

    if (activeTool === 'lasso') {
      tryCapturePointer(e);
      const startPt = {
        x: Math.max(0, Math.min(document.width, coords.x)),
        y: Math.max(0, Math.min(document.height, coords.y)),
      };
      lassoDragRef.current = { rawPoints: [startPt], points: [startPt], mode: effSelMode };
      setLassoPreviewPoints([startPt]);
      return true;
    }

    if (activeTool === 'poly-lasso') {
      if (!polyLassoState) {
        setPolyLassoState({ points: [coords], mode: effSelMode });
        setPolyHoverPt(coords);
        return true;
      }
      const first = polyLassoState.points[0];
      if (
        polyLassoState.points.length >= 3 &&
        Math.hypot(coords.x - first.x, coords.y - first.y) * zoomRef.current <= 10
      ) {
        const pts = polyLassoState.points;
        const m = polyLassoState.mode;
        setPolyLassoState(null);
        setPolyHoverPt(null);
        commitPolygonSelection(pts, m, 'Selección Lazo Poligonal');
        return true;
      }
      setPolyLassoState(prev => (prev ? { ...prev, points: [...prev.points, coords] } : prev));
      setPolyHoverPt(coords);
      return true;
    }

    if (activeTool === 'magnetic-lasso') {
      const freshEdgeMap = hasFreshMagneticEdgeMap();
      const snapped = snapDocPtToEdge(coords);
      if (!magneticState) {
        setMagneticState({
          anchors: [{ anchor: snapped, segmentToHere: [snapped] }],
          mode: effSelMode,
        });
        setMagneticPreviewSeg([snapped]);
        if (!freshEdgeMap) {
          void ensureMagneticEdgeMap().then(edgeMap => {
            if (!edgeMap) return;
            const reSnapped = snapDocPtToEdge(coords);
            setMagneticState(prev =>
              prev && prev.anchors.length === 1
                ? { ...prev, anchors: [{ anchor: reSnapped, segmentToHere: [reSnapped] }] }
                : prev
            );
          });
        }
        return true;
      }
      const first = magneticState.anchors[0].anchor;
      if (
        magneticState.anchors.length >= 2 &&
        Math.hypot(coords.x - first.x, coords.y - first.y) * zoomRef.current <= 10
      ) {
        const closeSeg = computeLiveWireDocSegment(
          magneticState.anchors[magneticState.anchors.length - 1].anchor,
          first
        );
        const allPts = [...magneticState.anchors.flatMap(a => a.segmentToHere), ...closeSeg];
        const m = magneticState.mode;
        setMagneticState(null);
        setMagneticPreviewSeg(null);
        if (allPts.length >= 3) {
          commitPolygonSelection(allPts, m, 'Selección Lazo Magnético');
        }
        return true;
      }
      if (!freshEdgeMap) {
        void ensureMagneticEdgeMap();
      }
      const prevAnchor = magneticState.anchors[magneticState.anchors.length - 1].anchor;
      const seg = computeLiveWireDocSegment(prevAnchor, snapped);
      setMagneticState(prev =>
        prev ? { ...prev, anchors: [...prev.anchors, { anchor: snapped, segmentToHere: seg }] } : prev
      );
      setMagneticPreviewSeg([snapped]);
      return true;
    }

    return false;
  },

  onMove(params, _state, ev, e) {
    const {
      document,
      activeTool,
      selectionToolSettingsRef,
      zoomRef,
      getDocCoordsFromClient,
      drawMarchingAntsNow,
      contourDragRef,
      lassoDragRef,
      setLassoPreviewPoints,
      polyLassoState,
      setPolyHoverPt,
      magneticState,
      setMagneticState,
      setMagneticPreviewSeg,
      aiBoxDragRef,
      setAiBoxPreview,
      marqueeDragRef,
      setMarqueePreview,
      snapDocPtToEdge,
      computeLiveWireDocSegment,
      hasFreshMagneticEdgeMap,
      ensureMagneticEdgeMap,
    } = params;
    const { coords, nativeEv } = ev;

    if (contourDragRef.current) {
      contourDragRef.current.dx = coords.x - contourDragRef.current.startX;
      contourDragRef.current.dy = coords.y - contourDragRef.current.startY;
      drawMarchingAntsNow();
      return true;
    }

    if (aiBoxDragRef.current) {
      const clampedX = Math.max(0, Math.min(document.width, coords.x));
      const clampedY = Math.max(0, Math.min(document.height, coords.y));
      aiBoxDragRef.current.curX = clampedX;
      aiBoxDragRef.current.curY = clampedY;
      const dx = clampedX - aiBoxDragRef.current.startX;
      const dy = clampedY - aiBoxDragRef.current.startY;
      if (Math.hypot(dx, dy) >= 5) {
        setAiBoxPreview({
          x: Math.min(aiBoxDragRef.current.startX, clampedX),
          y: Math.min(aiBoxDragRef.current.startY, clampedY),
          width: Math.abs(dx),
          height: Math.abs(dy),
        });
      } else {
        setAiBoxPreview(null);
      }
      return true;
    }

    if (marqueeDragRef.current) {
      const drag = marqueeDragRef.current;
      drag.curX = coords.x;
      drag.curY = coords.y;
      if (drag.fixedWidth !== undefined && drag.fixedHeight !== undefined) {
        setMarqueePreview({
          shape: drag.shape,
          x: Math.round(coords.x - drag.fixedWidth / 2),
          y: Math.round(coords.y - drag.fixedHeight / 2),
          width: drag.fixedWidth,
          height: drag.fixedHeight,
        });
        return true;
      }
      const dx = coords.x - drag.anchorX;
      const dy = coords.y - drag.anchorY;
      const lockSquare = selectionToolSettingsRef.current?.marqueeMode === '1:1' || e.shiftKey;
      const absW = lockSquare ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx);
      const absH = lockSquare ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dy);
      if (e.altKey) {
        setMarqueePreview({
          shape: drag.shape,
          x: Math.round(drag.anchorX - absW),
          y: Math.round(drag.anchorY - absH),
          width: Math.round(absW * 2),
          height: Math.round(absH * 2),
        });
      } else {
        setMarqueePreview({
          shape: drag.shape,
          x: Math.round(dx >= 0 ? drag.anchorX : drag.anchorX - absW),
          y: Math.round(dy >= 0 ? drag.anchorY : drag.anchorY - absH),
          width: Math.round(absW),
          height: Math.round(absH),
        });
      }
      return true;
    }

    if (lassoDragRef.current) {
      const drag = lassoDragRef.current;
      const rawPts = drag.rawPoints ?? drag.points;
      if (!drag.rawPoints) drag.rawPoints = rawPts;
      const minStep = getLassoCaptureMinStep(zoomRef.current);
      const samples = extractCoalescedClientSamples(
        nativeEv,
        e.clientX,
        e.clientY,
        0.5,
        'pointerType' in e && e.pointerType ? e.pointerType : 'mouse'
      );
      let pushed = false;
      for (const s of samples) {
        const sCoords = getDocCoordsFromClient(s.clientX, s.clientY);
        const last = rawPts[rawPts.length - 1];
        if (!last || Math.hypot(sCoords.x - last.x, sCoords.y - last.y) >= minStep) {
          rawPts.push({
            x: Math.max(0, Math.min(document.width, sCoords.x)),
            y: Math.max(0, Math.min(document.height, sCoords.y)),
          });
          pushed = true;
        }
      }
      if (pushed) {
        const smoothedPreview = smoothLiveLassoPreview(rawPts, zoomRef.current);
        drag.points = smoothedPreview;
        setLassoPreviewPoints(smoothedPreview);
      }
      return true;
    }

    if (activeTool === 'poly-lasso' && polyLassoState) {
      setPolyHoverPt(coords);
      return true;
    }

    if (activeTool === 'magnetic-lasso' && magneticState) {
      if (!hasFreshMagneticEdgeMap()) {
        void ensureMagneticEdgeMap();
      }
      const lastAnchor = magneticState.anchors[magneticState.anchors.length - 1].anchor;
      const snappedHover = snapDocPtToEdge(coords);
      const seg = computeLiveWireDocSegment(lastAnchor, snappedHover);
      const intervalPx = computeAutoAnchorIntervalPx(selectionToolSettingsRef.current?.magneticFrequency ?? 50);
      let segLen = 0;
      for (let i = 1; i < seg.length; i++) {
        segLen += Math.hypot(seg[i].x - seg[i - 1].x, seg[i].y - seg[i - 1].y);
      }
      if (segLen >= intervalPx && seg.length >= 4) {
        const dropIdx = Math.max(2, Math.floor(seg.length * 0.65));
        const anchorPt = seg[dropIdx];
        const committedSeg = seg.slice(0, dropIdx + 1);
        const remSeg = seg.slice(dropIdx);
        setMagneticState(prev =>
          prev ? { ...prev, anchors: [...prev.anchors, { anchor: anchorPt, segmentToHere: committedSeg }] } : prev
        );
        setMagneticPreviewSeg(remSeg);
      } else {
        setMagneticPreviewSeg(seg);
      }
      return true;
    }

    return false;
  },

  onUp(params, _state, e) {
    const {
      document,
      selectionState,
      selectionToolSettingsRef,
      zoomRef,
      cachedAntsPolylinesRef,
      drawMarchingAntsNow,
      contourDragRef,
      setIsContourDragging,
      lassoDragRef,
      setLassoPreviewPoints,
      aiBoxDragRef,
      setAiBoxPreview,
      marqueeDragRef,
      setMarqueePreview,
      commitPolygonSelection,
      onCommitSelectionChange,
      onAiSelectPrompt,
      onMarqueeSelect,
    } = params;

    if (contourDragRef.current) {
      const drag = contourDragRef.current;
      contourDragRef.current = null;
      setIsContourDragging(false);
      const selSurf = selectionState?.surfaceId ? surfaceStore.get(selectionState.surfaceId) : undefined;
      if (selSurf) {
        const rdx = Math.round(drag.dx);
        const rdy = Math.round(drag.dy);
        if (Math.hypot(drag.dx, drag.dy) >= 2 && (rdx !== 0 || rdy !== 0)) {
          const tDelta = translateSelectionMaskWithDelta(selSurf, rdx, rdy);
          if (tDelta) {
            cachedAntsPolylinesRef.current = extractAdaptiveMarchingAntsPolylines(selSurf, 128).polylines;
            drawMarchingAntsNow();
            onCommitSelectionChange?.({ delta: tDelta, actionName: 'Mover Selección' });
          } else {
            drawMarchingAntsNow();
          }
        } else {
          const clearDelta = clearSelectionWithDelta(selSurf);
          cachedAntsPolylinesRef.current = [];
          drawMarchingAntsNow();
          onCommitSelectionChange?.({ delta: clearDelta, actionName: 'Deseleccionar' });
        }
      }
      return true;
    }

    if (aiBoxDragRef.current) {
      const drag = aiBoxDragRef.current;
      aiBoxDragRef.current = null;
      setAiBoxPreview(null);
      const dx = drag.curX - drag.startX;
      const dy = drag.curY - drag.startY;
      if (Math.hypot(dx, dy) >= 6) {
        onAiSelectPrompt?.({
          box: {
            x: Math.round(Math.min(drag.startX, drag.curX)),
            y: Math.round(Math.min(drag.startY, drag.curY)),
            width: Math.max(4, Math.round(Math.abs(dx))),
            height: Math.max(4, Math.round(Math.abs(dy))),
          },
          mode: drag.mode,
        });
      } else {
        onAiSelectPrompt?.({
          point: {
            x: Math.round(drag.startX),
            y: Math.round(drag.startY),
            label: 1,
          },
          mode: drag.mode,
        });
      }
      return true;
    }

    if (marqueeDragRef.current) {
      const drag = marqueeDragRef.current;
      marqueeDragRef.current = null;
      setMarqueePreview(null);
      if (drag.fixedWidth !== undefined && drag.fixedHeight !== undefined) {
        onMarqueeSelect?.(
          drag.shape,
          {
            x: Math.round(drag.curX - drag.fixedWidth / 2),
            y: Math.round(drag.curY - drag.fixedHeight / 2),
            width: drag.fixedWidth,
            height: drag.fixedHeight,
          },
          drag.mode
        );
        return true;
      }
      const dx = drag.curX - drag.anchorX;
      const dy = drag.curY - drag.anchorY;
      const lockSquare =
        selectionToolSettingsRef.current?.marqueeMode === '1:1' || Boolean(e?.shiftKey);
      const absW = lockSquare ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx);
      const absH = lockSquare ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dy);
      const isAlt = Boolean(e?.altKey);
      const finalRect = isAlt
        ? {
            x: Math.round(drag.anchorX - absW),
            y: Math.round(drag.anchorY - absH),
            width: Math.round(absW * 2),
            height: Math.round(absH * 2),
          }
        : {
            x: Math.round(dx >= 0 ? drag.anchorX : drag.anchorX - absW),
            y: Math.round(dy >= 0 ? drag.anchorY : drag.anchorY - absH),
            width: Math.round(absW),
            height: Math.round(absH),
          };
      if (finalRect.width >= 2 && finalRect.height >= 2) {
        onMarqueeSelect?.(drag.shape, finalRect, drag.mode);
      } else if (drag.mode === 'new' && selectionState?.hasSelection && selectionState.surfaceId) {
        const selSurf = surfaceStore.get(selectionState.surfaceId);
        if (selSurf) {
          const clearDelta = clearSelectionWithDelta(selSurf);
          cachedAntsPolylinesRef.current = [];
          drawMarchingAntsNow();
          onCommitSelectionChange?.({ delta: clearDelta, actionName: 'Deseleccionar' });
        }
      }
      return true;
    }

    if (lassoDragRef.current) {
      const drag = lassoDragRef.current;
      lassoDragRef.current = null;
      setLassoPreviewPoints(null);
      const rawPts = drag.rawPoints ?? drag.points;
      const finalPts = smoothClosedLassoPolygon(rawPts, zoomRef.current, {
        width: document.width,
        height: document.height,
      });
      if (finalPts.length >= 3) {
        commitPolygonSelection(finalPts, drag.mode, 'Selección Lazo');
      } else if (drag.mode === 'new' && selectionState?.hasSelection && selectionState.surfaceId) {
        const selSurf = surfaceStore.get(selectionState.surfaceId);
        if (selSurf) {
          const clearDelta = clearSelectionWithDelta(selSurf);
          cachedAntsPolylinesRef.current = [];
          drawMarchingAntsNow();
          onCommitSelectionChange?.({ delta: clearDelta, actionName: 'Deseleccionar' });
        }
      }
      return true;
    }

    return false;
  },

  onDoubleClick(params) {
    const {
      activeTool,
      polyLassoState,
      setPolyLassoState,
      setPolyHoverPt,
      magneticState,
      setMagneticState,
      setMagneticPreviewSeg,
      commitPolygonSelection,
      computeLiveWireDocSegment,
    } = params;

    if (activeTool === 'poly-lasso' && polyLassoState && polyLassoState.points.length >= 3) {
      const pts = polyLassoState.points;
      const m = polyLassoState.mode;
      setPolyLassoState(null);
      setPolyHoverPt(null);
      commitPolygonSelection(pts, m, 'Selección Lazo Poligonal');
      return true;
    }

    if (activeTool === 'magnetic-lasso' && magneticState && magneticState.anchors.length >= 2) {
      const first = magneticState.anchors[0].anchor;
      const closeSeg = computeLiveWireDocSegment(
        magneticState.anchors[magneticState.anchors.length - 1].anchor,
        first
      );
      const allPts = [...magneticState.anchors.flatMap(a => a.segmentToHere), ...closeSeg];
      const m = magneticState.mode;
      setMagneticState(null);
      setMagneticPreviewSeg(null);
      if (allPts.length >= 3) {
        commitPolygonSelection(allPts, m, 'Selección Lazo Magnético');
      }
      return true;
    }

    return false;
  },
};
