import { BezierPoint, CropBox, Layer, ToolType, VectorObject } from '../../types/editor';
import { isPenTool } from '../../constants/shortcuts';
import { isPaintTool } from '../../state/canvasInteractionMachine';
import { GradientFillData } from '../../types/adjustments';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { hexToRgba } from '../../utils/color';
import { generatePolygonPoints, generateStarPoints } from '../../utils/vector';
import { generateTrianglePoints } from '../../utils/shapeGeometry';
import { rotatePoint } from '../../utils/jointBoundingBox';
import {
  computeMoveSnap,
  computeScaleSnap,
  DEFAULT_SNAP_CONFIG,
  SmartGuideLine,
  SnapConfig,
  SnapTargetRect,
} from '../../utils/snapping';
import { GuideLine } from '../../utils/guides';
import { CropDragState } from './types';

export function mergeClearAndStrokeSelectionDeltas(
  clearDelta: TileSurfaceDelta,
  strokeDelta: TileSurfaceDelta
): TileSurfaceDelta {
  const beforeMap = new Map<number, Uint8ClampedArray | null>();
  for (const [k, buf] of clearDelta.beforeTiles) {
    beforeMap.set(k, buf ? new Uint8ClampedArray(buf) : null);
  }
  for (const [k, buf] of strokeDelta.beforeTiles) {
    if (!beforeMap.has(k)) {
      beforeMap.set(k, buf ? new Uint8ClampedArray(buf) : null);
    }
  }
  const afterMap = new Map<number, Uint8ClampedArray | null>();
  for (const [k] of clearDelta.beforeTiles) {
    afterMap.set(k, null);
  }
  for (const [k, buf] of strokeDelta.afterTiles) {
    afterMap.set(k, buf ? new Uint8ClampedArray(buf) : null);
  }
  return {
    surfaceId: strokeDelta.surfaceId,
    prevDefaultFill: clearDelta.prevDefaultFill,
    nextDefaultFill: strokeDelta.nextDefaultFill,
    beforeTiles: Array.from(beforeMap.entries()),
    afterTiles: Array.from(afterMap.entries()),
  };
}

export function getCssGradientString(data: GradientFillData): string {
  const stops = data.reverse ? [...data.stops].reverse() : data.stops;
  const cssStops = stops
    .map(s => {
      const color =
        s.opacity !== undefined && s.opacity < 1 ? hexToRgba(s.color, s.opacity) : s.color;
      return `${color} ${s.position}%`;
    })
    .join(', ');

  if (data.gradientType === 'radial') {
    return `radial-gradient(circle at center, ${cssStops})`;
  }
  return `linear-gradient(${data.angle + 90}deg, ${cssStops})`;
}

export function convertShapeToPoints(obj: VectorObject): BezierPoint[] {
  if (obj.type === 'text') return [];
  const w = obj.width;
  const h = obj.height;
  const x = obj.x;
  const y = obj.y;
  let basePts: BezierPoint[] = [];

  if (obj.shapeType === 'ellipse') {
    const kappa = 0.5522847498;
    const ox = (w / 2) * kappa;
    const oy = (h / 2) * kappa;
    const cx = x + w / 2;
    const cy = y + h / 2;
    basePts = [
      { x: cx, y: y, handleIn: { x: cx - ox, y: y }, handleOut: { x: cx + ox, y: y } },
      { x: x + w, y: cy, handleIn: { x: x + w, y: cy - oy }, handleOut: { x: x + w, y: cy + oy } },
      { x: cx, y: y + h, handleIn: { x: cx + ox, y: y + h }, handleOut: { x: cx - ox, y: y + h } },
      { x: x, y: cy, handleIn: { x: x, y: cy - oy }, handleOut: { x: x, y: cy + oy } },
    ];
  } else if (obj.shapeType === 'triangle') {
    const pts = generateTrianglePoints(x, y, w, h);
    basePts = pts.map(p => ({ x: p.x, y: p.y }));
  } else if (obj.shapeType === 'star') {
    const outerX = w / 2;
    const outerY = h / 2;
    const innerX = outerX * 0.45;
    const innerY = outerY * 0.45;
    const pts = generateStarPoints(x + outerX, y + outerY, outerX, outerY, innerX, innerY, obj.sides || 5);
    basePts = pts.map(p => ({ x: p.x, y: p.y }));
  } else if (obj.shapeType === 'polygon') {
    const rx = w / 2;
    const ry = h / 2;
    const pts = generatePolygonPoints(x + rx, y + ry, rx, ry, obj.sides || 6);
    basePts = pts.map(p => ({ x: p.x, y: p.y }));
  } else if (obj.shapeType === 'line') {
    basePts = obj.lineFlipped
      ? [
          { x: x, y: y + h },
          { x: x + w, y: y },
        ]
      : [
          { x: x, y: y },
          { x: x + w, y: y + h },
        ];
  } else {
    basePts = [
      { x: x, y: y },
      { x: x + w, y: y },
      { x: x + w, y: y + h },
      { x: x, y: y + h },
    ];
  }

  if (obj.rotation) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    return basePts.map(pt => {
      const rAnchor = rotatePoint(pt.x, pt.y, cx, cy, obj.rotation);
      const rIn = pt.handleIn ? rotatePoint(pt.handleIn.x, pt.handleIn.y, cx, cy, obj.rotation) : undefined;
      const rOut = pt.handleOut ? rotatePoint(pt.handleOut.x, pt.handleOut.y, cx, cy, obj.rotation) : undefined;
      return {
        x: Math.round(rAnchor.x * 10) / 10,
        y: Math.round(rAnchor.y * 10) / 10,
        handleIn: rIn ? { x: Math.round(rIn.x * 10) / 10, y: Math.round(rIn.y * 10) / 10 } : undefined,
        handleOut: rOut ? { x: Math.round(rOut.x * 10) / 10, y: Math.round(rOut.y * 10) / 10 } : undefined,
      };
    });
  }

  return basePts;
}

