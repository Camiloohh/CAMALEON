import { Point } from '../types/editor';

export type QuadCorners = [Point, Point, Point, Point]; // [TL, TR, BR, BL]
export type FreeTransformSubMode = 'free' | 'skew' | 'distort' | 'perspective';
export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number
];

/**
 * Computes initial 4 corners [TL, TR, BR, BL] for an axis-aligned or rotated rectangle.
 */
export function getDefaultQuadCorners(
  x: number,
  y: number,
  width: number,
  height: number,
  rotationDeg = 0
): QuadCorners {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const raw: QuadCorners = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  if (!rotationDeg) return raw;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return raw.map((pt) => {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  }) as QuadCorners;
}

export function cloneQuadCorners(corners: QuadCorners): QuadCorners {
  return [
    { x: corners[0].x, y: corners[0].y },
    { x: corners[1].x, y: corners[1].y },
    { x: corners[2].x, y: corners[2].y },
    { x: corners[3].x, y: corners[3].y },
  ];
}

/**
 * Checks whether a quad diverges from a standard upright/rotated rectangle
 * (i.e. has skew, perspective, or asymmetric corner distortion).
 */
export function isNonRectangularQuad(corners: QuadCorners, tolerance = 1e-5): boolean {
  const [tl, tr, br, bl] = corners;
  // Parallelogram check: tl + br === tr + bl
  const midDiffX = Math.abs((tl.x + br.x) - (tr.x + bl.x));
  const midDiffY = Math.abs((tl.y + br.y) - (tr.y + bl.y));
  if (midDiffX > tolerance || midDiffY > tolerance) {
    return true;
  }
  // Orthogonality check at TL: (TR - TL) dot (BL - TL) === 0
  const ux = tr.x - tl.x;
  const uy = tr.y - tl.y;
  const vx = bl.x - tl.x;
  const vy = bl.y - tl.y;
  const scale = Math.max(1, Math.hypot(ux, uy) * Math.hypot(vx, vy));
  const cosAngle = Math.abs(ux * vx + uy * vy) / scale;
  return cosAngle > 1e-6;
}

/**
 * Solves 3x3 projective homography H mapping srcPts[i] -> dstPts[i] (i = 0..3).
 * Row-major Mat3 with h8 normalized to 1.
 */
export function solveHomography(srcPts: QuadCorners, dstPts: QuadCorners): Mat3 | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-10) return null;

    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    b[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j++) {
        A[row][j] -= factor * A[col][j];
      }
      b[row] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

export function invertMat3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const invDet = 1 / det;
  return [
    A * invDet, D * invDet, G * invDet,
    B * invDet, E * invDet, H * invDet,
    C * invDet, F * invDet, I * invDet,
  ];
}

export function applyHomography(m: Mat3, x: number, y: number): Point {
  const w = m[6] * x + m[7] * y + m[8];
  const safeW = Math.abs(w) < 1e-7 ? (w < 0 ? -1e-7 : 1e-7) : w;
  return {
    x: (m[0] * x + m[1] * y + m[2]) / safeW,
    y: (m[3] * x + m[4] * y + m[5]) / safeW,
  };
}

function getHandleCornerIndex(handle: string): number {
  switch (handle) {
    case 'nw': return 0;
    case 'ne': return 1;
    case 'se': return 2;
    case 'sw': return 3;
    default: return -1;
  }
}

function unitVec(x: number, y: number, fallbackX: number, fallbackY: number): Point {
  const len = Math.hypot(x, y);
  if (len < 1e-5) return { x: fallbackX, y: fallbackY };
  return { x: x / len, y: y / len };
}

/**
 * Distort mode (Ctrl+Drag corner or edge):
 * Moves corners freely in document space.
 */
export function computeDistortCorners(
  origCorners: QuadCorners,
  handle: string,
  deltaDoc: Point
): QuadCorners {
  const next = cloneQuadCorners(origCorners);
  const cornerIdx = getHandleCornerIndex(handle);
  if (cornerIdx >= 0) {
    next[cornerIdx].x += deltaDoc.x;
    next[cornerIdx].y += deltaDoc.y;
    return next;
  }

  switch (handle) {
    case 'n':
      next[0].x += deltaDoc.x; next[0].y += deltaDoc.y;
      next[1].x += deltaDoc.x; next[1].y += deltaDoc.y;
      break;
    case 'e':
      next[1].x += deltaDoc.x; next[1].y += deltaDoc.y;
      next[2].x += deltaDoc.x; next[2].y += deltaDoc.y;
      break;
    case 's':
      next[2].x += deltaDoc.x; next[2].y += deltaDoc.y;
      next[3].x += deltaDoc.x; next[3].y += deltaDoc.y;
      break;
    case 'w':
      next[0].x += deltaDoc.x; next[0].y += deltaDoc.y;
      next[3].x += deltaDoc.x; next[3].y += deltaDoc.y;
      break;
  }
  return next;
}

