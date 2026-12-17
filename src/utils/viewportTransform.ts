/**
 * Unified 2D Viewport Transform Helpers (Pan, Zoom, Temporary View Rotation & View Flip).
 * Shared identically by CSS Artboard, DOM mouse coordinate mapping, Marching Ants,
 * and WebGL2Compositor so every layer, handle, cursor, and guide stays 1:1 synchronized.
 */

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface DocAabb {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function normalizeViewAngle(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  // Avoid -0
  return Math.abs(a) < 1e-6 ? 0 : a;
}

/**
 * Reconciles an incoming React viewport prop (zoom, viewRotation, viewFlipH) with the
 * live mutable ref and a set of recently emitted values so stale prop renders queued
 * before the parent state update arrives never revert the live ref back to an older value.
 */
export function syncExternalViewportProp<T>(
  propValue: T,
  prevExternalPropRef: { current: T },
  liveRef: { current: T },
  emittedValuesSet: Set<T>
): boolean {
  if (Object.is(propValue, prevExternalPropRef.current)) {
    return false;
  }
  prevExternalPropRef.current = propValue;
  if (emittedValuesSet.has(propValue)) {
    emittedValuesSet.delete(propValue);
    return false;
  }
  liveRef.current = propValue;
  return true;
}

/**
 * Converts a document-space point (dx, dy) to container-local CSS screen pixels (sx, sy).
 * Transform order around document center:
 *   1. offset from doc center * zoom
 *   2. rotate by viewRotationDeg
 *   3. optional horizontal mirror flip (screen space)
 *   4. translate to screen doc center (pan + docCenter * zoom)
 */
export function docToScreen(
  pt: ViewportPoint,
  docW: number,
  docH: number,
  pan: ViewportPoint,
  zoom: number,
  viewRotationDeg = 0,
  viewFlipH = false,
  viewFlipV = false
): ViewportPoint {
  if (Math.abs(viewRotationDeg) < 1e-6 && !viewFlipH && !viewFlipV) {
    return {
      x: pan.x + pt.x * zoom,
      y: pan.y + pt.y * zoom,
    };
  }
  const docCx = docW * 0.5;
  const docCy = docH * 0.5;
  const screenCx = pan.x + docCx * zoom;
  const screenCy = pan.y + docCy * zoom;

  const vx = (pt.x - docCx) * zoom;
  const vy = (pt.y - docCy) * zoom;

  const rad = (viewRotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rx = vx * cos - vy * sin;
  const ry = vx * sin + vy * cos;

  const fx = viewFlipH ? -rx : rx;
  const fy = viewFlipV ? -ry : ry;
  return {
    x: screenCx + fx,
    y: screenCy + fy,
  };
}

/**
 * Converts container-local CSS screen pixels (sx, sy) back to document-space coordinates (dx, dy).
 */
export function screenToDoc(
  pt: ViewportPoint,
  docW: number,
  docH: number,
  pan: ViewportPoint,
  zoom: number,
  viewRotationDeg = 0,
  viewFlipH = false,
  viewFlipV = false
): ViewportPoint {
  const safeZoom = Math.max(1e-6, zoom);
  if (Math.abs(viewRotationDeg) < 1e-6 && !viewFlipH && !viewFlipV) {
    return {
      x: (pt.x - pan.x) / safeZoom,
      y: (pt.y - pan.y) / safeZoom,
    };
  }
  const docCx = docW * 0.5;
  const docCy = docH * 0.5;
  const screenCx = pan.x + docCx * safeZoom;
  const screenCy = pan.y + docCy * safeZoom;

  const fx = pt.x - screenCx;
  const fy = pt.y - screenCy;

  const rx = viewFlipH ? -fx : fx;
  const ry = viewFlipV ? -fy : fy;

  const rad = (viewRotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Inverse rotation (-rad)
  const vx = rx * cos + ry * sin;
  const vy = -rx * sin + ry * cos;

  return {
    x: docCx + vx / safeZoom,
    y: docCy + vy / safeZoom,
  };
}

/**
 * Computes the new pan offset so that a document point `docAnchor` remains pinned
 * at `screenPivot` when changing zoom, viewRotationDeg, viewFlipH, or viewFlipV.
 */
export function computeAnchoredPan(
  docAnchor: ViewportPoint,
  screenPivot: ViewportPoint,
  docW: number,
  docH: number,
  nextZoom: number,
  nextRotationDeg = 0,
  nextFlipH = false,
  nextFlipV = false
): ViewportPoint {
  const zeroPanOrigin = docToScreen(
    docAnchor,
    docW,
    docH,
    { x: 0, y: 0 },
    nextZoom,
    nextRotationDeg,
    nextFlipH,
    nextFlipV
  );
  return {
    x: screenPivot.x - zeroPanOrigin.x,
    y: screenPivot.y - zeroPanOrigin.y,
  };
}

/**
 * Computes the clamped document-space AABB visible inside [0..viewportW, 0..viewportH].
 * Returns null if the document is completely outside the viewport.
 */
export function computeVisibleDocAabb(
  docW: number,
  docH: number,
  viewportW: number,
  viewportH: number,
  pan: ViewportPoint,
  zoom: number,
  viewRotationDeg = 0,
  viewFlipH = false,
  viewFlipV = false
): DocAabb | null {
  if (viewportW <= 0 || viewportH <= 0 || docW <= 0 || docH <= 0) return null;

  if (Math.abs(viewRotationDeg) < 1e-6 && !viewFlipH && !viewFlipV) {
    const abX0 = pan.x;
    const abY0 = pan.y;
    const abX1 = pan.x + docW * zoom;
    const abY1 = pan.y + docH * zoom;
    const visX0 = Math.max(0, abX0);
    const visY0 = Math.max(0, abY0);
    const visX1 = Math.min(viewportW, abX1);
    const visY1 = Math.min(viewportH, abY1);
    if (visX1 <= visX0 || visY1 <= visY0) return null;
    return {
      x: (visX0 - pan.x) / zoom,
      y: (visY0 - pan.y) / zoom,
      w: (visX1 - visX0) / zoom,
      h: (visY1 - visY0) / zoom,
    };
  }

  const corners = [
    screenToDoc({ x: 0, y: 0 }, docW, docH, pan, zoom, viewRotationDeg, viewFlipH, viewFlipV),
    screenToDoc({ x: viewportW, y: 0 }, docW, docH, pan, zoom, viewRotationDeg, viewFlipH, viewFlipV),
    screenToDoc({ x: viewportW, y: viewportH }, docW, docH, pan, zoom, viewRotationDeg, viewFlipH, viewFlipV),
    screenToDoc({ x: 0, y: viewportH }, docW, docH, pan, zoom, viewRotationDeg, viewFlipH, viewFlipV),
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
  }

  const clampedX0 = Math.max(0, minX);
  const clampedY0 = Math.max(0, minY);
  const clampedX1 = Math.min(docW, maxX);
  const clampedY1 = Math.min(docH, maxY);
  if (clampedX1 <= clampedX0 || clampedY1 <= clampedY0) return null;

  return {
    x: clampedX0,
    y: clampedY0,
    w: clampedX1 - clampedX0,
    h: clampedY1 - clampedY0,
  };
}

/**
 * Generates CSS transform string (for transform-origin: 0 0) matching docToScreen exactly.
 */
export function computeCssArtboardTransform(
  docW: number,
  docH: number,
  pan: ViewportPoint,
  zoom: number,
  viewRotationDeg = 0,
  viewFlipH = false,
  viewFlipV = false
): string {
  if (Math.abs(viewRotationDeg) < 1e-6 && !viewFlipH && !viewFlipV) {
    return `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  }
  const docCx = docW * 0.5;
  const docCy = docH * 0.5;
  const screenCx = pan.x + docCx * zoom;
  const screenCy = pan.y + docCy * zoom;
  const flipScaleX = viewFlipH ? -1 : 1;
  const flipScaleY = viewFlipV ? -1 : 1;
  return `translate(${screenCx}px, ${screenCy}px) scale(${flipScaleX}, ${flipScaleY}) rotate(${viewRotationDeg}deg) scale(${zoom}) translate(${-docCx}px, ${-docCy}px)`;
}

/**
 * Computes a smooth, drift-free exponential zoom multiplier from raw WheelEvent deltas.
 * Handles pixel deltas (trackpad pinch/scroll), line deltas (DOM_DELTA_LINE), and page deltas.
 */
export function computeWheelZoomFactor(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const pixelDelta =
    deltaMode === 1
      ? deltaY * 16
      : deltaMode === 2
      ? deltaY * 120
      : deltaY;
  const clamped = Math.max(-240, Math.min(240, pixelDelta));
  return Math.exp(-clamped * 0.0012);
}

/**
 * Computes an adaptive transparency checkerboard pattern size matched to document size
 * so 4K/8K canvases display crisp, proportionally sized squares instead of micro-pixels.
 */
export function computeTransparencyGridMetrics(
  docWidth: number,
  docHeight: number
): { tileSize: number; halfSize: number } {
  const maxDim = Math.max(1, docWidth, docHeight);
  // Keep roughly ~48 checkerboard cycles across the longest artboard dimension (min 16px, even integer)
  const rawEven = Math.round(maxDim / 48 / 2) * 2;
  const tileSize = Math.max(16, Math.min(160, rawEven));
  return {
    tileSize,
    halfSize: tileSize / 2,
  };
}

/**
 * Scales smart-guide snap tolerance inversely with zoom on large/zoomed-out canvases
 * so alignment snapping retains a natural ~8-10 screen-pixel magnetic feel on 4K+ artboards.
 */
export function computeAdaptiveSnapTolerance(baseTolerance: number, zoom: number): number {
  const safeBase = Math.max(1, baseTolerance || 8);
  const safeZoom = Math.max(0.15, Math.min(10, zoom || 1));
  if (safeZoom >= 1) return safeBase;
  return Math.min(48, Math.round(safeBase / safeZoom));
}

export interface TwoFingerPinchResult {
  pan: ViewportPoint;
  zoom: number;
  viewRotation: number;
  midpointScreen: ViewportPoint;
  scaleRatio: number;
  deltaAngleDeg: number;
}

/**
 * Computes whether a two-finger twist has crossed the angular threshold (default 6 deg)
 * so intentional pinch-to-zoom without twisting doesn't unintentionally jitter view rotation.
 */
export function shouldUnlockPinchRotation(
  startP1: ViewportPoint,
  startP2: ViewportPoint,
  curP1: ViewportPoint,
  curP2: ViewportPoint,
  thresholdDeg = 6
): boolean {
  const startSpan = Math.hypot(startP2.x - startP1.x, startP2.y - startP1.y);
  const curSpan = Math.hypot(curP2.x - curP1.x, curP2.y - curP1.y);
  if (startSpan < 20 || curSpan < 20) return false;
  const startAng = Math.atan2(startP2.y - startP1.y, startP2.x - startP1.x) * (180 / Math.PI);
  const curAng = Math.atan2(curP2.y - curP1.y, curP2.x - curP1.x) * (180 / Math.PI);
  const delta = normalizeViewAngle(curAng - startAng);
  return Math.abs(delta) >= thresholdDeg;
}

/**
 * Computes unified simultaneous two-finger pinch-zoom, pan, and rotation around the exact
 * midpoint between the two fingers, keeping the document point initially under `startMid`
 * pinned under `curMid` without drift.
 */
export function computeTwoFingerPinchTransform(params: {
  startP1: ViewportPoint;
  startP2: ViewportPoint;
  curP1: ViewportPoint;
  curP2: ViewportPoint;
  docW: number;
  docH: number;
  startPan: ViewportPoint;
  startZoom: number;
  startRotationDeg: number;
  viewFlipH: boolean;
  viewFlipV?: boolean;
  allowRotate: boolean;
  minZoom?: number;
  maxZoom?: number;
}): TwoFingerPinchResult {
  const {
    startP1,
    startP2,
    curP1,
    curP2,
    docW,
    docH,
    startPan,
    startZoom,
    startRotationDeg,
    viewFlipH,
    viewFlipV = false,
    allowRotate,
    minZoom = 0.05,
    maxZoom = 10,
  } = params;

  const startDist = Math.hypot(startP2.x - startP1.x, startP2.y - startP1.y);
  const curDist = Math.hypot(curP2.x - curP1.x, curP2.y - curP1.y);
  const rawRatio = startDist >= 4 && curDist >= 1 ? curDist / startDist : 1;
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, Number((startZoom * rawRatio).toFixed(4))));

  const startMid: ViewportPoint = {
    x: (startP1.x + startP2.x) * 0.5,
    y: (startP1.y + startP2.y) * 0.5,
  };
  const curMid: ViewportPoint = {
    x: (curP1.x + curP2.x) * 0.5,
    y: (curP1.y + curP2.y) * 0.5,
  };

  let deltaAngleDeg = 0;
  if (allowRotate && startDist >= 20 && curDist >= 20) {
    const startAng = Math.atan2(startP2.y - startP1.y, startP2.x - startP1.x) * (180 / Math.PI);
    const curAng = Math.atan2(curP2.y - curP1.y, curP2.x - curP1.x) * (180 / Math.PI);
    const rawDelta = normalizeViewAngle(curAng - startAng);
    deltaAngleDeg = viewFlipH !== viewFlipV ? -rawDelta : rawDelta;
  }

  let nextRotation = normalizeViewAngle(startRotationDeg + deltaAngleDeg);
  if (allowRotate && Math.abs(nextRotation) <= 1.5) {
    nextRotation = 0;
  }

  const docAnchor = screenToDoc(
    startMid,
    docW,
    docH,
    startPan,
    startZoom,
    startRotationDeg,
    viewFlipH,
    viewFlipV
  );
  const pan = computeAnchoredPan(
    docAnchor,
    curMid,
    docW,
    docH,
    nextZoom,
    nextRotation,
    viewFlipH,
    viewFlipV
  );

  return {
    pan,
    zoom: nextZoom,
    viewRotation: nextRotation,
    midpointScreen: curMid,
    scaleRatio: rawRatio,
    deltaAngleDeg,
  };
}

