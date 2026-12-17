import type { BlendMode } from '../types/editor';
import type {
  GradientColorStop,
  GradientInterpolation,
  GradientLayerData,
  GradientOpacityStop,
  GradientShapeType,
} from '../types/gradient';
import { TILE_SIZE, type TiledSurface, type TileSurfaceDelta } from '../engine/TiledSurface';
import { hexToRgba } from './color';

export const GRADIENT_SHAPE_LABELS: Record<GradientShapeType, string> = {
  linear: 'Lineal',
  radial: 'Radial / Circular',
  angular: 'Angular',
  reflected: 'Reflejado',
  diamond: 'Diamante',
  star: 'Estrella',
  heart: 'Corazón',
  rectangular: 'Rectangular',
};

export function createDefaultGradientData(docWidth = 1920, docHeight = 1080): GradientLayerData {
  const cx = Math.round(docWidth * 0.5);
  const cy = Math.round(docHeight * 0.5);
  const dx = Math.round(Math.min(docWidth, docHeight) * 0.35);
  return {
    shape: 'linear',
    mode: 'smooth',
    bandCount: 8,
    bandHardness: 92,
    interpolation: 'oklab',
    dithering: true,
    reverse: false,
    clipToShape: false,
    centerX: cx - dx,
    centerY: cy,
    endX: cx + dx,
    endY: cy,
    angle: 0,
    scale: 100,
    aspectRatio: 1,
    starPoints: 5,
    starInnerRatio: 0.45,
    rectCornerRadius: 12,
    colorStops: [
      { id: 'cstop_1', color: '#90de4d', position: 0, midpoint: 50 },
      { id: 'cstop_2', color: '#0f172a', position: 100, midpoint: 50 },
    ],
    opacityStops: [
      { id: 'ostop_1', opacity: 100, position: 0 },
      { id: 'ostop_2', opacity: 100, position: 100 },
    ],
    presetId: 'preset_camaleon_emerald',
  };
}

export function cloneGradientData(data: GradientLayerData): GradientLayerData {
  return {
    ...data,
    colorStops: data.colorStops.map(s => ({ ...s })),
    opacityStops: data.opacityStops.map(s => ({ ...s })),
  };
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

// ---------- Color Space Conversions (sRGB <-> Linear sRGB <-> OKLab) ----------

export function srgbToLinear(c: number): number {
  const v = clampNum(c, 0, 1);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  const v = clampNum(c, 0, 1);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    clampNum(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, 0, 1),
    clampNum(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, 0, 1),
    clampNum(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s, 0, 1),
  ];
}

export function interpolateColorPair(
  hexA: string,
  hexB: string,
  u: number,
  interpolation: GradientInterpolation
): [number, number, number] {
  const t = clampNum(u, 0, 1);
  const cA = hexToRgba(hexA);
  const cB = hexToRgba(hexB);
  const rA = cA.r / 255;
  const gA = cA.g / 255;
  const bA = cA.b / 255;
  const rB = cB.r / 255;
  const gB = cB.g / 255;
  const bB = cB.b / 255;

  if (interpolation === 'oklab') {
    const [LA, aA, bLabA] = linearSrgbToOklab(srgbToLinear(rA), srgbToLinear(gA), srgbToLinear(bA));
    const [LB, aB, bLabB] = linearSrgbToOklab(srgbToLinear(rB), srgbToLinear(gB), srgbToLinear(bB));
    const [lr, lg, lb] = oklabToLinearSrgb(
      LA + (LB - LA) * t,
      aA + (aB - aA) * t,
      bLabA + (bLabB - bLabA) * t
    );
    return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
  }

  return [rA + (rB - rA) * t, gA + (gB - gA) * t, bA + (bB - bA) * t];
}

export function applyMidpointBias(u: number, midpointPct = 50): number {
  const t = clampNum(u, 0, 1);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const m = clampNum(midpointPct / 100, 0.05, 0.95);
  if (Math.abs(m - 0.5) < 1e-4) return t;
  const exp = Math.log(0.5) / Math.log(m);
  return clampNum(Math.pow(t, exp), 0, 1);
}

export function getSortedColorStops(stops: GradientColorStop[]): GradientColorStop[] {
  if (!stops || stops.length === 0) {
    return [
      { id: 'fallback_0', color: '#000000', position: 0, midpoint: 50 },
      { id: 'fallback_1', color: '#ffffff', position: 100, midpoint: 50 },
    ];
  }
  return [...stops]
    .map(s => ({
      ...s,
      position: clampNum(s.position, 0, 100),
      midpoint: clampNum(s.midpoint ?? 50, 5, 95),
    }))
    .sort((a, b) => a.position - b.position);
}

