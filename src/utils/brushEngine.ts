import { Point } from '../types/editor';
import { BrushPreset, BrushTipType } from '../types/brushes';

export interface TipMask {
  width: number;
  height: number;
  alpha: Uint8ClampedArray;
}

export interface DirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SampledDabsResult {
  dabs: Point[];
  carryDist: number;
}

/**
 * Exponential pointer stabilizer ("Suavizar" 0..100%).
 * 0% = 1:1 raw tracking; 100% = strong lazy-mouse smoothing.
 */
export function smoothPointerPoint(prev: Point, raw: Point, smoothingPct: number): Point {
  const s = Math.max(0, Math.min(100, smoothingPct));
  if (s <= 0) return { x: raw.x, y: raw.y };
  const alpha = 1 - (s / 100) * 0.82; // 1.0 down to 0.18
  return {
    x: prev.x + (raw.x - prev.x) * alpha,
    y: prev.y + (raw.y - prev.y) * alpha,
  };
}

/**
 * Computes optimal dab step in pixels so strokes never show polygonal chords
 * or scalloped edges at any brush size while keeping large brushes fast.
 */
export function computeDabSpacingPx(
  brushSize: number,
  presetSpacing = 0.08,
  hardnessPct = 0
): number {
  const size = Math.max(1, brushSize);
  const ratio = Math.max(0.03, Math.min(1.0, presetSpacing));
  let desired = size * ratio;
  // For continuous round/calligraphy strokes, tighten spacing slightly at high hardness (80..94%)
  // so source-over transitions stay completely ripple-free before capsule SDF takes over at >=95%.
  if (ratio <= 0.15) {
    if (hardnessPct >= 80 && hardnessPct < 95) {
      const t = (hardnessPct - 80) / 15;
      desired *= 1 - 0.55 * t;
    }
    const antiScallopMax = Math.max(1.25, Math.sqrt(size) * 0.9);
    return Math.max(0.55, Math.min(desired, antiScallopMax));
  }
  return Math.max(0.75, desired);
}

/**
 * Samples a quadratic Bézier curve (p0 -> ctrl -> p2) at uniform arc-length intervals `stepPx`.
 * `carryDist` preserves fractional distance remaining from the previous segment so spacing stays seamless.
 */
export function sampleQuadraticDabs(
  p0: Point,
  ctrl: Point,
  p2: Point,
  stepPx: number,
  carryDist = 0
): SampledDabsResult {
  const step = Math.max(0.5, stepPx);
  // Estimate chord + control polygon length to decide subdivision resolution
  const d01 = Math.hypot(ctrl.x - p0.x, ctrl.y - p0.y);
  const d12 = Math.hypot(p2.x - ctrl.x, p2.y - ctrl.y);
  const approxLen = d01 + d12;

  if (approxLen < 0.001) {
    return { dabs: [], carryDist };
  }

  const segments = Math.max(4, Math.min(256, Math.ceil(approxLen / Math.min(1.5, step * 0.5))));
  const dabs: Point[] = [];

  let prevPt = p0;
  let distAcc = carryDist;

  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    const curPt: Point = {
      x: mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p2.y,
    };

    const segDx = curPt.x - prevPt.x;
    const segDy = curPt.y - prevPt.y;
    const segLen = Math.hypot(segDx, segDy);

    if (segLen > 0) {
      let consumed = step - distAcc;
      while (consumed <= segLen) {
        const frac = consumed / segLen;
        dabs.push({
          x: prevPt.x + segDx * frac,
          y: prevPt.y + segDy * frac,
        });
        consumed += step;
      }
      distAcc = segLen - (consumed - step);
    }

    prevPt = curPt;
  }

  return { dabs, carryDist: distAcc };
}

/**
 * Subdivides a quadratic Bézier curve (p0 -> ctrl -> p2) into a smooth sub-pixel polyline
 * for analytic capsule SDF stroking without polygonal chords.
 */
export function sampleQuadraticPolyline(
  p0: Point,
  ctrl: Point,
  p2: Point,
  maxSegmentLen = 2.5
): Point[] {
  const d01 = Math.hypot(ctrl.x - p0.x, ctrl.y - p0.y);
  const d12 = Math.hypot(p2.x - ctrl.x, p2.y - ctrl.y);
  const approxLen = d01 + d12;
  if (approxLen < 0.001) {
    return [p0, p2];
  }
  const segLen = Math.max(0.75, maxSegmentLen);
  const steps = Math.max(2, Math.min(256, Math.ceil(approxLen / segLen)));
  const pts: Point[] = [p0];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p2.y,
    });
  }
  return pts;
}

/**
 * Maps a point in document coordinates into local raster layer pixel coordinates,
 * accounting for layer offset (x, y) and rotation around the layer center.
 */