export interface RulerTick {
  docVal: number;
  pos: number;
  isMajor: boolean;
}

export function computeRulerTicks(
  pan: { x: number; y: number },
  zoom: number,
  workspaceWidth: number,
  workspaceHeight: number
): {
  topTicks: Array<{ docVal: number; x: number; isMajor: boolean }>;
  leftTicks: Array<{ docVal: number; y: number; isMajor: boolean }>;
} {
  const safeZoom = Math.max(0.01, zoom);
  const niceSteps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  const targetDocStep = 80 / safeZoom;
  const rulerStep = niceSteps.find(s => s >= targetDocStep) || 10000;
  const rulerMinorStep = rulerStep / 5;

  const topRulerWidth = Math.max(100, workspaceWidth - 20);
  const minDocX = (20 - pan.x) / safeZoom;
  const maxDocX = (workspaceWidth - pan.x) / safeZoom;
  const startMinorX = Math.floor(minDocX / rulerMinorStep) * rulerMinorStep;
  const endMinorX = Math.ceil(maxDocX / rulerMinorStep) * rulerMinorStep;
  const topTicks: Array<{ docVal: number; x: number; isMajor: boolean }> = [];
  for (let val = startMinorX; val <= endMinorX; val += rulerMinorStep) {
    const x = pan.x - 20 + val * safeZoom;
    if (x >= -30 && x <= topRulerWidth + 30) {
      const isMajor =
        Math.abs(val % rulerStep) < 0.001 || Math.abs((val % rulerStep) - rulerStep) < 0.001;
      topTicks.push({ docVal: Math.round(val), x, isMajor });
    }
  }

  const leftRulerHeight = Math.max(100, workspaceHeight - 20);
  const minDocY = (20 - pan.y) / safeZoom;
  const maxDocY = (workspaceHeight - pan.y) / safeZoom;
  const startMinorY = Math.floor(minDocY / rulerMinorStep) * rulerMinorStep;
  const endMinorY = Math.ceil(maxDocY / rulerMinorStep) * rulerMinorStep;
  const leftTicks: Array<{ docVal: number; y: number; isMajor: boolean }> = [];
  for (let val = startMinorY; val <= endMinorY; val += rulerMinorStep) {
    const y = pan.y - 20 + val * safeZoom;
    if (y >= -30 && y <= leftRulerHeight + 30) {
      const isMajor =
        Math.abs(val % rulerStep) < 0.001 || Math.abs((val % rulerStep) - rulerStep) < 0.001;
      leftTicks.push({ docVal: Math.round(val), y, isMajor });
    }
  }

  return { topTicks, leftTicks };
}

function resolveCropAspectValue(aspectRatio?: CropBox['aspectRatio']): number | null {
  if (aspectRatio === '1:1') return 1;
  if (aspectRatio === '16:9') return 16 / 9;
  if (aspectRatio === '4:3') return 4 / 3;
  if (aspectRatio === '9:16') return 9 / 16;
  return null;
}

