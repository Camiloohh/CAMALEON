/**
 * Pure computational-geometry Boolean operations engine for 2D closed vector shapes and Bézier paths.
 * Supports: union (A ∪ B), subtract (A \ B), intersect (A ∩ B), exclude (A △ B).
 * Uses exact segment splitting, midpoint inside/outside classification, and oriented loop chaining
 * with zero external dependencies.
 */
import type { BezierPoint, VectorObject } from '../types/editor';
import { generatePolygonPoints, generateStarPoints } from './vector';
import { generateTrianglePoints } from './shapeGeometry';
import { rotatePoint } from './jointBoundingBox';

export type VectorBooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

export interface Vec2 {
  x: number;
  y: number;
}

interface DirectedEdge {
  a: Vec2;
  b: Vec2;
  used: boolean;
}

const EPS = 1e-6;
const MERGE_EPS = 1e-4;

function evalCubic(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

export function polygonSignedArea(ring: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    sum += p.x * q.y - q.x * p.y;
  }
  return sum * 0.5;
}

export function polygonAbsArea(ring: Vec2[]): number {
  return Math.abs(polygonSignedArea(ring));
}

function dedupeRing(raw: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const pt of raw) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > MERGE_EPS) {
      out.push({ x: pt.x, y: pt.y });
    }
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= MERGE_EPS) {
      out.pop();
    }
  }
  return out;
}

/**
 * Removes redundant collinear intermediate vertices from a closed polygon ring.
 */
export function simplifyCollinearRing(ring: Vec2[], angleEps = 1e-4): Vec2[] {
  const pts = dedupeRing(ring);
  if (pts.length <= 3) return pts;
  const out: Vec2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    if (l1 < MERGE_EPS || l2 < MERGE_EPS) continue;
    const cross = Math.abs(dx1 * dy2 - dy1 * dx2) / (l1 * l2);
    const dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2);
    if (cross < angleEps && dot > 0) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : pts;
}

/**
 * Samples a closed BezierPoint array into a clean polygon ring.
 */
export function sampleBezierRing(points: BezierPoint[], stepsPerCurve = 14): Vec2[] {
  if (!points || points.length < 2) return [];
  const out: Vec2[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[i];
    const p3 = points[(i + 1) % n];
    const hasCurve = Boolean(p0.handleOut || p3.handleIn);
    if (!hasCurve) {
      out.push({ x: p0.x, y: p0.y });
      continue;
    }
    const c1 = p0.handleOut ?? { x: p0.x, y: p0.y };
    const c2 = p3.handleIn ?? { x: p3.x, y: p3.y };
    for (let s = 0; s < stepsPerCurve; s++) {
      out.push(evalCubic(p0, c1, c2, p3, s / stepsPerCurve));
    }
  }
  return dedupeRing(out);
}

/**
 * Converts a VectorObject (`shape` or closed `path`) into a closed polygon ring in document coordinates.
 */
export function vectorObjectToPolygonRing(obj: VectorObject, ellipseSteps = 32): Vec2[] {
  if (obj.type === 'text') return [];
  let ring: Vec2[] = [];
  if (obj.type === 'path' && obj.points && obj.points.length >= 3) {
    ring = sampleBezierRing(obj.points, 12);
    return dedupeRing(ring);
  }

  const x = obj.x;
  const y = obj.y;
  const w = obj.width;
  const h = obj.height;
  if (w <= 0 || h <= 0) return [];

  if (obj.shapeType === 'ellipse') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    for (let i = 0; i < ellipseSteps; i++) {
      const a = (i / ellipseSteps) * Math.PI * 2;
      ring.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
  } else if (obj.shapeType === 'triangle') {
    ring = generateTrianglePoints(x, y, w, h).map(p => ({ x: p.x, y: p.y }));
  } else if (obj.shapeType === 'star') {
    const ox = w / 2;
    const oy = h / 2;
    ring = generateStarPoints(x + ox, y + oy, ox, oy, ox * 0.45, oy * 0.45, obj.sides || 5).map(p => ({
      x: p.x,
      y: p.y,
    }));
  } else if (obj.shapeType === 'polygon') {
    const rx = w / 2;
    const ry = h / 2;
    ring = generatePolygonPoints(x + rx, y + ry, rx, ry, obj.sides || 6).map(p => ({ x: p.x, y: p.y }));
  } else if (obj.shapeType === 'line') {
    return [];
  } else {
    ring = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
  }

  if (obj.rotation) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ring = ring.map(pt => rotatePoint(pt.x, pt.y, cx, cy, obj.rotation));
  }

  const cleaned = dedupeRing(ring);
  if (cleaned.length >= 3 && polygonSignedArea(cleaned) < 0) {
    cleaned.reverse();
  }
  return cleaned;
}