export function mapDocToLayerCoords(
  docPt: Point,
  layerX: number,
  layerY: number,
  layerW: number,
  layerH: number,
  rotationDeg = 0
): Point {
  const localX = docPt.x - layerX;
  const localY = docPt.y - layerY;
  if (!rotationDeg) {
    return { x: localX, y: localY };
  }
  const cx = layerW / 2;
  const cy = layerH / 2;
  const dx = localX - cx;
  const dy = localY - cy;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Deterministic 2D hash noise in [0, 1] for crisp procedural brush textures.
 */
function hash2D(ix: number, iy: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Computes radial hardness falloff alpha in [0, 1] for normalized radius r in [0, 1+].
 * Centers the 1px anti-aliasing rim symmetrically at `rNorm = 1.0` (exact cursor boundary)
 * and uses a smooth raised-cosine curve so soft brushes (0%) never exhibit Mach banding.
 */
export function evaluateHardnessAlpha(rNorm: number, hardnessPct: number, radiusPx: number): number {
  const h = Math.max(0, Math.min(100, hardnessPct)) / 100;
  const safeR = Math.max(0.5, radiusPx);
  const aaHalf = (0.55 / safeR) * h;
  const outer = 1 + aaHalf;
  if (rNorm >= outer) return 0;

  const minAa = Math.min(0.45, 1.1 / Math.max(1.2, safeR));
  const core = Math.max(0, Math.min(outer - minAa, h * (1 - 0.55 / safeR)));

  if (rNorm <= core) return 1;
  const t = Math.max(0, Math.min(1, (rNorm - core) / Math.max(1e-5, outer - core)));
  const raisedCos = 0.5 * (1 + Math.cos(Math.PI * t));
  // At low hardness (especially 0%), apply a softer Gaussian-like taper
  // so stroke borders fade gently even with continuous dab overlap.
  const gamma = 1 + 1.35 * Math.pow(1 - h, 1.5);
  return Math.pow(raisedCos, gamma);
}

const HARDNESS_LUT_STEPS = 1024;
const MAX_HARDNESS_LUT_CACHE = 64;

interface HardnessLut {
  coreDist: number;
  coreDistSq: number;
  maxDist: number;
  maxDistSq: number;
  invSpanToSteps: number;
  table: Float32Array;
}

const hardnessLutCache = new Map<string, HardnessLut>();

function getHardnessLut(hardnessPct: number, radiusPx: number): HardnessLut {
  const safeH = Math.max(0, Math.min(100, hardnessPct));
  const safeR = Math.max(0.5, radiusPx);
  const qH = Math.round(safeH * 10);
  const qR = Math.round(safeR * 16);
  const key = `${qH}_${qR}`;

  const existing = hardnessLutCache.get(key);
  if (existing) {
    hardnessLutCache.delete(key);
    hardnessLutCache.set(key, existing);
    return existing;
  }

  const h = safeH / 100;
  const aaHalf = (0.55 / safeR) * h;
  const outer = 1 + aaHalf;
  const minAa = Math.min(0.45, 1.1 / Math.max(1.2, safeR));
  const core = Math.max(0, Math.min(outer - minAa, h * (1 - 0.55 / safeR)));

  const coreDist = core * safeR;
  const maxDist = outer * safeR;
  const span = Math.max(1e-5, maxDist - coreDist);
  const gamma = 1 + 1.35 * Math.pow(1 - h, 1.5);

  const table = new Float32Array(HARDNESS_LUT_STEPS + 1);
  for (let i = 0; i <= HARDNESS_LUT_STEPS; i++) {
    const t = i / HARDNESS_LUT_STEPS;
    const raisedCos = 0.5 * (1 + Math.cos(Math.PI * t));
    table[i] = Math.pow(raisedCos, gamma);
  }
  table[HARDNESS_LUT_STEPS] = 0;

  const entry: HardnessLut = {
    coreDist,
    coreDistSq: coreDist * coreDist,
    maxDist,
    maxDistSq: maxDist * maxDist,
    invSpanToSteps: HARDNESS_LUT_STEPS / span,
    table,
  };

  hardnessLutCache.set(key, entry);
  if (hardnessLutCache.size > MAX_HARDNESS_LUT_CACHE) {
    const oldestKey = hardnessLutCache.keys().next().value;
    if (oldestKey !== undefined) {
      hardnessLutCache.delete(oldestKey);
    }
  }

  return entry;
}

/**
 * Generates a procedural grayscale alpha mask for built-in brush tips (used for thumbnails & textured tips).
 */
export function generateProceduralTipMask(
  size: number,
  hardnessPct: number,
  tipType: BrushTipType = 'round',
  angleDeg = 0,
  roundness = 1,
  grain = 0
): TipMask {
  const s = Math.max(1, Math.round(size));
  // Add 1px border margin so the centered 0.5px outer AA tail is never clipped
  const dim = Math.max(3, (s % 2 === 0 ? s + 1 : s) + 2);
  const alpha = new Uint8ClampedArray(dim * dim);

  const center = (dim - 1) / 2;
  const radius = Math.max(0.5, s / 2);
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const safeRoundness = Math.max(0.1, Math.min(1, roundness));
  const lut = getHardnessLut(hardnessPct, radius);

  for (let y = 0; y < dim; y++) {
    const dy = y - center;
    for (let x = 0; x < dim; x++) {
      const dx = x - center;
      // Rotate into brush-tip local frame
      const rx = dx * cos - dy * sin;
      const ry = (dx * sin + dy * cos) / safeRoundness;
      const dSq = rx * rx + ry * ry;
      if (dSq >= lut.maxDistSq) continue;

      let a: number;
      let dist = 0;
      if (dSq <= lut.coreDistSq) {
        a = 1;
      } else {
        dist = Math.sqrt(dSq);
        const u = (dist - lut.coreDist) * lut.invSpanToSteps;
        const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
        a = lut.table[idx] + (lut.table[idx + 1] - lut.table[idx]) * (u - idx);
      }
      if (a <= 0) continue;

      const rNorm = dist > 0 ? dist / radius : Math.sqrt(dSq) / radius;

      if (tipType === 'chalk') {
        const n1 = valueNoise2D((rx + radius) * 0.45, (ry + radius) * 0.45, 42);
        const n2 = valueNoise2D((rx + radius) * 1.1, (ry + radius) * 1.1, 99);
        const texture = 0.25 + 0.75 * (n1 * 0.6 + n2 * 0.4);
        const strength = Math.max(0.2, Math.min(1, grain || 0.65));
        a *= 1 - strength + strength * (texture > 0.48 ? Math.min(1, (texture - 0.35) * 1.65) : texture * 0.35);
      } else if (tipType === 'watercolor') {
        const n = valueNoise2D((rx + radius) * 0.28, (ry + radius) * 0.28, 77);
        const edgeRim = rNorm > 0.65 ? 1 + (rNorm - 0.65) * 0.45 : 1;
        a = Math.min(1, a * (0.55 + 0.45 * n) * edgeRim);
      } else if (tipType === 'bristle') {
        const strand = 0.5 + 0.5 * Math.sin(ry * 2.3 + valueNoise2D(rx * 0.2, ry * 0.5, 19) * 3.0);
        const n = valueNoise2D((rx + radius) * 0.35, (ry + radius) * 0.7, 303);
        a *= 0.35 + 0.65 * (strand * 0.65 + n * 0.35);
      } else if (tipType === 'stipple') {
        const cell = hash2D(x, y, 515);
        const n = valueNoise2D(x * 0.55, y * 0.55, 516);
        a *= cell * 0.65 + n * 0.35 > 0.46 ? 1 : 0.08;
      } else if (tipType === 'splatter') {
        const angle = Math.atan2(ry, rx);
        const blob = valueNoise2D(Math.cos(angle) * 2.5 + 10, Math.sin(angle) * 2.5 + 10, 808);
        const micro = valueNoise2D(x * 0.45, y * 0.45, 809);
        const threshold = 0.35 + rNorm * 0.45;
        a = blob * 0.55 + micro * 0.45 > threshold ? a : 0;
      }

      alpha[y * dim + x] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }

  return { width: dim, height: dim, alpha };
}

/**
 * Resamples an image/ABR alpha mask into a `targetSize` tip mask with optional rotation & hardness edge feathering.
 */
export function resampleImageTipMask(
  src: TipMask,
  targetSize: number,
  hardnessPct = 100,
  angleDeg = 0,
  roundness = 1
): TipMask {
  const dim = Math.max(3, Math.round(targetSize));
  const out = new Uint8ClampedArray(dim * dim);
  const center = (dim - 1) / 2;
  const srcCenterX = (src.width - 1) / 2;
  const srcCenterY = (src.height - 1) / 2;
  const scale = Math.max(src.width, src.height) / Math.max(1, targetSize);
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const safeRoundness = Math.max(0.1, Math.min(1, roundness));
  const applyFeather = hardnessPct < 95;
  const radius = Math.max(0.5, targetSize / 2);
  const featherLut = applyFeather ? getHardnessLut(hardnessPct, radius) : null;

  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const dx = x - center;
      const dy = y - center;
      const rx = dx * cos - dy * sin;
      const ry = (dx * sin + dy * cos) / safeRoundness;

      const sx = srcCenterX + rx * scale;
      const sy = srcCenterY + ry * scale;

      if (sx < 0 || sx > src.width - 1 || sy < 0 || sy > src.height - 1) continue;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const y1 = Math.min(src.height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;

      const a00 = src.alpha[y0 * src.width + x0];
      const a10 = src.alpha[y0 * src.width + x1];
      const a01 = src.alpha[y1 * src.width + x0];
      const a11 = src.alpha[y1 * src.width + x1];

      const top = a00 + (a10 - a00) * fx;
      const bot = a01 + (a11 - a01) * fx;
      let val = top + (bot - top) * fy;

      if (featherLut) {
        const dSq = rx * rx + ry * ry;
        if (dSq >= featherLut.maxDistSq) {
          val = 0;
        } else if (dSq > featherLut.coreDistSq) {
          const u = (Math.sqrt(dSq) - featherLut.coreDist) * featherLut.invSpanToSteps;
          const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
          val *= featherLut.table[idx] + (featherLut.table[idx + 1] - featherLut.table[idx]) * (u - idx);
        }
      }

      out[y * dim + x] = Math.max(0, Math.min(255, Math.round(val)));
    }
  }

  return { width: dim, height: dim, alpha: out };
}

function computeFlowAlphaFactor(flowPct: number, spacingRatio: number): number {
  if (flowPct >= 99.5) return 1;
  const flow01 = Math.max(0.01, Math.min(1, flowPct / 100));
  const stepFactor = Math.max(0.2, Math.min(1.5, spacingRatio / 0.12));
  return 1 - Math.pow(1 - flow01, stepFactor);
}

/**
 * Evaluates a single analytical procedural round/calligraphy dab directly at sub-pixel precision
 * into a Float32Array stroke alpha accumulator (`0..1`), eliminating integer snapping and 8-bit banding.
 * Uses precomputed hardness LUT and tight per-row circle chord clipping.
 */
export function stampAnalyticRoundDabIntoFloatBuffer(
  strokeAlpha: Float32Array,
  canvasW: number,
  canvasH: number,
  cx: number,
  cy: number,
  brushSize: number,
  hardnessPct: number,
  angleDeg = 0,
  roundness = 1,
  flowPct = 100,
  spacingRatio = 0.08,
  blendMode: 'source-over' | 'max' = 'source-over'
): DirtyRect | null {
  const radius = Math.max(0.5, brushSize / 2);
  const safeRoundness = Math.max(0.1, Math.min(1, roundness));
  const isCircular = safeRoundness >= 0.999;
  const effFlow = computeFlowAlphaFactor(flowPct, spacingRatio);
  const isMaxBlend = blendMode === 'max';

  if (isCircular) {
    const lut = getHardnessLut(hardnessPct, radius);
    const { coreDist, coreDistSq, maxDist, maxDistSq, invSpanToSteps, table } = lut;

    const minY = Math.max(0, Math.floor(cy - maxDist));
    const maxY = Math.min(canvasH - 1, Math.ceil(cy + maxDist));
    if (minY > maxY) return null;

    let actualMinX = canvasW;
    let actualMaxX = -1;
    let actualMinY = canvasH;
    let actualMaxY = -1;

    for (let py = minY; py <= maxY; py++) {
      const dy = py + 0.5 - cy;
      const remSq = maxDistSq - dy * dy;
      if (remSq <= 0) continue;
      const xSpan = Math.sqrt(remSq);
      const rowMinX = Math.max(0, Math.floor(cx - xSpan));
      const rowMaxX = Math.min(canvasW - 1, Math.ceil(cx + xSpan));
      if (rowMinX > rowMaxX) continue;

      if (rowMinX < actualMinX) actualMinX = rowMinX;
      if (rowMaxX > actualMaxX) actualMaxX = rowMaxX;
      if (py < actualMinY) actualMinY = py;
      if (py > actualMaxY) actualMaxY = py;

      const rowOff = py * canvasW;
      const dySq = dy * dy;
      let dx = rowMinX + 0.5 - cx;

      if (effFlow >= 0.9999) {
        if (isMaxBlend) {
          for (let px = rowMinX; px <= rowMaxX; px++, dx += 1) {
            const dSq = dx * dx + dySq;
            if (dSq >= maxDistSq) continue;
            let a: number;
            if (dSq <= coreDistSq) {
              a = 1;
            } else {
              const u = (Math.sqrt(dSq) - coreDist) * invSpanToSteps;
              const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
              a = table[idx] + (table[idx + 1] - table[idx]) * (u - idx);
              if (a <= 1e-5) continue;
            }
            const bufIdx = rowOff + px;
            if (a > strokeAlpha[bufIdx]) strokeAlpha[bufIdx] = a;
          }
        } else {
          for (let px = rowMinX; px <= rowMaxX; px++, dx += 1) {
            const dSq = dx * dx + dySq;
            if (dSq >= maxDistSq) continue;
            let a: number;
            if (dSq <= coreDistSq) {
              a = 1;
            } else {
              const u = (Math.sqrt(dSq) - coreDist) * invSpanToSteps;
              const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
              a = table[idx] + (table[idx + 1] - table[idx]) * (u - idx);
              if (a <= 1e-5) continue;
            }
            const bufIdx = rowOff + px;
            const prev = strokeAlpha[bufIdx];
            const next = prev + (1 - prev) * a;
            if (next > prev) strokeAlpha[bufIdx] = next > 1 ? 1 : next;
          }
        }
      } else {
        for (let px = rowMinX; px <= rowMaxX; px++, dx += 1) {
          const dSq = dx * dx + dySq;
          if (dSq >= maxDistSq) continue;
          let rawA: number;
          if (dSq <= coreDistSq) {
            rawA = 1;
          } else {
            const u = (Math.sqrt(dSq) - coreDist) * invSpanToSteps;
            const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
            rawA = table[idx] + (table[idx + 1] - table[idx]) * (u - idx);
          }
          const a = rawA * effFlow;
          if (a <= 1e-5) continue;
          const bufIdx = rowOff + px;
          const prev = strokeAlpha[bufIdx];
          if (isMaxBlend) {
            if (a > prev) strokeAlpha[bufIdx] = a;
          } else {
            const next = prev + (1 - prev) * a;
            if (next > prev) strokeAlpha[bufIdx] = next > 1 ? 1 : next;
          }
        }
      }
    }

    if (actualMinX > actualMaxX || actualMinY > actualMaxY) return null;
    return {
      x: actualMinX,
      y: actualMinY,
      width: actualMaxX - actualMinX + 1,
      height: actualMaxY - actualMinY + 1,
    };
  }

  const pad = radius + 1.5;
  const minX = Math.max(0, Math.floor(cx - pad));
  const minY = Math.max(0, Math.floor(cy - pad));
  const maxX = Math.min(canvasW - 1, Math.ceil(cx + pad));
  const maxY = Math.min(canvasH - 1, Math.ceil(cy + pad));
  if (minX > maxX || minY > maxY) return null;

  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const invRoundness = 1 / safeRoundness;

  for (let py = minY; py <= maxY; py++) {
    const dy = py + 0.5 - cy;
    const rowOff = py * canvasW;
    for (let px = minX; px <= maxX; px++) {
      const dx = px + 0.5 - cx;
      const rx = dx * cos - dy * sin;
      const ry = (dx * sin + dy * cos) * invRoundness;
      const ellipDist = Math.hypot(rx, ry);
      const rNorm = ellipDist / radius;
      const localR = ellipDist > 1e-6 ? (Math.hypot(dx, dy) / ellipDist) * radius : radius;

      const a = evaluateHardnessAlpha(rNorm, hardnessPct, localR) * effFlow;
      if (a <= 1e-5) continue;

      const idx = rowOff + px;
      const prev = strokeAlpha[idx];
      if (isMaxBlend) {
        if (a > prev) strokeAlpha[idx] = a;
      } else {
        const next = prev + (1 - prev) * a;
        if (next > prev) strokeAlpha[idx] = next > 1 ? 1 : next;
      }
    }
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Sweeps an analytic sub-pixel capsule SDF along a polyline for hard round/calligraphy strokes
 * (`hardness >= 95%`, `flow >= 99.5%`, no jitter). Uses precomputed hardness LUT, per-row segment
 * horizontal clipping, and optional coordinate offset (eliminating per-tile polyline allocations).
 */
export function stampCapsulePolylineIntoFloatBuffer(
  strokeAlpha: Float32Array,
  canvasW: number,
  canvasH: number,
  points: Point[],
  brushSize: number,
  hardnessPct: number,
  angleDeg = 0,
  roundness = 1,
  offsetX = 0,
  offsetY = 0
): DirtyRect | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    return stampAnalyticRoundDabIntoFloatBuffer(
      strokeAlpha,
      canvasW,
      canvasH,
      points[0].x + offsetX,
      points[0].y + offsetY,
      brushSize,
      hardnessPct,
      angleDeg,
      roundness,
      100,
      0.08,
      'max'
    );
  }

  const radius = Math.max(0.5, brushSize / 2);
  const safeRoundness = Math.max(0.1, Math.min(1, roundness));
  const isCircular = safeRoundness >= 0.999;

  let union: DirtyRect | null = null;

  if (isCircular) {
    const lut = getHardnessLut(hardnessPct, radius);
    const { coreDist, coreDistSq, maxDist, maxDistSq, invSpanToSteps, table } = lut;

    for (let i = 0; i < points.length - 1; i++) {
      const ax = points[i].x + offsetX;
      const ay = points[i].y + offsetY;
      const bx = points[i + 1].x + offsetX;
      const by = points[i + 1].y + offsetY;

      const minX = Math.max(0, Math.floor(Math.min(ax, bx) - maxDist));
      const minY = Math.max(0, Math.floor(Math.min(ay, by) - maxDist));
      const maxX = Math.min(canvasW - 1, Math.ceil(Math.max(ax, bx) + maxDist));
      const maxY = Math.min(canvasH - 1, Math.ceil(Math.max(ay, by) + maxDist));

      if (minX > maxX || minY > maxY) continue;

      const vx = bx - ax;
      const vy = by - ay;
      const lenSq = vx * vx + vy * vy;
      const invLenSq = lenSq > 1e-8 ? 1 / lenSq : 0;
      const absVy = Math.abs(vy);
      const midX = ax + vx * 0.5;
      const midY = ay + vy * 0.5;

      let segMinX = canvasW;
      let segMaxX = -1;
      let segMinY = canvasH;
      let segMaxY = -1;

      for (let py = minY; py <= maxY; py++) {
        const cy = py + 0.5;
        let rowMinX: number;
        let rowMaxX: number;

        if (absVy < 1e-6) {
          const dy = cy - ay;
          const remSq = maxDistSq - dy * dy;
          if (remSq <= 0) continue;
          const xSpan = Math.sqrt(remSq);
          rowMinX = Math.max(minX, Math.floor(Math.min(ax, bx) - xSpan));
          rowMaxX = Math.min(maxX, Math.ceil(Math.max(ax, bx) + xSpan));
        } else {
          const tA = (cy - maxDist - ay) / vy;
          const tB = (cy + maxDist - ay) / vy;
          const tLo = Math.max(0, Math.min(tA, tB));
          const tHi = Math.min(1, Math.max(tA, tB));
          if (tLo > tHi) continue;
          const xSegA = ax + vx * tLo;
          const xSegB = ax + vx * tHi;
          rowMinX = Math.max(minX, Math.floor(Math.min(xSegA, xSegB) - maxDist));
          rowMaxX = Math.min(maxX, Math.ceil(Math.max(xSegA, xSegB) + maxDist));
        }

        if (rowMinX > rowMaxX) continue;
        if (rowMinX < segMinX) segMinX = rowMinX;
        if (rowMaxX > segMaxX) segMaxX = rowMaxX;
        if (py < segMinY) segMinY = py;
        if (py > segMaxY) segMaxY = py;

        const rowOff = py * canvasW;
        const cyMinusAy = cy - ay;
        const cyProjBase = cyMinusAy * vy;

        // The disk at the segment midpoint is inside the capsule. Its opaque
        // core needs no per-pixel projection. Leave a half-pixel margin for AA.
        let fillStart = -1;
        let fillEnd = -1;
        if (coreDist >= 8) {
          const dy = cy - midY;
          const spanSq = coreDistSq - dy * dy;
          if (spanSq > 0) {
            const span = Math.sqrt(spanSq);
            const start = Math.max(rowMinX, Math.ceil(midX - span));
            const end = Math.min(rowMaxX + 1, Math.floor(midX + span));
            if (start < end) {
              fillStart = start;
              fillEnd = end;
              strokeAlpha.fill(1, rowOff + start, rowOff + end);
            }
          }
        }
        for (let px = rowMinX; px <= rowMaxX; px++) {
          if (px === fillStart) {
            px = fillEnd - 1;
            continue;
          }
          if (strokeAlpha[rowOff + px] === 1) continue;
          const cx = px + 0.5;
          let t = lenSq > 1e-8 ? ((cx - ax) * vx + cyProjBase) * invLenSq : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const ddx = cx - (ax + vx * t);
          const ddy = cyMinusAy - vy * t;
          const dSq = ddx * ddx + ddy * ddy;
          if (dSq >= maxDistSq) continue;

          let alpha: number;
          if (dSq <= coreDistSq) {
            alpha = 1;
          } else {
            const u = (Math.sqrt(dSq) - coreDist) * invSpanToSteps;
            const idx = u < 0 ? 0 : u >= HARDNESS_LUT_STEPS ? HARDNESS_LUT_STEPS - 1 : (u | 0);
            alpha = table[idx] + (table[idx + 1] - table[idx]) * (u - idx);
            if (alpha <= 1e-5) continue;
          }

          const bufIdx = rowOff + px;
          if (alpha > strokeAlpha[bufIdx]) strokeAlpha[bufIdx] = alpha;
        }
      }

      if (segMinX <= segMaxX && segMinY <= segMaxY) {
        union = unionDirtyRects(union, {
          x: segMinX,
          y: segMinY,
          width: segMaxX - segMinX + 1,
          height: segMaxY - segMinY + 1,
        });
      }
    }

    return union;
  }

  const pad = radius + 1.5;
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const invRoundness = 1 / safeRoundness;

  for (let i = 0; i < points.length - 1; i++) {
    const ax = points[i].x + offsetX;
    const ay = points[i].y + offsetY;
    const bx = points[i + 1].x + offsetX;
    const by = points[i + 1].y + offsetY;

    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - pad));
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - pad));
    const maxX = Math.min(canvasW - 1, Math.ceil(Math.max(ax, bx) + pad));
    const maxY = Math.min(canvasH - 1, Math.ceil(Math.max(ay, by) + pad));

    if (minX > maxX || minY > maxY) continue;

    // Transform endpoints into rotated, roundness-normalized ellipse space where tip is circular
    const axT = ax * cos - ay * sin;
    const ayT = (ax * sin + ay * cos) * invRoundness;
    const bxT = bx * cos - by * sin;
    const byT = (bx * sin + by * cos) * invRoundness;
    const vxT = bxT - axT;
    const vyT = byT - ayT;
    const lenSqT = vxT * vxT + vyT * vyT;

    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      const rowOff = py * canvasW;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const pxT = cx * cos - cy * sin;
        const pyT = (cx * sin + cy * cos) * invRoundness;
        let t = lenSqT > 1e-8 ? ((pxT - axT) * vxT + (pyT - ayT) * vyT) / lenSqT : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const dxT = pxT - (axT + vxT * t);
        const dyT = pyT - (ayT + vyT * t);
        const ellipDist = Math.hypot(dxT, dyT);
        const rNorm = ellipDist / radius;
        let localR = radius;
        if (ellipDist > 1e-6) {
          // Map delta back to pixel space to obtain true local AA radius
          const u = dxT;
          const v = dyT * safeRoundness;
          const dPx = Math.hypot(u * cos + v * sin, -u * sin + v * cos);
          localR = (dPx / ellipDist) * radius;
        }
        const alpha = evaluateHardnessAlpha(rNorm, hardnessPct, localR);
        if (alpha > 1e-5) {
          const idx = rowOff + px;
          if (alpha > strokeAlpha[idx]) strokeAlpha[idx] = alpha;
        }
      }
    }

    union = unionDirtyRects(union, {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    });
  }

  return union;
}

