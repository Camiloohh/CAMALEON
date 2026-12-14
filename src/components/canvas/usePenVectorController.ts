import { useCallback, useEffect, useRef, useState } from 'react';
import { BezierPoint, Layer, Point, ToolType, VectorObject } from '../../types/editor';
import { isPenDraftingTool } from '../../constants/shortcuts';
import { computeCurvatureBezierPoints, CurvatureDraftPoint } from '../../utils/penGeometry';
import { publishPenDraftState } from '../../state/editorUiStore';
import { computeBoundingBox } from '../../utils/vector';
import { rotatePoint } from '../../utils/jointBoundingBox';
import {
  getVisualLayersTopToBottom,
  hitTestVectorObject,
  isLayerOrParentHiddenDeep,
  isLayerOrParentLocked,
} from '../../utils/layerHitTest';
import { convertShapeToPoints } from './canvasHelpers';
import { canConvertVectorObjectToEditablePath } from '../../utils/shapeGeometry';
import { ToolSettings } from '../ToolOptionsBar';

export interface UsePenVectorControllerParams {
  activeTool: ToolType;
  layers: Layer[];
  activeLayerId: string;
  activeLayer: Layer | undefined;
  selectedVectorObjectId?: string | null;
  toolSettings: ToolSettings;
  onAddVectorObject: (layerId: string, obj: VectorObject) => void;
  onUpdateVectorObject: (
    layerId: string,
    objId: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  onSelectVectorObject: (id: string | null) => void;
  onSelectLayer?: (
    id: string | null,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; fromCanvas?: boolean }
  ) => void;
}

