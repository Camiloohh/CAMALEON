/**
 * Pure Freehand Lasso & Selection Stroke Smoothing Utilities.
 * - Filters high-frequency pointer/mouse jitter while preserving intentional sharp corners.
 * - Uses light closed-loop RDP denoising + Centripetal Catmull-Rom (alpha = 0.5)
 *   subdivision so hand-drawn lasso selections produce fluid, organic contours without
 *   self-intersecting overshoots or polygonal stair-stepping.
 */
import { Point } from '../types/editor';

function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Cosine of the turning angle at `cur` between incoming `(cur - prev)` and outgoing `(next - cur)`.
 *  +1.0 => straight ahead, 0.0 => 90deg turn, -1.0 => 180deg reversal.
 */
export function computeTurnCosine(prev: Point, cur: Point, next: Point): number {
  const vx1 = cur.x - prev.x;
  const vy1 = cur.y - prev.y;
  const vx2 = next.x - cur.x;
  const vy2 = next.y - cur.y;
  const l1 = Math.hypot(vx1, vy1);
  const l2 = Math.hypot(vx2, vy2);
  if (l1 < 1e-6 || l2 < 1e-6) return 1;
  return Math.max(-1, Math.min(1, (vx1 * vx2 + vy1 * vy2) / (l1 * l2)));
}

function deduplicateOpen(points: Point[], minDist: number): Point[] {
  if (points.length === 0) return [];
  const out: Point[] = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length; i++) {
    const last = out[out.length - 1];
    if (dist(last, points[i]) >= minDist) {
      out.push({ x: points[i].x, y: points[i].y });
    }
  }
  return out;
}

function perpendicularDistance(pt: Point, lineStart: Point, lineEnd: Point): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return dist(pt, lineStart);
  const num = Math.abs(dy * pt.x - dx * pt.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x);
  return num / Math.sqrt(lenSq);
}