export function getSortedOpacityStops(stops: GradientOpacityStop[]): GradientOpacityStop[] {
  if (!stops || stops.length === 0) {
    return [
      { id: 'ofallback_0', opacity: 100, position: 0 },
      { id: 'ofallback_1', opacity: 100, position: 100 },
    ];
  }
  return [...stops]
    .map(s => ({
      ...s,
      opacity: clampNum(s.opacity, 0, 100),
      position: clampNum(s.position, 0, 100),
    }))
    .sort((a, b) => a.position - b.position);
}

/**
 * Evaluates unbanded RGBA color [0..1] at normalized position t in [0..1].
 * Respects stops, midpoints, reverse, OKLab/RGB, and optional grayscale conversion for masks.
 */
export function evaluateGradientAtNormalizedT(
  data: Pick<GradientLayerData, 'colorStops' | 'opacityStops' | 'interpolation' | 'reverse'>,
  rawT: number,
  forceGrayscale = false
): [number, number, number, number] {
  const clamped = clampNum(rawT, 0, 1);
  const tPct = (data.reverse ? 1 - clamped : clamped) * 100;

  const cStops = getSortedColorStops(data.colorStops);
  let r = 0;
  let g = 0;
  let b = 0;
  if (tPct <= cStops[0].position) {
    const c = hexToRgba(cStops[0].color);
    r = c.r / 255;
    g = c.g / 255;
    b = c.b / 255;
  } else if (tPct >= cStops[cStops.length - 1].position) {
    const c = hexToRgba(cStops[cStops.length - 1].color);
    r = c.r / 255;
    g = c.g / 255;
    b = c.b / 255;
  } else {
    for (let i = 0; i < cStops.length - 1; i++) {
      const sA = cStops[i];
      const sB = cStops[i + 1];
      if (tPct >= sA.position && tPct <= sB.position) {
        const span = sB.position - sA.position;
        const linearU = span <= 1e-4 ? 0 : (tPct - sA.position) / span;
        const biasedU = applyMidpointBias(linearU, sA.midpoint ?? 50);
        [r, g, b] = interpolateColorPair(sA.color, sB.color, biasedU, data.interpolation);
        break;
      }
    }
  }

  const oStops = getSortedOpacityStops(data.opacityStops);
  let alpha = oStops[0].opacity / 100;
  if (tPct <= oStops[0].position) {
    alpha = oStops[0].opacity / 100;
  } else if (tPct >= oStops[oStops.length - 1].position) {
    alpha = oStops[oStops.length - 1].opacity / 100;
  } else {
    for (let i = 0; i < oStops.length - 1; i++) {
      const oA = oStops[i];
      const oB = oStops[i + 1];
      if (tPct >= oA.position && tPct <= oB.position) {
        const span = oB.position - oA.position;
        const u = span <= 1e-4 ? 0 : (tPct - oA.position) / span;
        alpha = (oA.opacity + (oB.opacity - oA.opacity) * u) / 100;
        break;
      }
    }
  }

  if (forceGrayscale) {
    const lum = clampNum(0.299 * r + 0.587 * g + 0.114 * b, 0, 1);
    return [lum, lum, lum, clampNum(alpha, 0, 1)];
  }
  return [clampNum(r, 0, 1), clampNum(g, 0, 1), clampNum(b, 0, 1), clampNum(alpha, 0, 1)];
}

/**
 * Generates a 256x1 RGBA8 lookup texture representing the continuous gradient ramp.
 * Shared between WebGL2 1D LUT sampler and fast CPU rasterization/export.
 */
export function buildGradientLutRgba(
  data: Pick<GradientLayerData, 'colorStops' | 'opacityStops' | 'interpolation' | 'reverse'>,
  forceGrayscale = false
): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const [r, g, b, a] = evaluateGradientAtNormalizedT(data, i / 255, forceGrayscale);
    lut[i * 4] = Math.round(r * 255);
    lut[i * 4 + 1] = Math.round(g * 255);
    lut[i * 4 + 2] = Math.round(b * 255);
    lut[i * 4 + 3] = Math.round(a * 255);
  }
  return lut;
}

