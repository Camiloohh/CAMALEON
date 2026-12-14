import { BezierPoint, Point } from '../types/editor';

export interface CurvatureDraftPoint {
  x: number;
  y: number;
  isCorner?: boolean;
}

export interface SegmentHitResult {
  segmentIndex: number;
  t: number;
  point: Point;
  distance: number;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function lerpPt(a: Point, b: Point, t: number): Point {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/**
 * Evaluates a cubic Bézier segment from prev to curr at parameter t in [0, 1].
 * Supports asymmetric handles (either handleOut or handleIn missing).
 */
export function evaluateBezierSegment(
  prev: BezierPoint,
  curr: BezierPoint,
  t: number
): Point {
  const clampedT = Math.max(0, Math.min(1, t));
  if (!prev.handleOut && !curr.handleIn) {
    return lerpPt(prev, curr, clampedT);
  }
  const p0: Point = { x: prev.x, y: prev.y };
  const p1: Point = prev.handleOut || p0;
  const p3: Point = { x: curr.x, y: curr.y };
  const p2: Point = curr.handleIn || p3;

  const u = 1 - clampedT;
  const tt = clampedT * clampedT;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * clampedT;

  return {
    x: uuu * p0.x + 3 * uu * clampedT * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * clampedT * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

/**
 * Constrains a point relative to an origin to the nearest 45-degree angle increment (Shift constraint).
 */
export function snapPointTo45Degrees(origin: Point, target: Point): Point {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return { x: target.x, y: target.y };
  const angle = Math.atan2(dy, dx);
  const step = Math.PI / 4;
  const snapped = Math.round(angle / step) * step;
  return {
    x: round1(origin.x + Math.cos(snapped) * dist),
    y: round1(origin.y + Math.sin(snapped) * dist),
  };
}

/**
 * Computes smooth Catmull-Rom-inspired Bézier anchor handles for Curvature Pen points.
 * Points marked with `isCorner: true` retain crisp angular corners.
 */
export function computeCurvatureBezierPoints(
  draftPoints: CurvatureDraftPoint[],
  closed: boolean = false
): BezierPoint[] {
  const n = draftPoints.length;
  if (n === 0) return [];
  if (n === 1) {
    return [{ x: round1(draftPoints[0].x), y: round1(draftPoints[0].y) }];
  }
  if (n === 2 && !closed) {
    return draftPoints.map(p => ({ x: round1(p.x), y: round1(p.y) }));
  }

  return draftPoints.map((curr, idx) => {
    const base: BezierPoint = { x: round1(curr.x), y: round1(curr.y) };
    if (curr.isCorner) {
      return base;
    }

    const hasPrev = closed || idx > 0;
    const hasNext = closed || idx < n - 1;
    const prev = draftPoints[(idx - 1 + n) % n];
    const next = draftPoints[(idx + 1) % n];

    if (!hasPrev || !hasNext) {
      return base;
    }

    const lenPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const lenNext = Math.hypot(next.x - curr.x, next.y - curr.y);
    const chordX = next.x - prev.x;
    const chordY = next.y - prev.y;
    const chordLen = Math.hypot(chordX, chordY);
    if (chordLen < 1e-3 || lenPrev < 1e-3 || lenNext < 1e-3) {
      return base;
    }

    const ux = chordX / chordLen;
    const uy = chordY / chordLen;
    const tension = 0.28;
    const dIn = Math.min(lenPrev * 0.45, lenPrev * tension);
    const dOut = Math.min(lenNext * 0.45, lenNext * tension);

    return {
      x: round1(curr.x),
      y: round1(curr.y),
      handleIn: {
        x: round1(curr.x - ux * dIn),
        y: round1(curr.y - uy * dIn),
      },
      handleOut: {
        x: round1(curr.x + ux * dOut),
        y: round1(curr.y + uy * dOut),
      },
    };
  });
}

function perpendicularDistance(pt: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function rdpSimplify(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let maxIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Simplifies raw freehand pointer samples and fits smooth cubic Bézier curves
 * for Photoshop-style "Pluma de forma libre".
 */
export function simplifyAndFitFreeformPath(
  rawPoints: Point[],
  options: {
    curveFitTolerance?: number; // 1..10 (higher = smoother / fewer points)
    autoCloseThreshold?: number;
    forceClose?: boolean;
  } = {}
): { points: BezierPoint[]; closed: boolean } {
  if (!rawPoints || rawPoints.length < 2) {
    return { points: [], closed: false };
  }

  const fit = Math.max(1, Math.min(10, options.curveFitTolerance ?? 4));
  const epsilon = 1.5 + fit * 1.1;
  const closeThreshold = options.autoCloseThreshold ?? 18;

  const first = rawPoints[0];
  const last = rawPoints[rawPoints.length - 1];
  let totalLen = 0;
  for (let i = 1; i < rawPoints.length; i++) {
    totalLen += Math.hypot(rawPoints[i].x - rawPoints[i - 1].x, rawPoints[i].y - rawPoints[i - 1].y);
  }
  if (totalLen < 4) {
    return { points: [], closed: false };
  }

  const isClosed =
    Boolean(options.forceClose) ||
    (rawPoints.length >= 6 &&
      totalLen > closeThreshold * 2.5 &&
      Math.hypot(last.x - first.x, last.y - first.y) <= closeThreshold);

  const working = isClosed ? rawPoints.slice(0, -1) : rawPoints;
  const simplified = rdpSimplify(working, epsilon);

  // Preserve open endpoints cleanly while keeping curved tangents
  const bezier = computeCurvatureBezierPoints(
    simplified.map(p => ({ x: p.x, y: p.y, isCorner: false })),
    isClosed
  );
  return { points: bezier, closed: isClosed };
}

/**
 * Finds the closest point along any segment of a vector path within `maxDistance`.
 */
export function findNearestSegmentPoint(
  points: BezierPoint[],
  closed: boolean,
  query: Point,
  maxDistance: number = 14
): SegmentHitResult | null {
  const n = points.length;
  if (n < 2) return null;
  const segCount = closed && n > 2 ? n : n - 1;
  const steps = 28;

  let best: SegmentHitResult | null = null;

  for (let segIdx = 0; segIdx < segCount; segIdx++) {
    const p0 = points[segIdx];
    const p1 = points[(segIdx + 1) % n];

    let bestLocalT = 0;
    let bestLocalDist = Infinity;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const pt = evaluateBezierSegment(p0, p1, t);
      const d = Math.hypot(query.x - pt.x, query.y - pt.y);
      if (d < bestLocalDist) {
        bestLocalDist = d;
        bestLocalT = t;
      }
    }

    // Refine locally with ternary search around bestLocalT
    let lo = Math.max(0.01, bestLocalT - 1 / steps);
    let hi = Math.min(0.99, bestLocalT + 1 / steps);
    for (let iter = 0; iter < 8; iter++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      const pt1 = evaluateBezierSegment(p0, p1, m1);
      const pt2 = evaluateBezierSegment(p0, p1, m2);
      const d1 = Math.hypot(query.x - pt1.x, query.y - pt1.y);
      const d2 = Math.hypot(query.x - pt2.x, query.y - pt2.y);
      if (d1 < d2) hi = m2;
      else lo = m1;
    }

    const finalT = (lo + hi) * 0.5;
    const finalPt = evaluateBezierSegment(p0, p1, finalT);
    const finalDist = Math.hypot(query.x - finalPt.x, query.y - finalPt.y);

    if (finalDist <= maxDistance && (!best || finalDist < best.distance)) {
      best = {
        segmentIndex: segIdx,
        t: finalT,
        point: { x: round1(finalPt.x), y: round1(finalPt.y) },
        distance: finalDist,
      };
    }
  }

  return best;
}

/**
 * Splits a Bézier/linear segment at parameter `t` using De Casteljau's algorithm,
 * preserving exact curve shape while inserting the new anchor point.
 */
export function splitSegmentAtT(
  points: BezierPoint[],
  closed: boolean,
  segmentIndex: number,
  t: number
): { points: BezierPoint[]; insertedIndex: number } {
  const n = points.length;
  if (n < 2 || segmentIndex < 0 || segmentIndex >= (closed && n > 2 ? n : n - 1)) {
    return { points: [...points], insertedIndex: -1 };
  }

  const clampedT = Math.max(0.02, Math.min(0.98, t));
  const nextIdx = (segmentIndex + 1) % n;
  const p0 = points[segmentIndex];
  const p1 = points[nextIdx];

  const nextPts: BezierPoint[] = points.map(pt => ({
    ...pt,
    handleIn: pt.handleIn ? { ...pt.handleIn } : undefined,
    handleOut: pt.handleOut ? { ...pt.handleOut } : undefined,
  }));

  let insertedPoint: BezierPoint;

  if (!p0.handleOut && !p1.handleIn) {
    const mid = lerpPt(p0, p1, clampedT);
    insertedPoint = { x: round1(mid.x), y: round1(mid.y) };
  } else {
    const a = { x: p0.x, y: p0.y };
    const b = p0.handleOut ? { ...p0.handleOut } : a;
    const d = { x: p1.x, y: p1.y };
    const c = p1.handleIn ? { ...p1.handleIn } : d;

    const ab = lerpPt(a, b, clampedT);
    const bc = lerpPt(b, c, clampedT);
    const cd = lerpPt(c, d, clampedT);
    const abc = lerpPt(ab, bc, clampedT);
    const bcd = lerpPt(bc, cd, clampedT);
    const abcd = lerpPt(abc, bcd, clampedT);

    nextPts[segmentIndex] = {
      ...nextPts[segmentIndex],
      handleOut: { x: round1(ab.x), y: round1(ab.y) },
    };
    nextPts[nextIdx] = {
      ...nextPts[nextIdx],
      handleIn: { x: round1(cd.x), y: round1(cd.y) },
    };

    insertedPoint = {
      x: round1(abcd.x),
      y: round1(abcd.y),
      handleIn: { x: round1(abc.x), y: round1(abc.y) },
      handleOut: { x: round1(bcd.x), y: round1(bcd.y) },
    };
  }

  const insertedIndex = segmentIndex + 1;
  nextPts.splice(insertedIndex, 0, insertedPoint);
  return { points: nextPts, insertedIndex };
}

/**
 * Samples a Bézier path into a polygon outline for raster selection mask conversion ("Hacer selección").
 */
export function sampleBezierPathToPolygon(
  points: BezierPoint[],
  closed: boolean = true,
  stepsPerSegment: number = 16
): Point[] {
  const n = points.length;
  if (n < 2) return [];
  const segCount = closed && n > 2 ? n : n - 1;
  const out: Point[] = [{ x: points[0].x, y: points[0].y }];

  for (let i = 0; i < segCount; i++) {
    const prev = points[i];
    const curr = points[(i + 1) % n];
    const isCurved = Boolean(prev.handleOut || curr.handleIn);
    const segSteps = isCurved ? Math.max(4, stepsPerSegment) : 1;
    for (let s = 1; s <= segSteps; s++) {
      if (closed && i === segCount - 1 && s === segSteps) break;
      const pt = evaluateBezierSegment(prev, curr, s / segSteps);
      out.push(pt);
    }
  }
  return out;
}
