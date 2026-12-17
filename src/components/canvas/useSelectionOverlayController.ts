import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DocumentSettings,
  Layer,
  Point,
  SelectionMode,
  SelectionState,
  SelectionToolSettings,
  ToolType,
} from '../../types/editor';
import {
  applyAlphaPatchToSelectionWithDelta,
  clearSelectionWithDelta,
  rasterizePolygonSelection,
} from '../../engine/selectionEngine';
import {
  buildMarchingAntsPath2D,
  buildMarchingAntsTransformKey,
  extractAdaptiveMarchingAntsPolylines,
  MARCHING_ANTS_FRAME_INTERVAL_MS,
  shouldRedrawMarchingAntsFrame,
  traceMarchingAntsToPath,
} from '../../engine/marchingAnts';
import {
  buildMagneticEdgeMap,
  computeMagneticEdgeMapSignature,
  computeMagneticLiveWirePath,
  MagneticEdgeMap,
  snapPointToStrongestEdge,
} from '../../engine/magneticLasso';
import { renderDocumentThumbnailCanvasSmart } from '../../engine/gpuExporter';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { AiBoxPreviewState, MagneticLassoState, MarqueePreviewState, PolyLassoState } from './types';

export interface UseSelectionOverlayControllerParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  document: DocumentSettings;
  layers: Layer[];
  activeTool: ToolType;
  pan: { x: number; y: number };
  zoom: number;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV?: boolean;
  workspaceSize: { width: number; height: number };
  panRef: React.MutableRefObject<{ x: number; y: number }>;
  zoomRef: React.MutableRefObject<number>;
  viewRotationRef: React.MutableRefObject<number>;
  viewFlipHRef: React.MutableRefObject<boolean>;
  viewFlipVRef?: React.MutableRefObject<boolean>;
  workspaceSizeRef: React.MutableRefObject<{ width: number; height: number }>;
  selectionState?: SelectionState;
  selectionVersion: number;
  selectionStateRef: React.MutableRefObject<SelectionState | undefined>;
  selectionToolSettingsRef: React.MutableRefObject<SelectionToolSettings | undefined>;
  onCommitSelectionChangeRef: React.MutableRefObject<
    ((payload: { delta: TileSurfaceDelta; actionName: string }) => void) | undefined
  >;
  isModalOpen: boolean;
  isDrawingRef: React.MutableRefObject<boolean>;
  strokeTargetTypeRef: React.MutableRefObject<'layer' | 'mask' | 'filter-mask' | 'selection'>;
  docToScreen: (
    pt: Point,
    docW: number,
    docH: number,
    pan: { x: number; y: number },
    zoom: number,
    rot: number,
    flipH: boolean,
    flipV?: boolean
  ) => Point;
}

