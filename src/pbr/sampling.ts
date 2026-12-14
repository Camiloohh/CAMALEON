import type { HeightCurvePoint, HeightSourceMode, SourceChannelPick, TechnicalEdgeMode } from '../filters/types';
import type { PbrSourceImage } from './types';

export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

export function clampU16(v: number): number {
  return v <= 0 ? 0 : v >= 65535 ? 65535 : Math.round(v);
}

export function resolveTechCoord(c: number, max: number, edge: TechnicalEdgeMode): number {
  if (max <= 1) return 0;
  if (c >= 0 && c < max) return c;
  if (edge === 'repeat') {
    const m = c % max;
    return m < 0 ? m + max : m;
  }
  if (edge === 'mirror') {
    const period = max * 2 - 2;
    let m = ((c % period) + period) % period;
    if (m >= max) m = period - m;
    return m;
  }
  return c < 0 ? 0 : max - 1;
}

export function sampleScalar(
  buf: Float32Array,
  w: number,
  h: number,
  x: number,
  y: number,
  edge: TechnicalEdgeMode
): number {
  const rx = resolveTechCoord(x, w, edge);
  const ry = resolveTechCoord(y, h, edge);
  return buf[ry * w + rx];
}

export function sampleScalarBilinear(
  buf: Float32Array,
  w: number,
  h: number,
  fx: number,
  fy: number,
  edge: TechnicalEdgeMode
): number {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const s00 = sampleScalar(buf, w, h, x0, y0, edge);
  const s10 = sampleScalar(buf, w, h, x0 + 1, y0, edge);
  const s01 = sampleScalar(buf, w, h, x0, y0 + 1, edge);
  const s11 = sampleScalar(buf, w, h, x0 + 1, y0 + 1, edge);
  return (s00 * (1 - tx) + s10 * tx) * (1 - ty) + (s01 * (1 - tx) + s11 * tx) * ty;
}

/**
 * Extracts normalized [0..1] linear scalar field from a source image or 16-bit buffer.
 * Preserves full 16-bit dynamic range whenever `src.u16` is present!
 */
export function extractScalarField(
  src: PbrSourceImage,
  channel: HeightSourceMode | SourceChannelPick = 'luminance'
): Float32Array {
  const normCh: HeightSourceMode = channel === 'a' ? 'alpha' : channel;
  const count = src.width * src.height;
  const out = new Float32Array(count);

  if (src.u16 && src.u16.length >= count) {
    const inv16 = 1 / 65535;
    if (src.u16Channels === 1) {
      for (let i = 0; i < count; i++) {
        out[i] = src.u16[i] * inv16;
      }
      return out;
    }
    if (src.u16Channels === 4 && src.u16.length >= count * 4) {
      for (let i = 0; i < count; i++) {
        const p = i * 4;
        const r = src.u16[p] * inv16;
        const g = src.u16[p + 1] * inv16;
        const b = src.u16[p + 2] * inv16;
        const a = src.u16[p + 3] * inv16;
        if (normCh === 'r') out[i] = r;
        else if (normCh === 'g') out[i] = g;
        else if (normCh === 'b') out[i] = b;
        else if (normCh === 'alpha') out[i] = a;
        else out[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      return out;
    }
  }

  const rgba = src.rgba;
  const inv8 = 1 / 255;
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    if (normCh === 'alpha') {
      out[i] = rgba[p + 3] * inv8;
    } else if (normCh === 'r') {
      out[i] = rgba[p] * inv8;
    } else if (normCh === 'g') {
      out[i] = rgba[p + 1] * inv8;
    } else if (normCh === 'b') {
      out[i] = rgba[p + 2] * inv8;
    } else {
      out[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) * inv8;
    }
  }
  return out;
}

export function separableGaussianScalar(
  src: Float32Array,
  w: number,
  h: number,
  radiusPx: number,
  edge: TechnicalEdgeMode = 'clamp'
): Float32Array {
  if (radiusPx <= 0.15) return new Float32Array(src);
  const sigma = Math.max(0.35, radiusPx * 0.5);
  const half = Math.max(1, Math.min(48, Math.ceil(sigma * 2.4)));
  const kernel = new Float32Array(half * 2 + 1);
  const denom = 2 * sigma * sigma;
  let kSum = 0;
  for (let i = -half; i <= half; i++) {
    const wgt = Math.exp(-(i * i) / denom);
    kernel[i + half] = wgt;
    kSum += wgt;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -half; k <= half; k++) {
        const sx = resolveTechCoord(x + k, w, edge);
        acc += src[row + sx] * kernel[k + half];
      }
      tmp[row + x] = acc;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -half; k <= half; k++) {
        const sy = resolveTechCoord(y + k, h, edge);
        acc += tmp[sy * w + x] * kernel[k + half];
      }
      out[y * w + x] = acc;
    }
  }

  return out;
}