export function usePenVectorController({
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
}: UsePenVectorControllerParams) {
  const [penPoints, setPenPoints] = useState<BezierPoint[]>([]);
  const penPointsRef = useRef<BezierPoint[]>(penPoints);
  penPointsRef.current = penPoints;
  const [isPenDraggingHandle, setIsPenDraggingHandle] = useState(false);
  const [penHoverDocPt, setPenHoverDocPt] = useState<Point | null>(null);
  const [curvatureDraftPoints, setCurvatureDraftPoints] = useState<CurvatureDraftPoint[]>([]);
  const curvatureDraftPointsRef = useRef<CurvatureDraftPoint[]>(curvatureDraftPoints);
  curvatureDraftPointsRef.current = curvatureDraftPoints;
  const [draggingCurvatureIdx, setDraggingCurvatureIdx] = useState<number | null>(null);
  const draggingCurvatureIdxRef = useRef<number | null>(null);
  const curvatureDragMovedRef = useRef<boolean>(false);
  const [freeformRawPoints, setFreeformRawPoints] = useState<Point[]>([]);
  const freeformRawPointsRef = useRef<Point[]>([]);
  const [penSegmentHover, setPenSegmentHover] = useState<{
    layerId: string;
    objId: string;
    segmentIndex: number;
    t: number;
    point: Point;
  } | null>(null);
  const [penAnchorHover, setPenAnchorHover] = useState<{
    layerId: string;
    objId: string;
    pointIndex: number;
    point: Point;
  } | null>(null);
  const convertAnchorDragRef = useRef<{
    layerId: string;
    objId: string;
    pointIdx: number;
    anchorX: number;
    anchorY: number;
    dragged: boolean;
  } | null>(null);
  const nodeDragMovedRef = useRef<boolean>(false);

  const commitVectorPathFromPoints = useCallback(
    (docPoints: BezierPoint[], closed: boolean = false) => {
      if (docPoints.length < 2) return null;
      const targetLayer = activeLayer || layers.find(l => l.id === activeLayerId);
      const layerOffsetX = targetLayer ? targetLayer.x : 0;
      const layerOffsetY = targetLayer ? targetLayer.y : 0;
      const adjustedPoints = docPoints.map(pt => ({
        ...pt,
        x: Math.round((pt.x - layerOffsetX) * 10) / 10,
        y: Math.round((pt.y - layerOffsetY) * 10) / 10,
        handleIn: pt.handleIn
          ? {
              x: Math.round((pt.handleIn.x - layerOffsetX) * 10) / 10,
              y: Math.round((pt.handleIn.y - layerOffsetY) * 10) / 10,
            }
          : undefined,
        handleOut: pt.handleOut
          ? {
              x: Math.round((pt.handleOut.x - layerOffsetX) * 10) / 10,
              y: Math.round((pt.handleOut.y - layerOffsetY) * 10) / 10,
            }
          : undefined,
      }));
      const bbox = computeBoundingBox(adjustedPoints);

      const newPathObj: VectorObject = {
        id: `path_${Date.now()}`,
        type: 'path',
        points: adjustedPoints,
        closed,
        x: bbox.x,
        y: bbox.y,
        width: Math.max(1, bbox.width),
        height: Math.max(1, bbox.height),
        rotation: 0,
        fill: closed ? toolSettings.shapeFill : 'none',
        stroke: toolSettings.shapeStroke,
        strokeWidth: toolSettings.shapeStrokeWidth,
        strokeLinecap: toolSettings.shapeLineCap || 'round',
        opacity: 1,
      };

      onAddVectorObject(activeLayerId, newPathObj);
      onSelectVectorObject(newPathObj.id);
      return newPathObj;
    },
    [
      activeLayer,
      layers,
      activeLayerId,
      toolSettings.shapeFill,
      toolSettings.shapeStroke,
      toolSettings.shapeStrokeWidth,
      toolSettings.shapeLineCap,
      onAddVectorObject,
      onSelectVectorObject,
    ]
  );

  const finishPenPath = useCallback(
    (closed: boolean = false, overridePoints?: BezierPoint[]) => {
      const pts = overridePoints ?? penPointsRef.current;
      if (pts.length >= 2) {
        commitVectorPathFromPoints(pts, closed);
      }
      penPointsRef.current = [];
      setPenPoints([]);
      setIsPenDraggingHandle(false);
    },
    [commitVectorPathFromPoints]
  );

  const finishCurvaturePath = useCallback(
    (closed: boolean = false, overridePoints?: CurvatureDraftPoint[]) => {
      const raw = overridePoints ?? curvatureDraftPointsRef.current;
      if (raw.length >= 2) {
        const beziers = computeCurvatureBezierPoints(raw, closed);
        commitVectorPathFromPoints(beziers, closed);
      }
      curvatureDraftPointsRef.current = [];
      setCurvatureDraftPoints([]);
      draggingCurvatureIdxRef.current = null;
      setDraggingCurvatureIdx(null);
    },
    [commitVectorPathFromPoints]
  );

  const clearAllPenDrafts = useCallback(() => {
    penPointsRef.current = [];
    setPenPoints([]);
    setIsPenDraggingHandle(false);
    curvatureDraftPointsRef.current = [];
    setCurvatureDraftPoints([]);
    draggingCurvatureIdxRef.current = null;
    setDraggingCurvatureIdx(null);
    freeformRawPointsRef.current = [];
    setFreeformRawPoints([]);
  }, []);

  const findOrActivateEditableVectorAt = useCallback(
    (
      coords: Point,
      padDoc: number
    ): { layer: Layer; obj: VectorObject; points: BezierPoint[] } | null => {
      const bakeObjPoints = (
        layer: Layer,
        obj: VectorObject,
        commitConversion: boolean
      ): BezierPoint[] | null => {
        if (!canConvertVectorObjectToEditablePath(obj)) return null;
        let finalPoints = obj.points;
        if (!finalPoints || finalPoints.length === 0) {
          finalPoints = convertShapeToPoints(obj);
          const bbox = computeBoundingBox(finalPoints);
          if (commitConversion) {
            onUpdateVectorObject(layer.id, obj.id, {
              type: 'path',
              points: finalPoints,
              closed: obj.shapeType !== 'line',
              rotation: 0,
              x: bbox.x,
              y: bbox.y,
              width: bbox.width,
              height: bbox.height,
            });
          }
          return finalPoints;
        }
        if (obj.rotation && obj.rotation !== 0) {
          const cx = obj.x + obj.width / 2;
          const cy = obj.y + obj.height / 2;
          finalPoints = finalPoints.map(pt => {
            const rAnchor = rotatePoint(pt.x, pt.y, cx, cy, obj.rotation);
            const rIn = pt.handleIn
              ? rotatePoint(pt.handleIn.x, pt.handleIn.y, cx, cy, obj.rotation)
              : undefined;
            const rOut = pt.handleOut
              ? rotatePoint(pt.handleOut.x, pt.handleOut.y, cx, cy, obj.rotation)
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
          if (commitConversion) {
            const bbox = computeBoundingBox(finalPoints);
            onUpdateVectorObject(layer.id, obj.id, {
              points: finalPoints,
              rotation: 0,
              x: bbox.x,
              y: bbox.y,
              width: bbox.width,
              height: bbox.height,
            });
          }
        }
        return finalPoints;
      };

      const activeObj = activeLayer?.objects?.find(o => o.id === selectedVectorObjectId);
      if (
        activeLayer &&
        activeLayer.visible &&
        !isLayerOrParentLocked(layers, activeLayer) &&
        !isLayerOrParentHiddenDeep(layers, activeLayer) &&
        activeObj &&
        activeObj.type !== 'text'
      ) {
        const pts = bakeObjPoints(activeLayer, activeObj, false);
        if (pts && pts.length >= 2) {
          return { layer: activeLayer, obj: activeObj, points: pts };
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
        const hitObj = [...layer.objects].reverse().find(obj => {
          if (obj.type === 'text' || !canConvertVectorObjectToEditablePath(obj)) return false;
          return hitTestVectorObject(obj, curLocalX, curLocalY, padDoc);
        });
        if (hitObj) {
          if (onSelectLayer && layer.id !== activeLayerId) {
            onSelectLayer(layer.id, { fromCanvas: true });
          }
          const pts = bakeObjPoints(layer, hitObj, true);
          if (pts && pts.length >= 2) {
            onSelectVectorObject(hitObj.id);
            return { layer, obj: { ...hitObj, points: pts }, points: pts };
          }
        }
      }
      return null;
    },
    [
      activeLayer,
      activeLayerId,
      layers,
      onSelectLayer,
      onSelectVectorObject,
      onUpdateVectorObject,
      selectedVectorObjectId,
    ]
  );

  const penDraftPointCount =
    activeTool === 'pen-curvature'
      ? curvatureDraftPoints.length
      : activeTool === 'pen-freeform'
      ? freeformRawPoints.length
      : penPoints.length;

  useEffect(() => {
    const activeCount =
      activeTool === 'pen-curvature'
        ? curvatureDraftPoints.length
        : activeTool === 'pen-freeform'
        ? freeformRawPoints.length
        : penPoints.length;
    publishPenDraftState(activeCount, activeTool);
    (window as { __CAMALEON_PEN_DRAFT_ACTIVE__?: boolean }).__CAMALEON_PEN_DRAFT_ACTIVE__ =
      isPenDraftingTool(activeTool) && activeCount > 0;
    return () => {
      (window as { __CAMALEON_PEN_DRAFT_ACTIVE__?: boolean }).__CAMALEON_PEN_DRAFT_ACTIVE__ = false;
    };
  }, [activeTool, penPoints.length, curvatureDraftPoints.length, freeformRawPoints.length]);

  useEffect(() => {
    const handlePenAction = (ev: Event) => {
      const detail = (ev as CustomEvent<{ action?: 'undo' | 'close' | 'finish' | 'cancel' }>).detail;
      const action = detail?.action;
      if (!action) return;

      if (action === 'cancel') {
        clearAllPenDrafts();
        return;
      }

      if (action === 'undo') {
        if (activeTool === 'pen-curvature') {
          setCurvatureDraftPoints(prev => prev.slice(0, -1));
        } else {
          setPenPoints(prev => prev.slice(0, -1));
        }
        return;
      }

      if (action === 'close') {
        if (activeTool === 'pen-curvature') {
          if (curvatureDraftPointsRef.current.length >= 3) finishCurvaturePath(true);
        } else if (penPointsRef.current.length >= 3) {
          finishPenPath(true);
        }
        return;
      }

      if (action === 'finish') {
        if (activeTool === 'pen-curvature') {
          finishCurvaturePath(false);
        } else {
          finishPenPath(false);
        }
      }
    };

    window.addEventListener('camaleon:pen-action', handlePenAction);
    return () => window.removeEventListener('camaleon:pen-action', handlePenAction);
  }, [activeTool, clearAllPenDrafts, finishCurvaturePath, finishPenPath]);

  useEffect(() => {
    if (!isPenDraftingTool(activeTool)) return;
    if (penDraftPointCount === 0) return;

    const handleDraftKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.tagName === 'INPUT' ||
        targetEl?.tagName === 'TEXTAREA' ||
        targetEl?.tagName === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        e.stopPropagation();
        if (activeTool === 'pen-curvature') {
          setCurvatureDraftPoints(prev => prev.slice(0, -1));
        } else {
          setPenPoints(prev => prev.slice(0, -1));
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (activeTool === 'pen-curvature') {
          finishCurvaturePath(false);
        } else if (activeTool === 'pen') {
          finishPenPath(false);
        }
      }
    };

    window.addEventListener('keydown', handleDraftKeyDown, true);
    return () => window.removeEventListener('keydown', handleDraftKeyDown, true);
  }, [activeTool, penDraftPointCount, finishCurvaturePath, finishPenPath]);

  return {
    penPoints,
    setPenPoints,
    penPointsRef,
    isPenDraggingHandle,
    setIsPenDraggingHandle,
    penHoverDocPt,
    setPenHoverDocPt,
    curvatureDraftPoints,
    setCurvatureDraftPoints,
    curvatureDraftPointsRef,
    draggingCurvatureIdx,
    setDraggingCurvatureIdx,
    draggingCurvatureIdxRef,
    curvatureDragMovedRef,
    freeformRawPoints,
    setFreeformRawPoints,
    freeformRawPointsRef,
    penSegmentHover,
    setPenSegmentHover,
    penAnchorHover,
    setPenAnchorHover,
    convertAnchorDragRef,
    nodeDragMovedRef,
    penDraftPointCount,
    commitVectorPathFromPoints,
    finishPenPath,
    finishCurvaturePath,
    clearAllPenDrafts,
    findOrActivateEditableVectorAt,
  };
}