/**
 * Skew / Sesgar mode (Ctrl+Drag side edge or explicit skew handle):
 * Translates the two corners on an edge strictly parallel to that edge.
 */
export function computeSkewCorners(
  origCorners: QuadCorners,
  handle: string,
  deltaDoc: Point
): QuadCorners {
  const next = cloneQuadCorners(origCorners);
  const [tl, tr, br, bl] = origCorners;

  const topAxis = unitVec(tr.x - tl.x, tr.y - tl.y, 1, 0);
  const botAxis = unitVec(br.x - bl.x, br.y - bl.y, 1, 0);
  const leftAxis = unitVec(bl.x - tl.x, bl.y - tl.y, 0, 1);
  const rightAxis = unitVec(br.x - tr.x, br.y - tr.y, 0, 1);

  if (handle === 'n') {
    const proj = deltaDoc.x * topAxis.x + deltaDoc.y * topAxis.y;
    next[0].x += topAxis.x * proj; next[0].y += topAxis.y * proj;
    next[1].x += topAxis.x * proj; next[1].y += topAxis.y * proj;
    return next;
  }
  if (handle === 's') {
    const proj = deltaDoc.x * botAxis.x + deltaDoc.y * botAxis.y;
    next[2].x += botAxis.x * proj; next[2].y += botAxis.y * proj;
    next[3].x += botAxis.x * proj; next[3].y += botAxis.y * proj;
    return next;
  }
  if (handle === 'w') {
    const proj = deltaDoc.x * leftAxis.x + deltaDoc.y * leftAxis.y;
    next[0].x += leftAxis.x * proj; next[0].y += leftAxis.y * proj;
    next[3].x += leftAxis.x * proj; next[3].y += leftAxis.y * proj;
    return next;
  }
  if (handle === 'e') {
    const proj = deltaDoc.x * rightAxis.x + deltaDoc.y * rightAxis.y;
    next[1].x += rightAxis.x * proj; next[1].y += rightAxis.y * proj;
    next[2].x += rightAxis.x * proj; next[2].y += rightAxis.y * proj;
    return next;
  }

  // Corner handle in explicit skew mode: skew along dominant edge axis
  const cornerIdx = getHandleCornerIndex(handle);
  if (cornerIdx >= 0) {
    const hAxis = cornerIdx <= 1 ? topAxis : botAxis;
    const vAxis = cornerIdx === 0 || cornerIdx === 3 ? leftAxis : rightAxis;
    const dU = deltaDoc.x * hAxis.x + deltaDoc.y * hAxis.y;
    const dV = deltaDoc.x * vAxis.x + deltaDoc.y * vAxis.y;
    if (Math.abs(dU) >= Math.abs(dV)) {
      const pair = cornerIdx <= 1 ? [0, 1] : [2, 3];
      for (const idx of pair) {
        next[idx].x += hAxis.x * dU;
        next[idx].y += hAxis.y * dU;
      }
    } else {
      const pair = cornerIdx === 0 || cornerIdx === 3 ? [0, 3] : [1, 2];
      for (const idx of pair) {
        next[idx].x += vAxis.x * dV;
        next[idx].y += vAxis.y * dV;
      }
    }
  }
  return next;
}

/**
 * Perspective mode (Ctrl+Shift+Drag corner or explicit perspective mode):
 * Moves dragged corner + opposite shared-edge corner symmetrically inward/outward
 * along the dominant edge axis.
 */
export function computePerspectiveCorners(
  origCorners: QuadCorners,
  handle: string,
  deltaDoc: Point
): QuadCorners {
  const cornerIdx = getHandleCornerIndex(handle);
  if (cornerIdx < 0) {
    return computeSkewCorners(origCorners, handle, deltaDoc);
  }

  const next = cloneQuadCorners(origCorners);
  const [tl, tr, br, bl] = origCorners;

  const hEdge = cornerIdx <= 1
    ? unitVec(tr.x - tl.x, tr.y - tl.y, 1, 0)
    : unitVec(br.x - bl.x, br.y - bl.y, 1, 0);
  const vEdge = cornerIdx === 0 || cornerIdx === 3
    ? unitVec(bl.x - tl.x, bl.y - tl.y, 0, 1)
    : unitVec(br.x - tr.x, br.y - tr.y, 0, 1);

  const dU = deltaDoc.x * hEdge.x + deltaDoc.y * hEdge.y;
  const dV = deltaDoc.x * vEdge.x + deltaDoc.y * vEdge.y;

  if (Math.abs(dU) >= Math.abs(dV)) {
    const oppH = cornerIdx === 0 ? 1 : cornerIdx === 1 ? 0 : cornerIdx === 2 ? 3 : 2;
    next[cornerIdx].x += hEdge.x * dU;
    next[cornerIdx].y += hEdge.y * dU;
    next[oppH].x -= hEdge.x * dU;
    next[oppH].y -= hEdge.y * dU;
  } else {
    const oppV = cornerIdx === 0 ? 3 : cornerIdx === 3 ? 0 : cornerIdx === 1 ? 2 : 1;
    next[cornerIdx].x += vEdge.x * dV;
    next[cornerIdx].y += vEdge.y * dV;
    next[oppV].x -= vEdge.x * dV;
    next[oppV].y -= vEdge.y * dV;
  }

  return next;
}