export function bilateralDenoiseScalar(
  src: Float32Array,
  w: number,
  h: number,
  strength01: number,
  edge: TechnicalEdgeMode = 'clamp'
): Float32Array {
  if (strength01 <= 0.01) return new Float32Array(src);
  const out = new Float32Array(w * h);
  const rad = strength01 > 0.5 ? 2 : 1;
  const sigmaRange = 0.03 + strength01 * 0.16;
  const inv2Range = 1 / (2 * sigmaRange * sigmaRange);
  const inv2Spatial = 1 / (2 * Math.max(0.8, rad) ** 2);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c0 = src[y * w + x];
      let sum = 0;
      let wSum = 0;
      for (let ky = -rad; ky <= rad; ky++) {
        const sy = resolveTechCoord(y + ky, h, edge);
        for (let kx = -rad; kx <= rad; kx++) {
          const sx = resolveTechCoord(x + kx, w, edge);
          const v = src[sy * w + sx];
          const dv = v - c0;
          const wt = Math.exp(-(kx * kx + ky * ky) * inv2Spatial - (dv * dv) * inv2Range);
          sum += v * wt;
          wSum += wt;
        }
      }
      const den = wSum > 0 ? sum / wSum : c0;
      out[y * w + x] = c0 * (1 - strength01) + den * strength01;
    }
  }
  return out;
}

export function evaluateCurvePiecewise(points: ReadonlyArray<HeightCurvePoint>, x: number): number {
  if (!points || points.length < 2) return clamp01(x);
  const cx = clamp01(x);
  if (cx <= points[0].x) return clamp01(points[0].y);
  const last = points[points.length - 1];
  if (cx >= last.x) return clamp01(last.y);

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (cx >= p0.x && cx <= p1.x) {
      const span = Math.max(1e-6, p1.x - p0.x);
      const t = (cx - p0.x) / span;
      // Smooth cubic hermite interpolation for continuous height gradients (avoids kinks in Normal Map!)
      const st = t * t * (3 - 2 * t);
      return clamp01(p0.y * (1 - st) + p1.y * st);
    }
  }
  return cx;
}

export function scalarFieldToOutputs(
  scalar: Float32Array,
  srcRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  bitDepth: 8 | 16,
  preserveSourceAlpha = false
): { rgba: Uint8ClampedArray; u16: Uint16Array } {
  const count = width * height;
  const rgba = new Uint8ClampedArray(count * 4);
  const u16 = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const v01 = clamp01(scalar[i]);
    const q16 = clampU16(v01 * 65535);
    u16[i] = bitDepth === 16 ? q16 : clampByte(v01 * 255) * 257;
    const b8 = clampByte(v01 * 255);
    const p = i * 4;
    rgba[p] = b8;
    rgba[p + 1] = b8;
    rgba[p + 2] = b8;
    rgba[p + 3] = preserveSourceAlpha && srcRgba ? srcRgba[p + 3] : 255;
  }

  return { rgba, u16 };
}

export function applyDirectionalReliefLighting(
  scalar: Float32Array,
  width: number,
  height: number,
  azimuthDeg: number,
  elevationDeg: number,
  strength = 4.0
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (Math.max(5, Math.min(89, elevationDeg)) * Math.PI) / 180;
  const lx = Math.cos(el) * Math.cos(az);
  const ly = Math.cos(el) * Math.sin(az);
  const lz = Math.sin(el);

  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const dx = (scalar[y * width + xp] - scalar[y * width + xm]) * strength;
      const dy = (scalar[yp * width + x] - scalar[ym * width + x]) * strength;
      const len = Math.hypot(-dx, -dy, 1.0);
      const nx = -dx / len;
      const ny = -dy / len;
      const nz = 1.0 / len;
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const base = 0.25 + 0.75 * scalar[y * width + x];
      const lit = clampByte((base * (0.22 + 0.88 * ndotl)) * 255);
      const p = (y * width + x) * 4;
      out[p] = lit;
      out[p + 1] = lit;
      out[p + 2] = lit;
      out[p + 3] = 255;
    }
  }
  return out;
}
