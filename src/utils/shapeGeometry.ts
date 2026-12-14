import { Point, RectCornerRadii, ShapeType, VectorObject } from '../types/editor';
import { rotatePoint } from './jointBoundingBox';

export type RectCornerKey = keyof RectCornerRadii;

export interface ShapeCornerHandle {
  id: string;
  vertexIndex: number;
  isInner?: boolean;
  cornerKey?: RectCornerKey;
  /** Handle position in document coordinates */
  x: number;
  y: number;
  /** Vertex position in document coordinates */
  vertexX: number;
  vertexY: number;
  /** Inward bisector unit vector in document coordinates */
  bisectorX: number;
  bisectorY: number;
  minTravel: number;
  maxTravel: number;
  currentRadius: number;
  maxRadius: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function generateTrianglePoints(x: number, y: number, width: number, height: number): Point[] {
  return [
    { x: x + width / 2, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

export function generatePolygonPoints(
  cx: number,
  cy: number,
  radiusX: number,
  radiusY: number = radiusX,
  sides: number = 6
): Point[] {
  const safeSides = Math.max(3, Math.round(Number.isFinite(sides) ? sides : 6));
  const points: Point[] = [];
  const angleStep = (2 * Math.PI) / safeSides;
  const startAngle = -Math.PI / 2;

  for (let i = 0; i < safeSides; i++) {
    const angle = startAngle + i * angleStep;
    points.push({
      x: cx + radiusX * Math.cos(angle),
      y: cy + radiusY * Math.sin(angle),
    });
  }
  return points;
}

export function generateStarPoints(
  cx: number,
  cy: number,
  outerRadiusX: number,
  outerRadiusY: number = outerRadiusX,
  innerRadiusX?: number,
  innerRadiusY?: number,
  pointsCount: number = 5
): Point[] {
  const safePoints = Math.max(3, Math.round(Number.isFinite(pointsCount) ? pointsCount : 5));
  const inRx = innerRadiusX !== undefined ? innerRadiusX : outerRadiusX * 0.45;
  const inRy = innerRadiusY !== undefined ? innerRadiusY : outerRadiusY * 0.45;
  const points: Point[] = [];
  const totalVertices = safePoints * 2;
  const angleStep = Math.PI / safePoints;
  const startAngle = -Math.PI / 2;

  for (let i = 0; i < totalVertices; i++) {
    const rx = i % 2 === 0 ? outerRadiusX : inRx;
    const ry = i % 2 === 0 ? outerRadiusY : inRy;
    const angle = startAngle + i * angleStep;
    points.push({
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    });
  }
  return points;
}

export function supportsCornerRounding(shapeType?: ShapeType): boolean {
  return (
    shapeType === 'rect' ||
    shapeType === 'triangle' ||
    shapeType === 'polygon' ||
    shapeType === 'star'
  );
}

export function getShapeVertices(
  shapeType: ShapeType,
  x: number,
  y: number,
  width: number,
  height: number,
  sides?: number
): Point[] {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  switch (shapeType) {
    case 'rect':
      return [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    case 'triangle':
      return generateTrianglePoints(x, y, w, h);
    case 'polygon':
      return generatePolygonPoints(x + w / 2, y + h / 2, w / 2, h / 2, sides || 6);
    case 'star': {
      const outerX = w / 2;
      const outerY = h / 2;
      return generateStarPoints(x + outerX, y + outerY, outerX, outerY, outerX * 0.45, outerY * 0.45, sides || 5);
    }
    case 'line':
      return [
        { x, y },
        { x: x + w, y: y + h },
      ];
    case 'ellipse':
    default:
      return [];
  }
}

export function getVertexMaxCornerRadius(points: Point[], index: number): number {
  const n = points.length;
  if (n < 3) return 0;
  const prev = points[(index - 1 + n) % n];
  const curr = points[index];
  const next = points[(index + 1) % n];
  const v1x = prev.x - curr.x;
  const v1y = prev.y - curr.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-3 || len2 < 1e-3) return 0;
  const dot = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -0.999999, 0.999999);
  const theta = Math.acos(dot);
  const tanHalf = Math.tan(theta / 2);
  if (tanHalf < 1e-4) return 0;
  const maxVertexR = Math.min(len1, len2) * 0.49 * tanHalf;
  return Math.max(0, Math.floor(maxVertexR * 10) / 10);
}

export function getStarCornerMaxRadii(
  width: number,
  height: number,
  sides: number = 5
): { outerMaxR: number; innerMaxR: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const pts = getShapeVertices('star', 0, 0, w, h, sides);
  let outerMaxR = Infinity;
  let innerMaxR = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const r = getVertexMaxCornerRadius(pts, i);
    if (i % 2 === 0) {
      if (r < outerMaxR) outerMaxR = r;
    } else {
      if (r < innerMaxR) innerMaxR = r;
    }
  }
  return {
    outerMaxR: Number.isFinite(outerMaxR) ? outerMaxR : 0,
    innerMaxR: Number.isFinite(innerMaxR) ? innerMaxR : 0,
  };
}

export function getMaxShapeCornerRadius(
  shapeType: ShapeType | undefined,
  width: number,
  height: number,
  sides?: number
): number {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  if (!shapeType || !supportsCornerRounding(shapeType)) return 0;

  if (shapeType === 'rect') {
    return Math.max(0, Math.floor((Math.min(w, h) / 2) * 10) / 10);
  }

  if (shapeType === 'star') {
    return getStarCornerMaxRadii(w, h, sides || 5).outerMaxR;
  }

  const pts = getShapeVertices(shapeType, 0, 0, w, h, sides);
  if (pts.length < 3) return 0;

  let minMaxR = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const maxVertexR = getVertexMaxCornerRadius(pts, i);
    if (maxVertexR < minMaxR) {
      minMaxR = maxVertexR;
    }
  }

  if (!Number.isFinite(minMaxR)) return 0;
  return Math.max(0, minMaxR);
}

export function resolveRectCornerRadii(
  obj: Pick<VectorObject, 'width' | 'height' | 'cornerRadius' | 'cornerRadii' | 'cornerRadiiLinked'>
): RectCornerRadii {
  const maxR = getMaxShapeCornerRadius('rect', obj.width, obj.height);
  const uniform = clamp(Number.isFinite(obj.cornerRadius) ? obj.cornerRadius! : 0, 0, maxR);
  if (obj.cornerRadiiLinked === false && obj.cornerRadii) {
    return {
      nw: clamp(Number.isFinite(obj.cornerRadii.nw) ? obj.cornerRadii.nw : uniform, 0, maxR),
      ne: clamp(Number.isFinite(obj.cornerRadii.ne) ? obj.cornerRadii.ne : uniform, 0, maxR),
      se: clamp(Number.isFinite(obj.cornerRadii.se) ? obj.cornerRadii.se : uniform, 0, maxR),
      sw: clamp(Number.isFinite(obj.cornerRadii.sw) ? obj.cornerRadii.sw : uniform, 0, maxR),
    };
  }
  return { nw: uniform, ne: uniform, se: uniform, sw: uniform };
}

/**
 * Resolves the array of target corner radii (one per vertex) for triangle, polygon, and star.
 */
export function resolveShapeVertexRadii(
  obj: Pick<
    VectorObject,
    'shapeType' | 'width' | 'height' | 'sides' | 'cornerRadius' | 'innerCornerRadius' | 'vertexRadii'
  >
): number[] {
  const shapeType = obj.shapeType;
  if (shapeType !== 'triangle' && shapeType !== 'polygon' && shapeType !== 'star') {
    return [];
  }
  const pts = getShapeVertices(shapeType, 0, 0, obj.width, obj.height, obj.sides);
  const outerUniform = Number.isFinite(obj.cornerRadius) ? Math.max(0, obj.cornerRadius!) : 0;
  const innerUniform = Number.isFinite(obj.innerCornerRadius) ? Math.max(0, obj.innerCornerRadius!) : 0;

  return pts.map((_, idx) => {
    const maxV = getVertexMaxCornerRadius(pts, idx);
    const base =
      shapeType === 'star' && idx % 2 === 1
        ? innerUniform
        : outerUniform;
    const raw =
      Array.isArray(obj.vertexRadii) && Number.isFinite(obj.vertexRadii[idx])
        ? obj.vertexRadii[idx]
        : base;
    return clamp(raw, 0, maxV);
  });
}

function clampRectCornerScale(
  width: number,
  height: number,
  radii: RectCornerRadii
): RectCornerRadii {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  let nw = Math.max(0, radii.nw || 0);
  let ne = Math.max(0, radii.ne || 0);
  let se = Math.max(0, radii.se || 0);
  let sw = Math.max(0, radii.sw || 0);

  const scaleWTop = nw + ne > 0 ? w / (nw + ne) : 1;
  const scaleHRight = ne + se > 0 ? h / (ne + se) : 1;
  const scaleWBottom = se + sw > 0 ? w / (se + sw) : 1;
  const scaleHLeft = sw + nw > 0 ? h / (sw + nw) : 1;
  const f = Math.min(1, scaleWTop, scaleHRight, scaleWBottom, scaleHLeft);

  if (f < 1) {
    nw *= f;
    ne *= f;
    se *= f;
    sw *= f;
  }
  return { nw, ne, se, sw };
}

export function buildRoundedRectSvgPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: RectCornerRadii
): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const { nw, ne, se, sw } = clampRectCornerScale(w, h, radii);
  const fmt = (n: number) => Math.round(n * 100) / 100;

  return [
    `M ${fmt(x + nw)} ${fmt(y)}`,
    `L ${fmt(x + w - ne)} ${fmt(y)}`,
    ne > 0.05 ? `A ${fmt(ne)} ${fmt(ne)} 0 0 1 ${fmt(x + w)} ${fmt(y + ne)}` : `L ${fmt(x + w)} ${fmt(y)}`,
    `L ${fmt(x + w)} ${fmt(y + h - se)}`,
    se > 0.05 ? `A ${fmt(se)} ${fmt(se)} 0 0 1 ${fmt(x + w - se)} ${fmt(y + h)}` : `L ${fmt(x + w)} ${fmt(y + h)}`,
    `L ${fmt(x + sw)} ${fmt(y + h)}`,
    sw > 0.05 ? `A ${fmt(sw)} ${fmt(sw)} 0 0 1 ${fmt(x)} ${fmt(y + h - sw)}` : `L ${fmt(x)} ${fmt(y + h)}`,
    `L ${fmt(x)} ${fmt(y + nw)}`,
    nw > 0.05 ? `A ${fmt(nw)} ${fmt(nw)} 0 0 1 ${fmt(x + nw)} ${fmt(y)}` : `L ${fmt(x)} ${fmt(y)}`,
    'Z',
  ].join(' ');
}