function rdpOpen(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let splitIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > epsilon && splitIdx > 0) {
    const left = rdpOpen(points.slice(0, splitIdx + 1), epsilon);
    const right = rdpOpen(points.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function rdpClosed(points: Point[], epsilon: number): Point[] {
  if (points.length <= 4) return points;
  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < points.length; i++) {
    const d = dist(points[0], points[i]);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const chainA = rdpOpen(points.slice(0, farIdx + 1), epsilon);
  const chainB = rdpOpen([...points.slice(farIdx), points[0]], epsilon);
  return [...chainA.slice(0, -1), ...chainB.slice(0, -1)];
}

/**
 * Evaluates a single point along the centripetal Catmull-Rom segment (P1 -> P2)
 * using Barry-Goldman pyramid interpolation with alpha = 0.5.
 */
function evalCentripetalCatmullRom(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
  u: number
): Point {
  const alpha = 0.5;
  const t0 = 0;
  const d01 = Math.max(1e-4, Math.pow(Math.hypot(p1.x - p0.x, p1.y - p0.y), alpha));
  const d12 = Math.max(1e-4, Math.pow(Math.hypot(p2.x - p1.x, p2.y - p1.y), alpha));
  const d23 = Math.max(1e-4, Math.pow(Math.hypot(p3.x - p2.x, p3.y - p2.y), alpha));
  const t1 = t0 + d01;
  const t2 = t1 + d12;
  const t3 = t2 + d23;
  const t = t1 + u * (t2 - t1);

  const lerpPt = (a: Point, b: Point, ta: number, tb: number): Point => {
    const denom = tb - ta;
    if (Math.abs(denom) < 1e-6) return a;
    const wa = (tb - t) / denom;
    const wb = (t - ta) / denom;
    return { x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb };
  };

  const A1 = lerpPt(p0, p1, t0, t1);
  const A2 = lerpPt(p1, p2, t1, t2);
  const A3 = lerpPt(p2, p3, t2, t3);

  const B1 = lerpPt(A1, A2, t0, t2);
  const B2 = lerpPt(A2, A3, t1, t3);

  return lerpPt(B1, B2, t1, t2);
}

/**
 * Computes zoom-aware minimum raw capture step in document pixels so fast pointer sweeps
 * capture dense vertices when zoomed in and compact vertices when zoomed out.
 */
export function getLassoCaptureMinStep(zoom = 1): number {
  const safeZoom = Math.max(0.15, zoom || 1);
  return Math.max(0.85, Math.min(3.0, 1.6 / safeZoom));
}

/**
 * Lightweight, low-latency open-polyline smoothing for live SVG preview while dragging Lasso.
 */
export function smoothLiveLassoPreview(rawPoints: Point[], zoom = 1): Point[] {
  const deduped = deduplicateOpen(rawPoints, 0.5);
  if (deduped.length < 3) return deduped;

  let cur = deduped;
  for (let pass = 0; pass < 2; pass++) {
    const next: Point[] = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const prev = cur[i - 1];
      const pt = cur[i];
      const nxt = cur[i + 1];
      const turnCos = computeTurnCosine(prev, pt, nxt);
      if (turnCos < -0.15) {
        next.push(pt);
      } else {
        next.push({
          x: prev.x * 0.22 + pt.x * 0.56 + nxt.x * 0.22,
          y: prev.y * 0.22 + pt.y * 0.56 + nxt.y * 0.22,
        });
      }
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }

  if (cur.length < 4) return cur;

  // Light open Catmull-Rom midpoint enrichment where edges are longer than ~3 screen px
  const minSubdivChord = Math.max(1.5, 4.0 / Math.max(0.25, zoom || 1));
  const smoothed: Point[] = [cur[0]];
  for (let i = 0; i < cur.length - 1; i++) {
    const p1 = cur[i];
    const p2 = cur[i + 1];
    const p0 = i > 0 ? cur[i - 1] : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
    const p3 = i + 2 < cur.length ? cur[i + 2] : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
    const chord = dist(p1, p2);
    if (chord > minSubdivChord) {
      const steps = Math.min(4, Math.max(2, Math.ceil(chord / minSubdivChord)));
      for (let s = 1; s < steps; s++) {
        smoothed.push(evalCentripetalCatmullRom(p0, p1, p2, p3, s / steps));
      }
    }
    smoothed.push(p2);
  }
  return smoothed;
}

/**
 * Produces a clean, smoothed closed polygon ready for high-precision selection rasterization.
 */
export function smoothClosedLassoPolygon(
  rawPoints: Point[],
  zoom = 1,
  docBounds?: { width: number; height: number }
): Point[] {
  const deduped = deduplicateOpen(rawPoints, 0.75);
  const closeSnapDist = Math.max(2.0, getLassoCaptureMinStep(zoom) * 1.6);
  if (deduped.length >= 2 && dist(deduped[0], deduped[deduped.length - 1]) < closeSnapDist) {
    deduped.pop();
  }
  if (deduped.length < 3) return deduped;

  // 1. Corner-preserving closed-loop Laplacian denoise (2 passes)
  let denoised = deduped;
  for (let pass = 0; pass < 2; pass++) {
    const n = denoised.length;
    const next: Point[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const prev = denoised[(i - 1 + n) % n];
      const pt = denoised[i];
      const nxt = denoised[(i + 1) % n];
      const turnCos = computeTurnCosine(prev, pt, nxt);
      if (turnCos < -0.15) {
        next[i] = pt;
      } else {
        next[i] = {
          x: prev.x * 0.22 + pt.x * 0.56 + nxt.x * 0.22,
          y: prev.y * 0.22 + pt.y * 0.56 + nxt.y * 0.22,
        };
      }
    }
    denoised = next;
  }

  // 2. Light scale-aware closed RDP cleanup to eliminate micro-knots
  const safeZoom = Math.max(0.25, zoom || 1);
  const epsilon = Math.max(0.55, Math.min(1.6, 0.9 / safeZoom));
  let simplified = rdpClosed(denoised, epsilon);
  if (simplified.length < 3) {
    simplified = denoised;
  }

  // 3. Closed Centripetal Catmull-Rom spline subdivision (corner-safe)
  const m = simplified.length;
  const maxStepChord = Math.max(2.0, Math.min(6.0, 4.0 / safeZoom));
  const out: Point[] = [];
  for (let i = 0; i < m; i++) {
    const pPrev = simplified[(i - 1 + m) % m];
    const p1 = simplified[i];
    const p2 = simplified[(i + 1) % m];
    const pNext = simplified[(i + 2) % m];

    const sharpAt1 = computeTurnCosine(pPrev, p1, p2) < -0.3;
    const sharpAt2 = computeTurnCosine(p1, p2, pNext) < -0.3;
    const p0 = sharpAt1 ? { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y } : pPrev;
    const p3 = sharpAt2 ? { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y } : pNext;

    const chord = dist(p1, p2);
    const steps = sharpAt1 && sharpAt2 ? 1 : Math.max(2, Math.min(8, Math.ceil(chord / maxStepChord)));
    out.push(p1);
    for (let s = 1; s < steps; s++) {
      out.push(evalCentripetalCatmullRom(p0, p1, p2, p3, s / steps));
    }
  }

  if (docBounds) {
    const w = Math.max(1, docBounds.width);
    const h = Math.max(1, docBounds.height);
    for (let i = 0; i < out.length; i++) {
      out[i] = {
        x: Math.max(0, Math.min(w, out[i].x)),
        y: Math.max(0, Math.min(h, out[i].y)),
      };
    }
  }

  return out;
}