function enforceCropAspectRatio(
  box: { x: number; y: number; width: number; height: number },
  handle: CropDragState['handle'],
  origX: number,
  origY: number,
  origW: number,
  origH: number,
  aspectRatio?: CropBox['aspectRatio']
): { x: number; y: number; width: number; height: number } {
  const ratio = resolveCropAspectValue(aspectRatio);
  if (!ratio || handle === 'move') return box;

  let nextW = Math.max(20, box.width);
  let nextH = Math.max(20, box.height);
  let nextX = box.x;
  let nextY = box.y;

  if (handle === 'n' || handle === 's') {
    nextW = Math.max(20, Math.round(nextH * ratio));
  } else if (handle === 'e' || handle === 'w') {
    nextH = Math.max(20, Math.round(nextW / ratio));
  } else {
    // Corner handles: derive height from width (or balance for 1:1)
    if (ratio === 1) {
      const side = Math.max(20, Math.round((nextW + nextH) / 2));
      nextW = side;
      nextH = side;
    } else {
      nextH = Math.max(20, Math.round(nextW / ratio));
    }
  }

  if (handle.includes('w')) {
    nextX = origX + origW - nextW;
  }
  if (handle.includes('n')) {
    nextY = origY + origH - nextH;
  }

  return { x: nextX, y: nextY, width: nextW, height: nextH };
}

export function computeCropBoxUpdate(
  cropDrag: CropDragState,
  coords: { x: number; y: number },
  aspectRatio?: CropBox['aspectRatio']
): Partial<CropBox> {
  const dx = coords.x - cropDrag.startX;
  const dy = coords.y - cropDrag.startY;
  if (cropDrag.handle === 'move') {
    return {
      x: Math.round(cropDrag.origX + dx),
      y: Math.round(cropDrag.origY + dy),
    };
  }

  let newX = cropDrag.origX;
  let newY = cropDrag.origY;
  let newW = cropDrag.origW;
  let newH = cropDrag.origH;
  if (cropDrag.handle.includes('e')) newW = Math.max(20, cropDrag.origW + dx);
  if (cropDrag.handle.includes('s')) newH = Math.max(20, cropDrag.origH + dy);
  if (cropDrag.handle.includes('w')) {
    const clampedDx = Math.min(dx, cropDrag.origW - 20);
    newX = cropDrag.origX + clampedDx;
    newW = cropDrag.origW - clampedDx;
  }
  if (cropDrag.handle.includes('n')) {
    const clampedDy = Math.min(dy, cropDrag.origH - 20);
    newY = cropDrag.origY + clampedDy;
    newH = cropDrag.origH - clampedDy;
  }

  const adjusted = enforceCropAspectRatio(
    { x: newX, y: newY, width: newW, height: newH },
    cropDrag.handle,
    cropDrag.origX,
    cropDrag.origY,
    cropDrag.origW,
    cropDrag.origH,
    aspectRatio
  );

  return {
    x: Math.round(adjusted.x),
    y: Math.round(adjusted.y),
    width: Math.round(adjusted.width),
    height: Math.round(adjusted.height),
  };
}

export interface CropSnapOptions {
  canvasWidth: number;
  canvasHeight: number;
  snapConfig?: SnapConfig;
  otherTargets?: SnapTargetRect[];
  userGuides?: GuideLine[];
  bypassSnap?: boolean;
  zoom?: number;
}

export function computeSnappedCropBoxUpdate(
  cropDrag: CropDragState,
  coords: { x: number; y: number },
  aspectRatio: CropBox['aspectRatio'] | undefined,
  opts: CropSnapOptions
): { updates: Partial<CropBox>; guides: SmartGuideLine[] } {
  const raw = computeCropBoxUpdate(cropDrag, coords, aspectRatio);
  const cfg = opts.snapConfig ?? DEFAULT_SNAP_CONFIG;
  if (!cfg.enabled || opts.bypassSnap) {
    return { updates: raw, guides: [] };
  }

  const safeZoom = Math.max(0.1, opts.zoom ?? 1);
  const baseTol = Math.max(1, cfg.tolerance || 8);
  const effTolerance =
    safeZoom < 1 ? Math.min(28, Math.round(baseTol / Math.max(0.25, safeZoom))) : baseTol;

  const effConfig: SnapConfig = {
    ...cfg,
    enabled: true,
    tolerance: effTolerance,
    // Crop snapping prioritizes canvas edges, user guides, objects, and grid
    equalSpacing: false,
  };

  if (cropDrag.handle === 'move') {
    const rawX = raw.x ?? cropDrag.origX;
    const rawY = raw.y ?? cropDrag.origY;
    const res = computeMoveSnap(
      { x: rawX, y: rawY, width: cropDrag.origW, height: cropDrag.origH },
      opts.otherTargets ?? [],
      opts.canvasWidth,
      opts.canvasHeight,
      effConfig,
      opts.userGuides ?? []
    );
    return {
      updates: { x: res.x, y: res.y },
      guides: effConfig.smartGuides ? res.guides : [],
    };
  }

  const rawRect = {
    x: raw.x ?? cropDrag.origX,
    y: raw.y ?? cropDrag.origY,
    width: raw.width ?? cropDrag.origW,
    height: raw.height ?? cropDrag.origH,
  };

  const scaleRes = computeScaleSnap(
    rawRect,
    cropDrag.handle,
    opts.otherTargets ?? [],
    opts.canvasWidth,
    opts.canvasHeight,
    effConfig,
    false,
    false,
    opts.userGuides ?? []
  );

  let finalRect = {
    x: scaleRes.x,
    y: scaleRes.y,
    width: Math.max(20, scaleRes.width),
    height: Math.max(20, scaleRes.height),
  };

  if (aspectRatio && aspectRatio !== 'free') {
    finalRect = enforceCropAspectRatio(
      finalRect,
      cropDrag.handle,
      cropDrag.origX,
      cropDrag.origY,
      cropDrag.origW,
      cropDrag.origH,
      aspectRatio
    );
  }

  return {
    updates: {
      x: Math.round(finalRect.x),
      y: Math.round(finalRect.y),
      width: Math.round(finalRect.width),
      height: Math.round(finalRect.height),
    },
    guides: effConfig.smartGuides ? scaleRes.guides : [],
  };
}