interface CircularFilletSegment {
  enter: Point;
  corner: Point;
  exit: Point;
  radius: number;
  sweepFlag: 0 | 1;
}

/**
 * Computes mathematically exact tangent circular arc fillets for each polygon vertex.
 * Supports either a uniform radius or per-vertex radius array, preventing adjacent fillet overlap.
 */
export function computeCircularFilletSegments(
  points: Point[],
  cornerRadius: number | number[]
): CircularFilletSegment[] {
  const n = points.length;
  if (n < 3) return [];

  const desiredD = new Array<number>(n).fill(0);
  const edgeLens = new Array<number>(n).fill(0);
  const geom = new Array<{
    u1x: number;
    u1y: number;
    u2x: number;
    u2y: number;
    tanHalf: number;
    sweepFlag: 0 | 1;
  }>(n);

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    edgeLens[i] = len2;

    if (len1 < 1e-4 || len2 < 1e-4) {
      geom[i] = { u1x: 0, u1y: 0, u2x: 0, u2y: 0, tanHalf: 0, sweepFlag: 1 };
      desiredD[i] = 0;
      continue;
    }

    const u1x = v1x / len1;
    const u1y = v1y / len1;
    const u2x = v2x / len2;
    const u2y = v2y / len2;

    const dot = clamp(u1x * u2x + u1y * u2y, -0.999999, 0.999999);
    const theta = Math.acos(dot);
    const tanHalf = Math.tan(theta / 2);

    // Incoming direction (-u1) crossed with outgoing direction (u2) determines CW vs CCW arc in Y-down space
    const cross = (-u1x) * u2y - (-u1y) * u2x;
    const sweepFlag: 0 | 1 = cross >= 0 ? 1 : 0;

    geom[i] = { u1x, u1y, u2x, u2y, tanHalf, sweepFlag };

    const rawR = Array.isArray(cornerRadius) ? cornerRadius[i] ?? 0 : cornerRadius;
    const r = Math.max(0, Number.isFinite(rawR) ? rawR : 0);
    if (r > 0.05 && tanHalf > 1e-4 && Math.abs(cross) > 1e-4) {
      desiredD[i] = r / tanHalf;
    } else {
      desiredD[i] = 0;
    }
  }

  // Clamp adjacent cuts on every shared edge so tangent points never cross
  const edgeScales = new Array<number>(n).fill(1);
  for (let i = 0; i < n; i++) {
    const nextIdx = (i + 1) % n;
    const sumD = desiredD[i] + desiredD[nextIdx];
    const maxEdge = edgeLens[i] * 0.998;
    if (sumD > maxEdge && sumD > 1e-4) {
      edgeScales[i] = maxEdge / sumD;
    }
  }

  const segments: CircularFilletSegment[] = [];
  for (let i = 0; i < n; i++) {
    const curr = points[i];
    const g = geom[i];
    const prevEdgeScale = edgeScales[(i - 1 + n) % n];
    const nextEdgeScale = edgeScales[i];
    const d = desiredD[i] * Math.min(prevEdgeScale, nextEdgeScale);
    const actualR = d * g.tanHalf;

    if (d <= 0.05 || actualR <= 0.05) {
      segments.push({
        enter: curr,
        corner: curr,
        exit: curr,
        radius: 0,
        sweepFlag: g.sweepFlag,
      });
    } else {
      segments.push({
        enter: { x: curr.x + g.u1x * d, y: curr.y + g.u1y * d },
        corner: curr,
        exit: { x: curr.x + g.u2x * d, y: curr.y + g.u2y * d },
        radius: actualR,
        sweepFlag: g.sweepFlag,
      });
    }
  }

  return segments;
}