export function computeQuadBoundingBox(corners: QuadCorners): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of corners) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const x = Math.floor(minX);
  const y = Math.floor(minY);
  const width = Math.max(1, Math.ceil(maxX) - x);
  const height = Math.max(1, Math.ceil(maxY) - y);
  return { x, y, width, height };
}

/**
 * Warps a source RGBA bitmap [0..srcW x 0..srcH] to document-space quadCorners
 * via inverse projective homography and premultiplied-alpha-aware bilinear sampling.
 */
export function warpRgbaByHomography(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstCorners: QuadCorners
): { x: number; y: number; width: number; height: number; rgba: Uint8ClampedArray } {
  const bbox = computeQuadBoundingBox(dstCorners);
  const out = new Uint8ClampedArray(bbox.width * bbox.height * 4);

  const invH = inverseQuad(dstCorners);
  if (!invH) {
    return { ...bbox, rgba: out };
  }

  const m0 = invH[0] * srcW, m1 = invH[1] * srcW, m2 = invH[2] * srcW;
  const m3 = invH[3] * srcH, m4 = invH[4] * srcH, m5 = invH[5] * srcH;
  const m6 = invH[6], m7 = invH[7], m8 = invH[8];

  for (let row = 0; row < bbox.height; row++) {
    const docY = bbox.y + row + 0.5;
    let numX = m1 * docY + m2 + m0 * (bbox.x + 0.5);
    let numY = m4 * docY + m5 + m3 * (bbox.x + 0.5);
    let denW = m7 * docY + m8 + m6 * (bbox.x + 0.5);

    const dstRowOff = row * bbox.width * 4;
    for (let col = 0; col < bbox.width; col++, numX += m0, numY += m3, denW += m6) {
      if (Math.abs(denW) < 1e-6) continue;
      const sx = numX / denW - 0.5;
      const sy = numY / denW - 0.5;

      if (sx <= -1 || sx >= srcW || sy <= -1 || sy >= srcH) continue;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 + 1;
      const y1 = y0 + 1;
      const fx = sx - x0;
      const fy = sy - y0;
      const wx0 = 1 - fx;
      const wy0 = 1 - fy;

      const samplePx = (px: number, py: number): [number, number, number, number] => {
        if (px < 0 || px >= srcW || py < 0 || py >= srcH) return [0, 0, 0, 0];
        const i = (py * srcW + px) * 4;
        return [srcRgba[i], srcRgba[i + 1], srcRgba[i + 2], srcRgba[i + 3]];
      };

      const p00 = samplePx(x0, y0);
      const p10 = samplePx(x1, y0);
      const p01 = samplePx(x0, y1);
      const p11 = samplePx(x1, y1);

      const w00 = wx0 * wy0;
      const w10 = fx * wy0;
      const w01 = wx0 * fy;
      const w11 = fx * fy;

      const a00 = p00[3] / 255;
      const a10 = p10[3] / 255;
      const a01 = p01[3] / 255;
      const a11 = p11[3] / 255;

      const outA01 = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      if (outA01 <= 1e-4) continue;

      const premulR = p00[0] * a00 * w00 + p10[0] * a10 * w10 + p01[0] * a01 * w01 + p11[0] * a11 * w11;
      const premulG = p00[1] * a00 * w00 + p10[1] * a10 * w10 + p01[1] * a01 * w01 + p11[1] * a11 * w11;
      const premulB = p00[2] * a00 * w00 + p10[2] * a10 * w10 + p01[2] * a01 * w01 + p11[2] * a11 * w11;

      const invA = 1 / outA01;
      const outIdx = dstRowOff + col * 4;
      out[outIdx] = Math.max(0, Math.min(255, Math.round(premulR * invA)));
      out[outIdx + 1] = Math.max(0, Math.min(255, Math.round(premulG * invA)));
      out[outIdx + 2] = Math.max(0, Math.min(255, Math.round(premulB * invA)));
      out[outIdx + 3] = Math.max(0, Math.min(255, Math.round(outA01 * 255)));
    }
  }

  return { ...bbox, rgba: out };
}

// Solving from the unit square first avoids a fixed h33 at a document-space horizon.
export function inverseQuad(q: QuadCorners): Mat3 | null {
  const forward = solveHomography(getDefaultQuadCorners(0, 0, 1, 1), q);
  return forward && invertMat3(forward);
}