/**
 * Stamps a precomputed TipMask centered at floating-point `(cx, cy)` using sub-pixel bilinear
 * sampling into a Float32Array stroke alpha buffer (`0..1`), eliminating 1px integer jitter.
 */
export function stampTipMaskIntoFloatBuffer(
  strokeAlpha: Float32Array,
  canvasW: number,
  canvasH: number,
  cx: number,
  cy: number,
  tip: TipMask,
  flowPct: number,
  spacingRatio = 0.08,
  preferSourceOver = false
): DirtyRect | null {
  const halfW = (tip.width - 1) / 2;
  const halfH = (tip.height - 1) / 2;
  const minX = Math.max(0, Math.floor(cx - halfW - 1));
  const minY = Math.max(0, Math.floor(cy - halfH - 1));
  const maxX = Math.min(canvasW - 1, Math.ceil(cx + halfW + 1));
  const maxY = Math.min(canvasH - 1, Math.ceil(cy + halfH + 1));

  if (minX > maxX || minY > maxY) return null;

  const useMaxAlpha = flowPct >= 99.5 && !preferSourceOver;
  const effFlow = computeFlowAlphaFactor(flowPct, spacingRatio);
  const tw = tip.width;
  const th = tip.height;
  const tipAlpha = tip.alpha;

  for (let py = minY; py <= maxY; py++) {
    const sy = py + 0.5 - cy + halfH;
    if (sy < -1 || sy > th) continue;
    const y0 = Math.floor(sy);
    const y1 = y0 + 1;
    const fy = sy - y0;
    const wy0 = 1 - fy;
    const rowOff = py * canvasW;

    for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5 - cx + halfW;
      if (sx < -1 || sx > tw) continue;
      const x0 = Math.floor(sx);
      const x1 = x0 + 1;
      const fx = sx - x0;
      const wx0 = 1 - fx;

      const a00 = x0 >= 0 && x0 < tw && y0 >= 0 && y0 < th ? tipAlpha[y0 * tw + x0] : 0;
      const a10 = x1 >= 0 && x1 < tw && y0 >= 0 && y0 < th ? tipAlpha[y0 * tw + x1] : 0;
      const a01 = x0 >= 0 && x0 < tw && y1 >= 0 && y1 < th ? tipAlpha[y1 * tw + x0] : 0;
      const a11 = x1 >= 0 && x1 < tw && y1 >= 0 && y1 < th ? tipAlpha[y1 * tw + x1] : 0;

      const sampled = ((a00 * wx0 + a10 * fx) * wy0 + (a01 * wx0 + a11 * fx) * fy) / 255;
      if (sampled <= 1e-5) continue;

      const idx = rowOff + px;
      const prev = strokeAlpha[idx];
      if (useMaxAlpha) {
        if (sampled > prev) strokeAlpha[idx] = sampled;
      } else {
        const dabAlpha = sampled * effFlow;
        const next = prev + (1 - prev) * dabAlpha;
        if (next > prev) strokeAlpha[idx] = next > 1 ? 1 : next;
      }
    }
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Stamps a single tip mask centered at `(cx, cy)` into `strokeAlpha` (`canvasW x canvasH`).
 * Supports Uint8ClampedArray (0..255) for unit tests / legacy callers.
 */
export function stampDabIntoAlphaBuffer(
  strokeAlpha: Uint8ClampedArray,
  canvasW: number,
  canvasH: number,
  cx: number,
  cy: number,
  tip: TipMask,
  flowPct: number,
  spacingRatio = 0.08
): DirtyRect | null {
  const halfW = (tip.width - 1) / 2;
  const halfH = (tip.height - 1) / 2;
  const startX = Math.round(cx - halfW);
  const startY = Math.round(cy - halfH);

  const minX = Math.max(0, startX);
  const minY = Math.max(0, startY);
  const maxX = Math.min(canvasW - 1, startX + tip.width - 1);
  const maxY = Math.min(canvasH - 1, startY + tip.height - 1);

  if (minX > maxX || minY > maxY) return null;

  const useMaxAlpha = flowPct >= 99.5;
  const effFlow = computeFlowAlphaFactor(flowPct, spacingRatio);

  for (let py = minY; py <= maxY; py++) {
    const ty = py - startY;
    const rowOff = py * canvasW;
    const tipOff = ty * tip.width;

    for (let px = minX; px <= maxX; px++) {
      const tx = px - startX;
      const tVal = tip.alpha[tipOff + tx];
      if (tVal === 0) continue;

      const idx = rowOff + px;
      if (useMaxAlpha) {
        if (tVal > strokeAlpha[idx]) {
          strokeAlpha[idx] = tVal;
        }
      } else {
        const dabAlpha = (tVal / 255) * effFlow;
        const prev = strokeAlpha[idx];
        const next = Math.min(255, Math.round(prev + (255 - prev) * dabAlpha));
        if (next > prev) {
          strokeAlpha[idx] = next;
        }
      }
    }
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Merges two DirtyRects into their bounding union.
 */
export function unionDirtyRects(a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null {
  if (!a) return b;
  if (!b) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Composites `(baseData, strokeAlpha)` -> `outData` inside `dirtyRect`.
 * Supports both Float32Array (0..1) and Uint8ClampedArray (0..255) stroke accumulators.
 * Supports Brush (`source-over` capped strictly at `opacityPct`) and Eraser (`destination-out` capped at `opacityPct`).
 */
export function compositeDirtyRect(
  baseData: Uint8ClampedArray,
  strokeAlpha: Uint8ClampedArray | Float32Array,
  outData: Uint8ClampedArray,
  dirty: DirtyRect,
  canvasW: number,
  mode: 'brush' | 'eraser',
  rgb: [number, number, number],
  opacityPct: number
): void {
  const op01 = Math.max(0, Math.min(1, opacityPct / 100));
  const [srcR, srcG, srcB] = rgb;
  const endX = dirty.x + dirty.width;
  const endY = dirty.y + dirty.height;
  const isFloat = strokeAlpha instanceof Float32Array;

  for (let py = dirty.y; py < endY; py++) {
    const rowOff = py * canvasW;
    for (let px = dirty.x; px < endX; px++) {
      const idx = rowOff + px;
      const rawSa = strokeAlpha[idx];
      if (rawSa <= 0) continue;

      const rgbaIdx = idx * 4;
      if (op01 === 1 && rawSa === (isFloat ? 1 : 255)) {
        outData[rgbaIdx] = mode === 'eraser' ? 0 : srcR;
        outData[rgbaIdx + 1] = mode === 'eraser' ? 0 : srcG;
        outData[rgbaIdx + 2] = mode === 'eraser' ? 0 : srcB;
        outData[rgbaIdx + 3] = mode === 'eraser' ? 0 : 255;
        continue;
      }
      const dstR = baseData[rgbaIdx];
      const dstG = baseData[rgbaIdx + 1];
      const dstB = baseData[rgbaIdx + 2];
      const dstA = baseData[rgbaIdx + 3];

      const sa01 = isFloat ? (rawSa > 1 ? 1 : rawSa) : rawSa / 255;
      const strokeA = sa01 * op01;

      if (mode === 'eraser') {
        const outAlpha = Math.max(0, Math.min(255, Math.round(dstA * (1 - strokeA))));
        outData[rgbaIdx] = outAlpha === 0 ? 0 : dstR;
        outData[rgbaIdx + 1] = outAlpha === 0 ? 0 : dstG;
        outData[rgbaIdx + 2] = outAlpha === 0 ? 0 : dstB;
        outData[rgbaIdx + 3] = outAlpha;
      } else {
        const dstA01 = dstA / 255;
        const outA01 = strokeA + dstA01 * (1 - strokeA);
        if (outA01 <= 0.0001) {
          outData[rgbaIdx] = 0;
          outData[rgbaIdx + 1] = 0;
          outData[rgbaIdx + 2] = 0;
          outData[rgbaIdx + 3] = 0;
        } else {
          const invOutA = 1 / outA01;
          const dstFactor = dstA01 * (1 - strokeA);
          outData[rgbaIdx] = Math.round((srcR * strokeA + dstR * dstFactor) * invOutA);
          outData[rgbaIdx + 1] = Math.round((srcG * strokeA + dstG * dstFactor) * invOutA);
          outData[rgbaIdx + 2] = Math.round((srcB * strokeA + dstB * dstFactor) * invOutA);
          outData[rgbaIdx + 3] = Math.min(255, Math.round(outA01 * 255));
        }
      }
    }
  }
}

/**
 * Generates deterministic scatter/jitter offsets for presets with scatter, sizeJitter, or angleJitter.
 */
export function computeDabVariation(
  preset: BrushPreset,
  baseSize: number,
  dabIndex: number
): { offsetX: number; offsetY: number; size: number; angle: number } {
  if (preset.scatter <= 0 && preset.sizeJitter <= 0 && preset.angleJitter <= 0) {
    return { offsetX: 0, offsetY: 0, size: baseSize, angle: preset.angle };
  }
  const r1 = hash2D(dabIndex, 17, 901) - 0.5;
  const r2 = hash2D(dabIndex, 31, 902) - 0.5;
  const r3 = hash2D(dabIndex, 53, 903);
  const r4 = hash2D(dabIndex, 79, 904);

  const scatterRadius = baseSize * preset.scatter;
  const sizeScale = 1 - preset.sizeJitter * r3;
  const angle = preset.angle + (r4 - 0.5) * preset.angleJitter;

  return {
    offsetX: r1 * 2 * scatterRadius,
    offsetY: r2 * 2 * scatterRadius,
    size: Math.max(1, baseSize * sizeScale),
    angle,
  };
}