/**
 * Even-odd point-in-polygon check supporting arbitrary concave rings.
 */
export function pointInPolygon(pt: Vec2, ring: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersects = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-18) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function segmentIntersectionT(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): [number, number] | null {
  const rx = a2.x - a1.x;
  const ry = a2.y - a1.y;
  const sx = b2.x - b1.x;
  const sy = b2.y - b1.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-10) return null;
  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) {
    return [Math.max(0, Math.min(1, t)), Math.max(0, Math.min(1, u))];
  }
  return null;
}

function splitRingSegments(ringA: Vec2[], ringB: Vec2[]): Array<[Vec2, Vec2]> {
  const segs: Array<[Vec2, Vec2]> = [];
  for (let i = 0; i < ringA.length; i++) {
    const a1 = ringA[i];
    const a2 = ringA[(i + 1) % ringA.length];
    const ts: number[] = [0, 1];
    for (let j = 0; j < ringB.length; j++) {
      const b1 = ringB[j];
      const b2 = ringB[(j + 1) % ringB.length];
      const hit = segmentIntersectionT(a1, a2, b1, b2);
      if (hit) {
        ts.push(hit[0]);
      } else {
        // Check collinear endpoint lying on segment a1..a2
        const segLenSq = (a2.x - a1.x) ** 2 + (a2.y - a1.y) ** 2;
        if (segLenSq > 1e-12) {
          for (const p of [b1, b2]) {
            const cross = Math.abs((p.x - a1.x) * (a2.y - a1.y) - (p.y - a1.y) * (a2.x - a1.x));
            if (cross / Math.sqrt(segLenSq) < MERGE_EPS) {
              const proj = ((p.x - a1.x) * (a2.x - a1.x) + (p.y - a1.y) * (a2.y - a1.y)) / segLenSq;
              if (proj > EPS && proj < 1 - EPS) ts.push(proj);
            }
          }
        }
      }
    }
    ts.sort((p, q) => p - q);
    const uniq: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniq[uniq.length - 1] > 1e-5) uniq.push(ts[k]);
    }
    for (let k = 0; k + 1 < uniq.length; k++) {
      const p = { x: a1.x + (a2.x - a1.x) * uniq[k], y: a1.y + (a2.y - a1.y) * uniq[k] };
      const q = { x: a1.x + (a2.x - a1.x) * uniq[k + 1], y: a1.y + (a2.y - a1.y) * uniq[k + 1] };
      if (Math.hypot(q.x - p.x, q.y - p.y) > MERGE_EPS) {
        segs.push([p, q]);
      }
    }
  }
  return segs;
}

function evalSet(op: VectorBooleanOp, inA: boolean, inB: boolean): boolean {
  switch (op) {
    case 'union':
      return inA || inB;
    case 'subtract':
      return inA && !inB;
    case 'intersect':
      return inA && inB;
    case 'exclude':
      return inA !== inB;
  }
}

