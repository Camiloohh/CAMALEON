import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DocumentSettings,
  Layer,
  MirrorConfig,
  Point,
  SelectionMode,
  SelectionToolSettings,
  ToolType,
} from '../../types/editor';
import { ToolSettings } from '../ToolOptionsBar';
import { BrushPreset, BUILTIN_BRUSHES } from '../../types/brushes';
import {
  TipMask,
  smoothPointerPoint,
  computeDabSpacingPx,
  sampleQuadraticDabs,
  sampleQuadraticPolyline,
  generateProceduralTipMask,
  resampleImageTipMask,
  computeDabVariation,
} from '../../utils/brushEngine';
import { LayerSpatialRect, mapDocToSurfaceCoords } from '../../engine/rasterSurfaceExpand';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { TiledBrushSession } from '../../engine/tiledBrushRunner';
import { RetouchSourceSnapshot, TiledRetouchSession } from '../../engine/retouchEngine';
import { surfaceStore } from '../../engine/SurfaceStore';
import { WebGL2Compositor } from '../../engine/WebGL2Compositor';
import { CompositorQualityMode } from '../../engine/compositorCache';
import { samplePixelHexFromRgba } from '../../utils/color';
import { hexToGrayscaleHex } from '../../utils/maskEngine';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { renderVectorObjectToContext } from '../../utils/vector';
import { computePressureDabSize, computePressureFlow } from './canvasHelpers';
import { DEFAULT_STYLUS_DYNAMICS, evaluateStylusDab } from '../../utils/stylusDynamics';
import type { EyedropperSampleTarget } from '../../utils/colorManagement/types';
import type { EyedropperSampleDetail } from './types';
import { emitCursorPosition } from '../../engine/cursorBus';

export interface UseBrushPaintEngineParams {
  containerRef: React.RefObject<HTMLDivElement | null>;
  getContainerRect?: () => { left: number; top: number; width: number; height: number } | null;
  compositorRef: React.MutableRefObject<WebGL2Compositor | null>;
  docRef: React.MutableRefObject<DocumentSettings>;
  activeTool: ToolType;
  activeToolRef: React.MutableRefObject<ToolType>;
  toolSettings: ToolSettings;
  toolSettingsRef: React.MutableRefObject<ToolSettings>;
  selectionToolSettings?: SelectionToolSettings;
  selectionToolSettingsRef: React.MutableRefObject<SelectionToolSettings | undefined>;
  activeBrushPreset?: BrushPreset;
  activeBrushPresetRef: React.MutableRefObject<BrushPreset | undefined>;
  mirrorRef: React.MutableRefObject<MirrorConfig>;
  zoom: number;
  zoomRef: React.MutableRefObject<number>;
  isEditingMaskActive: boolean;
  isEditingFilterMaskActive: boolean;
  maskForegroundColor: string;
  isBrushCircleActive: boolean;
  eyedropperCursorMode: string;
  renderCompositorNow: (previewScaleOverride?: number, qualityModeOverride?: CompositorQualityMode) => void;
  refreshMarchingAntsPolylines: () => void;
  lastAntsStrokeRefreshRef: React.MutableRefObject<number>;
  isDrawing: boolean;
  setIsDrawing: React.Dispatch<React.SetStateAction<boolean>>;
  isDrawingRef: React.MutableRefObject<boolean>;
  strokeTargetTypeRef: React.MutableRefObject<'layer' | 'mask' | 'filter-mask' | 'selection'>;
  activeLayerIdRef?: React.MutableRefObject<string>;
  eyedropperTargetRef?: React.MutableRefObject<EyedropperSampleTarget>;
}