export function buildGradientLutSignature(
  data: Pick<GradientLayerData, 'colorStops' | 'opacityStops' | 'interpolation' | 'reverse'>,
  forceGrayscale = false
): string {
  const cs = data.colorStops.map(s => `${s.color}@${s.position.toFixed(2)}m${s.midpoint ?? 50}`).join(',');
  const os = data.opacityStops.map(s => `${s.opacity.toFixed(1)}@${s.position.toFixed(2)}`).join(',');
  return `${data.interpolation}|r=${data.reverse ? 1 : 0}|g=${forceGrayscale ? 1 : 0}|c=[${cs}]|o=[${os}]`;
}

export function buildGradientCssPreview(
  data: Pick<GradientLayerData, 'colorStops' | 'opacityStops' | 'interpolation' | 'reverse' | 'mode' | 'bandCount' | 'bandHardness'>,
  samples = 32
): string {
  const parts: string[] = [];
  const add = (position: number, t: number) => {
    const [r, g, b, a] = evaluateGradientAtNormalizedT(data, t);
    const pct = (position * 100).toFixed(3);
    parts.push(`rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a.toFixed(3)}) ${pct}%`);
  };
  if (data.mode === 'bands') {
    // Uniform sampling blurs hard steps and can skip narrow bands entirely.
    const n = clampNum(Math.round(data.bandCount || 8), 2, 64);
    const feather = (1 - clampNum(data.bandHardness, 0, 100) / 100) * 0.48;
    add(0, 0);
    for (let i = 1; i < n; i++) {
      add((i - feather) / n, (i - 1) / (n - 1));
      if (feather > 0) {
        for (const offset of [-0.5, 0, 0.5]) {
          const t = (i + offset * feather) / n;
          add(t, quantizeBandedT(t, n, data.bandHardness));
        }
      }
      add((i + feather) / n, i / (n - 1));
    }
    add(1, 1);
  } else {
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1);
      add(t, t);
    }
  }
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

// ---------- Spatial Geometry & Analytical SDF Parameterization ----------

export interface GradientGeometryBasis {
  centerX: number;
  centerY: number;
  ux: number;
  uy: number;
  radius: number; // scaled half-length / outer radius in doc px
  aspectRatio: number;
}