export function useSelectionOverlayController({
  docRef,
  document,
  layers,
  activeTool,
  pan: _pan,
  zoom: _zoom,
  viewRotation: _viewRotation,
  viewFlipH: _viewFlipH,
  viewFlipV: _viewFlipV = false,
  workspaceSize,
  panRef,
  zoomRef,
  viewRotationRef,
  viewFlipHRef,
  viewFlipVRef,
  workspaceSizeRef,
  selectionState,
  selectionVersion,
  selectionStateRef,
  selectionToolSettingsRef,
  onCommitSelectionChangeRef,
  isModalOpen,
  isDrawingRef,
  strokeTargetTypeRef,
  docToScreen,
}: UseSelectionOverlayControllerParams) {
  const marchingAntsCanvasRef = useRef<HTMLCanvasElement>(null);
  const cachedAntsPolylinesRef = useRef<Point[][]>([]);
  const cachedAntsPathRef = useRef<{
    polylines: Point[][];
    transformKey: string;
    path: Path2D;
  } | null>(null);
  const lastAntsFrameTsRef = useRef<number>(-1);
  const antsRafRef = useRef<number | null>(null);
  const drawMarchingAntsNowRef = useRef<(() => void) | null>(null);
  const lastAntsStrokeRefreshRef = useRef<number>(0);

  const contourDragRef = useRef<{ startX: number; startY: number; dx: number; dy: number } | null>(null);
  const [isContourDragging, setIsContourDragging] = useState(false);

  const lassoDragRef = useRef<{ points: Point[]; rawPoints?: Point[]; mode: SelectionMode } | null>(null);
  const [lassoPreviewPoints, setLassoPreviewPoints] = useState<Point[] | null>(null);

  const [polyLassoState, setPolyLassoState] = useState<PolyLassoState | null>(null);
  const [polyHoverPt, setPolyHoverPt] = useState<Point | null>(null);

  const [magneticState, setMagneticState] = useState<MagneticLassoState | null>(null);
  const [magneticPreviewSeg, setMagneticPreviewSeg] = useState<Point[] | null>(null);
  const magneticEdgeMapRef = useRef<MagneticEdgeMap | null>(null);
  const edgeScaleRef = useRef<number>(1);
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const builtEdgeSigRef = useRef<string | null>(null);
  const edgeBuildPromiseRef = useRef<{ sig: string; promise: Promise<MagneticEdgeMap | null> } | null>(null);

  const aiBoxDragRef = useRef<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    mode: SelectionMode;
  } | null>(null);
  const [aiBoxPreview, setAiBoxPreview] = useState<AiBoxPreviewState | null>(null);

  const marqueeDragRef = useRef<{
    shape: 'rect' | 'ellipse';
    anchorX: number;
    anchorY: number;
    curX: number;
    curY: number;
    mode: SelectionMode;
    fixedWidth?: number;
    fixedHeight?: number;
  } | null>(null);
  const [marqueePreview, setMarqueePreview] = useState<MarqueePreviewState | null>(null);

  const [liveSelectionBrushActive, setLiveSelectionBrushActive] = useState(false);

  const drawMarchingAntsNow = useCallback(() => {
    const canvas = marchingAntsCanvasRef.current;
    if (!canvas) return;
    lastAntsFrameTsRef.current = performance.now();
    const ws = workspaceSizeRef.current;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetW = Math.max(1, Math.round(ws.width * dpr));
    const targetH = Math.max(1, Math.round(ws.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const polylines = cachedAntsPolylinesRef.current;
    if (!polylines || polylines.length === 0) {
      cachedAntsPathRef.current = null;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      return;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const curPan = panRef.current;
    const curZoom = zoomRef.current;
    const curRot = viewRotationRef.current;
    const curFlip = viewFlipHRef.current;
    const curFlipV = viewFlipVRef?.current ?? false;
    const docW = docRef.current.width;
    const docH = docRef.current.height;
    const dragOffX = contourDragRef.current ? contourDragRef.current.dx : 0;
    const dragOffY = contourDragRef.current ? contourDragRef.current.dy : 0;

    const transformKey = buildMarchingAntsTransformKey({
      docW,
      docH,
      panX: curPan.x,
      panY: curPan.y,
      zoom: curZoom,
      rot: curRot,
      flip: curFlip,
      flipV: curFlipV,
      dragOffX,
      dragOffY,
    });

    let cachedPath = cachedAntsPathRef.current;
    if (!cachedPath || cachedPath.polylines !== polylines || cachedPath.transformKey !== transformKey) {
      const built = buildMarchingAntsPath2D(
        polylines,
        docW,
        docH,
        curPan,
        curZoom,
        curRot,
        curFlip,
        dragOffX,
        dragOffY,
        docToScreen,
        curFlipV
      );
      cachedPath = built ? { polylines, transformKey, path: built } : null;
      cachedAntsPathRef.current = cachedPath;
    }

    ctx.save();
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';

    const offset = -((lastAntsFrameTsRef.current / 55) % 10);
    if (cachedPath) {
      ctx.stroke(cachedPath.path);
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = offset;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.stroke(cachedPath.path);
    } else {
      ctx.beginPath();
      traceMarchingAntsToPath(
        ctx,
        polylines,
        docW,
        docH,
        curPan,
        curZoom,
        curRot,
        curFlip,
        dragOffX,
        dragOffY,
        docToScreen,
        curFlipV
      );
      ctx.stroke();
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = offset;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.stroke();
    }
    ctx.restore();
  }, [docRef, docToScreen, panRef, viewFlipHRef, viewFlipVRef, viewRotationRef, workspaceSizeRef, zoomRef]);

  drawMarchingAntsNowRef.current = drawMarchingAntsNow;

  const refreshMarchingAntsPolylines = useCallback(() => {
    const selState = selectionStateRef.current;
    const isPaintingSelection = isDrawingRef.current && strokeTargetTypeRef.current === 'selection';
    if (!selState?.surfaceId || (!selState.hasSelection && !isPaintingSelection)) {
      cachedAntsPolylinesRef.current = [];
      cachedAntsPathRef.current = null;
      drawMarchingAntsNow();
      return;
    }
    const selSurf = surfaceStore.get(selState.surfaceId);
    if (!selSurf) {
      cachedAntsPolylinesRef.current = [];
      cachedAntsPathRef.current = null;
      drawMarchingAntsNow();
      return;
    }
    cachedAntsPolylinesRef.current = extractAdaptiveMarchingAntsPolylines(selSurf, 128).polylines;
    cachedAntsPathRef.current = null;
    drawMarchingAntsNow();
  }, [drawMarchingAntsNow, isDrawingRef, selectionStateRef, strokeTargetTypeRef]);

  useEffect(() => {
    refreshMarchingAntsPolylines();
  }, [
    selectionVersion,
    selectionState?.hasSelection,
    selectionState?.surfaceVersion,
    selectionState?.surfaceId,
    document.width,
    document.height,
    refreshMarchingAntsPolylines,
  ]);

  const shouldAnimateMarchingAnts = Boolean(selectionState?.hasSelection || liveSelectionBrushActive);

  useEffect(() => {
    if (!shouldAnimateMarchingAnts) {
      if (antsRafRef.current !== null) {
        cancelAnimationFrame(antsRafRef.current);
        antsRafRef.current = null;
      }
      drawMarchingAntsNow();
      return;
    }

    let cancelled = false;
    const tick = (now: number) => {
      if (cancelled) return;
      if (shouldRedrawMarchingAntsFrame(now, lastAntsFrameTsRef.current, MARCHING_ANTS_FRAME_INTERVAL_MS)) {
        drawMarchingAntsNow();
      }
      antsRafRef.current = window.requestAnimationFrame(tick);
    };
    antsRafRef.current = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (antsRafRef.current !== null) {
        cancelAnimationFrame(antsRafRef.current);
        antsRafRef.current = null;
      }
    };
  }, [shouldAnimateMarchingAnts, workspaceSize, drawMarchingAntsNow]);

  // Free Magnetic Lasso edge cache when leaving the tool
  useEffect(() => {
    if (activeTool !== 'magnetic-lasso') {
      magneticEdgeMapRef.current = null;
      builtEdgeSigRef.current = null;
      edgeBuildPromiseRef.current = null;
    }
  }, [activeTool]);

  const hasFreshMagneticEdgeMap = useCallback((): boolean => {
    if (!magneticEdgeMapRef.current) return false;
    const sig = computeMagneticEdgeMapSignature(docRef.current, layersRef.current);
    return builtEdgeSigRef.current === sig;
  }, [docRef]);

  // Lazily build & cache Sobel gradient Edge Map via single-pass scaled GPU thumbnail on actual interaction
  const ensureMagneticEdgeMap = useCallback(async (): Promise<MagneticEdgeMap | null> => {
    if (activeToolRef.current !== 'magnetic-lasso') return null;
    const curDoc = docRef.current;
    const curLayers = layersRef.current;
    const sig = computeMagneticEdgeMapSignature(curDoc, curLayers);

    if (magneticEdgeMapRef.current && builtEdgeSigRef.current === sig) {
      return magneticEdgeMapRef.current;
    }
    if (edgeBuildPromiseRef.current && edgeBuildPromiseRef.current.sig === sig) {
      return edgeBuildPromiseRef.current.promise;
    }

    const promise = (async (): Promise<MagneticEdgeMap | null> => {
      try {
        const edgeCanvas = await renderDocumentThumbnailCanvasSmart(curDoc, curLayers, surfaceStore, {
          includeBackground: true,
          maxSize: 1200,
        });
        if (activeToolRef.current !== 'magnetic-lasso') return null;
        const mw = Math.max(1, edgeCanvas.width);
        const mh = Math.max(1, edgeCanvas.height);
        const maxDocDim = Math.max(1, curDoc.width, curDoc.height);
        const scale = Math.max(mw, mh) / maxDocDim;
        const ctx = edgeCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        const imgData = ctx.getImageData(0, 0, mw, mh);
        const edgeMap = buildMagneticEdgeMap(imgData.data, mw, mh);
        if (activeToolRef.current !== 'magnetic-lasso') return null;
        magneticEdgeMapRef.current = edgeMap;
        edgeScaleRef.current = scale;
        builtEdgeSigRef.current = sig;
        return edgeMap;
      } catch {
        return null;
      } finally {
        if (edgeBuildPromiseRef.current?.sig === sig) {
          edgeBuildPromiseRef.current = null;
        }
      }
    })();

    edgeBuildPromiseRef.current = { sig, promise };
    return promise;
  }, [docRef]);

  const snapDocPtToEdge = useCallback(
    (docPt: Point): Point => {
      const edgeMap = magneticEdgeMapRef.current;
      if (!edgeMap) {
        return {
          x: Math.max(0, Math.min(docRef.current.width, docPt.x)),
          y: Math.max(0, Math.min(docRef.current.height, docPt.y)),
        };
      }
      const sc = edgeScaleRef.current || 1;
      const widthPx = selectionToolSettingsRef.current?.magneticWidth ?? 18;
      const contrastPct = selectionToolSettingsRef.current?.magneticContrast ?? 20;
      const searchRad = Math.max(2, Math.round(widthPx * 0.5 * sc));
      const snapped = snapPointToStrongestEdge(
        edgeMap,
        { x: docPt.x * sc, y: docPt.y * sc },
        searchRad,
        contrastPct
      );
      return {
        x: Math.max(0, Math.min(docRef.current.width, snapped.x / sc)),
        y: Math.max(0, Math.min(docRef.current.height, snapped.y / sc)),
      };
    },
    [docRef, selectionToolSettingsRef]
  );

  const computeLiveWireDocSegment = useCallback(
    (fromDocPt: Point, toDocPt: Point): Point[] => {
      const edgeMap = magneticEdgeMapRef.current;
      if (!edgeMap) return [fromDocPt, toDocPt];
      const sc = edgeScaleRef.current || 1;
      const widthPx = selectionToolSettingsRef.current?.magneticWidth ?? 18;
      const contrastPct = selectionToolSettingsRef.current?.magneticContrast ?? 20;
      const path = computeMagneticLiveWirePath(
        edgeMap,
        { x: fromDocPt.x * sc, y: fromDocPt.y * sc },
        { x: toDocPt.x * sc, y: toDocPt.y * sc },
        {
          detectionWidth: Math.max(4, Math.round(widthPx * sc)),
          contrastPct,
        }
      );
      return path.map(p => ({
        x: Math.max(0, Math.min(docRef.current.width, p.x / sc)),
        y: Math.max(0, Math.min(docRef.current.height, p.y / sc)),
      }));
    },
    [docRef, selectionToolSettingsRef]
  );

  const getEffectiveSelectionMode = useCallback(
    (mods?: { shiftKey?: boolean; altKey?: boolean }): SelectionMode => {
      if (mods?.shiftKey && mods?.altKey) return 'intersect';
      if (mods?.shiftKey) return 'add';
      if (mods?.altKey) return 'subtract';
      return selectionToolSettingsRef.current?.mode || 'new';
    },
    [selectionToolSettingsRef]
  );

  const commitPolygonSelection = useCallback(
    (polyPts: Point[], mode: SelectionMode, actionName: string) => {
      const selId = selectionStateRef.current?.surfaceId || 'surf_selection_active';
      const docW = docRef.current.width;
      const docH = docRef.current.height;
      const selSurf = surfaceStore.getOrCreate(selId, docW, docH, [255, 255, 255, 0]);
      if (polyPts.length < 3) return;
      const rasterized = rasterizePolygonSelection(
        docW,
        docH,
        polyPts,
        selectionToolSettingsRef.current?.antialias ?? true,
        selectionToolSettingsRef.current?.feather ?? 0
      );
      if (!rasterized) {
        if (mode === 'new' && selectionStateRef.current?.hasSelection) {
          const delta = clearSelectionWithDelta(selSurf);
          cachedAntsPolylinesRef.current = [];
          drawMarchingAntsNow();
          onCommitSelectionChangeRef.current?.({ delta, actionName });
        }
        return;
      }
      const delta = applyAlphaPatchToSelectionWithDelta(
        selSurf,
        rasterized.rect,
        rasterized.alpha,
        mode
      );
      cachedAntsPolylinesRef.current = extractAdaptiveMarchingAntsPolylines(selSurf, 128).polylines;
      drawMarchingAntsNow();
      onCommitSelectionChangeRef.current?.({ delta, actionName });
    },
    [docRef, drawMarchingAntsNow, onCommitSelectionChangeRef, selectionStateRef, selectionToolSettingsRef]
  );

  // Capture-phase Backspace / Escape / Enter handler for Polygonal Lasso & Magnetic Lasso
  useEffect(() => {
    if (!polyLassoState && !magneticState && !lassoPreviewPoints && !marqueePreview && !isContourDragging) return;
    const onLassoKey = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.tagName === 'INPUT' ||
        targetEl?.tagName === 'TEXTAREA' ||
        targetEl?.tagName === 'SELECT'
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        lassoDragRef.current = null;
        setLassoPreviewPoints(null);
        marqueeDragRef.current = null;
        setMarqueePreview(null);
        setPolyLassoState(null);
        setPolyHoverPt(null);
        setMagneticState(null);
        setMagneticPreviewSeg(null);
        if (contourDragRef.current) {
          contourDragRef.current = null;
          setIsContourDragging(false);
          drawMarchingAntsNow();
        }
        return;
      }

      if (e.key === 'Backspace') {
        if (polyLassoState) {
          e.preventDefault();
          e.stopPropagation();
          if (polyLassoState.points.length <= 1) {
            setPolyLassoState(null);
            setPolyHoverPt(null);
          } else {
            setPolyLassoState(prev => (prev ? { ...prev, points: prev.points.slice(0, -1) } : null));
          }
          return;
        }
        if (magneticState) {
          e.preventDefault();
          e.stopPropagation();
          if (magneticState.anchors.length <= 1) {
            setMagneticState(null);
            setMagneticPreviewSeg(null);
          } else {
            setMagneticState(prev =>
              prev ? { ...prev, anchors: prev.anchors.slice(0, -1) } : null
            );
            setMagneticPreviewSeg(null);
          }
          return;
        }
      }

      if (e.key === 'Enter') {
        if (polyLassoState && polyLassoState.points.length >= 3) {
          e.preventDefault();
          e.stopPropagation();
          const pts = polyLassoState.points;
          const m = polyLassoState.mode;
          setPolyLassoState(null);
          setPolyHoverPt(null);
          commitPolygonSelection(pts, m, 'Selección Lazo Poligonal');
          return;
        }
        if (magneticState && magneticState.anchors.length >= 2) {
          e.preventDefault();
          e.stopPropagation();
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
        }
      }
    };
    window.__CAMALEON_OPEN_LASSO_ACTIVE__ = true;
    window.addEventListener('keydown', onLassoKey, true);
    return () => {
      window.__CAMALEON_OPEN_LASSO_ACTIVE__ = false;
      window.removeEventListener('keydown', onLassoKey, true);
    };
  }, [
    polyLassoState,
    magneticState,
    lassoPreviewPoints,
    marqueePreview,
    isContourDragging,
    isModalOpen,
    drawMarchingAntsNow,
    commitPolygonSelection,
    computeLiveWireDocSegment,
  ]);

  return {
    marchingAntsCanvasRef,
    cachedAntsPolylinesRef,
    drawMarchingAntsNow,
    drawMarchingAntsNowRef,
    refreshMarchingAntsPolylines,
    lastAntsStrokeRefreshRef,
    liveSelectionBrushActive,
    setLiveSelectionBrushActive,
    contourDragRef,
    isContourDragging,
    setIsContourDragging,
    lassoDragRef,
    lassoPreviewPoints,
    setLassoPreviewPoints,
    polyLassoState,
    setPolyLassoState,
    polyHoverPt,
    setPolyHoverPt,
    magneticState,
    setMagneticState,
    magneticPreviewSeg,
    setMagneticPreviewSeg,
    aiBoxDragRef,
    aiBoxPreview,
    setAiBoxPreview,
    marqueeDragRef,
    marqueePreview,
    setMarqueePreview,
    snapDocPtToEdge,
    computeLiveWireDocSegment,
    hasFreshMagneticEdgeMap,
    ensureMagneticEdgeMap,
    getEffectiveSelectionMode,
    commitPolygonSelection,
  };
}