export function isLayerOrParentHiddenInList(layers: Layer[], l?: Layer | null): boolean {
  if (!l || !l.visible) return true;
  if (l.parentId) {
    const parent = layers.find(p => p.id === l.parentId);
    if (parent && !parent.visible) return true;
  }
  return false;
}

export function resolveCanvasCursorClass(opts: {
  isContourDragging: boolean;
  isPanning: boolean;
  isRotatingView: boolean;
  activeTool: ToolType;
  eyedropperCursorMode: string;
  isBrushCircleActive: boolean;
  isActiveLayerLocked?: boolean;
}): string {
  const {
    isContourDragging,
    isPanning,
    isRotatingView,
    activeTool,
    eyedropperCursorMode,
    isBrushCircleActive,
    isActiveLayerLocked = false,
  } = opts;
  if (isContourDragging) return 'cursor-move';
  if (isPanning || activeTool === 'hand') return isPanning ? 'cursor-grabbing' : 'cursor-grab';
  if (isRotatingView || activeTool === 'rotate-view') return isRotatingView ? 'cursor-grabbing' : 'cursor-grab';
  if (eyedropperCursorMode !== 'none') return 'cursor-none';
  if (isActiveLayerLocked && isPaintTool(activeTool)) return 'cursor-not-allowed';
  if (activeTool === 'text') return 'cursor-text';
  if (isBrushCircleActive) return 'cursor-none';
  if (
    activeTool === 'brush' ||
    activeTool === 'eraser' ||
    activeTool === 'clone-stamp' ||
    activeTool === 'healing-brush' ||
    activeTool === 'fill' ||
    activeTool === 'marquee-rect' ||
    activeTool === 'marquee-ellipse' ||
    activeTool === 'magic-wand' ||
    activeTool === 'select-brush' ||
    activeTool === 'lasso' ||
    activeTool === 'poly-lasso' ||
    activeTool === 'magnetic-lasso' ||
    activeTool === 'ai-select' ||
    isPenTool(activeTool) ||
    activeTool === 'shape' ||
    activeTool === 'gradient'
  ) {
    return 'cursor-crosshair';
  }
  if (activeTool === 'zoom') return 'cursor-zoom-in';
  return 'cursor-default';
}

export interface CoalescedPointerSample {
  clientX: number;
  clientY: number;
  pressure: number;
  pointerType: string;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
}

/**
 * Extracts sub-frame hardware pointer samples via PointerEvent.getCoalescedEvents()
 * when supported, falling back cleanly to the single current event coordinate.
 */