export function computeGradientGeometryBasis(data: GradientLayerData): GradientGeometryBasis {
  const dx = data.endX - data.centerX;
  const dy = data.endY - data.centerY;
  const rawDist = Math.hypot(dx, dy);
  const radAngle = (data.angle * Math.PI) / 180;
  const ux = rawDist > 1e-3 ? dx / rawDist : Math.cos(radAngle);
  const uy = rawDist > 1e-3 ? dy / rawDist : Math.sin(radAngle);
  const scaleFactor = clampNum(data.scale / 100, 0.1, 10);
  const radius = Math.max(1, rawDist) * scaleFactor;
  const aspectRatio = clampNum(data.aspectRatio || 1, 0.2, 5);
  return {
    centerX: data.centerX,
    centerY: data.centerY,
    ux,
    uy,
    radius,
    aspectRatio,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clampNum((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Exact Inigo Quilez Euclidean SDF for a classic heart contour
 * normalized around interior center (0, 0.5857864) where sd = -(sqrt(2)-1) = -0.41421356.
 * Returns normalized t: 0 at heart center, 1 on exact perimeter, >1 outside.
 */
function evalHeartNormalizedT(px: number, py: number): number {
  // Visual upright in screen space: +Y points down, so lobes at -py, bottom point at +py
  const s = 0.62;
  const hx = Math.abs(px) * s;
  const hy = -py * s + 0.58578644;
  let sd: number;
  if (hy + hx > 1.0) {
    const dx = hx - 0.25;
    const dy = hy - 0.75;
    sd = Math.hypot(dx, dy) - Math.SQRT2 * 0.25;
  } else {
    const d1x = hx;
    const d1y = hy - 1.0;
    const m = Math.max(hx + hy, 0.0) * 0.5;
    const d2x = hx - m;
    const d2y = hy - m;
    const dMin = Math.sqrt(Math.min(d1x * d1x + d1y * d1y, d2x * d2x + d2y * d2y));
    const sgn = hx - hy >= 0 ? 1 : -1;
    sd = dMin * sgn;
  }
  const centerDepth = Math.SQRT2 - 1.0; // ~0.41421356
  return Math.max(0, 1.0 + sd / centerDepth);
}

/**
 * Exact analytical ray-to-star-polygon normalized parameter t in [0..inf).
 * Returns 0 at center, 1.0 everywhere along all straight edges of the N-pointed star.
 */
function evalStarNormalizedT(px: number, py: number, points: number, innerRatio: number): number {
  const r = Math.hypot(px, py);
  if (r < 1e-6) return 0;
  const n = Math.max(3, Math.min(24, Math.round(points || 5)));
  const ri = clampNum(innerRatio || 0.45, 0.15, 0.9);
  const sector = (Math.PI * 2) / n;
  const half = sector * 0.5;
  // Rotate -PI/2 so a 5-point star points upward by default when angle=0
  const theta = Math.atan2(py, px) + Math.PI * 0.5;
  const modTheta = ((theta % sector) + sector) % sector;
  const alpha = Math.abs(modTheta - half);
  const sinH = Math.sin(half);
  const cosH = Math.cos(half);
  const denom = ri * sinH * Math.cos(alpha) + (1.0 - ri * cosH) * Math.sin(alpha);
  const rBoundary = (ri * sinH) / Math.max(1e-5, denom);
  return r / Math.max(1e-5, rBoundary);
}

/**
 * Evaluates raw shape parameter t and shape-clip alpha [0..1] at document pixel (x, y).
 * Mirrors GRADIENT_FRAG_SHADER pixel-for-pixel.
 */
export function evaluateGradientShapeAtPoint(
  x: number,
  y: number,
  data: GradientLayerData,
  basis: GradientGeometryBasis = computeGradientGeometryBasis(data)
): { t: number; shapeMaskAlpha: number } {
  const dx = x - basis.centerX;
  const dy = y - basis.centerY;
  const lx = dx * basis.ux + dy * basis.uy;
  const ly = -dx * basis.uy + dy * basis.ux;

  const rx = basis.radius;
  const ry = basis.radius * basis.aspectRatio;
  const px = lx / rx;
  const py = ly / ry;

  let rawT = 0;
  let clipMetric = 0; // <= 1 means inside shape; > 1 means outside

  switch (data.shape) {
    case 'linear': {
      rawT = lx / rx;
      if (data.clipToShape) {
        if (rawT < 0) clipMetric = 1 + (-rawT) * rx * 0.5;
        else if (rawT > 1) clipMetric = 1 + (rawT - 1) * rx * 0.5;
        else clipMetric = 0;
      }
      break;
    }
    case 'reflected': {
      rawT = Math.abs(lx) / rx;
      clipMetric = rawT;
      break;
    }
    case 'radial': {
      rawT = Math.hypot(px, py);
      clipMetric = rawT;
      break;
    }
    case 'angular': {
      const a = Math.atan2(py, px);
      rawT = ((a / (Math.PI * 2)) % 1 + 1) % 1;
      clipMetric = Math.hypot(px, py);
      break;
    }
    case 'diamond': {
      rawT = Math.abs(px) + Math.abs(py);
      clipMetric = rawT;
      break;
    }
    case 'star': {
      rawT = evalStarNormalizedT(px, py, data.starPoints, data.starInnerRatio);
      clipMetric = rawT;
      break;
    }
    case 'heart': {
      rawT = evalHeartNormalizedT(px, py);
      clipMetric = rawT;
      break;
    }
    case 'rectangular': {
      const minHalf = Math.max(1, Math.min(rx, ry));
      const rCorner = clampNum(data.rectCornerRadius / 100, 0, 1) * minHalf;
      const qx = Math.abs(lx) - (rx - rCorner);
      const qy = Math.abs(ly) - (ry - rCorner);
      const sd =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        rCorner;
      rawT = Math.max(0, 1.0 + sd / minHalf);
      clipMetric = rawT;
      break;
    }
  }

  let shapeMaskAlpha = 1;
  if (data.clipToShape) {
    const aa = 1.25 / Math.max(4, Math.min(rx, ry));
    shapeMaskAlpha = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, clipMetric);
  }

  return {
    t: clampNum(rawT, 0, 1),
    shapeMaskAlpha,
  };
}

/**
 * Quantizes continuous t in [0..1] into discrete bands with configurable edge hardness.
 * Band 0 maps to t=0, Band N-1 maps to t=1, preserving full color range.
 */
export function quantizeBandedT(t: number, bandCount: number, bandHardness: number): number {
  const n = Math.max(2, Math.min(64, Math.round(bandCount || 8)));
  const clamped = clampNum(t, 0, 1);
  if (clamped >= 1) return 1;
  const scaled = clamped * n;
  const idx = Math.min(n - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const baseT = idx / (n - 1);

  const feather = clampNum((1 - clampNum(bandHardness, 0, 100) / 100) * 0.48, 0, 0.48);
  if (feather > 1e-4) {
    if (frac > 1 - feather && idx < n - 1) {
      const blend = smoothstep(1 - feather, 1 + feather, frac);
      return baseT + ((idx + 1) / (n - 1) - baseT) * blend;
    }
    if (frac < feather && idx > 0) {
      const blend = smoothstep(-feather, feather, frac);
      const prevT = (idx - 1) / (n - 1);
      return prevT + (baseT - prevT) * blend;
    }
  }
  return baseT;
}

/**
 * Deterministic Interleaved Gradient Noise in [-0.5, 0.5] to eliminate 8-bit color banding.
 */
export function interleavedGradientNoise(x: number, y: number): number {
  const dotVal = x * 0.06711056 + y * 0.00583715;
  const frac1 = dotVal - Math.floor(dotVal);
  const v = 52.9829189 * frac1;
  return v - Math.floor(v) - 0.5;
}

/**
 * Evaluates final straight RGBA [0..255] at document pixel (x, y) using pre-baked 1D LUT.
 */
export function sampleGradientPixelAt(
  x: number,
  y: number,
  data: GradientLayerData,
  lut: Uint8ClampedArray,
  basis: GradientGeometryBasis
): [number, number, number, number] {
  const { t, shapeMaskAlpha } = evaluateGradientShapeAtPoint(x, y, data, basis);
  if (shapeMaskAlpha <= 0.001) return [0, 0, 0, 0];

  const mappedT =
    data.mode === 'bands' ? quantizeBandedT(t, data.bandCount, data.bandHardness) : t;

  let lutPos = mappedT * 255;
  if (data.mode === 'smooth' && data.dithering) {
    lutPos = clampNum(lutPos + interleavedGradientNoise(x, y) * 1.15, 0, 255);
  }

  const i0 = Math.min(255, Math.max(0, Math.floor(lutPos)));
  const i1 = Math.min(255, i0 + 1);
  const frac = lutPos - i0;

  const r = lut[i0 * 4] + (lut[i1 * 4] - lut[i0 * 4]) * frac;
  const g = lut[i0 * 4 + 1] + (lut[i1 * 4 + 1] - lut[i0 * 4 + 1]) * frac;
  const b = lut[i0 * 4 + 2] + (lut[i1 * 4 + 2] - lut[i0 * 4 + 2]) * frac;
  const a = (lut[i0 * 4 + 3] + (lut[i1 * 4 + 3] - lut[i0 * 4 + 3]) * frac) * shapeMaskAlpha;

  const ditherShift = data.mode === 'smooth' && data.dithering ? interleavedGradientNoise(x, y) * 0.85 : 0;
  return [
    clampNum(Math.round(r + ditherShift), 0, 255),
    clampNum(Math.round(g + ditherShift), 0, 255),
    clampNum(Math.round(b + ditherShift), 0, 255),
    clampNum(Math.round(a), 0, 255),
  ];
}

/**
 * Renders a horizontal band (or full canvas) of a Gradient Layer into a straight-alpha Uint8ClampedArray.
 */
export function renderGradientBandToRgba(
  outRgba: Uint8ClampedArray,
  width: number,
  bandY: number,
  bandH: number,
  data: GradientLayerData,
  options?: {
    docOffsetX?: number;
    docOffsetY?: number;
    scaleX?: number;
    scaleY?: number;
    forceGrayscale?: boolean;
  }
): void {
  const lut = buildGradientLutRgba(data, Boolean(options?.forceGrayscale));
  const basis = computeGradientGeometryBasis(data);
  const offX = options?.docOffsetX ?? 0;
  const offY = options?.docOffsetY ?? 0;
  const sx = options?.scaleX ?? 1;
  const sy = options?.scaleY ?? 1;

  for (let row = 0; row < bandH; row++) {
    const docY = (bandY + row + 0.5) * sy + offY;
    const rowBase = row * width * 4;
    for (let col = 0; col < width; col++) {
      const docX = (col + 0.5) * sx + offX;
      const [r, g, b, a] = sampleGradientPixelAt(docX, docY, data, lut, basis);
      const idx = rowBase + col * 4;
      outRgba[idx] = r;
      outRgba[idx + 1] = g;
      outRgba[idx + 2] = b;
      outRgba[idx + 3] = a;
    }
  }
}

// ---------- CPU Blend Helpers & Direct Raster / Mask Application ----------

function applyBlendChannel(b: number, s: number, mode: BlendMode): number {
  switch (mode) {
    case 'multiply':
      return b * s;
    case 'screen':
      return b + s - b * s;
    case 'overlay':
      return b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'darken':
      return Math.min(b, s);
    case 'lighten':
      return Math.max(b, s);
    case 'color-dodge':
      if (b <= 0.0001) return 0;
      if (s >= 0.9999) return 1;
      return Math.min(1, b / Math.max(0.0001, 1 - s));
    case 'color-burn':
      if (b >= 0.9999) return 1;
      if (s <= 0.0001) return 0;
      return 1 - Math.min(1, (1 - b) / Math.max(0.0001, s));
    case 'hard-light':
      return s < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'soft-light': {
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(Math.max(0, b));
      return s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (d - b);
    }
    case 'difference':
      return Math.abs(b - s);
    case 'exclusion':
      return b + s - 2 * b * s;
    default:
      return s;
  }
}

function compositeStraightPixel(
  dstR: number,
  dstG: number,
  dstB: number,
  dstA: number,
  srcR: number,
  srcG: number,
  srcB: number,
  srcA: number,
  mode: BlendMode
): [number, number, number, number] {
  if (srcA <= 0.0001) return [dstR, dstG, dstB, dstA];
  const sa = srcA / 255;
  const da = dstA / 255;
  const sr = srcR / 255;
  const sg = srcG / 255;
  const sb = srcB / 255;
  const dr = dstR / 255;
  const dg = dstG / 255;
  const db = dstB / 255;

  const br = mode === 'normal' ? sr : applyBlendChannel(dr, sr, mode);
  const bg = mode === 'normal' ? sg : applyBlendChannel(dg, sg, mode);
  const bb = mode === 'normal' ? sb : applyBlendChannel(db, sb, mode);

  const outA = sa + da * (1 - sa);
  if (outA <= 1e-5) return [0, 0, 0, 0];

  const pr = (1 - da) * (sr * sa) + (1 - sa) * (dr * da) + sa * da * br;
  const pg = (1 - da) * (sg * sa) + (1 - sa) * (dg * da) + sa * da * bg;
  const pb = (1 - da) * (sb * sa) + (1 - sa) * (db * da) + sa * da * bb;

  return [
    clampNum(Math.round((pr / outA) * 255), 0, 255),
    clampNum(Math.round((pg / outA) * 255), 0, 255),
    clampNum(Math.round((pb / outA) * 255), 0, 255),
    clampNum(Math.round(outA * 255), 0, 255),
  ];
}

export interface ApplyGradientToSurfaceOptions {
  targetRect: { x: number; y: number; width: number; height: number; rotation?: number };
  globalOpacity: number; // 0..1
  blendMode: BlendMode;
  isMask: boolean;
  selectionSurface?: TiledSurface | null;
  docWidth: number;
  docHeight: number;
}

function readSurfacePixelAlpha(surface: TiledSurface, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= surface.width || iy >= surface.height) return 0;
  const tx = Math.floor(ix / TILE_SIZE);
  const ty = Math.floor(iy / TILE_SIZE);
  const key = surface.getTileKey(tx, ty);
  const tile = surface.tiles.get(key);
  if (!tile) return surface.defaultFill[3];
  const tileW = Math.min(TILE_SIZE, surface.width - tx * TILE_SIZE);
  const lx = ix - tx * TILE_SIZE;
  const ly = iy - ty * TILE_SIZE;
  return surface.channels === 1 ? tile[ly * tileW + lx] : tile[(ly * tileW + lx) * 4 + 3];
}

/**
 * Applies a gradient directly onto a raster layer or grayscale mask TiledSurface,
 * respecting rotation/bounds, blendMode, globalOpacity, active selection, and recording Undo/Redo delta.
 */
export function applyGradientToSurfaceWithDelta(
  surface: TiledSurface,
  data: GradientLayerData,
  options: ApplyGradientToSurfaceOptions
): TileSurfaceDelta {
  const { targetRect, globalOpacity, blendMode, isMask, selectionSurface, docWidth, docHeight } = options;
  const lut = buildGradientLutRgba(data, isMask);
  const basis = computeGradientGeometryBasis(data);
  const op = clampNum(globalOpacity, 0, 1);

  const sw = Math.max(1, surface.width);
  const sh = Math.max(1, surface.height);
  const lw = Math.max(1, targetRect.width);
  const lh = Math.max(1, targetRect.height);
  const cx = targetRect.x + lw * 0.5;
  const cy = targetRect.y + lh * 0.5;
  const rotRad = ((targetRect.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const hasRot = Math.abs(rotRad) > 1e-4;

  const selCheck =
    selectionSurface && selectionSurface.width === docWidth && selectionSurface.height === docHeight
      ? selectionSurface
      : null;

  const delta = surface.beginDelta();
  const hits = surface.getTilesInRect(0, 0, sw, sh);

  for (const hit of hits) {
    const prev = surface.tiles.get(hit.key);
    delta.beforeTiles.push([hit.key, prev ? new Uint8ClampedArray(prev) : null]);
    const tileBuf = surface.getOrCreateTile(hit.key);
    let tileChanged = false;

    for (let ly = 0; ly < hit.localH; ly++) {
      const sy = hit.docY + ly;
      const localY = ((sy + 0.5) / sh) * lh - lh * 0.5;
      const tileRow = hit.localY + ly;

      for (let lx = 0; lx < hit.localW; lx++) {
        const sx = hit.docX + lx;
        const localX = ((sx + 0.5) / sw) * lw - lw * 0.5;

        const docX = hasRot ? cx + localX * cos - localY * sin : cx + localX;
        const docY = hasRot ? cy + localX * sin + localY * cos : cy + localY;

        let selWeight = 1;
        if (selCheck) {
          const ix = Math.floor(docX);
          const iy = Math.floor(docY);
          if (ix < 0 || iy < 0 || ix >= docWidth || iy >= docHeight) continue;
          selWeight = readSurfacePixelAlpha(selCheck, ix, iy) / 255;
          if (selWeight <= 0.001) continue;
        }

        const [sr, sg, sb, sa] = sampleGradientPixelAt(docX, docY, data, lut, basis);
        const effSa = sa * op * selWeight;
        if (effSa <= 0.001) continue;

        if (isMask && surface.channels === 1) {
          const idx1 = tileRow * hit.width + (hit.localX + lx);
          const dr1 = tileBuf[idx1];
          const gray = sr;
          const maskSrcA = clampNum(Math.round(effSa), 0, 255);
          const blendGray =
            blendMode === 'normal'
              ? gray
              : Math.round(applyBlendChannel(dr1 / 255, gray / 255, blendMode) * 255);
          const weight = maskSrcA / 255;
          const outGray = clampNum(Math.round(dr1 * (1 - weight) + blendGray * weight), 0, 255);
          if (outGray !== dr1) {
            tileBuf[idx1] = outGray;
            tileChanged = true;
          }
        } else if (isMask) {
          const idx = (tileRow * hit.width + (hit.localX + lx)) * 4;
          const dr = tileBuf[idx];
          const dg = tileBuf[idx + 1];
          const db = tileBuf[idx + 2];
          const da = tileBuf[idx + 3];
          // Grayscale masks remain opaque (alpha=255) and blend luminance according to gradient alpha & opacity
          const gray = sr;
          const maskSrcA = clampNum(Math.round(effSa), 0, 255);
          const blendGray =
            blendMode === 'normal'
              ? gray
              : Math.round(applyBlendChannel(dr / 255, gray / 255, blendMode) * 255);
          const weight = maskSrcA / 255;
          const outGray = clampNum(Math.round(dr * (1 - weight) + blendGray * weight), 0, 255);
          if (outGray !== dr || dr !== dg || dg !== db || da !== 255) {
            tileBuf[idx] = outGray;
            tileBuf[idx + 1] = outGray;
            tileBuf[idx + 2] = outGray;
            tileBuf[idx + 3] = 255;
            tileChanged = true;
          }
        } else {
          const idx = (tileRow * hit.width + (hit.localX + lx)) * 4;
          const dr = tileBuf[idx];
          const dg = tileBuf[idx + 1];
          const db = tileBuf[idx + 2];
          const da = tileBuf[idx + 3];
          const [or, og, ob, oa] = compositeStraightPixel(
            dr,
            dg,
            db,
            da,
            sr,
            sg,
            sb,
            effSa,
            blendMode
          );
          if (or !== dr || og !== dg || ob !== db || oa !== da) {
            tileBuf[idx] = or;
            tileBuf[idx + 1] = og;
            tileBuf[idx + 2] = ob;
            tileBuf[idx + 3] = oa;
            tileChanged = true;
          }
        }
      }
    }

    if (tileChanged) {
      surface.pruneIfUniform(hit.key);
      surface.markTileDirty(hit.key);
    } else if (!prev) {
      // Nothing actually changed on a previously unallocated tile; remove it and drop beforeTiles entry
      surface.tiles.delete(hit.key);
      delta.beforeTiles.pop();
    } else {
      delta.beforeTiles.pop();
    }
  }

  return surface.commitDelta(delta);
}

export function scaleGradientData(
  data: GradientLayerData,
  sx: number,
  sy: number
): GradientLayerData {
  const cx = data.centerX * sx;
  const cy = data.centerY * sy;
  const ex = data.endX * sx;
  const ey = data.endY * sy;
  const angle = Math.round(((Math.atan2(ey - cy, ex - cx) * 180) / Math.PI) * 10) / 10;
  return {
    ...data,
    centerX: Math.round(cx * 10) / 10,
    centerY: Math.round(cy * 10) / 10,
    endX: Math.round(ex * 10) / 10,
    endY: Math.round(ey * 10) / 10,
    angle,
    colorStops: data.colorStops.map(s => ({ ...s })),
    opacityStops: data.opacityStops.map(s => ({ ...s })),
  };
}

export function offsetGradientData(
  data: GradientLayerData,
  dx: number,
  dy: number
): GradientLayerData {
  return {
    ...data,
    centerX: data.centerX + dx,
    centerY: data.centerY + dy,
    endX: data.endX + dx,
    endY: data.endY + dy,
    colorStops: data.colorStops.map(s => ({ ...s })),
    opacityStops: data.opacityStops.map(s => ({ ...s })),
  };
}

export function transformGradientDataForDocumentOp(
  data: GradientLayerData,
  docW: number,
  docH: number,
  op: 'cw90' | 'ccw90' | '180' | 'flip-h' | 'flip-v'
): GradientLayerData {
  const mapPoint = (px: number, py: number): [number, number] => {
    switch (op) {
      case 'cw90':
        return [docH - py, px];
      case 'ccw90':
        return [py, docW - px];
      case '180':
        return [docW - px, docH - py];
      case 'flip-h':
        return [docW - px, py];
      case 'flip-v':
        return [px, docH - py];
    }
  };
  const [cx, cy] = mapPoint(data.centerX, data.centerY);
  const [ex, ey] = mapPoint(data.endX, data.endY);
  const angle = Math.round(((Math.atan2(ey - cy, ex - cx) * 180) / Math.PI) * 10) / 10;
  return {
    ...data,
    centerX: Math.round(cx * 10) / 10,
    centerY: Math.round(cy * 10) / 10,
    endX: Math.round(ex * 10) / 10,
    endY: Math.round(ey * 10) / 10,
    angle,
    colorStops: data.colorStops.map(s => ({ ...s })),
    opacityStops: data.opacityStops.map(s => ({ ...s })),
  };
}

export function transformGradientDataForBox(
  data: GradientLayerData,
  origBox: { x: number; y: number; width: number; height: number; rotation: number },
  nextBox: { x: number; y: number; width: number; height: number; rotation: number }
): GradientLayerData {
  const ocx = origBox.x + origBox.width * 0.5;
  const ocy = origBox.y + origBox.height * 0.5;
  const ncx = nextBox.x + nextBox.width * 0.5;
  const ncy = nextBox.y + nextBox.height * 0.5;
  const sx = nextBox.width / Math.max(1, origBox.width);
  const sy = nextBox.height / Math.max(1, origBox.height);
  const oRad = ((origBox.rotation || 0) * Math.PI) / 180;
  const nRad = ((nextBox.rotation || 0) * Math.PI) / 180;
  const oCos = Math.cos(-oRad);
  const oSin = Math.sin(-oRad);
  const nCos = Math.cos(nRad);
  const nSin = Math.sin(nRad);

  const mapPt = (px: number, py: number): [number, number] => {
    const dx = px - ocx;
    const dy = py - ocy;
    const lx = (dx * oCos - dy * oSin) * sx;
    const ly = (dx * oSin + dy * oCos) * sy;
    return [ncx + lx * nCos - ly * nSin, ncy + lx * nSin + ly * nCos];
  };

  const [cx, cy] = mapPt(data.centerX, data.centerY);
  const [ex, ey] = mapPt(data.endX, data.endY);
  const angle = Math.round(((Math.atan2(ey - cy, ex - cx) * 180) / Math.PI) * 10) / 10;
  return {
    ...data,
    centerX: Math.round(cx * 10) / 10,
    centerY: Math.round(cy * 10) / 10,
    endX: Math.round(ex * 10) / 10,
    endY: Math.round(ey * 10) / 10,
    angle,
    colorStops: data.colorStops.map(s => ({ ...s })),
    opacityStops: data.opacityStops.map(s => ({ ...s })),
  };
}

