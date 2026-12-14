import type { CurvePoint } from '../../../types/editor';

/**
 * Pure coordinate & control-point helpers for CurvesControl and CurvesModal.
 * Maps pointer coordinates accurately into [0, 255] tone space and ensures
 * monotonic X clamping without stale-closure jumps during fluid dragging.
 */

export function svgSpaceToCurvePoint(
  svgX: number,
  svgY: number,
  viewBoxWidth: number,
  viewBoxHeight: number = viewBoxWidth
): CurvePoint {
  const safeW = viewBoxWidth > 0 ? viewBoxWidth : 200;
  const safeH = viewBoxHeight > 0 ? viewBoxHeight : 200;
  const x = Math.max(0, Math.min(255, Math.round((svgX / safeW) * 255)));
  const y = Math.max(0, Math.min(255, Math.round(((safeH - svgY) / safeH) * 255)));
  return { x, y };
}

export function mapPointerToCurvePoint(
  clientX: number,
  clientY: number,
  svgEl: SVGSVGElement | null,
  viewBoxSize: number = 200
): CurvePoint | null {
  if (!svgEl) return null;

  // Prefer getScreenCTM() so any SVG scaling, viewBox letterboxing, or CSS zoom is inverted accurately.
  if (typeof svgEl.getScreenCTM === 'function' && typeof svgEl.createSVGPoint === 'function') {
    const ctm = svgEl.getScreenCTM();
    if (ctm) {
      const pt = svgEl.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const svgPt = pt.matrixTransform(ctm.inverse());
      return svgSpaceToCurvePoint(svgPt.x, svgPt.y, viewBoxSize, viewBoxSize);
    }
  }

  const rect = svgEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = Math.max(0, Math.min(255, Math.round(((clientX - rect.left) / rect.width) * 255)));
  const y = Math.max(0, Math.min(255, Math.round(((rect.bottom - clientY) / rect.height) * 255)));
  return { x, y };
}

export function findHitCurvePointIndex(
  points: CurvePoint[],
  target: CurvePoint,
  radiusInCurveUnits: number = 14
): number {
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < points.length; i++) {
    const dist = Math.hypot(points[i].x - target.x, points[i].y - target.y);
    if (dist < radiusInCurveUnits && dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function clampDraggedCurvePoint(
  points: CurvePoint[],
  index: number,
  rawX: number,
  rawY: number
): CurvePoint[] {
  if (index < 0 || index >= points.length) return points;
  const clampedY = Math.max(0, Math.min(255, Math.round(rawY)));
  let clampedX = Math.max(0, Math.min(255, Math.round(rawX)));

  if (index === 0) {
    clampedX = 0;
  } else if (index === points.length - 1) {
    clampedX = 255;
  } else {
    const prevX = points[index - 1]?.x ?? 0;
    const nextX = points[index + 1]?.x ?? 255;
    if (nextX - prevX >= 2) {
      clampedX = Math.max(prevX + 1, Math.min(nextX - 1, clampedX));
    } else {
      clampedX = points[index].x;
    }
  }

  const next = [...points];
  next[index] = { x: clampedX, y: clampedY };
  return next;
}

export function insertOrSelectCurvePoint(
  points: CurvePoint[],
  target: CurvePoint,
  hitRadius: number = 14
): { points: CurvePoint[]; selectedIndex: number; added: boolean } {
  const hitIdx = findHitCurvePointIndex(points, target, hitRadius);
  if (hitIdx !== -1) {
    return { points, selectedIndex: hitIdx, added: false };
  }

  const sameXIdx = points.findIndex(p => p.x === target.x);
  if (sameXIdx !== -1) {
    return { points, selectedIndex: sameXIdx, added: false };
  }

  const next = [...points, { x: target.x, y: target.y }].sort((a, b) => a.x - b.x);
  const selectedIndex = next.findIndex(p => p.x === target.x && p.y === target.y);
  return { points: next, selectedIndex, added: true };
}
