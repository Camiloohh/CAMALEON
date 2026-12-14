export type CompositionGuideType =
  | 'none'
  | 'thirds'
  | 'fibonacci'
  | 'center-lines'
  | 'diagonals'
  | 'golden-harmony-triangles';

export interface GuideSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  variant?: 'primary' | 'secondary';
}

export interface GuidePoint {
  x: number;
  y: number;
}

export interface GuideRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompositionGuideGeometry {
  type: CompositionGuideType;
  width: number;
  height: number;
  segments: GuideSegment[];
  rects: GuideRect[];
  pathD: string | null;
  points: GuidePoint[];
}

export const COMPOSITION_GUIDE_OPTIONS: Array<{
  id: CompositionGuideType;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'none',
    label: 'Sin guía de composición',
    shortLabel: 'Ninguna',
    description: 'Ocultar superposición de guías compositivas',
  },
  {
    id: 'thirds',
    label: 'Ley de tercios',
    shortLabel: 'Tercios',
    description: 'Cuadrícula clásica 3×3 y puntos de interés',
  },
  {
    id: 'fibonacci',
    label: 'Secuencia de Fibonacci',
    shortLabel: 'Fibonacci',
    description: 'Subdivisiones áureas y espiral de Fibonacci adaptada',
  },
  {
    id: 'center-lines',
    label: 'Líneas Centrales',
    shortLabel: 'Centrales',
    description: 'Ejes de simetría vertical y horizontal en el centro',
  },
  {
    id: 'diagonals',
    label: 'Líneas Diagonales',
    shortLabel: 'Diagonales',
    description: 'Diagonales principales esquina a esquina del lienzo',
  },
  {
    id: 'golden-harmony-triangles',
    label: 'Golden y Harmony Triangles',
    shortLabel: 'Triángulos',
    description: 'Diagonal áurea con perpendiculares a 90° y armonía cruzada',
  },
];

export const PHI = (1 + Math.sqrt(5)) / 2;

/**
 * Projects a point P onto line segment A -> B and returns the orthogonal foot Q.
 */
function projectPointOntoLine(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): GuidePoint {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return { x: ax, y: ay };
  const t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  return {
    x: ax + t * dx,
    y: ay + t * dy,
  };
}

/**
 * Computes responsive composition guide geometry adapted to any canvas width x height.
 */