function snapKey(p: Vec2): string {
  return `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
}

/**
 * Executes a 2D boolean operation on two simple polygon rings, returning 0 or more clean closed rings.
 */
export function computePolygonBoolean(ringA: Vec2[], ringB: Vec2[], op: VectorBooleanOp): Vec2[][] {
  const a = dedupeRing(ringA);
  const b = dedupeRing(ringB);
  if (a.length < 3 || b.length < 3) return [];

  const segsA = splitRingSegments(a, b);
  const segsB = splitRingSegments(b, a);
  const allRaw = [...segsA, ...segsB];

  // Deduplicate overlapping identical undirected sub-segments so coincident edges are classified once
  const uniqueSegs: Array<[Vec2, Vec2]> = [];
  const seenEdge = new Set<string>();
  for (const [p, q] of allRaw) {
    const kp = snapKey(p);
    const kq = snapKey(q);
    if (kp === kq) continue;
    const key = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    uniqueSegs.push([p, q]);
  }

  // Classify each atomic edge by testing left & right normal offsets from its midpoint
  const directed: DirectedEdge[] = [];
  for (const [p, q] of uniqueSegs) {
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < MERGE_EPS) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (p.x + q.x) * 0.5;
    const my = (p.y + q.y) * 0.5;
    const nudge = Math.min(0.05, Math.max(0.002, len * 0.05));

    const leftPt = { x: mx + nx * nudge, y: my + ny * nudge };
    const rightPt = { x: mx - nx * nudge, y: my - ny * nudge };
    const leftIn = evalSet(op, pointInPolygon(leftPt, a), pointInPolygon(leftPt, b));
    const rightIn = evalSet(op, pointInPolygon(rightPt, a), pointInPolygon(rightPt, b));

    if (leftIn && !rightIn) {
      directed.push({ a: p, b: q, used: false });
    } else if (rightIn && !leftIn) {
      directed.push({ a: q, b: p, used: false });
    }
  }

  // Index outgoing edges by snapped start vertex
  const outgoing = new Map<string, DirectedEdge[]>();
  for (const e of directed) {
    const k = snapKey(e.a);
    let list = outgoing.get(k);
    if (!list) {
      list = [];
      outgoing.set(k, list);
    }
    list.push(e);
  }

  const loops: Vec2[][] = [];
  for (const startEdge of directed) {
    if (startEdge.used) continue;
    const ring: Vec2[] = [];
    let current: DirectedEdge | null = startEdge;
    const startKey = snapKey(startEdge.a);
    let guard = 0;

    while (current && guard++ < directed.length + 4) {
      current.used = true;
      ring.push(current.a);
      const nextKey = snapKey(current.b);
      if (nextKey === startKey) break;
      const candidates = (outgoing.get(nextKey) || []).filter(c => !c.used);
      if (candidates.length === 0) break;
      if (candidates.length === 1) {
        current = candidates[0];
        continue;
      }
      // Choose candidate with smallest left-turn angle to keep interior cleanly on the left
      const inAngle = Math.atan2(current.a.y - current.b.y, current.a.x - current.b.x);
      let best = candidates[0];
      let bestDelta = Infinity;
      for (const c of candidates) {
        const outAngle = Math.atan2(c.b.y - c.a.y, c.b.x - c.a.x);
        let delta = outAngle - inAngle;
        while (delta <= 0) delta += Math.PI * 2;
        if (delta < bestDelta) {
          bestDelta = delta;
          best = c;
        }
      }
      current = best;
    }

    const simplified = simplifyCollinearRing(ring);
    if (simplified.length >= 3 && polygonAbsArea(simplified) > 1e-3) {
      loops.push(simplified);
    }
  }

  // Sort largest loop first so outer contours precede holes
  loops.sort((r1, r2) => polygonAbsArea(r2) - polygonAbsArea(r1));
  return loops;
}

export function ringsToSvgPathData(rings: Vec2[][]): string {
  return rings
    .filter(r => r.length >= 3)
    .map(r => {
      const coords = r.map(p => `${Math.round(p.x * 100) / 100} ${Math.round(p.y * 100) / 100}`);
      return `M ${coords[0]} L ${coords.slice(1).join(' L ')} Z`;
    })
    .join(' ');
}

export function ringsBounds(rings: Vec2[][]): { x: number; y: number; width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (const p of r) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Combines two VectorObjects (`shape` or closed `path`) into a new clean editable path VectorObject.
 * Returns null if either object cannot be converted to a closed contour or if the result is empty.
 */
export function applyVectorBoolean(
  objA: VectorObject,
  objB: VectorObject,
  op: VectorBooleanOp,
  newId = `vec_bool_${Date.now()}`
): VectorObject | null {
  const ringA = vectorObjectToPolygonRing(objA);
  const ringB = vectorObjectToPolygonRing(objB);
  if (ringA.length < 3 || ringB.length < 3) return null;

  const rings = computePolygonBoolean(ringA, ringB, op);
  if (rings.length === 0) return null;

  const bounds = ringsBounds(rings);
  const primaryPoints: BezierPoint[] = rings[0].map(p => ({
    x: Math.round(p.x * 100) / 100,
    y: Math.round(p.y * 100) / 100,
  }));

  return {
    id: newId,
    type: 'path',
    points: primaryPoints,
    d: rings.length > 1 ? ringsToSvgPathData(rings) : undefined,
    closed: true,
    x: Math.round(bounds.x * 100) / 100,
    y: Math.round(bounds.y * 100) / 100,
    width: Math.round(bounds.width * 100) / 100,
    height: Math.round(bounds.height * 100) / 100,
    rotation: 0,
    fill: objA.fill,
    stroke: objA.stroke,
    strokeWidth: objA.strokeWidth,
    strokeLinecap: objA.strokeLinecap,
    strokeDash: objA.strokeDash,
    opacity: objA.opacity,
  };
}