export function useBrushPaintEngine({
  containerRef,
  getContainerRect,
  compositorRef,
  docRef: _docRef,
  activeTool,
  activeToolRef: _activeToolRef,
  toolSettings,
  toolSettingsRef,
  selectionToolSettings,
  selectionToolSettingsRef,
  activeBrushPreset,
  activeBrushPresetRef,
  mirrorRef,
  zoom,
  zoomRef: _zoomRef,
  isEditingMaskActive,
  isEditingFilterMaskActive,
  maskForegroundColor,
  isBrushCircleActive,
  eyedropperCursorMode,
  renderCompositorNow,
  refreshMarchingAntsPolylines,
  lastAntsStrokeRefreshRef,
  setIsDrawing: _setIsDrawing,
  isDrawingRef,
  strokeTargetTypeRef,
  activeLayerIdRef,
  eyedropperTargetRef,
}: UseBrushPaintEngineParams) {
  const isAnyMaskActive = isEditingMaskActive || isEditingFilterMaskActive;
  const [isEyedropperSampling, setIsEyedropperSampling] = useState(false);
  const isEyedropperSamplingRef = useRef(false);
  const liveSampledColorRef = useRef<string | null>(null);
  const mouseScreenPosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerOverlayRafRef = useRef<number | null>(null);
  const pendingCursorBusPayloadRef = useRef<{
    docPos: Point | null;
    screenPos: { x: number; y: number } | null;
  } | null>(null);

  const brushSessionRef = useRef<TiledBrushSession | null>(null);
  const retouchSessionRef = useRef<TiledRetouchSession | null>(null);
  const retouchAlignedOffsetRef = useRef<Point | null>(null);
  const strokeSelectionBrushModeRef = useRef<SelectionMode>('new');
  const pendingSelectionClearDeltaRef = useRef<TileSurfaceDelta | null>(null);
  const strokeLayerRef = useRef<Layer | null>(null);
  const strokeLayerRectRef = useRef<LayerSpatialRect | null>(null);
  const pendingExpandedRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const expandCounterRef = useRef<number>(0);
  const strokeModeRef = useRef<'brush' | 'eraser'>('brush');
  const stabilizedPtRef = useRef<Point | null>(null);
  const curveMidPtRef = useRef<Point | null>(null);
  const lastRawPtRef = useRef<Point | null>(null);
  const carryDistRef = useRef<number>(0);
  const dabCountRef = useRef<number>(0);
  const pendingStrokeDocPtsRef = useRef<Point[]>([]);
  const strokeRafRef = useRef<number | null>(null);
  const customTipSourceCacheRef = useRef<Map<string, TipMask>>(new Map());
  const cachedResampledTipRef = useRef<{ key: string; mask: TipMask } | null>(null);

  const lastCursorClientPosRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const isBrushCircleActiveRef = useRef<boolean>(isBrushCircleActive);
  isBrushCircleActiveRef.current = isBrushCircleActive;
  const eyedropperCursorModeRef = useRef<string>(eyedropperCursorMode);
  eyedropperCursorModeRef.current = eyedropperCursorMode;

  const isSelBrushMode = activeTool === 'select-brush';
  const curBrushSize = isSelBrushMode
    ? (selectionToolSettings?.brushSize ?? 24)
    : toolSettings.brushSize;
  const curD = Math.max(4, curBrushSize * zoom);
  const curRound = isSelBrushMode ? 1 : (activeBrushPreset?.roundness ?? 1);
  const curAngle = isSelBrushMode ? 0 : (activeBrushPreset?.angle ?? 0);
  const curH = Math.max(4, curD * curRound);
  const brushCursorGeomRef = useRef<{ halfW: number; halfH: number; angle: number }>({
    halfW: Math.ceil(curD + 8) / 2,
    halfH: Math.ceil(curH + 8) / 2,
    angle: curAngle,
  });
  brushCursorGeomRef.current = {
    halfW: Math.ceil(curD + 8) / 2,
    halfH: Math.ceil(curH + 8) / 2,
    angle: curAngle,
  };

  // Direct DOM refs for zero-React-render pointer overlays
  const topRulerHairlineRef = useRef<HTMLDivElement>(null);
  const leftRulerHairlineRef = useRef<HTMLDivElement>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const eyedropperCursorRef = useRef<HTMLDivElement>(null);
  const eyedropperLivePreviewRef = useRef<HTMLDivElement>(null);
  const eyedropperRingRef = useRef<SVGCircleElement>(null);
  const eyedropperSwatchRef = useRef<HTMLSpanElement>(null);
  const eyedropperHexRef = useRef<HTMLSpanElement>(null);
  const eyedropperBarrelFillRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    return () => {
      if (strokeRafRef.current !== null) cancelAnimationFrame(strokeRafRef.current);
    };
  }, []);

  // Preload custom image/ABR brush tip alpha mask into cache when selected
  useEffect(() => {
    const url = activeBrushPreset?.tipDataUrl;
    if (!url || customTipSourceCacheRef.current.has(url)) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = Math.max(1, img.naturalWidth || img.width);
      const h = Math.max(1, img.naturalHeight || img.height);
      const tmp = window.document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tCtx = tmp.getContext('2d');
      if (!tCtx) return;
      tCtx.drawImage(img, 0, 0, w, h);
      const imgData = tCtx.getImageData(0, 0, w, h);
      const alpha = new Uint8ClampedArray(w * h);
      for (let i = 0; i < w * h; i++) {
        alpha[i] = imgData.data[i * 4 + 3];
      }
      customTipSourceCacheRef.current.set(url, { width: w, height: h, alpha });
      cachedResampledTipRef.current = null;
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [activeBrushPreset?.tipDataUrl]);

  const sampleColorDetailAtDocCoords = useCallback(
    (coords: Point): EyedropperSampleDetail | null => {
      const comp = compositorRef.current;
      if (!comp) return null;
      const docX = Math.round(coords.x);
      const docY = Math.round(coords.y);
      const target: EyedropperSampleTarget = eyedropperTargetRef?.current || 'composited';
      let px: [number, number, number, number] | null = null;
      if (target === 'layer-original' && activeLayerIdRef?.current) {
        px = comp.sampleLayerOriginalPixel(activeLayerIdRef.current, docX, docY);
      }
      if (!px) {
        px = comp.sampleDocPixel(docX, docY);
      }
      if (!px) return null;
      const rawHex = samplePixelHexFromRgba(px[0], px[1], px[2], px[3]);
      if (!rawHex) return null;
      const hex = isAnyMaskActive ? hexToGrayscaleHex(rawHex) : rawHex;
      let r = px[0];
      let g = px[1];
      let b = px[2];
      if (isAnyMaskActive && /^#[0-9a-f]{6}$/i.test(hex)) {
        r = parseInt(hex.slice(1, 3), 16);
        g = parseInt(hex.slice(3, 5), 16);
        b = parseInt(hex.slice(5, 7), 16);
      }
      return { hex, r, g, b, docX, docY, target };
    },
    [activeLayerIdRef, compositorRef, eyedropperTargetRef, isAnyMaskActive]
  );

  const sampleColorAtDocCoords = useCallback(
    (coords: Point): string | null => {
      return sampleColorDetailAtDocCoords(coords)?.hex ?? null;
    },
    [sampleColorDetailAtDocCoords]
  );

  const syncCursorTransformNow = useCallback((clientX: number, clientY: number) => {
    lastCursorClientPosRef.current = { clientX, clientY };
    const brushEl = brushCursorRef.current;
    if (brushEl) {
      if (isBrushCircleActiveRef.current) {
        const g = brushCursorGeomRef.current;
        if (brushEl.style.display !== 'block') {
          brushEl.style.display = 'block';
        }
        brushEl.style.transform = `translate3d(${clientX - g.halfW}px, ${clientY - g.halfH}px, 0) rotate(${g.angle}deg)`;
      } else if (brushEl.style.display !== 'none') {
        brushEl.style.display = 'none';
      }
    }
    const eyeEl = eyedropperCursorRef.current;
    if (eyeEl) {
      if (eyedropperCursorModeRef.current !== 'none') {
        if (eyeEl.style.display !== 'block') {
          eyeEl.style.display = 'block';
        }
        eyeEl.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
      } else if (eyeEl.style.display !== 'none') {
        eyeEl.style.display = 'none';
      }
    }
  }, []);

  const hideCursorOverlaysNow = useCallback(() => {
    lastCursorClientPosRef.current = null;
    if (brushCursorRef.current && brushCursorRef.current.style.display !== 'none') {
      brushCursorRef.current.style.display = 'none';
    }
    if (eyedropperCursorRef.current && eyedropperCursorRef.current.style.display !== 'none') {
      eyedropperCursorRef.current.style.display = 'none';
    }
  }, []);

  const updatePointerOverlaysDom = useCallback(() => {
    const pos = mouseScreenPosRef.current;

    if (topRulerHairlineRef.current) {
      if (pos && pos.x >= 20) {
        if (topRulerHairlineRef.current.style.display !== 'block') {
          topRulerHairlineRef.current.style.display = 'block';
        }
        topRulerHairlineRef.current.style.transform = `translate3d(${pos.x - 20}px, 0, 0)`;
      } else if (topRulerHairlineRef.current.style.display !== 'none') {
        topRulerHairlineRef.current.style.display = 'none';
      }
    }
    if (leftRulerHairlineRef.current) {
      if (pos && pos.y >= 20) {
        if (leftRulerHairlineRef.current.style.display !== 'block') {
          leftRulerHairlineRef.current.style.display = 'block';
        }
        leftRulerHairlineRef.current.style.transform = `translate3d(0, ${pos.y - 20}px, 0)`;
      } else if (leftRulerHairlineRef.current.style.display !== 'none') {
        leftRulerHairlineRef.current.style.display = 'none';
      }
    }

    let clientPos = lastCursorClientPosRef.current;
    if (!clientPos && pos) {
      const rect = getContainerRect
        ? getContainerRect()
        : containerRef.current?.getBoundingClientRect() ?? null;
      if (rect) {
        clientPos = { clientX: rect.left + pos.x, clientY: rect.top + pos.y };
      }
    }

    if (brushCursorRef.current) {
      if (clientPos && isBrushCircleActiveRef.current) {
        const g = brushCursorGeomRef.current;
        if (brushCursorRef.current.style.display !== 'block') {
          brushCursorRef.current.style.display = 'block';
        }
        brushCursorRef.current.style.transform = `translate3d(${clientPos.clientX - g.halfW}px, ${clientPos.clientY - g.halfH}px, 0) rotate(${g.angle}deg)`;
      } else if (brushCursorRef.current.style.display !== 'none') {
        brushCursorRef.current.style.display = 'none';
      }
    }

    if (eyedropperCursorRef.current) {
      if (clientPos && eyedropperCursorModeRef.current !== 'none') {
        if (eyedropperCursorRef.current.style.display !== 'block') {
          eyedropperCursorRef.current.style.display = 'block';
        }
        eyedropperCursorRef.current.style.transform = `translate3d(${clientPos.clientX}px, ${clientPos.clientY}px, 0)`;

        const previewColor =
          liveSampledColorRef.current ||
          (isAnyMaskActive ? maskForegroundColor : toolSettingsRef.current.brushColor);

        if (eyedropperBarrelFillRef.current) {
          eyedropperBarrelFillRef.current.setAttribute('fill', previewColor);
        }
        if (eyedropperLivePreviewRef.current) {
          const showLive = isEyedropperSamplingRef.current && Boolean(liveSampledColorRef.current);
          eyedropperLivePreviewRef.current.style.display = showLive ? 'block' : 'none';
          if (showLive) {
            if (eyedropperRingRef.current) eyedropperRingRef.current.setAttribute('stroke', previewColor);
            if (eyedropperSwatchRef.current) eyedropperSwatchRef.current.style.backgroundColor = previewColor;
            if (eyedropperHexRef.current) eyedropperHexRef.current.textContent = previewColor;
          }
        }
      } else if (eyedropperCursorRef.current.style.display !== 'none') {
        eyedropperCursorRef.current.style.display = 'none';
      }
    }
  }, [
    containerRef,
    getContainerRect,
    isAnyMaskActive,
    maskForegroundColor,
    toolSettingsRef,
  ]);

  const schedulePointerOverlaysUpdate = useCallback(
    (cursorPayload?: { docPos: Point | null; screenPos: { x: number; y: number } | null }) => {
      if (cursorPayload) {
        pendingCursorBusPayloadRef.current = cursorPayload;
      }
      if (pointerOverlayRafRef.current !== null) return;
      pointerOverlayRafRef.current = window.requestAnimationFrame(() => {
        pointerOverlayRafRef.current = null;
        const pendingBus = pendingCursorBusPayloadRef.current;
        if (pendingBus) {
          pendingCursorBusPayloadRef.current = null;
          emitCursorPosition(pendingBus);
        }
        updatePointerOverlaysDom();
      });
    },
    [updatePointerOverlaysDom]
  );

  // Direct hardware-rate passive listener so custom DOM cursors track with zero React/rAF latency
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onNativePointerSync = (ev: Event) => {
      const pe = ev as PointerEvent;
      if (pe.isPrimary === false) return;
      syncCursorTransformNow(pe.clientX, pe.clientY);
    };
    const supportsRaw = typeof window !== 'undefined' && 'onpointerrawupdate' in window;
    if (supportsRaw) {
      el.addEventListener('pointerrawupdate', onNativePointerSync, { passive: true });
    }
    el.addEventListener('pointermove', onNativePointerSync, { passive: true });
    return () => {
      if (supportsRaw) {
        el.removeEventListener('pointerrawupdate', onNativePointerSync);
      }
      el.removeEventListener('pointermove', onNativePointerSync);
    };
  }, [containerRef, syncCursorTransformNow]);

  useEffect(() => {
    return () => {
      if (pointerOverlayRafRef.current !== null) {
        window.cancelAnimationFrame(pointerOverlayRafRef.current);
        pointerOverlayRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    updatePointerOverlaysDom();
  }, [
    updatePointerOverlaysDom,
    toolSettings.brushSize,
    toolSettings.brushColor,
    selectionToolSettings?.brushSize,
    activeTool,
    zoom,
    activeBrushPreset,
    isEyedropperSampling,
    isBrushCircleActive,
    eyedropperCursorMode,
  ]);

  const stampInitialDabOnSession = useCallback(
    (
      session: TiledBrushSession,
      localPt: Point,
      docPt: Point,
      originX: number,
      originY: number,
      layerW: number,
      layerH: number,
      rot: number
    ) => {
      const isSelectionMode = session.mode === 'selection';
      const preset = isSelectionMode ? BUILTIN_BRUSHES[0] : (activeBrushPresetRef.current || BUILTIN_BRUSHES[0]);
      const ts = toolSettingsRef.current;
      const ptPressure = isSelectionMode ? 1 : (localPt.pressure ?? 1);
      const rawSize = isSelectionMode ? (selectionToolSettingsRef.current?.brushSize ?? 24) : ts.brushSize;
      const effSize = isSelectionMode ? rawSize : computePressureDabSize(rawSize, ptPressure);
      const effHardness = isSelectionMode ? (selectionToolSettingsRef.current?.brushHardness ?? 80) : ts.brushHardness;
      const rawFlow = isSelectionMode ? 100 : (ts.brushFlow ?? 100);
      const flow = isSelectionMode ? 100 : computePressureFlow(rawFlow, ptPressure);
      const effAngle = isSelectionMode ? 0 : preset.angle;
      const effRoundness = isSelectionMode ? 1 : preset.roundness;
      const spacingRatio = isSelectionMode ? 0.08 : (preset.spacing || 0.08);
      const hasJitter = !isSelectionMode && (preset.scatter > 0 || preset.sizeJitter > 0 || preset.angleJitter > 0);
      const isAnalyticRound =
        isSelectionMode || ((preset.tipType === 'round' || preset.tipType === 'calligraphy') && !hasJitter);
      const variation = computeDabVariation(preset, effSize, 0);
      const surfW = session.surface.width;
      const surfH = session.surface.height;

      session.beginFrameBatch();
      try {
        if (isAnalyticRound) {
          const blendMode = effHardness >= 95 && flow >= 99.5 ? 'max' : 'source-over';
          session.stampAnalyticDab(
            localPt.x,
            localPt.y,
            effSize,
            effHardness,
            effAngle,
            effRoundness,
            flow,
            spacingRatio,
            blendMode
          );
          if (!isSelectionMode && mirrorRef.current.enabled) {
            const mirrorLocal = mapDocToSurfaceCoords(
              { x: 2 * mirrorRef.current.axisX - docPt.x, y: docPt.y },
              originX,
              originY,
              layerW,
              layerH,
              surfW,
              surfH,
              rot
            );
            session.stampAnalyticDab(
              mirrorLocal.x,
              mirrorLocal.y,
              effSize,
              effHardness,
              -effAngle,
              effRoundness,
              flow,
              spacingRatio,
              blendMode
            );
          }
        } else {
          const tipKey = `${preset.id}|${Math.round(variation.size)}|${effHardness}|${Math.round(variation.angle)}|${effRoundness}`;
          let tipMask: TipMask;
          if (!hasJitter && cachedResampledTipRef.current?.key === tipKey) {
            tipMask = cachedResampledTipRef.current.mask;
          } else {
            const srcImgMask =
              preset.tipType === 'image' && preset.tipDataUrl
                ? customTipSourceCacheRef.current.get(preset.tipDataUrl)
                : undefined;
            tipMask = srcImgMask
              ? resampleImageTipMask(srcImgMask, variation.size, effHardness, variation.angle, effRoundness)
              : generateProceduralTipMask(
                  variation.size,
                  effHardness,
                  preset.tipType,
                  variation.angle,
                  effRoundness,
                  preset.grain
                );
            if (!hasJitter) {
              cachedResampledTipRef.current = { key: tipKey, mask: tipMask };
            }
          }
          const preferSoftBlend =
            effHardness < 95 && (preset.tipType === 'round' || preset.tipType === 'calligraphy');
          session.stampTipMask(
            localPt.x + variation.offsetX,
            localPt.y + variation.offsetY,
            tipMask,
            flow,
            spacingRatio,
            preferSoftBlend
          );
          if (mirrorRef.current.enabled) {
            const mirrorLocal = mapDocToSurfaceCoords(
              { x: 2 * mirrorRef.current.axisX - docPt.x, y: docPt.y },
              originX,
              originY,
              layerW,
              layerH,
              surfW,
              surfH,
              rot
            );
            session.stampTipMask(
              mirrorLocal.x - variation.offsetX,
              mirrorLocal.y + variation.offsetY,
              tipMask,
              flow,
              spacingRatio,
              preferSoftBlend
            );
          }
        }
      } finally {
        session.flushFrameComposites();
      }
    },
    [activeBrushPresetRef, mirrorRef, selectionToolSettingsRef, toolSettingsRef]
  );

  const processStrokePoints = useCallback(
    (docPts: Point[], isTailFlush = false) => {
      const session = brushSessionRef.current;
      const isSelectionStroke = strokeTargetTypeRef.current === 'selection';
      const targetLayer = strokeLayerRef.current;
      if (!session || (!isSelectionStroke && !targetLayer)) return;
      if (!stabilizedPtRef.current || !curveMidPtRef.current) return;

      const isFilterMaskStroke = strokeTargetTypeRef.current === 'filter-mask';
      const isMaskStroke = strokeTargetTypeRef.current === 'mask' || isFilterMaskStroke;
      const targetMaskObj = isFilterMaskStroke ? targetLayer?.smartFiltersMask : targetLayer?.mask;
      const surfW = session.surface.width;
      const surfH = session.surface.height;
      const liveRect = strokeLayerRectRef.current;
      const originX = liveRect ? liveRect.x : isMaskStroke ? targetMaskObj?.x || 0 : targetLayer?.x || 0;
      const originY = liveRect ? liveRect.y : isMaskStroke ? targetMaskObj?.y || 0 : targetLayer?.y || 0;
      const layerW = liveRect
        ? liveRect.width
        : isMaskStroke
        ? targetMaskObj?.width || surfW
        : targetLayer?.width || surfW;
      const layerH = liveRect
        ? liveRect.height
        : isMaskStroke
        ? targetMaskObj?.height || surfH
        : targetLayer?.height || surfH;
      const rot = liveRect
        ? liveRect.rotation
        : isMaskStroke
        ? targetMaskObj?.rotation || 0
        : targetLayer?.rotation || 0;

      const ts = toolSettingsRef.current;
      const preset = isSelectionStroke ? BUILTIN_BRUSHES[0] : (activeBrushPresetRef.current || BUILTIN_BRUSHES[0]);
      const baseSize = isSelectionStroke ? (selectionToolSettingsRef.current?.brushSize ?? 24) : ts.brushSize;
      const effHardness = isSelectionStroke ? (selectionToolSettingsRef.current?.brushHardness ?? 80) : ts.brushHardness;
      const effAngle = isSelectionStroke ? 0 : preset.angle;
      const effRoundness = isSelectionStroke ? 1 : preset.roundness;
      const spacingRatio = isSelectionStroke ? 0.08 : (preset.spacing || 0.08);
      const baseFlow = isSelectionStroke ? 100 : (ts.brushFlow ?? 100);
      const smoothingPct = isSelectionStroke ? 20 : (ts.brushSmoothing ?? 35);
      const dynCfg = { ...DEFAULT_STYLUS_DYNAMICS, ...(ts.stylusDynamics ?? {}) };
      const hasDynamicsExtras =
        !isSelectionStroke &&
        (dynCfg.scatterAmount > 0 || dynCfg.grainAmount > 0 || dynCfg.smudgeStrength > 0 || dynCfg.sizeFromTilt || dynCfg.opacityFromTilt);
      const hasJitter =
        !isSelectionStroke &&
        (preset.scatter > 0 || preset.sizeJitter > 0 || preset.angleJitter > 0 || dynCfg.scatterAmount > 0 || dynCfg.grainAmount > 0);
      const isAnalyticRound =
        isSelectionStroke || ((preset.tipType === 'round' || preset.tipType === 'calligraphy') && !hasJitter);
      const canUseCapsuleSdf =
        isAnalyticRound && effHardness >= 95 && baseFlow >= 99.5 && !hasDynamicsExtras;
      const mir = mirrorRef.current;
      const useMirror = !isSelectionStroke && mir.enabled;

      const sx = layerW / Math.max(1, surfW);
      const sy = layerH / Math.max(1, surfH);
      const cx = layerW / 2;
      const cy = layerH / 2;
      const rad = (rot * Math.PI) / 180;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const toMirrorLocal = (pt: Point): Point => {
        const localX = pt.x * sx;
        const localY = pt.y * sy;
        let docX: number;
        let docY: number;
        if (!rot) {
          docX = localX + originX;
          docY = localY + originY;
        } else {
          const dx = localX - cx;
          const dy = localY - cy;
          docX = originX + cx + dx * cosR - dy * sinR;
          docY = originY + cy + dx * sinR + dy * cosR;
        }
        return mapDocToSurfaceCoords(
          { x: 2 * mir.axisX - docX, y: docY },
          originX,
          originY,
          layerW,
          layerH,
          surfW,
          surfH,
          rot
        );
      };

      let anyStamped = false;

      const emitSegment = (prevMid: Point, ctrl: Point, nextMid: Point) => {
        const p0 = isSelectionStroke ? 1 : (prevMid.pressure ?? 1);
        const p1 = isSelectionStroke ? 1 : (nextMid.pressure ?? ctrl.pressure ?? 1);
        const hasVariablePressure = !isSelectionStroke && (p0 < 0.995 || p1 < 0.995);

        if (canUseCapsuleSdf && !hasVariablePressure) {
          const poly = sampleQuadraticPolyline(
            prevMid,
            ctrl,
            nextMid,
            Math.max(1.2, Math.min(3.5, baseSize * 0.12))
          );
          session.stampCapsulePolyline(poly, baseSize, effHardness, effAngle, effRoundness);
          if (useMirror) {
            session.stampCapsulePolyline(
              poly.map(toMirrorLocal),
              baseSize,
              effHardness,
              -effAngle,
              effRoundness
            );
          }
          anyStamped = true;
          return;
        }

        const avgPressure = 0.5 * (p0 + p1);
        const spacingSize = hasVariablePressure ? computePressureDabSize(baseSize, avgPressure) : baseSize;
        const stepPx = computeDabSpacingPx(spacingSize, spacingRatio, effHardness);
        const { dabs, carryDist } = sampleQuadraticDabs(
          prevMid,
          ctrl,
          nextMid,
          stepPx,
          carryDistRef.current
        );
        carryDistRef.current = carryDist;
        if (dabs.length === 0) return;
        anyStamped = true;

        const dabCount = dabs.length;
        const hasStylusTiltTwist =
          !isSelectionStroke &&
          (Math.abs(ctrl.tiltX ?? 0) > 0.1 || Math.abs(ctrl.tiltY ?? 0) > 0.1 || Math.abs(ctrl.twist ?? 0) > 0.1);
        const isSmudgeMode = !isSelectionStroke && session.mode === 'brush' && dynCfg.smudgeStrength > 0.01;

        if (isSmudgeMode) {
          for (let di = 0; di < dabCount; di++) {
            const dabPt = dabs[di];
            const dabP = hasVariablePressure ? p0 + ((p1 - p0) * (di + 1)) / dabCount : 1;
            const dabSize = hasVariablePressure ? computePressureDabSize(baseSize, dabP) : baseSize;
            const dabFlow = hasVariablePressure ? computePressureFlow(baseFlow, dabP) : baseFlow;
            dabCountRef.current += 1;
            session.stampSmudgeDab(
              dabPt.x,
              dabPt.y,
              dabSize,
              effHardness,
              dynCfg.smudgeStrength,
              dabFlow
            );
          }
        } else if (isAnalyticRound) {
          for (let di = 0; di < dabCount; di++) {
            const dabPt = dabs[di];
            const dabP = hasVariablePressure ? p0 + ((p1 - p0) * (di + 1)) / dabCount : 1;
            let dabSize = hasVariablePressure ? computePressureDabSize(baseSize, dabP) : baseSize;
            let dabFlow = hasVariablePressure ? computePressureFlow(baseFlow, dabP) : baseFlow;
            let dabAngle = effAngle;
            let dabRoundness = effRoundness;
            let offX = 0;
            let offY = 0;
            dabCountRef.current += 1;
            if (!isSelectionStroke && (hasStylusTiltTwist || hasDynamicsExtras)) {
              const ev = evaluateStylusDab(
                { size: baseSize, opacityPct: ts.brushOpacity, flowPct: baseFlow, angleDeg: effAngle, roundness: effRoundness },
                {
                  pointerType: hasStylusTiltTwist || hasVariablePressure ? 'pen' : 'mouse',
                  pressure: dabP,
                  tiltX: ctrl.tiltX ?? 0,
                  tiltY: ctrl.tiltY ?? 0,
                  twist: ctrl.twist ?? 0,
                  velocityPxPerMs: 0,
                },
                dynCfg,
                dabCountRef.current
              );
              dabSize = ev.size;
              dabFlow = ev.flowPct * ev.grainMultiplier;
              dabAngle = ev.angleDeg;
              dabRoundness = ev.roundness;
              offX = ev.scatterOffsetX;
              offY = ev.scatterOffsetY;
            }
            session.stampAnalyticDab(
              dabPt.x + offX,
              dabPt.y + offY,
              dabSize,
              effHardness,
              dabAngle,
              dabRoundness,
              dabFlow,
              spacingRatio,
              'source-over'
            );
            if (useMirror) {
              const mirrorLocal = toMirrorLocal(dabPt);
              session.stampAnalyticDab(
                mirrorLocal.x - offX,
                mirrorLocal.y + offY,
                dabSize,
                effHardness,
                -dabAngle,
                dabRoundness,
                dabFlow,
                spacingRatio,
                'source-over'
              );
            }
          }
        } else {
          const srcImgMask =
            preset.tipType === 'image' && preset.tipDataUrl
              ? customTipSourceCacheRef.current.get(preset.tipDataUrl)
              : undefined;
          const preferSoftBlend =
            effHardness < 95 && (preset.tipType === 'round' || preset.tipType === 'calligraphy');
          for (let di = 0; di < dabCount; di++) {
            const dabPt = dabs[di];
            const dabP = hasVariablePressure ? p0 + ((p1 - p0) * (di + 1)) / dabCount : 1;
            const dabBaseSize = hasVariablePressure ? computePressureDabSize(baseSize, dabP) : baseSize;
            let dabFlow = hasVariablePressure ? computePressureFlow(baseFlow, dabP) : baseFlow;
            dabCountRef.current += 1;
            const variation = computeDabVariation(preset, dabBaseSize, dabCountRef.current);
            let varSize = variation.size;
            let varAngle = variation.angle;
            let varRoundness = effRoundness;
            let varOffX = variation.offsetX;
            let varOffY = variation.offsetY;
            if (!isSelectionStroke && (hasStylusTiltTwist || hasDynamicsExtras)) {
              const ev = evaluateStylusDab(
                { size: variation.size, opacityPct: ts.brushOpacity, flowPct: dabFlow, angleDeg: variation.angle, roundness: effRoundness },
                {
                  pointerType: hasStylusTiltTwist || hasVariablePressure ? 'pen' : 'mouse',
                  pressure: dabP,
                  tiltX: ctrl.tiltX ?? 0,
                  tiltY: ctrl.tiltY ?? 0,
                  twist: ctrl.twist ?? 0,
                  velocityPxPerMs: 0,
                },
                { ...dynCfg, sizeFromPressure: false, flowFromPressure: false },
                dabCountRef.current
              );
              varSize = ev.size;
              varAngle = ev.angleDeg;
              varRoundness = ev.roundness;
              dabFlow = ev.flowPct * ev.grainMultiplier;
              varOffX += ev.scatterOffsetX;
              varOffY += ev.scatterOffsetY;
            }
            const tipKey = `${preset.id}|${Math.round(varSize)}|${effHardness}|${Math.round(varAngle)}|${varRoundness}`;
            let tipMask: TipMask;
            if (!hasJitter && cachedResampledTipRef.current?.key === tipKey) {
              tipMask = cachedResampledTipRef.current.mask;
            } else {
              tipMask = srcImgMask
                ? resampleImageTipMask(srcImgMask, varSize, effHardness, varAngle, varRoundness)
                : generateProceduralTipMask(
                    varSize,
                    effHardness,
                    preset.tipType,
                    varAngle,
                    varRoundness,
                    Math.max(preset.grain ?? 0, dynCfg.grainAmount)
                  );
              if (!hasJitter) {
                cachedResampledTipRef.current = { key: tipKey, mask: tipMask };
              }
            }

            session.stampTipMask(
              dabPt.x + varOffX,
              dabPt.y + varOffY,
              tipMask,
              dabFlow,
              spacingRatio,
              preferSoftBlend
            );
            if (useMirror) {
              const mirrorLocal = toMirrorLocal(dabPt);
              session.stampTipMask(
                mirrorLocal.x - varOffX,
                mirrorLocal.y + varOffY,
                tipMask,
                dabFlow,
                spacingRatio,
                preferSoftBlend
              );
            }
          }
        }
      };

      session.beginFrameBatch();
      try {
        for (const docPt of docPts) {
          const mapped = mapDocToSurfaceCoords(
            docPt,
            originX,
            originY,
            layerW,
            layerH,
            surfW,
            surfH,
            rot
          );
          const ptPressure = docPt.pressure ?? 1;
          const rawLocal: Point = {
            x: mapped.x,
            y: mapped.y,
            pressure: ptPressure,
            tiltX: docPt.tiltX,
            tiltY: docPt.tiltY,
            twist: docPt.twist,
          };
          lastRawPtRef.current = rawLocal;
          const prevCtrl = stabilizedPtRef.current!;
          const smoothed = smoothPointerPoint(prevCtrl, rawLocal, smoothingPct);
          const nextPressure =
            prevCtrl.pressure !== undefined ? prevCtrl.pressure + (ptPressure - prevCtrl.pressure) * 0.5 : ptPressure;
          const nextStabilized: Point = {
            x: smoothed.x,
            y: smoothed.y,
            pressure: nextPressure,
            tiltX: docPt.tiltX,
            tiltY: docPt.tiltY,
            twist: docPt.twist,
          };
          const nextMid: Point = {
            x: (prevCtrl.x + nextStabilized.x) * 0.5,
            y: (prevCtrl.y + nextStabilized.y) * 0.5,
            pressure: ((prevCtrl.pressure ?? ptPressure) + nextPressure) * 0.5,
            tiltX: docPt.tiltX,
            tiltY: docPt.tiltY,
            twist: docPt.twist,
          };
          const prevMid = curveMidPtRef.current!;
          stabilizedPtRef.current = nextStabilized;
          curveMidPtRef.current = nextMid;
          emitSegment(prevMid, prevCtrl, nextMid);
        }

        if (isTailFlush && curveMidPtRef.current && stabilizedPtRef.current) {
          const tailEnd = lastRawPtRef.current || stabilizedPtRef.current;
          emitSegment(curveMidPtRef.current, stabilizedPtRef.current, tailEnd);
        }
      } finally {
        session.flushFrameComposites();
      }

      if (anyStamped && isSelectionStroke && !isTailFlush) {
        const now = performance.now();
        if (now - lastAntsStrokeRefreshRef.current >= 32) {
          lastAntsStrokeRefreshRef.current = now;
          refreshMarchingAntsPolylines();
        }
      } else if (anyStamped && !isTailFlush) {
        renderCompositorNow(1, 'settled');
      }
    },
    [
      activeBrushPresetRef,
      lastAntsStrokeRefreshRef,
      mirrorRef,
      refreshMarchingAntsPolylines,
      renderCompositorNow,
      selectionToolSettingsRef,
      strokeTargetTypeRef,
      toolSettingsRef,
    ]
  );

  const buildRetouchSourceSnapshot = useCallback(
    (
      layers: Layer[],
      doc: DocumentSettings,
      targetLayer: Layer,
      sampleAllLayers: boolean
    ): { sourceSnapshot: RetouchSourceSnapshot; baseLayerSnapshot: RetouchSourceSnapshot } => {
      const targetSurf = surfaceStore.get(targetLayer.surfaceId || `layer_${targetLayer.id}`);
      const tX = targetLayer.x || 0;
      const tY = targetLayer.y || 0;
      const tW = Math.max(1, Math.round(targetLayer.width || targetSurf?.width || doc.width));
      const tH = Math.max(1, Math.round(targetLayer.height || targetSurf?.height || doc.height));
      const tRot = targetLayer.rotation || 0;

      let baseLayerSnapshot: RetouchSourceSnapshot;
      if (targetSurf && !tRot && targetSurf.width === tW && targetSurf.height === tH) {
        baseLayerSnapshot = {
          originX: tX,
          originY: tY,
          width: targetSurf.width,
          height: targetSurf.height,
          rgba: targetSurf.readRect(0, 0, targetSurf.width, targetSurf.height),
        };
      } else {
        const baseCanvas = window.document.createElement('canvas');
        baseCanvas.width = doc.width;
        baseCanvas.height = doc.height;
        const bCtx = baseCanvas.getContext('2d', { willReadFrequently: true });
        const sCanvas = targetSurf ? surfaceStore.toCanvas(targetSurf.id) : null;
        if (bCtx && sCanvas) {
          bCtx.save();
          if (tRot) {
            bCtx.translate(tX + tW / 2, tY + tH / 2);
            bCtx.rotate((tRot * Math.PI) / 180);
            bCtx.drawImage(sCanvas, -tW / 2, -tH / 2, tW, tH);
          } else {
            bCtx.drawImage(sCanvas, tX, tY, tW, tH);
          }
          bCtx.restore();
        }
        baseLayerSnapshot = {
          originX: 0,
          originY: 0,
          width: doc.width,
          height: doc.height,
          rgba: bCtx
            ? bCtx.getImageData(0, 0, doc.width, doc.height).data
            : new Uint8ClampedArray(doc.width * doc.height * 4),
        };
      }

      if (!sampleAllLayers) {
        return { sourceSnapshot: baseLayerSnapshot, baseLayerSnapshot };
      }

      const compCanvas = window.document.createElement('canvas');
      compCanvas.width = doc.width;
      compCanvas.height = doc.height;
      const cCtx = compCanvas.getContext('2d', { willReadFrequently: true });
      if (cCtx) {
        const layerMap = new Map(layers.map(l => [l.id, l]));
        const isHiddenHierarchy = (l: Layer): boolean => {
          let cur: Layer | undefined = l;
          while (cur) {
            if (!cur.visible) return true;
            cur = cur.parentId ? layerMap.get(cur.parentId) : undefined;
          }
          return false;
        };

        for (const l of layers) {
          if (isHiddenHierarchy(l) || l.type === 'group' || l.type === 'empty') continue;
          cCtx.save();
          cCtx.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1));
          if (isRasterBackedLayer(l)) {
            const surf = surfaceStore.get(l.surfaceId || `layer_${l.id}`);
            const sCanvas = surf ? surfaceStore.toCanvas(surf.id) : null;
            if (surf && sCanvas) {
              const lw = l.width || surf.width;
              const lh = l.height || surf.height;
              const lx = l.x || 0;
              const ly = l.y || 0;
              const lrot = l.rotation || 0;
              if (lrot) {
                cCtx.translate(lx + lw / 2, ly + lh / 2);
                cCtx.rotate((lrot * Math.PI) / 180);
                cCtx.drawImage(sCanvas, -lw / 2, -lh / 2, lw, lh);
              } else {
                cCtx.drawImage(sCanvas, lx, ly, lw, lh);
              }
            }
          } else if (l.objects && l.objects.length > 0) {
            for (const obj of l.objects) {
              renderVectorObjectToContext(cCtx, obj, l.x || 0, l.y || 0);
            }
          }
          cCtx.restore();
        }
      }

      const sourceSnapshot: RetouchSourceSnapshot = {
        originX: 0,
        originY: 0,
        width: doc.width,
        height: doc.height,
        rgba: cCtx
          ? cCtx.getImageData(0, 0, doc.width, doc.height).data
          : new Uint8ClampedArray(doc.width * doc.height * 4),
      };
      return { sourceSnapshot, baseLayerSnapshot };
    },
    []
  );

  const stampInitialRetouchDab = useCallback(
    (session: TiledRetouchSession, localPt: Point) => {
      const ts = toolSettingsRef.current;
      const preset = activeBrushPresetRef.current || BUILTIN_BRUSHES[0];
      const ptPressure = localPt.pressure ?? 1;
      const effSize = computePressureDabSize(ts.brushSize, ptPressure);
      const effHardness = ts.brushHardness;
      const flow = computePressureFlow(ts.brushFlow ?? 100, ptPressure);
      const spacingRatio = preset.spacing || 0.1;

      let tipMask: TipMask | null = null;
      if (preset.tipType !== 'round' && preset.tipType !== 'calligraphy') {
        const srcImgMask =
          preset.tipType === 'image' && preset.tipDataUrl
            ? customTipSourceCacheRef.current.get(preset.tipDataUrl)
            : undefined;
        tipMask = srcImgMask
          ? resampleImageTipMask(srcImgMask, effSize, effHardness, preset.angle, preset.roundness)
          : generateProceduralTipMask(
              effSize,
              effHardness,
              preset.tipType,
              preset.angle,
              preset.roundness,
              preset.grain
            );
      }

      session.stampDab({
        cx: localPt.x,
        cy: localPt.y,
        size: effSize,
        hardnessPct: effHardness,
        flowPct: flow,
        spacingRatio,
        angleDeg: preset.angle,
        roundness: preset.roundness,
        tipMask,
      });
    },
    [activeBrushPresetRef, toolSettingsRef]
  );

  const processRetouchStrokePoints = useCallback(
    (docPts: Point[], isTailFlush = false) => {
      const session = retouchSessionRef.current;
      const targetLayer = strokeLayerRef.current;
      if (!session || !targetLayer || !stabilizedPtRef.current || !curveMidPtRef.current) return;

      const surfW = session.surface.width;
      const surfH = session.surface.height;
      const liveRect = strokeLayerRectRef.current;
      const originX = liveRect ? liveRect.x : targetLayer.x || 0;
      const originY = liveRect ? liveRect.y : targetLayer.y || 0;
      const layerW = liveRect ? liveRect.width : targetLayer.width || surfW;
      const layerH = liveRect ? liveRect.height : targetLayer.height || surfH;
      const rot = liveRect ? liveRect.rotation : targetLayer.rotation || 0;

      const ts = toolSettingsRef.current;
      const preset = activeBrushPresetRef.current || BUILTIN_BRUSHES[0];
      const baseSize = ts.brushSize;
      const effHardness = ts.brushHardness;
      const baseFlow = ts.brushFlow ?? 100;
      const smoothingPct = ts.brushSmoothing ?? 35;
      const spacingRatio = preset.spacing || 0.1;

      let anyStamped = false;
      const emitSegment = (prevMid: Point, ctrl: Point, nextMid: Point) => {
        const p0 = prevMid.pressure ?? 1;
        const p1 = nextMid.pressure ?? ctrl.pressure ?? 1;
        const hasVariablePressure = p0 < 0.995 || p1 < 0.995;
        const avgPressure = 0.5 * (p0 + p1);
        const spacingSize = hasVariablePressure ? computePressureDabSize(baseSize, avgPressure) : baseSize;
        const stepPx = Math.max(1.5, computeDabSpacingPx(spacingSize, spacingRatio, effHardness));
        const { dabs, carryDist } = sampleQuadraticDabs(
          prevMid,
          ctrl,
          nextMid,
          stepPx,
          carryDistRef.current
        );
        carryDistRef.current = carryDist;
        if (dabs.length === 0) return;
        anyStamped = true;

        const dabCount = dabs.length;
        for (let di = 0; di < dabCount; di++) {
          const dabPt = dabs[di];
          const dabP = hasVariablePressure ? p0 + ((p1 - p0) * (di + 1)) / dabCount : 1;
          const dabSize = hasVariablePressure ? computePressureDabSize(baseSize, dabP) : baseSize;
          const dabFlow = hasVariablePressure ? computePressureFlow(baseFlow, dabP) : baseFlow;
          dabCountRef.current += 1;

          let tipMask: TipMask | null = null;
          if (preset.tipType !== 'round' && preset.tipType !== 'calligraphy') {
            const tipKey = `${preset.id}|${Math.round(dabSize)}|${effHardness}|${Math.round(preset.angle)}|${preset.roundness}`;
            if (cachedResampledTipRef.current?.key === tipKey) {
              tipMask = cachedResampledTipRef.current.mask;
            } else {
              const srcImgMask =
                preset.tipType === 'image' && preset.tipDataUrl
                  ? customTipSourceCacheRef.current.get(preset.tipDataUrl)
                  : undefined;
              tipMask = srcImgMask
                ? resampleImageTipMask(srcImgMask, dabSize, effHardness, preset.angle, preset.roundness)
                : generateProceduralTipMask(
                    dabSize,
                    effHardness,
                    preset.tipType,
                    preset.angle,
                    preset.roundness,
                    preset.grain
                  );
              cachedResampledTipRef.current = { key: tipKey, mask: tipMask };
            }
          }

          session.stampDab({
            cx: dabPt.x,
            cy: dabPt.y,
            size: dabSize,
            hardnessPct: effHardness,
            flowPct: dabFlow,
            spacingRatio,
            angleDeg: preset.angle,
            roundness: preset.roundness,
            tipMask,
          });
        }
      };

      for (const docPt of docPts) {
        const mapped = mapDocToSurfaceCoords(
          docPt,
          originX,
          originY,
          layerW,
          layerH,
          surfW,
          surfH,
          rot
        );
        const ptPressure = docPt.pressure ?? 1;
        const rawLocal: Point = { x: mapped.x, y: mapped.y, pressure: ptPressure };
        lastRawPtRef.current = rawLocal;
        const prevCtrl = stabilizedPtRef.current!;
        const smoothed = smoothPointerPoint(prevCtrl, rawLocal, smoothingPct);
        const nextPressure =
          prevCtrl.pressure !== undefined ? prevCtrl.pressure + (ptPressure - prevCtrl.pressure) * 0.5 : ptPressure;
        const nextStabilized: Point = { x: smoothed.x, y: smoothed.y, pressure: nextPressure };
        const nextMid: Point = {
          x: (prevCtrl.x + nextStabilized.x) * 0.5,
          y: (prevCtrl.y + nextStabilized.y) * 0.5,
          pressure: ((prevCtrl.pressure ?? ptPressure) + nextPressure) * 0.5,
        };
        const prevMid = curveMidPtRef.current!;
        stabilizedPtRef.current = nextStabilized;
        curveMidPtRef.current = nextMid;
        emitSegment(prevMid, prevCtrl, nextMid);
      }

      if (isTailFlush && curveMidPtRef.current && stabilizedPtRef.current) {
        const tailEnd = lastRawPtRef.current || stabilizedPtRef.current;
        emitSegment(curveMidPtRef.current, stabilizedPtRef.current, tailEnd);
      }

      if (anyStamped && !isTailFlush) {
        renderCompositorNow(1, 'settled');
      }
    },
    [activeBrushPresetRef, renderCompositorNow, toolSettingsRef]
  );

  const scheduleStrokeFlush = useCallback(() => {
    if (strokeRafRef.current !== null) return;
    strokeRafRef.current = window.requestAnimationFrame(() => {
      strokeRafRef.current = null;
      if (!isDrawingRef.current || pendingStrokeDocPtsRef.current.length === 0) return;
      const pts = pendingStrokeDocPtsRef.current;
      pendingStrokeDocPtsRef.current = [];
      if (retouchSessionRef.current) {
        processRetouchStrokePoints(pts, false);
      } else {
        processStrokePoints(pts, false);
      }
    });
  }, [isDrawingRef, processRetouchStrokePoints, processStrokePoints]);

  return {
    isEyedropperSampling,
    setIsEyedropperSampling,
    isEyedropperSamplingRef,
    liveSampledColorRef,
    mouseScreenPosRef,
    brushSessionRef,
    retouchSessionRef,
    retouchAlignedOffsetRef,
    strokeSelectionBrushModeRef,
    pendingSelectionClearDeltaRef,
    strokeLayerRef,
    strokeLayerRectRef,
    pendingExpandedRectRef,
    expandCounterRef,
    strokeModeRef,
    stabilizedPtRef,
    curveMidPtRef,
    lastRawPtRef,
    carryDistRef,
    dabCountRef,
    pendingStrokeDocPtsRef,
    strokeRafRef,
    topRulerHairlineRef,
    leftRulerHairlineRef,
    brushCursorRef,
    eyedropperCursorRef,
    eyedropperLivePreviewRef,
    eyedropperRingRef,
    eyedropperSwatchRef,
    eyedropperHexRef,
    eyedropperBarrelFillRef,
    sampleColorAtDocCoords,
    sampleColorDetailAtDocCoords,
    syncCursorTransformNow,
    hideCursorOverlaysNow,
    updatePointerOverlaysDom,
    schedulePointerOverlaysUpdate,
    buildRetouchSourceSnapshot,
    stampInitialDabOnSession,
    stampInitialRetouchDab,
    processStrokePoints,
    processRetouchStrokePoints,
    scheduleStrokeFlush,
  };
}