export function computeCompositionGuideGeometry(
  type: CompositionGuideType,
  width: number,
  height: number
): CompositionGuideGeometry {
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  if (type === 'none') {
    return { type, width: w, height: h, segments: [], rects: [], pathD: null, points: [] };
  }

  if (type === 'thirds') {
    const x1 = w / 3;
    const x2 = (2 * w) / 3;
    const y1 = h / 3;
    const y2 = (2 * h) / 3;
    return {
      type,
      width: w,
      height: h,
      segments: [
        { x1: x1, y1: 0, x2: x1, y2: h, variant: 'primary' },
        { x1: x2, y1: 0, x2: x2, y2: h, variant: 'primary' },
        { x1: 0, y1: y1, x2: w, y2: y1, variant: 'primary' },
        { x1: 0, y1: y2, x2: w, y2: y2, variant: 'primary' },
      ],
      rects: [],
      pathD: null,
      points: [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x1, y: y2 },
        { x: x2, y: y2 },
      ],
    };
  }

  if (type === 'center-lines') {
    const cx = w / 2;
    const cy = h / 2;
    return {
      type,
      width: w,
      height: h,
      segments: [
        { x1: cx, y1: 0, x2: cx, y2: h, variant: 'primary' },
        { x1: 0, y1: cy, x2: w, y2: cy, variant: 'primary' },
      ],
      rects: [],
      pathD: null,
      points: [{ x: cx, y: cy }],
    };
  }

  if (type === 'diagonals') {
    return {
      type,
      width: w,
      height: h,
      segments: [
        { x1: 0, y1: 0, x2: w, y2: h, variant: 'primary' },
        { x1: w, y1: 0, x2: 0, y2: h, variant: 'primary' },
      ],
      rects: [],
      pathD: null,
      points: [{ x: w / 2, y: h / 2 }],
    };
  }

  if (type === 'golden-harmony-triangles') {
    // Primary Golden Triangle: diagonal (0, H) -> (W, 0) + 90-deg perpendiculars from (0, 0) and (W, H)
    const q1 = projectPointOntoLine(0, 0, 0, h, w, 0);
    const q2 = projectPointOntoLine(w, h, 0, h, w, 0);

    // Complementary Harmony Triangle: opposite diagonal (0, 0) -> (W, H) + 90-deg perpendiculars from (W, 0) and (0, H)
    const q3 = projectPointOntoLine(w, 0, 0, 0, w, h);
    const q4 = projectPointOntoLine(0, h, 0, 0, w, h);

    return {
      type,
      width: w,
      height: h,
      segments: [
        // Primary Golden Triangle
        { x1: 0, y1: h, x2: w, y2: 0, variant: 'primary' },
        { x1: 0, y1: 0, x2: q1.x, y2: q1.y, variant: 'primary' },
        { x1: w, y1: h, x2: q2.x, y2: q2.y, variant: 'primary' },
        // Complementary Harmony Triangle
        { x1: 0, y1: 0, x2: w, y2: h, variant: 'secondary' },
        { x1: w, y1: 0, x2: q3.x, y2: q3.y, variant: 'secondary' },
        { x1: 0, y1: h, x2: q4.x, y2: q4.y, variant: 'secondary' },
      ],
      rects: [],
      pathD: null,
      points: [q1, q2],
    };
  }

  // Fibonacci / Golden Spiral adapted smoothly to W x H (landscape or portrait)
  const rects: GuideRect[] = [];
  const arcParts: string[] = [];
  let bx = 0;
  let by = 0;
  let bw = w;
  let bh = h;

  // Sweep clockwise starting along major axis:
  // Landscape (w >= h): left (0) -> top (1) -> right (2) -> bottom (3)
  // Portrait (h > w): top (1) -> right (2) -> bottom (3) -> left (0)
  const startDir = w >= h ? 0 : 1;
  const steps = 8;
  let eyePoint: GuidePoint = { x: w / 2, y: h / 2 };

  for (let i = 0; i < steps; i++) {
    const dir = (startDir + i) % 4;
    if (dir === 0) {
      // Cut from left
      const cutW = bw / PHI;
      rects.push({ x: bx, y: by, width: cutW, height: bh });
      const sx = bx;
      const sy = by + bh;
      const ex = bx + cutW;
      const ey = by;
      if (i === 0) arcParts.push(`M ${sx.toFixed(2)} ${sy.toFixed(2)}`);
      arcParts.push(`A ${cutW.toFixed(2)} ${bh.toFixed(2)} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`);
      bx += cutW;
      bw -= cutW;
      eyePoint = { x: ex, y: ey };
    } else if (dir === 1) {
      // Cut from top
      const cutH = bh / PHI;
      rects.push({ x: bx, y: by, width: bw, height: cutH });
      const sx = bx;
      const sy = by;
      const ex = bx + bw;
      const ey = by + cutH;
      if (i === 0) arcParts.push(`M ${sx.toFixed(2)} ${sy.toFixed(2)}`);
      arcParts.push(`A ${bw.toFixed(2)} ${cutH.toFixed(2)} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`);
      by += cutH;
      bh -= cutH;
      eyePoint = { x: ex, y: ey };
    } else if (dir === 2) {
      // Cut from right
      const cutW = bw / PHI;
      const rx = bx + bw - cutW;
      rects.push({ x: rx, y: by, width: cutW, height: bh });
      const sx = bx + bw;
      const sy = by;
      const ex = rx;
      const ey = by + bh;
      if (i === 0) arcParts.push(`M ${sx.toFixed(2)} ${sy.toFixed(2)}`);
      arcParts.push(`A ${cutW.toFixed(2)} ${bh.toFixed(2)} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`);
      bw -= cutW;
      eyePoint = { x: ex, y: ey };
    } else {
      // Cut from bottom
      const cutH = bh / PHI;
      const ry = by + bh - cutH;
      rects.push({ x: bx, y: ry, width: bw, height: cutH });
      const sx = bx + bw;
      const sy = by + bh;
      const ex = bx;
      const ey = ry;
      if (i === 0) arcParts.push(`M ${sx.toFixed(2)} ${sy.toFixed(2)}`);
      arcParts.push(`A ${bw.toFixed(2)} ${cutH.toFixed(2)} 0 0 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`);
      bh -= cutH;
      eyePoint = { x: ex, y: ey };
    }
  }

  return {
    type,
    width: w,
    height: h,
    segments: [],
    rects,
    pathD: arcParts.join(' '),
    points: [eyePoint],
  };
}

export function getNextCompositionGuide(current: CompositionGuideType): CompositionGuideType {
  const idx = COMPOSITION_GUIDE_OPTIONS.findIndex(o => o.id === current);
  if (idx < 0) return 'thirds';
  return COMPOSITION_GUIDE_OPTIONS[(idx + 1) % COMPOSITION_GUIDE_OPTIONS.length].id;
}