export function extractCoalescedClientSamples(
  nativeEvent: Event | PointerEvent | MouseEvent | null | undefined,
  fallbackClientX: number,
  fallbackClientY: number,
  fallbackPressure = 0.5,
  fallbackPointerType = 'mouse'
): CoalescedPointerSample[] {
  const ptrEv = nativeEvent as (PointerEvent & { getCoalescedEvents?: () => PointerEvent[] }) | null | undefined;
  const fallbackTiltX = ptrEv && typeof ptrEv.tiltX === 'number' && Number.isFinite(ptrEv.tiltX) ? ptrEv.tiltX : undefined;
  const fallbackTiltY = ptrEv && typeof ptrEv.tiltY === 'number' && Number.isFinite(ptrEv.tiltY) ? ptrEv.tiltY : undefined;
  const fallbackTwist = ptrEv && typeof ptrEv.twist === 'number' && Number.isFinite(ptrEv.twist) ? ptrEv.twist : undefined;
  if (ptrEv && typeof ptrEv.getCoalescedEvents === 'function') {
    try {
      const coalesced = ptrEv.getCoalescedEvents();
      if (Array.isArray(coalesced) && coalesced.length > 0) {
        return coalesced.map(ce => {
          const sample: CoalescedPointerSample = {
            clientX: ce.clientX,
            clientY: ce.clientY,
            pressure: typeof ce.pressure === 'number' && Number.isFinite(ce.pressure) ? ce.pressure : fallbackPressure,
            pointerType: ce.pointerType || fallbackPointerType,
          };
          const tx = typeof ce.tiltX === 'number' && Number.isFinite(ce.tiltX) ? ce.tiltX : fallbackTiltX;
          const ty = typeof ce.tiltY === 'number' && Number.isFinite(ce.tiltY) ? ce.tiltY : fallbackTiltY;
          const tw = typeof ce.twist === 'number' && Number.isFinite(ce.twist) ? ce.twist : fallbackTwist;
          if (tx !== undefined) sample.tiltX = tx;
          if (ty !== undefined) sample.tiltY = ty;
          if (tw !== undefined) sample.twist = tw;
          return sample;
        });
      }
    } catch {
      // Ignore synthetic events where getCoalescedEvents throws
    }
  }
  const fallback: CoalescedPointerSample = {
    clientX: fallbackClientX,
    clientY: fallbackClientY,
    pressure: fallbackPressure,
    pointerType: fallbackPointerType,
  };
  if (fallbackTiltX !== undefined) fallback.tiltX = fallbackTiltX;
  if (fallbackTiltY !== undefined) fallback.tiltY = fallbackTiltY;
  if (fallbackTwist !== undefined) fallback.twist = fallbackTwist;
  return [fallback];
}

/**
 * Extracts optional low-latency predicted pointer samples via PointerEvent.getPredictedEvents()
 * when supported by the browser/hardware. Returns [] when unavailable.
 */
export function extractPredictedClientSamples(
  nativeEvent: Event | PointerEvent | MouseEvent | null | undefined
): CoalescedPointerSample[] {
  const ptrEv = nativeEvent as (PointerEvent & { getPredictedEvents?: () => PointerEvent[] }) | null | undefined;
  if (!ptrEv || typeof ptrEv.getPredictedEvents !== 'function') return [];
  try {
    const predicted = ptrEv.getPredictedEvents();
    if (!Array.isArray(predicted) || predicted.length === 0) return [];
    return predicted.map(pe => ({
      clientX: pe.clientX,
      clientY: pe.clientY,
      pressure: typeof pe.pressure === 'number' && Number.isFinite(pe.pressure) ? pe.pressure : 0.5,
      pointerType: pe.pointerType || 'pen',
      tiltX: typeof pe.tiltX === 'number' && Number.isFinite(pe.tiltX) ? pe.tiltX : 0,
      tiltY: typeof pe.tiltY === 'number' && Number.isFinite(pe.tiltY) ? pe.tiltY : 0,
      twist: typeof pe.twist === 'number' && Number.isFinite(pe.twist) ? pe.twist : 0,
    }));
  } catch {
    return [];
  }
}

/**
 * Resolves effective brush pressure:
 * - Mouse and touch return 1.0 so existing mouse stroke behavior stays identical.
 * - Stylus ('pen') clamps reported hardware pressure smoothly to [0.05, 1.0].
 */
export function resolveEffectivePointerPressure(
  pointerType: string | undefined,
  rawPressure: number | undefined
): number {
  if (pointerType !== 'pen') return 1;
  if (typeof rawPressure !== 'number' || !Number.isFinite(rawPressure)) return 0.5;
  return Math.max(0.05, Math.min(1, rawPressure));
}

export function computePressureDabSize(baseSize: number, pressure: number): number {
  if (pressure >= 0.999) return baseSize;
  const p = Math.max(0.05, Math.min(1, pressure));
  return Math.max(1, baseSize * (0.25 + 0.75 * p));
}

export function computePressureFlow(baseFlowPct: number, pressure: number): number {
  if (pressure >= 0.999) return baseFlowPct;
  const p = Math.max(0.05, Math.min(1, pressure));
  return Math.max(5, baseFlowPct * (0.35 + 0.65 * p));
}

