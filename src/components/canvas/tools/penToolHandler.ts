/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BezierPoint } from '../../../types/editor';
import { rotatePoint } from '../../../utils/jointBoundingBox';
import {
  getVisualLayersTopToBottom,
  hitTestVectorObject,
  isLayerOrParentHiddenDeep,
  isLayerOrParentLocked,
} from '../../../utils/layerHitTest';
import {
  CurvatureDraftPoint,
  findNearestSegmentPoint,
  simplifyAndFitFreeformPath,
  snapPointTo45Degrees,
  splitSegmentAtT,
} from '../../../utils/penGeometry';
import { canConvertVectorObjectToEditablePath } from '../../../utils/shapeGeometry';
import { computeBoundingBox } from '../../../utils/vector';
import { convertShapeToPoints, extractCoalescedClientSamples } from '../canvasHelpers';
import { CanvasToolHandler } from './types';

export const penToolHandler: CanvasToolHandler = {
  id: 'pen',

  onDown(params, state, ev, e) {
    const {
      layers,
      activeLayerId,
      activeLayer,
      selectedVectorObjectId,
      activeTool,
      zoomRef,
      setSelectedPointIndex,
      setDraggingPointTarget,
      onSelectLayer,
      onUpdateVectorObject,
      onDeleteVectorObject,
      onSelectVectorObject,
    } = params;
    const {
      pen: {
        penPoints,
        setPenPoints,
        setIsPenDraggingHandle,
        curvatureDraftPointsRef,
        setCurvatureDraftPoints,
        draggingCurvatureIdxRef,
        setDraggingCurvatureIdx,
        curvatureDragMovedRef,
        freeformRawPointsRef,
        setFreeformRawPoints,
        setPenSegmentHover,
        setPenAnchorHover,
        convertAnchorDragRef,
        nodeDragMovedRef,
        finishPenPath,
        finishCurvaturePath,
        findOrActivateEditableVectorAt,
      },
      tryCapturePointer,
    } = state;
    const { coords } = ev;

    if (activeTool === 'pen') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 14 / effZoom;
      if (penPoints.length > 2) {
        const first = penPoints[0];
        if (Math.hypot(coords.x - first.x, coords.y - first.y) < hitRadius) {
          finishPenPath(true);
          return true;
        }
      }
      if (penPoints.length > 0 && e.altKey) {
        const lastIdx = penPoints.length - 1;
        const lastPt = penPoints[lastIdx];
        if (Math.hypot(coords.x - lastPt.x, coords.y - lastPt.y) < hitRadius) {
          setPenPoints(prev =>
            prev.map((p, idx) => (idx === lastIdx ? { ...p, handleOut: undefined } : p))
          );
          return true;
        }
      }
      const snappedCoords =
        e.shiftKey && penPoints.length > 0
          ? snapPointTo45Degrees(penPoints[penPoints.length - 1], coords)
          : coords;
      const newPoint: BezierPoint = {
        x: Math.round(snappedCoords.x * 10) / 10,
        y: Math.round(snappedCoords.y * 10) / 10,
      };
      tryCapturePointer(e);
      setPenPoints(prev => [...prev, newPoint]);
      setIsPenDraggingHandle(true);
      return true;
    }

    if (activeTool === 'pen-curvature') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 12 / effZoom;
      const curPts = curvatureDraftPointsRef.current;
      const hitIdx = curPts.findIndex(p => Math.hypot(coords.x - p.x, coords.y - p.y) < hitRadius);

      if (hitIdx !== -1) {
        if (hitIdx === 0 && curPts.length > 2 && !e.altKey) {
          finishCurvaturePath(true);
          return true;
        }
        if (e.altKey) {
          const next = curPts.map((p, idx) =>
            idx === hitIdx ? { ...p, isCorner: !p.isCorner } : p
          );
          curvatureDraftPointsRef.current = next;
          setCurvatureDraftPoints(next);
          return true;
        }
        tryCapturePointer(e);
        draggingCurvatureIdxRef.current = hitIdx;
        setDraggingCurvatureIdx(hitIdx);
        curvatureDragMovedRef.current = false;
        return true;
      }

      const nextPt: CurvatureDraftPoint = {
        x: Math.round(coords.x * 10) / 10,
        y: Math.round(coords.y * 10) / 10,
        ...(e.altKey ? { isCorner: true } : {}),
      };
      const next = [...curPts, nextPt];
      tryCapturePointer(e);
      curvatureDraftPointsRef.current = next;
      setCurvatureDraftPoints(next);
      draggingCurvatureIdxRef.current = next.length - 1;
      setDraggingCurvatureIdx(next.length - 1);
      curvatureDragMovedRef.current = false;
      return true;
    }

    if (activeTool === 'pen-freeform') {
      tryCapturePointer(e);
      freeformRawPointsRef.current = [coords];
      setFreeformRawPoints([coords]);
      return true;
    }

    if (activeTool === 'pen-add-point') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 14 / effZoom;
      const target = findOrActivateEditableVectorAt(coords, hitRadius);
      if (!target) return true;
      const localPt = { x: coords.x - (target.layer.x || 0), y: coords.y - (target.layer.y || 0) };
      const segHit = findNearestSegmentPoint(target.points, Boolean(target.obj.closed), localPt, hitRadius);
      if (!segHit) return true;
      const splitRes = splitSegmentAtT(
        target.points,
        Boolean(target.obj.closed),
        segHit.segmentIndex,
        segHit.t
      );
      if (splitRes) {
        const bbox = computeBoundingBox(splitRes.points);
        onUpdateVectorObject(
          target.layer.id,
          target.obj.id,
          {
            points: splitRes.points,
            x: bbox.x,
            y: bbox.y,
            width: bbox.width,
            height: bbox.height,
          },
          'Añadir Punto de Ancla'
        );
        setSelectedPointIndex(splitRes.insertedIndex);
        setPenSegmentHover(null);
      }
      return true;
    }

    if (activeTool === 'pen-delete-point') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 12 / effZoom;
      const target = findOrActivateEditableVectorAt(coords, hitRadius);
      if (!target) return true;
      const localX = coords.x - (target.layer.x || 0);
      const localY = coords.y - (target.layer.y || 0);
      const hitIdx = target.points.findIndex(pt => Math.hypot(localX - pt.x, localY - pt.y) < hitRadius);
      if (hitIdx === -1) return true;

      if (target.points.length > 2) {
        const nextPts = target.points.filter((_, idx) => idx !== hitIdx);
        const bbox = computeBoundingBox(nextPts);
        onUpdateVectorObject(
          target.layer.id,
          target.obj.id,
          {
            points: nextPts,
            x: bbox.x,
            y: bbox.y,
            width: bbox.width,
            height: bbox.height,
          },
          'Eliminar Punto de Ancla'
        );
        setSelectedPointIndex(null);
        setPenAnchorHover(null);
      } else {
        onDeleteVectorObject?.(target.layer.id, target.obj.id);
        setSelectedPointIndex(null);
        setPenAnchorHover(null);
        onSelectVectorObject(null);
      }
      return true;
    }

    if (activeTool === 'pen-convert-point') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const anchorRadius = 12 / effZoom;
      const handleRadius = 10 / effZoom;
      const target = findOrActivateEditableVectorAt(coords, anchorRadius);
      if (!target) return true;
      const localX = coords.x - (target.layer.x || 0);
      const localY = coords.y - (target.layer.y || 0);

      for (let i = 0; i < target.points.length; i++) {
        const pt = target.points[i];
        if (pt.handleOut && Math.hypot(localX - pt.handleOut.x, localY - pt.handleOut.y) < handleRadius) {
          tryCapturePointer(e);
          setSelectedPointIndex(i);
          nodeDragMovedRef.current = false;
          setDraggingPointTarget({ pointIdx: i, part: 'handleOut' });
          return true;
        }
        if (pt.handleIn && Math.hypot(localX - pt.handleIn.x, localY - pt.handleIn.y) < handleRadius) {
          tryCapturePointer(e);
          setSelectedPointIndex(i);
          nodeDragMovedRef.current = false;
          setDraggingPointTarget({ pointIdx: i, part: 'handleIn' });
          return true;
        }
      }

      for (let i = 0; i < target.points.length; i++) {
        const pt = target.points[i];
        if (Math.hypot(localX - pt.x, localY - pt.y) < anchorRadius) {
          tryCapturePointer(e);
          setSelectedPointIndex(i);
          convertAnchorDragRef.current = {
            layerId: target.layer.id,
            objId: target.obj.id,
            pointIdx: i,
            anchorX: pt.x,
            anchorY: pt.y,
            dragged: false,
          };
          return true;
        }
      }
      return true;
    }

    if (activeTool === 'direct-select') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const anchorRadius = 12 / effZoom;
      const handleRadius = 10 / effZoom;
      const activeObj = activeLayer?.objects?.find(o => o.id === selectedVectorObjectId);
      const localX = coords.x - (activeLayer?.x || 0);
      const localY = coords.y - (activeLayer?.y || 0);

      if (
        activeLayer &&
        !isLayerOrParentLocked(layers, activeLayer) &&
        !isLayerOrParentHiddenDeep(layers, activeLayer) &&
        activeObj &&
        activeObj.points
      ) {
        for (let i = 0; i < activeObj.points.length; i++) {
          const pt = activeObj.points[i];
          if (Math.hypot(localX - pt.x, localY - pt.y) < anchorRadius) {
            setSelectedPointIndex(i);
            nodeDragMovedRef.current = false;
            setDraggingPointTarget({ pointIdx: i, part: 'anchor' });
            return true;
          }
          if (pt.handleOut && Math.hypot(localX - pt.handleOut.x, localY - pt.handleOut.y) < handleRadius) {
            setSelectedPointIndex(i);
            nodeDragMovedRef.current = false;
            setDraggingPointTarget({ pointIdx: i, part: 'handleOut' });
            return true;
          }
          if (pt.handleIn && Math.hypot(localX - pt.handleIn.x, localY - pt.handleIn.y) < handleRadius) {
            setSelectedPointIndex(i);
            nodeDragMovedRef.current = false;
            setDraggingPointTarget({ pointIdx: i, part: 'handleIn' });
            return true;
          }
        }
      }

      const candidateLayers = getVisualLayersTopToBottom(layers).filter(
        l =>
          l.type !== 'group' &&
          l.type !== 'empty' &&
          (l.opacity ?? 1) > 0 &&
          !isLayerOrParentLocked(layers, l) &&
          !isLayerOrParentHiddenDeep(layers, l)
      );
      for (const layer of candidateLayers) {
        if (!layer.objects || layer.objects.length === 0) continue;
        const curLocalX = coords.x - (layer.x || 0);
        const curLocalY = coords.y - (layer.y || 0);

        const hitObj = [...layer.objects].reverse().find(obj =>
          hitTestVectorObject(obj, curLocalX, curLocalY)
        );

        if (hitObj) {
          if (onSelectLayer && layer.id !== activeLayerId) {
            onSelectLayer(layer.id, { fromCanvas: true });
          }

          if (!canConvertVectorObjectToEditablePath(hitObj)) {
            onSelectVectorObject(hitObj.id);
            setSelectedPointIndex(null);
            setDraggingPointTarget(null);
            return true;
          }

          let finalPoints = hitObj.points;
          let newRotation = hitObj.rotation || 0;
          let newX = hitObj.x;
          let newY = hitObj.y;
          let newW = hitObj.width;
          let newH = hitObj.height;

          if (!finalPoints || finalPoints.length === 0) {
            finalPoints = convertShapeToPoints(hitObj);
            newRotation = 0;
            const bbox = computeBoundingBox(finalPoints);
            newX = bbox.x;
            newY = bbox.y;
            newW = bbox.width;
            newH = bbox.height;
            onUpdateVectorObject(layer.id, hitObj.id, {
              type: 'path',
              points: finalPoints,
              closed: hitObj.shapeType !== 'line',
              rotation: 0,
              x: newX,
              y: newY,
              width: newW,
              height: newH,
            });
          } else if (newRotation !== 0) {
            const cx = hitObj.x + hitObj.width / 2;
            const cy = hitObj.y + hitObj.height / 2;
            finalPoints = finalPoints.map(pt => {
              const rAnchor = rotatePoint(pt.x, pt.y, cx, cy, newRotation);
              const rIn = pt.handleIn
                ? rotatePoint(pt.handleIn.x, pt.handleIn.y, cx, cy, newRotation)
                : undefined;
              const rOut = pt.handleOut
                ? rotatePoint(pt.handleOut.x, pt.handleOut.y, cx, cy, newRotation)
                : undefined;
              return {
                x: Math.round(rAnchor.x * 10) / 10,
                y: Math.round(rAnchor.y * 10) / 10,
                handleIn: rIn
                  ? { x: Math.round(rIn.x * 10) / 10, y: Math.round(rIn.y * 10) / 10 }
                  : undefined,
                handleOut: rOut
                  ? { x: Math.round(rOut.x * 10) / 10, y: Math.round(rOut.y * 10) / 10 }
                  : undefined,
              };
            });
            const bbox = computeBoundingBox(finalPoints);
            newX = bbox.x;
            newY = bbox.y;
            newW = bbox.width;
            newH = bbox.height;
            onUpdateVectorObject(layer.id, hitObj.id, {
              points: finalPoints,
              rotation: 0,
              x: newX,
              y: newY,
              width: newW,
              height: newH,
            });
          }

          onSelectVectorObject(hitObj.id);
          const anchorHitR = 12 / Math.max(0.1, zoomRef.current);
          for (let i = 0; i < finalPoints.length; i++) {
            const pt = finalPoints[i];
            if (Math.hypot(curLocalX - pt.x, curLocalY - pt.y) < anchorHitR) {
              setSelectedPointIndex(i);
              nodeDragMovedRef.current = false;
              setDraggingPointTarget({ pointIdx: i, part: 'anchor' });
              break;
            }
          }
          return true;
        }
      }

      onSelectVectorObject(null);
      setSelectedPointIndex(null);
      return true;
    }

    return false;
  },

  onMove(params, state, ev, e) {
    const {
      activeLayerId,
      activeLayer,
      selectedVectorObjectId,
      activeTool,
      getDocCoordsFromClient,
      zoomRef,
      draggingPointTarget,
      onUpdateVectorObject,
    } = params;
    const {
      pen: {
        penPoints,
        setPenPoints,
        penPointsRef,
        isPenDraggingHandle,
        setPenHoverDocPt,
        setCurvatureDraftPoints,
        draggingCurvatureIdxRef,
        curvatureDragMovedRef,
        freeformRawPointsRef,
        setFreeformRawPoints,
        setPenSegmentHover,
        setPenAnchorHover,
        convertAnchorDragRef,
        nodeDragMovedRef,
      },
      layersRef,
    } = state;
    const { coords, nativeEv } = ev;

    if (isPenDraggingHandle && penPoints.length > 0) {
      const lastIdx = penPoints.length - 1;
      const lastPt = penPoints[lastIdx];
      const target = e.shiftKey ? snapPointTo45Degrees(lastPt, coords) : coords;
      const dx = target.x - lastPt.x;
      const dy = target.y - lastPt.y;
      if (Math.hypot(dx, dy) >= 2) {
        setPenPoints(prev => {
          const next = [...prev];
          const cur = next[lastIdx];
          if (!cur) return prev;
          next[lastIdx] = {
            ...cur,
            handleOut: {
              x: Math.round((cur.x + dx) * 10) / 10,
              y: Math.round((cur.y + dy) * 10) / 10,
            },
            ...(e.altKey
              ? {}
              : {
                  handleIn: {
                    x: Math.round((cur.x - dx) * 10) / 10,
                    y: Math.round((cur.y - dy) * 10) / 10,
                  },
                }),
          };
          return next;
        });
      }
      return true;
    }

    if (draggingCurvatureIdxRef.current !== null) {
      const dragIdx = draggingCurvatureIdxRef.current;
      curvatureDragMovedRef.current = true;
      setCurvatureDraftPoints(prev =>
        prev.map((p, idx) =>
          idx === dragIdx
            ? {
                ...p,
                x: Math.round(coords.x * 10) / 10,
                y: Math.round(coords.y * 10) / 10,
              }
            : p
        )
      );
      return true;
    }

    if (freeformRawPointsRef.current.length > 0 && activeTool === 'pen-freeform') {
      const pts = freeformRawPointsRef.current;
      const samples = extractCoalescedClientSamples(
        nativeEv,
        e.clientX,
        e.clientY,
        0.5,
        'pointerType' in e && e.pointerType ? e.pointerType : 'mouse'
      );
      const minStep = 2 / Math.max(0.2, zoomRef.current);
      let pushed = false;
      for (const s of samples) {
        const sCoords = getDocCoordsFromClient(s.clientX, s.clientY);
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(sCoords.x - last.x, sCoords.y - last.y) >= minStep) {
          pts.push({ x: sCoords.x, y: sCoords.y });
          pushed = true;
        }
      }
      if (pushed) {
        setFreeformRawPoints([...pts]);
      }
      return true;
    }

    if (convertAnchorDragRef.current && activeTool === 'pen-convert-point') {
      const cDrag = convertAnchorDragRef.current;
      const targetLayer = layersRef.current.find(l => l.id === cDrag.layerId);
      const targetObj = targetLayer?.objects?.find(o => o.id === cDrag.objId);
      if (targetLayer && targetObj && targetObj.points) {
        const localX = coords.x - (targetLayer.x || 0);
        const localY = coords.y - (targetLayer.y || 0);
        const dx = localX - cDrag.anchorX;
        const dy = localY - cDrag.anchorY;
        if (Math.hypot(dx, dy) >= 3 || cDrag.dragged) {
          cDrag.dragged = true;
          const nextPts = [...targetObj.points];
          const cur = nextPts[cDrag.pointIdx];
          if (cur) {
            nextPts[cDrag.pointIdx] = {
              ...cur,
              handleOut: {
                x: Math.round((cDrag.anchorX + dx) * 10) / 10,
                y: Math.round((cDrag.anchorY + dy) * 10) / 10,
              },
              handleIn: {
                x: Math.round((cDrag.anchorX - dx) * 10) / 10,
                y: Math.round((cDrag.anchorY - dy) * 10) / 10,
              },
            };
            const bbox = computeBoundingBox(nextPts);
            onUpdateVectorObject(
              targetLayer.id,
              targetObj.id,
              { points: nextPts, x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
              null
            );
          }
        }
      }
      return true;
    }

    if (draggingPointTarget && activeLayer?.objects) {
      const activeObj = activeLayer.objects.find(o => o.id === selectedVectorObjectId);
      if (activeObj && activeObj.points) {
        nodeDragMovedRef.current = true;
        const nextPts = [...activeObj.points];
        const cur = nextPts[draggingPointTarget.pointIdx];
        const localX = coords.x - activeLayer.x;
        const localY = coords.y - activeLayer.y;
        if (draggingPointTarget.part === 'anchor') {
          const dx = localX - cur.x;
          const dy = localY - cur.y;
          nextPts[draggingPointTarget.pointIdx] = {
            ...cur,
            x: Math.round(localX),
            y: Math.round(localY),
            handleIn: cur.handleIn ? { x: cur.handleIn.x + dx, y: cur.handleIn.y + dy } : undefined,
            handleOut: cur.handleOut ? { x: cur.handleOut.x + dx, y: cur.handleOut.y + dy } : undefined,
          };
        } else if (draggingPointTarget.part === 'handleOut') {
          nextPts[draggingPointTarget.pointIdx] = {
            ...cur,
            handleOut: { x: Math.round(localX), y: Math.round(localY) },
          };
        } else if (draggingPointTarget.part === 'handleIn') {
          nextPts[draggingPointTarget.pointIdx] = {
            ...cur,
            handleIn: { x: Math.round(localX), y: Math.round(localY) },
          };
        }
        const bbox = computeBoundingBox(nextPts);
        onUpdateVectorObject(
          activeLayerId,
          activeObj.id,
          { points: nextPts, x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
          null
        );
      }
      return true;
    }

    // Live hover affordances for Pen drafting & Pen node-editing tools
    if (activeTool === 'pen' || activeTool === 'pen-curvature') {
      const hovered =
        activeTool === 'pen' && e.shiftKey && penPointsRef.current.length > 0
          ? snapPointTo45Degrees(penPointsRef.current[penPointsRef.current.length - 1], coords)
          : coords;
      setPenHoverDocPt(hovered);
      return true;
    }

    if (activeTool === 'pen-add-point') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 14 / effZoom;
      const activeObj = activeLayer?.objects?.find(o => o.id === selectedVectorObjectId);
      if (activeLayer && activeObj && activeObj.type !== 'text' && activeObj.points && activeObj.points.length >= 2) {
        const localPt = { x: coords.x - (activeLayer.x || 0), y: coords.y - (activeLayer.y || 0) };
        const segHit = findNearestSegmentPoint(activeObj.points, Boolean(activeObj.closed), localPt, hitRadius);
        if (segHit) {
          setPenSegmentHover({
            layerId: activeLayer.id,
            objId: activeObj.id,
            segmentIndex: segHit.segmentIndex,
            t: segHit.t,
            point: segHit.point,
          });
          return true;
        }
      }
      setPenSegmentHover(prev => (prev ? null : prev));
      return true;
    }

    if (activeTool === 'pen-delete-point') {
      const effZoom = Math.max(0.1, zoomRef.current);
      const hitRadius = 12 / effZoom;
      const activeObj = activeLayer?.objects?.find(o => o.id === selectedVectorObjectId);
      if (activeLayer && activeObj && activeObj.type !== 'text' && activeObj.points && activeObj.points.length >= 2) {
        const localX = coords.x - (activeLayer.x || 0);
        const localY = coords.y - (activeLayer.y || 0);
        const hitIdx = activeObj.points.findIndex(pt => Math.hypot(localX - pt.x, localY - pt.y) < hitRadius);
        if (hitIdx !== -1) {
          setPenAnchorHover({
            layerId: activeLayer.id,
            objId: activeObj.id,
            pointIndex: hitIdx,
            point: { x: activeObj.points[hitIdx].x, y: activeObj.points[hitIdx].y },
          });
          return true;
        }
      }
      setPenAnchorHover(prev => (prev ? null : prev));
      return true;
    }

    return false;
  },

  onUp(params, state) {
    const {
      activeTool,
      toolSettings,
      zoomRef,
      draggingPointTarget,
      setDraggingPointTarget,
      onUpdateVectorObject,
      onCommitHistory,
    } = params;
    const {
      pen: {
        isPenDraggingHandle,
        setIsPenDraggingHandle,
        draggingCurvatureIdxRef,
        setDraggingCurvatureIdx,
        freeformRawPointsRef,
        setFreeformRawPoints,
        convertAnchorDragRef,
        nodeDragMovedRef,
        commitVectorPathFromPoints,
      },
      layersRef,
    } = state;

    if (freeformRawPointsRef.current.length > 0) {
      const rawPts = freeformRawPointsRef.current;
      freeformRawPointsRef.current = [];
      setFreeformRawPoints([]);
      if (rawPts.length >= 2) {
        const effZoom = Math.max(0.1, zoomRef.current);
        const fitted = simplifyAndFitFreeformPath(rawPts, {
          curveFitTolerance: toolSettings.penFreeformSmoothing ?? 4,
          forceClose: toolSettings.penAutoCloseFreeform ?? false,
          autoCloseThreshold: 18 / effZoom,
        });
        if (fitted.points.length >= 2) {
          commitVectorPathFromPoints(fitted.points, fitted.closed);
        }
      }
    }

    if (draggingCurvatureIdxRef.current !== null) {
      draggingCurvatureIdxRef.current = null;
      setDraggingCurvatureIdx(null);
    }

    if (convertAnchorDragRef.current) {
      const cDrag = convertAnchorDragRef.current;
      convertAnchorDragRef.current = null;
      if (cDrag.dragged) {
        onCommitHistory?.('Convertir Punto de Ancla');
      } else {
        const targetLayer = layersRef.current.find(l => l.id === cDrag.layerId);
        const targetObj = targetLayer?.objects?.find(o => o.id === cDrag.objId);
        if (targetLayer && targetObj && targetObj.points) {
          const nextPts = targetObj.points.map((pt, idx) =>
            idx === cDrag.pointIdx ? { x: pt.x, y: pt.y } : pt
          );
          const bbox = computeBoundingBox(nextPts);
          onUpdateVectorObject(
            targetLayer.id,
            targetObj.id,
            { points: nextPts, x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
            'Convertir Punto de Ancla'
          );
        }
      }
    }

    if (isPenDraggingHandle) setIsPenDraggingHandle(false);
    if (draggingPointTarget) {
      if (activeTool === 'pen-convert-point') {
        if (nodeDragMovedRef.current) {
          onCommitHistory?.('Convertir Punto de Ancla');
        }
      } else if (nodeDragMovedRef.current) {
        onCommitHistory?.('Modificar Puntos de Ancla');
      }
      nodeDragMovedRef.current = false;
      setDraggingPointTarget(null);
    }

    return false;
  },

  onDoubleClick(params, state) {
    const { activeTool, zoomRef } = params;
    const {
      pen: {
        penPointsRef,
        curvatureDraftPointsRef,
        finishPenPath,
        finishCurvaturePath,
      },
    } = state;

    if (activeTool === 'pen' && penPointsRef.current.length >= 2) {
      const effZoom = Math.max(0.1, zoomRef.current);
      const pts = [...penPointsRef.current];
      if (pts.length > 2) {
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        if (Math.hypot(last.x - prev.x, last.y - prev.y) < 4 / effZoom) {
          pts.pop();
        }
      }
      finishPenPath(false, pts);
      return true;
    }

    if (activeTool === 'pen-curvature' && curvatureDraftPointsRef.current.length >= 2) {
      const effZoom = Math.max(0.1, zoomRef.current);
      const pts = [...curvatureDraftPointsRef.current];
      if (pts.length > 2) {
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        if (Math.hypot(last.x - prev.x, last.y - prev.y) < 4 / effZoom) {
          pts.pop();
        }
      }
      finishCurvaturePath(false, pts);
      return true;
    }

    return false;
  },
};