export function buildRoundedPolygonSvgPath(
  points: Point[],
  cornerRadius: number | number[]
): string {
  if (!points || points.length < 3) return '';
  const fmt = (n: number) => Math.round(n * 100) / 100;

  const hasAnyRadius = Array.isArray(cornerRadius)
    ? cornerRadius.some(r => (r || 0) > 0.05)
    : (cornerRadius || 0) > 0.05;

  if (!hasAnyRadius) {
    return (
      `M ${fmt(points[0].x)} ${fmt(points[0].y)} ` +
      points
        .slice(1)
        .map(p => `L ${fmt(p.x)} ${fmt(p.y)}`)
        .join(' ') +
      ' Z'
    );
  }

  const segments = computeCircularFilletSegments(points, cornerRadius);
  const n = segments.length;
  const parts: string[] = [`M ${fmt(segments[0].enter.x)} ${fmt(segments[0].enter.y)}`];

  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    if (
      seg.radius > 0.05 &&
      Math.hypot(seg.exit.x - seg.enter.x, seg.exit.y - seg.enter.y) > 0.05
    ) {
      parts.push(
        `A ${fmt(seg.radius)} ${fmt(seg.radius)} 0 0 ${seg.sweepFlag} ${fmt(seg.exit.x)} ${fmt(seg.exit.y)}`
      );
    } else {
      parts.push(`L ${fmt(seg.corner.x)} ${fmt(seg.corner.y)}`);
    }
    const nextSeg = segments[(i + 1) % n];
    parts.push(`L ${fmt(nextSeg.enter.x)} ${fmt(nextSeg.enter.y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Generates an SVG path string (`d`) for any shapeType.
 */
export function buildShapeSvgPath(obj: {
  shapeType?: ShapeType;
  x: number;
  y: number;
  width: number;
  height: number;
  sides?: number;
  cornerRadius?: number;
  innerCornerRadius?: number;
  vertexRadii?: number[];
  cornerRadii?: RectCornerRadii;
  cornerRadiiLinked?: boolean;
  lineFlipped?: boolean;
}): string {
  const { shapeType = 'rect', x, y, width, height, sides } = obj;
  if (shapeType === 'rect') {
    const radii = resolveRectCornerRadii(obj);
    return buildRoundedRectSvgPath(x, y, width, height, radii);
  }
  if (shapeType === 'triangle' || shapeType === 'polygon' || shapeType === 'star') {
    const pts = getShapeVertices(shapeType, x, y, width, height, sides);
    const vertexRadii = resolveShapeVertexRadii({
      shapeType,
      width,
      height,
      sides,
      cornerRadius: obj.cornerRadius,
      innerCornerRadius: obj.innerCornerRadius,
      vertexRadii: obj.vertexRadii,
    });
    return buildRoundedPolygonSvgPath(pts, vertexRadii);
  }
  if (shapeType === 'line') {
    if (obj.lineFlipped) {
      return `M ${x} ${y + height} L ${x + width} ${y}`;
    }
    return `M ${x} ${y} L ${x + width} ${y + height}`;
  }
  if (shapeType === 'ellipse') {
    const rx = Math.max(0.5, width / 2);
    const ry = Math.max(0.5, height / 2);
    const cx = x + rx;
    const cy = y + ry;
    return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
  }
  return '';
}

export function traceRoundedRectOnContext(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: RectCornerRadii
) {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const { nw, ne, se, sw } = clampRectCornerScale(w, h, radii);

  ctx.beginPath();
  ctx.moveTo(x + nw, y);
  ctx.lineTo(x + w - ne, y);
  if (ne > 0.05) ctx.arcTo(x + w, y, x + w, y + ne, ne);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - se);
  if (se > 0.05) ctx.arcTo(x + w, y + h, x + w - se, y + h, se);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + sw, y + h);
  if (sw > 0.05) ctx.arcTo(x, y + h, x, y + h - sw, sw);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + nw);
  if (nw > 0.05) ctx.arcTo(x, y, x + nw, y, nw);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

export function traceRoundedPolygonOnContext(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  cornerRadius: number | number[]
) {
  if (!points || points.length < 3) return;
  const hasAnyRadius = Array.isArray(cornerRadius)
    ? cornerRadius.some(r => (r || 0) > 0.05)
    : (cornerRadius || 0) > 0.05;

  if (!hasAnyRadius) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    return;
  }

  const segments = computeCircularFilletSegments(points, cornerRadius);
  const n = segments.length;

  ctx.beginPath();
  ctx.moveTo(segments[0].enter.x, segments[0].enter.y);
  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    if (
      seg.radius > 0.05 &&
      Math.hypot(seg.exit.x - seg.enter.x, seg.exit.y - seg.enter.y) > 0.05
    ) {
      ctx.arcTo(seg.corner.x, seg.corner.y, seg.exit.x, seg.exit.y, seg.radius);
    } else {
      ctx.lineTo(seg.corner.x, seg.corner.y);
    }
    const nextSeg = segments[(i + 1) % n];
    ctx.lineTo(nextSeg.enter.x, nextSeg.enter.y);
  }
  ctx.closePath();
}

/**
 * Computes interactive inside-corner rounding handles in document coordinates for a shape.
 */
export function getShapeCornerHandles(
  obj: VectorObject,
  layerOffsetX: number = 0,
  layerOffsetY: number = 0,
  uiInvScale: number = 1
): ShapeCornerHandle[] {
  if (obj.type !== 'shape' || !supportsCornerRounding(obj.shapeType)) return [];
  const shapeType = obj.shapeType!;
  const w = Math.max(1, obj.width);
  const h = Math.max(1, obj.height);
  if (Math.min(w, h) < 18) return [];

  const cxLocal = obj.x + w / 2;
  const cyLocal = obj.y + h / 2;
  const minInset = Math.min(14 * uiInvScale, Math.min(w, h) * 0.24);

  const toDoc = (p: Point): Point => {
    const rotP = obj.rotation ? rotatePoint(p.x, p.y, cxLocal, cyLocal, obj.rotation) : p;
    return { x: rotP.x + layerOffsetX, y: rotP.y + layerOffsetY };
  };

  const vecToDoc = (vx: number, vy: number): Point => {
    if (!obj.rotation) return { x: vx, y: vy };
    const rad = (obj.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return { x: vx * cos - vy * sin, y: vx * sin + vy * cos };
  };

  if (shapeType === 'rect') {
    const maxR = getMaxShapeCornerRadius('rect', w, h);
    if (maxR <= 0.5) return [];
    const radii = resolveRectCornerRadii(obj);
    const corners: Array<{ key: RectCornerKey; idx: number; vx: number; vy: number; bx: number; by: number }> = [
      { key: 'nw', idx: 0, vx: obj.x, vy: obj.y, bx: Math.SQRT1_2, by: Math.SQRT1_2 },
      { key: 'ne', idx: 1, vx: obj.x + w, vy: obj.y, bx: -Math.SQRT1_2, by: Math.SQRT1_2 },
      { key: 'se', idx: 2, vx: obj.x + w, vy: obj.y + h, bx: -Math.SQRT1_2, by: -Math.SQRT1_2 },
      { key: 'sw', idx: 3, vx: obj.x, vy: obj.y + h, bx: Math.SQRT1_2, by: -Math.SQRT1_2 },
    ];
    const maxTravel = Math.max(minInset + 8, Math.SQRT2 * maxR * 0.85);
    return corners.map(c => {
      const r = radii[c.key];
      const t = maxR > 0 ? r / maxR : 0;
      const dist = minInset + t * Math.max(4, maxTravel - minInset);
      const localHandle = { x: c.vx + c.bx * dist, y: c.vy + c.by * dist };
      const docHandle = toDoc(localHandle);
      const docVertex = toDoc({ x: c.vx, y: c.vy });
      const docBisector = vecToDoc(c.bx, c.by);
      return {
        id: c.key,
        vertexIndex: c.idx,
        isInner: false,
        cornerKey: c.key,
        x: docHandle.x,
        y: docHandle.y,
        vertexX: docVertex.x,
        vertexY: docVertex.y,
        bisectorX: docBisector.x,
        bisectorY: docBisector.y,
        minTravel: minInset,
        maxTravel,
        currentRadius: r,
        maxRadius: maxR,
      };
    });
  }

  const pts = getShapeVertices(shapeType, obj.x, obj.y, w, h, obj.sides);
  if (pts.length < 3) return [];

  const vertexRadii = resolveShapeVertexRadii(obj);
  const handles: ShapeCornerHandle[] = [];
  const step =
    shapeType === 'star'
      ? 1
      : pts.length > 24
      ? Math.ceil(pts.length / 12)
      : 1;

  for (let i = 0; i < pts.length; i += step) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const isInner = shapeType === 'star' && i % 2 === 1;
    const maxVertexR = getVertexMaxCornerRadius(pts, i);
    if (maxVertexR <= 0.3) continue;

    // Bisector pointing inward toward shape interior
    const u1x = prev.x - curr.x;
    const u1y = prev.y - curr.y;
    const len1 = Math.hypot(u1x, u1y) || 1;
    const u2x = next.x - curr.x;
    const u2y = next.y - curr.y;
    const len2 = Math.hypot(u2x, u2y) || 1;
    let bx = u1x / len1 + u2x / len2;
    let by = u1y / len1 + u2y / len2;
    const bLen = Math.hypot(bx, by);
    if (bLen > 1e-4) {
      bx /= bLen;
      by /= bLen;
    } else {
      const toCx = cxLocal - curr.x;
      const toCy = cyLocal - curr.y;
      const cLen = Math.hypot(toCx, toCy) || 1;
      bx = toCx / cLen;
      by = toCy / cLen;
    }
    if (bx * (cxLocal - curr.x) + by * (cyLocal - curr.y) < 0) {
      bx = -bx;
      by = -by;
    }

    const distToCenter = Math.hypot(cxLocal - curr.x, cyLocal - curr.y);
    let localMinInset: number;
    let maxTravel: number;

    if (shapeType === 'star') {
      if (isInner) {
        localMinInset = clamp(7 * uiInvScale, 2.5, distToCenter * 0.25);
        maxTravel = Math.max(localMinInset + 6, distToCenter * 0.62);
      } else {
        localMinInset = clamp(11 * uiInvScale, 3.5, distToCenter * 0.22);
        maxTravel = Math.max(
          localMinInset + 8,
          Math.min(distToCenter * 0.43, Math.max(maxVertexR * 2.2, localMinInset + 22))
        );
      }
    } else {
      localMinInset = Math.min(minInset, distToCenter * 0.32);
      maxTravel = Math.max(
        localMinInset + 10,
        Math.min(distToCenter * 0.72, Math.max(maxVertexR * 2.1, localMinInset + 22))
      );
    }

    const curR = clamp(vertexRadii[i] ?? 0, 0, maxVertexR);
    const t = maxVertexR > 0 ? curR / maxVertexR : 0;
    const dist = localMinInset + t * Math.max(4, maxTravel - localMinInset);

    const localHandle = { x: curr.x + bx * dist, y: curr.y + by * dist };
    const docHandle = toDoc(localHandle);
    const docVertex = toDoc(curr);
    const docBisector = vecToDoc(bx, by);

    handles.push({
      id: `v${i}`,
      vertexIndex: i,
      isInner,
      x: docHandle.x,
      y: docHandle.y,
      vertexX: docVertex.x,
      vertexY: docVertex.y,
      bisectorX: docBisector.x,
      bisectorY: docBisector.y,
      minTravel: localMinInset,
      maxTravel,
      currentRadius: curR,
      maxRadius: maxVertexR,
    });
  }

  return handles;
}

export function computeCornerRadiusFromPointerDrag(
  handle: Pick<
    ShapeCornerHandle,
    'vertexX' | 'vertexY' | 'bisectorX' | 'bisectorY' | 'minTravel' | 'maxTravel' | 'maxRadius'
  >,
  pointerDocX: number,
  pointerDocY: number
): number {
  const proj =
    (pointerDocX - handle.vertexX) * handle.bisectorX +
    (pointerDocY - handle.vertexY) * handle.bisectorY;
  const span = Math.max(1, handle.maxTravel - handle.minTravel);
  const t = clamp((proj - handle.minTravel) / span, 0, 1);
  return Math.round(t * handle.maxRadius * 10) / 10;
}

/**
 * Guards direct-select point-baking so text objects are never converted into rectangular paths.
 */
export function canConvertVectorObjectToEditablePath(obj?: Pick<VectorObject, 'type'> | null): boolean {
  if (!obj) return false;
  return obj.type !== 'text';
}
