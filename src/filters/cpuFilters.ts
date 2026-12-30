import { linearToSrgb, srgbToLinear } from '../engine/webgl/precisionPipeline';
import { lensMapping } from './rawLens';
import { rawSteps } from './cameraRaw';
import { renderRawColor } from './rawColor';
import { hexToRgb } from '../utils/adjustmentEngine';
import {
  decodeLiquifyFieldFromBase64,
  LiquifyFieldState,
  sampleLiquifyDisplacement,
} from './liquifyField';
import {
  BloomData,
  FilterCoordContext,
  FilterEdgeMode,
  GaussianBlurData,
  HalftoneData,
  LiquifyData,
  MosaicData,
  MotionBlurData,
  ProfessionalFilterData,
  ReduceNoiseData,
  SmartSharpenData,
} from './types';
import { evaluatePbrFilter } from '../pbr';
import type { PbrSourceImage } from '../pbr/types';
import { applyCreativeFilterCpu } from './creativeCpuFilters';
import { isStage15CreativeFilterType } from './creativeRegistry';

export interface CpuFilterExtraOptions {
  layerResolver?: (layerId: string) => PbrSourceImage | null | undefined;
  includeVisualPreview?: boolean;
  u16?: Uint16Array;
  u16Channels?: 1 | 4;
  maskAlpha?: Uint8ClampedArray;
  backdropRgba?: Uint8ClampedArray;
}

export function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

export function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function resolveCoord(c: number, max: number, edge: FilterEdgeMode): number {
  if (c >= 0 && c < max) return c;
  if (edge === 'clamp') {
    return c < 0 ? 0 : max - 1;
  }
  if (edge === 'mirror') {
    if (max <= 1) return 0;
    const period = max * 2 - 2;
    let m = ((c % period) + period) % period;
    if (m >= max) m = period - m;
    return m;
  }
  return -1; // transparent out-of-bounds
}

export function toPremulFloat(src: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(src.length);
  const inv = 1 / 255;
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3] * inv;
    out[i] = src[i] * inv * a;
    out[i + 1] = src[i + 1] * inv * a;
    out[i + 2] = src[i + 2] * inv * a;
    out[i + 3] = a;
  }
  return out;
}

export function premulFloatToRgba(src: Float32Array, out: Uint8ClampedArray): void {
  for (let i = 0; i < src.length; i += 4) {
    const a = clamp01(src[i + 3]);
    if (a <= 1e-4) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    } else {
      const invA = 255 / a;
      out[i] = clampByte(src[i] * invA);
      out[i + 1] = clampByte(src[i + 1] * invA);
      out[i + 2] = clampByte(src[i + 2] * invA);
      out[i + 3] = clampByte(a * 255);
    }
  }
}

export function samplePremulBilinear(
  buf: Float32Array,
  w: number,
  h: number,
  fx: number,
  fy: number,
  edge: FilterEdgeMode
): [number, number, number, number] {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;

  const getPx = (ix: number, iy: number): [number, number, number, number] => {
    const rx = resolveCoord(ix, w, edge);
    const ry = resolveCoord(iy, h, edge);
    if (rx < 0 || ry < 0) return [0, 0, 0, 0];
    const p = (ry * w + rx) * 4;
    return [buf[p], buf[p + 1], buf[p + 2], buf[p + 3]];
  };

  const c00 = getPx(x0, y0);
  const c10 = getPx(x0 + 1, y0);
  const c01 = getPx(x0, y0 + 1);
  const c11 = getPx(x0 + 1, y0 + 1);

  const itx = 1 - tx;
  const ity = 1 - ty;
  return [
    (c00[0] * itx + c10[0] * tx) * ity + (c01[0] * itx + c11[0] * tx) * ty,
    (c00[1] * itx + c10[1] * tx) * ity + (c01[1] * itx + c11[1] * tx) * ty,
    (c00[2] * itx + c10[2] * tx) * ity + (c01[2] * itx + c11[2] * tx) * ty,
    (c00[3] * itx + c10[3] * tx) * ity + (c01[3] * itx + c11[3] * tx) * ty,
  ];
}

function buildGaussianKernel(sigma: number, qualityMult: number): Float32Array {
  const s = Math.max(0.25, sigma);
  const half = Math.max(1, Math.min(96, Math.ceil(s * qualityMult)));
  const kernel = new Float32Array(half * 2 + 1);
  const denom = 2 * s * s;
  let sum = 0;
  for (let i = -half; i <= half; i++) {
    const w = Math.exp(-(i * i) / denom);
    kernel[i + half] = w;
    sum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  return kernel;
}

export function separableGaussianPremul(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  edge: FilterEdgeMode,
  quality: 'fast' | 'balanced' | 'high'
): Float32Array {
  if (radius <= 0.15) return new Float32Array(src);

  // Fast downsample path for large radii to stay sub-50ms even on 4K
  if (quality === 'fast' && radius >= 6) {
    const dw = Math.max(1, Math.ceil(w / 2));
    const dh = Math.max(1, Math.ceil(h / 2));
    const down = new Float32Array(dw * dh * 4);
    for (let y = 0; y < dh; y++) {
      const sy = Math.min(h - 1, y * 2);
      for (let x = 0; x < dw; x++) {
        const sx = Math.min(w - 1, x * 2);
        const s0 = (sy * w + sx) * 4;
        const s1 = (sy * w + Math.min(w - 1, sx + 1)) * 4;
        const s2 = (Math.min(h - 1, sy + 1) * w + sx) * 4;
        const s3 = (Math.min(h - 1, sy + 1) * w + Math.min(w - 1, sx + 1)) * 4;
        const dp = (y * dw + x) * 4;
        for (let c = 0; c < 4; c++) {
          down[dp + c] = (src[s0 + c] + src[s1 + c] + src[s2 + c] + src[s3 + c]) * 0.25;
        }
      }
    }
    const blurredSmall = separableGaussianPremul(down, dw, dh, radius * 0.5, edge, 'balanced');
    const up = new Float32Array(w * h * 4);
    const sxScale = dw / w;
    const syScale = dh / h;
    for (let y = 0; y < h; y++) {
      const fy = (y + 0.5) * syScale - 0.5;
      for (let x = 0; x < w; x++) {
        const fx = (x + 0.5) * sxScale - 0.5;
        const c = samplePremulBilinear(blurredSmall, dw, dh, fx, fy, 'clamp');
        const p = (y * w + x) * 4;
        up[p] = c[0];
        up[p + 1] = c[1];
        up[p + 2] = c[2];
        up[p + 3] = c[3];
      }
    }
    return up;
  }

  const sigma = Math.max(0.35, radius * 0.5);
  const mult = quality === 'high' ? 2.8 : quality === 'balanced' ? 2.2 : 1.7;
  const kernel = buildGaussianKernel(sigma, mult);
  const half = (kernel.length - 1) >> 1;

  const tmp = new Float32Array(w * h * 4);
  const out = new Float32Array(w * h * 4);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = -half; k <= half; k++) {
        const kw = kernel[k + half];
        const sx = resolveCoord(x + k, w, edge);
        if (sx >= 0) {
          const sp = (rowOff + sx) * 4;
          r += src[sp] * kw;
          g += src[sp + 1] * kw;
          b += src[sp + 2] * kw;
          a += src[sp + 3] * kw;
        }
      }
      const dp = (rowOff + x) * 4;
      tmp[dp] = r;
      tmp[dp + 1] = g;
      tmp[dp + 2] = b;
      tmp[dp + 3] = a;
    }
  }

  // Vertical pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = -half; k <= half; k++) {
        const kw = kernel[k + half];
        const sy = resolveCoord(y + k, h, edge);
        if (sy >= 0) {
          const sp = (sy * w + x) * 4;
          r += tmp[sp] * kw;
          g += tmp[sp + 1] * kw;
          b += tmp[sp + 2] * kw;
          a += tmp[sp + 3] * kw;
        }
      }
      const dp = (y * w + x) * 4;
      out[dp] = r;
      out[dp + 1] = g;
      out[dp + 2] = b;
      out[dp + 3] = a;
    }
  }

  return out;
}

// ---------- 1. Gaussian Blur ----------

function applyGaussianBlurCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: GaussianBlurData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const scale = coord?.scaleX ? 1 / coord.scaleX : 1;
  const effRadius = Math.max(0, data.radius * scale);
  const intensity = clamp01((data.intensity ?? 100) / 100);
  if (effRadius <= 0.1 || intensity <= 0) {
    out.set(src);
    return out;
  }

  const premulSrc = toPremulFloat(src);
  const blurred = separableGaussianPremul(
    premulSrc,
    w,
    h,
    effRadius,
    data.edgeMode || 'clamp',
    data.quality || 'balanced'
  );

  if (intensity < 0.999) {
    const inv = 1 - intensity;
    for (let i = 0; i < blurred.length; i++) {
      blurred[i] = premulSrc[i] * inv + blurred[i] * intensity;
    }
  }
  premulFloatToRgba(blurred, out);
  return out;
}

// ---------- 2. Motion Blur ----------

function applyMotionBlurCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: MotionBlurData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const distance = Math.max(0, data.distance || 0);
  if (distance <= 0.25) {
    out.set(src);
    return out;
  }

  const premul = toPremulFloat(src);
  const res = new Float32Array(premul.length);

  const docW = coord?.docWidth || w;
  const docH = coord?.docHeight || h;
  const offX = coord?.offsetX || 0;
  const offY = coord?.offsetY || 0;
  const scaleX = coord?.scaleX ?? 1;
  const scaleY = coord?.scaleY ?? 1;

  const qBonus = data.quality === 'high' ? 1.35 : data.quality === 'fast' ? 0.65 : 1.0;
  const samples = Math.max(5, Math.min(64, Math.round((data.samples || 24) * qBonus)));
  const balance = Math.max(-1, Math.min(1, (data.directionBalance || 0) / 100));
  const tMin = -0.5 + balance * 0.5;
  const tMax = 0.5 + balance * 0.5;

  const rad = (data.angle * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const centerDocX = data.centerX * docW;
  const centerDocY = data.centerY * docH;
  const maxDiag = Math.max(1, Math.hypot(docW, docH) * 0.5);

  // Coalesce bilinear samples by row, keeping transparent rows in the denominator.
  if (data.mode === 'linear' && Math.abs(cosA) < 1e-8) {
    const taps = new Map<number, number>();
    let total = 0;
    for (let i = 0; i < samples; i++) {
      const u = i / (samples - 1);
      const weight = 1 - Math.abs(u * 2 - 1) * 0.35;
      const delta = sinA * distance * (tMin + u) / scaleY;
      const row = Math.floor(delta);
      const fraction = delta - row;
      taps.set(row, (taps.get(row) || 0) + weight * (1 - fraction));
      if (fraction) taps.set(row + 1, (taps.get(row + 1) || 0) + weight * fraction);
      total += weight;
    }
    const stride = w * 4;
    const visible = new Uint8Array(h);
    for (let i = 3; i < src.length; i += 4) {
      if (src[i]) visible[Math.floor(i / stride)] = 1;
    }
    for (let y = 0; y < h; y++) {
      const dst = y * stride;
      for (const [dy, weight] of taps) {
        const row = Math.max(0, Math.min(h - 1, y + dy));
        if (!visible[row]) continue;
        const start = row * stride, f = weight / total;
        for (let j = 0; j < stride; j++) res[dst + j] += premul[start + j] * f;
      }
    }
    premulFloatToRgba(res, out);
    return out;
  }

  for (let y = 0; y < h; y++) {
    const docY = offY + y * scaleY;
    for (let x = 0; x < w; x++) {
      const docX = offX + x * scaleX;
      let ar = 0, ag = 0, ab = 0, aa = 0, wSum = 0;

      if (data.mode === 'linear') {
        const vx = cosA * distance;
        const vy = sinA * distance;
        for (let s = 0; s < samples; s++) {
          const u = samples === 1 ? 0 : s / (samples - 1);
          const t = tMin + (tMax - tMin) * u;
          const weight = 1.0 - Math.abs(u * 2 - 1) * 0.35;
          const sx = x + (vx * t) / scaleX;
          const sy = y + (vy * t) / scaleY;
          const c = samplePremulBilinear(premul, w, h, sx, sy, 'clamp');
          ar += c[0] * weight;
          ag += c[1] * weight;
          ab += c[2] * weight;
          aa += c[3] * weight;
          wSum += weight;
        }
      } else if (data.mode === 'radial') {
        const rx = docX - centerDocX;
        const ry = docY - centerDocY;
        const rDist = Math.hypot(rx, ry);
        const maxTheta = (distance / 250) * 0.85 * Math.min(1.25, rDist / (maxDiag * 0.35) + 0.12);
        for (let s = 0; s < samples; s++) {
          const u = samples === 1 ? 0 : s / (samples - 1);
          const t = tMin + (tMax - tMin) * u;
          const theta = maxTheta * t;
          const cTh = Math.cos(theta);
          const sTh = Math.sin(theta);
          const sDocX = centerDocX + rx * cTh - ry * sTh;
          const sDocY = centerDocY + rx * sTh + ry * cTh;
          const weight = 1.0 - Math.abs(u * 2 - 1) * 0.35;
          const c = samplePremulBilinear(
            premul,
            w,
            h,
            (sDocX - offX) / scaleX,
            (sDocY - offY) / scaleY,
            'clamp'
          );
          ar += c[0] * weight;
          ag += c[1] * weight;
          ab += c[2] * weight;
          aa += c[3] * weight;
          wSum += weight;
        }
      } else {
        // Zoom blur around centerDoc
        const rx = docX - centerDocX;
        const ry = docY - centerDocY;
        const zoomSpan = (distance / 250) * 0.55;
        for (let s = 0; s < samples; s++) {
          const u = samples === 1 ? 0 : s / (samples - 1);
          const t = tMin + (tMax - tMin) * u;
          const factor = 1 - zoomSpan * t;
          const sDocX = centerDocX + rx * factor;
          const sDocY = centerDocY + ry * factor;
          const weight = 1.0 - Math.abs(u * 2 - 1) * 0.35;
          const c = samplePremulBilinear(
            premul,
            w,
            h,
            (sDocX - offX) / scaleX,
            (sDocY - offY) / scaleY,
            'clamp'
          );
          ar += c[0] * weight;
          ag += c[1] * weight;
          ab += c[2] * weight;
          aa += c[3] * weight;
          wSum += weight;
        }
      }

      const dp = (y * w + x) * 4;
      const invW = wSum > 0 ? 1 / wSum : 1;
      res[dp] = ar * invW;
      res[dp + 1] = ag * invW;
      res[dp + 2] = ab * invW;
      res[dp + 3] = aa * invW;
    }
  }

  premulFloatToRgba(res, out);
  return out;
}

// ---------- 3. Smart Sharpen ----------

function applySmartSharpenCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: SmartSharpenData
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const amount = Math.max(0, data.amount || 0) / 100;
  if (amount <= 0.001) {
    out.set(src);
    return out;
  }

  const premul = toPremulFloat(src);
  const blurred = separableGaussianPremul(
    premul,
    w,
    h,
    Math.max(0.2, data.radius || 1.2),
    'clamp',
    'balanced'
  );

  const thresh = (data.threshold || 0) / 255;
  const edgeProt = clamp01((data.edgeProtection ?? 45) / 100);
  const haloRed = clamp01((data.haloReduction ?? 40) / 100);
  const noiseGuard = clamp01((data.noiseGuard ?? 25) / 100);

  const lumAt = (px: number, py: number): number => {
    const rx = Math.max(0, Math.min(w - 1, px));
    const ry = Math.max(0, Math.min(h - 1, py));
    const i = (ry * w + rx) * 4;
    const a = src[i + 3] / 255;
    if (a <= 1e-4) return 0;
    return (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const alpha = src[p + 3];
      if (alpha === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const ba = blurred[p + 3];
      const sr = src[p] / 255;
      const sg = src[p + 1] / 255;
      const sb = src[p + 2] / 255;

      const br = ba > 1e-4 ? blurred[p] / ba : sr;
      const bg = ba > 1e-4 ? blurred[p + 1] / ba : sg;
      const bb = ba > 1e-4 ? blurred[p + 2] / ba : sb;

      const lumS = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
      const lumB = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;
      const diffL = lumS - lumB;

      // Local Sobel edge magnitude & micro-noise estimation
      const lN = lumAt(x, y - 1);
      const lS = lumAt(x, y + 1);
      const lW = lumAt(x - 1, y);
      const lE = lumAt(x + 1, y);
      const grad = Math.hypot(lE - lW, lS - lN);

      const minN = Math.min(lumS, lN, lS, lW, lE);
      const maxN = Math.max(lumS, lN, lS, lW, lE);

      const effThresh = thresh + noiseGuard * 0.045;
      const absD = Math.abs(diffL);
      let gain = 0;
      if (absD > effThresh) {
        const ramp = clamp01((absD - effThresh) / Math.max(0.015, effThresh + 0.03));
        const edgeDamp = 1 - edgeProt * clamp01((grad - 0.14) * 3.0) * 0.72;
        gain = amount * ramp * edgeDamp;
      }

      let dr = (sr - br) * gain;
      let dg = (sg - bg) * gain;
      let db = (sb - bb) * gain;

      // Halo reduction: softly compress overshoot past local min/max envelope
      if (haloRed > 0.01) {
        const allowUp = (maxN - lumS) + (1 - haloRed) * 0.35 + 0.03;
        const allowDown = (lumS - minN) + (1 - haloRed) * 0.35 + 0.03;
        const dLum = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
        if (dLum > allowUp && dLum > 1e-5) {
          const s = allowUp / dLum;
          dr *= s;
          dg *= s;
          db *= s;
        } else if (dLum < -allowDown && dLum < -1e-5) {
          const s = allowDown / -dLum;
          dr *= s;
          dg *= s;
          db *= s;
        }
      }

      out[p] = clampByte((sr + dr) * 255);
      out[p + 1] = clampByte((sg + dg) * 255);
      out[p + 2] = clampByte((sb + db) * 255);
      out[p + 3] = alpha;
    }
  }

  return out;
}

// ---------- 4. Reduce Noise (YCbCr Bilateral) ----------

function applyReduceNoiseCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: ReduceNoiseData
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const lumStr = clamp01((data.luminanceStrength || 0) / 100);
  const chrStr = clamp01((data.chromaStrength || 0) / 100);
  if (lumStr <= 0.005 && chrStr <= 0.005) {
    out.set(src);
    return out;
  }

  const detailPres = clamp01((data.detailPreservation ?? 60) / 100);
  const edgePres = clamp01((data.edgePreservation ?? 65) / 100);
  const radius = data.quality === 'high' ? 3 : data.quality === 'balanced' ? 2 : 1;

  // Precompute Y, Cb, Cr planar arrays for clean separation
  const count = w * h;
  const Y = new Float32Array(count);
  const Cb = new Float32Array(count);
  const Cr = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = src[p] / 255;
    const g = src[p + 1] / 255;
    const b = src[p + 2] / 255;
    const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
    Y[i] = yVal;
    Cb[i] = (b - yVal) * 0.564;
    Cr[i] = (r - yVal) * 0.713;
  }

  const sigmaY = Math.max(0.005, (0.02 + lumStr * 0.22) * (1 - edgePres * 0.62));
  const sigmaC = Math.max(0.008, (0.03 + chrStr * 0.34) * (1 - edgePres * 0.35));
  const inv2SigY = 1 / (2 * sigmaY * sigmaY);
  const inv2SigC = 1 / (2 * sigmaC * sigmaC);
  const inv2Spatial = 1 / (2 * Math.max(1, radius * 0.85) ** 2);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const alpha = src[p + 3];
      if (alpha === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const y0 = Y[idx];
      const cb0 = Cb[idx];
      const cr0 = Cr[idx];

      let sumY = 0, wSumY = 0;
      let sumCb = 0, sumCr = 0, wSumC = 0;

      for (let ky = -radius; ky <= radius; ky++) {
        const ny = Math.max(0, Math.min(h - 1, y + ky));
        for (let kx = -radius; kx <= radius; kx++) {
          const nx = Math.max(0, Math.min(w - 1, x + kx));
          const nIdx = ny * w + nx;
          if (src[nIdx * 4 + 3] === 0) continue;

          const sDist2 = kx * kx + ky * ky;
          const ws = Math.exp(-sDist2 * inv2Spatial);
          const dy = Y[nIdx] - y0;
          const dcb = Cb[nIdx] - cb0;
          const dcr = Cr[nIdx] - cr0;

          const wy = ws * Math.exp(-(dy * dy) * inv2SigY);
          const wc = ws * Math.exp(-((dcb * dcb + dcr * dcr + dy * dy * 0.25)) * inv2SigC);

          sumY += Y[nIdx] * wy;
          wSumY += wy;
          sumCb += Cb[nIdx] * wc;
          sumCr += Cr[nIdx] * wc;
          wSumC += wc;
        }
      }

      const denY = wSumY > 0 ? sumY / wSumY : y0;
      const denCb = wSumC > 0 ? sumCb / wSumC : cb0;
      const denCr = wSumC > 0 ? sumCr / wSumC : cr0;

      // Preserve fine detail proportionally
      const finalY = denY * (1 - detailPres * 0.45 * (1 - lumStr * 0.5)) + y0 * (detailPres * 0.45 * (1 - lumStr * 0.5));
      const mixY = lumStr;
      const mixC = chrStr;
      const outY = y0 * (1 - mixY) + finalY * mixY;
      const outCb = cb0 * (1 - mixC) + denCb * mixC;
      const outCr = cr0 * (1 - mixC) + denCr * mixC;

      const r = outY + 1.403 * outCr;
      const b = outY + 1.773 * outCb;
      const g = outY - 0.714 * outCr - 0.344 * outCb;

      out[p] = clampByte(r * 255);
      out[p + 1] = clampByte(g * 255);
      out[p + 2] = clampByte(b * 255);
      out[p + 3] = alpha;
    }
  }

  return out;
}

// ---------- 5. Bloom ----------

function applyBloomCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: BloomData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const intensity = Math.max(0, data.intensity || 0) / 100;
  const mix = clamp01((data.mix ?? 100) / 100);
  if (intensity <= 0.001 || mix <= 0.001) {
    out.set(src);
    return out;
  }

  const thresh = clamp01((data.threshold ?? 62) / 100);
  const soft = Math.max(0.02, clamp01((data.softness ?? 60) / 100) * 0.45);
  const sat = Math.max(0, (data.saturation ?? 110) / 100);
  const [tr, tg, tb] = hexToRgb(data.tintColor || '#ffe3a8');
  const tintR = tr / 255;
  const tintG = tg / 255;
  const tintB = tb / 255;

  const premul = toPremulFloat(src);
  const bright = new Float32Array(premul.length);

  for (let i = 0; i < premul.length; i += 4) {
    const a = premul[i + 3];
    if (a <= 1e-4) continue;
    const r = premul[i] / a;
    const g = premul[i + 1] / a;
    const b = premul[i + 2] / a;
    const lum = Math.max(r, g, b) * 0.55 + (0.2126 * r + 0.7152 * g + 0.0722 * b) * 0.45;
    // Soft knee highlight extraction
    const knee = thresh * soft + 1e-4;
    const rq = clamp01((lum - thresh + knee) / (2 * knee));
    const softContribution = rq * rq * knee;
    const hardContribution = Math.max(0, lum - thresh);
    const weight = Math.max(hardContribution, softContribution) / Math.max(1e-4, lum);

    let br = r * weight;
    let bg = g * weight;
    let bb = b * weight;

    const bLum = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;
    br = Math.max(0, bLum + (br - bLum) * sat);
    bg = Math.max(0, bLum + (bg - bLum) * sat);
    bb = Math.max(0, bLum + (bb - bLum) * sat);

    if (data.tintEnabled) {
      br *= tintR;
      bg *= tintG;
      bb *= tintB;
    }

    bright[i] = br * a;
    bright[i + 1] = bg * a;
    bright[i + 2] = bb * a;
    bright[i + 3] = a * clamp01(weight * 1.4);
  }

  const scale = coord?.scaleX ? 1 / coord.scaleX : 1;
  const rPx = Math.max(1, (data.radius || 28) * scale);
  // Multi-resolution pyramid simulation: tight + wide bloom pass
  const tight = separableGaussianPremul(bright, w, h, Math.max(1, rPx * 0.35), 'transparent', 'fast');
  const wide = separableGaussianPremul(bright, w, h, rPx, 'transparent', 'fast');

  const res = new Float32Array(premul.length);
  for (let i = 0; i < premul.length; i += 4) {
    const glowR = (tight[i] * 0.45 + wide[i] * 0.85) * intensity;
    const glowG = (tight[i + 1] * 0.45 + wide[i + 1] * 0.85) * intensity;
    const glowB = (tight[i + 2] * 0.45 + wide[i + 2] * 0.85) * intensity;
    const glowA = (tight[i + 3] * 0.45 + wide[i + 3] * 0.85) * intensity;

    // Soft highlight compression to avoid harsh RGB clipping
    const compR = premul[i] + glowR;
    const compG = premul[i + 1] + glowG;
    const compB = premul[i + 2] + glowB;

    const outA = Math.max(premul[i + 3], clamp01(premul[i + 3] + glowA * (1 - premul[i + 3])));
    const softR = compR / (1 + Math.max(0, compR - 0.85) * 0.65);
    const softG = compG / (1 + Math.max(0, compG - 0.85) * 0.65);
    const softB = compB / (1 + Math.max(0, compB - 0.85) * 0.65);

    res[i] = premul[i] * (1 - mix) + softR * mix;
    res[i + 1] = premul[i + 1] * (1 - mix) + softG * mix;
    res[i + 2] = premul[i + 2] * (1 - mix) + softB * mix;
    res[i + 3] = premul[i + 3] * (1 - mix) + outA * mix;
  }

  premulFloatToRgba(res, out);
  return out;
}

// ---------- 6. Mosaic / Pixelate (Document-Space Stable) ----------

function cubeHexRound(qx: number, qy: number): [number, number] {
  const x = qx;
  const z = qy;
  const y = -x - z;
  let rx = Math.round(x);
  let ry = Math.round(y);
  let rz = Math.round(z);
  const dx = Math.abs(rx - x);
  const dy = Math.abs(ry - y);
  const dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return [rx, rz];
}

function applyMosaicCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: MosaicData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const premul = toPremulFloat(src);
  const res = new Float32Array(premul.length);

  const offX = coord?.offsetX || 0;
  const offY = coord?.offsetY || 0;
  const scaleX = coord?.scaleX ?? 1;
  const scaleY = coord?.scaleY ?? 1;

  const cellW = Math.max(2, data.cellSize || 16) * (data.mode === 'rectangle' ? Math.max(0.25, data.aspectRatio || 1) : 1);
  const cellH = Math.max(2, data.cellSize || 16);
  const rad = ((data.rotation || 0) * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const docCenterX = (coord?.docWidth || w) * 0.5;
  const docCenterY = (coord?.docHeight || h) * 0.5;

  const sampleDoc = (dX: number, dY: number) =>
    samplePremulBilinear(
      premul,
      w,
      h,
      (dX - offX) / scaleX,
      (dY - offY) / scaleY,
      'clamp'
    );

  const SQRT3 = Math.sqrt(3);

  for (let y = 0; y < h; y++) {
    const docY = offY + y * scaleY;
    for (let x = 0; x < w; x++) {
      const docX = offX + x * scaleX;
      // Rotate around doc center + apply grid offset in rotated document coordinates
      const rx = docX - docCenterX;
      const ry = docY - docCenterY;
      const gx = rx * cosR + ry * sinR - (data.offsetX || 0);
      const gy = -rx * sinR + ry * cosR - (data.offsetY || 0);

      let centerGx = 0;
      let centerGy = 0;
      if (data.mode === 'hexagon') {
        const size = Math.max(2, cellH * 0.58);
        const q = ((SQRT3 / 3) * gx - (1 / 3) * gy) / size;
        const r = ((2 / 3) * gy) / size;
        const [hq, hr] = cubeHexRound(q, r);
        centerGx = size * (SQRT3 * hq + (SQRT3 / 2) * hr);
        centerGy = size * (1.5 * hr);
      } else {
        centerGx = (Math.floor(gx / cellW) + 0.5) * cellW;
        centerGy = (Math.floor(gy / cellH) + 0.5) * cellH;
      }

      const unrot = (lx: number, ly: number): [number, number] => {
        const sx = lx + (data.offsetX || 0);
        const sy = ly + (data.offsetY || 0);
        return [
          docCenterX + sx * cosR - sy * sinR,
          docCenterY + sx * sinR + sy * cosR,
        ];
      };

      let c: [number, number, number, number];
      if (data.sampling === 'center') {
        const [cdx, cdy] = unrot(centerGx, centerGy);
        c = sampleDoc(cdx, cdy);
      } else {
        // 5-tap cell average in document coordinates
        const offsets: Array<[number, number]> = [
          [0, 0],
          [-cellW * 0.28, -cellH * 0.28],
          [cellW * 0.28, -cellH * 0.28],
          [-cellW * 0.28, cellH * 0.28],
          [cellW * 0.28, cellH * 0.28],
        ];
        let ar = 0, ag = 0, ab = 0, aa = 0;
        for (const [ox, oy] of offsets) {
          const [sdx, sdy] = unrot(centerGx + ox, centerGy + oy);
          const sc = sampleDoc(sdx, sdy);
          ar += sc[0];
          ag += sc[1];
          ab += sc[2];
          aa += sc[3];
        }
        c = [ar * 0.2, ag * 0.2, ab * 0.2, aa * 0.2];
      }

      const dp = (y * w + x) * 4;
      res[dp] = c[0];
      res[dp + 1] = c[1];
      res[dp + 2] = c[2];
      res[dp + 3] = c[3];
    }
  }

  premulFloatToRgba(res, out);
  return out;
}

// ---------- 7. Halftone (Document-Space Stable) ----------

function halftoneCoverage(
  docX: number,
  docY: number,
  pitch: number,
  angleDeg: number,
  intensity01: number,
  mode: 'circle' | 'line' | 'pen' | 'square',
  softness01: number
): number {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const u = (docX * c + docY * s) / pitch;
  const v = (-docX * s + docY * c) / pitch;
  const fu = u - Math.floor(u) - 0.5;
  const fv = v - Math.floor(v) - 0.5;

  let dist = 0;
  let maxRadius = 0.7;
  if (mode === 'pen') {
    // Stagger short strokes along the pen direction in document coordinates.
    const row = Math.floor(v * 3);
    const cell = Math.floor(u + row * 0.37);
    const hash = Math.imul(row, 1597334677) ^ Math.imul(cell, 3812015801);
    const threshold = (Math.imul(hash ^ (hash >>> 16), 2246822519) >>> 0) / 4294967296;
    return clamp01((intensity01 - threshold) / (0.05 + softness01 * 0.45) + 0.5);
  }
  if (mode === 'line') {
    dist = Math.abs(fv);
    maxRadius = 0.5;
  } else if (mode === 'square') {
    dist = Math.max(Math.abs(fu), Math.abs(fv));
    maxRadius = 0.5;
  } else {
    dist = Math.hypot(fu, fv);
    maxRadius = 0.7071;
  }

  const targetR = Math.sqrt(clamp01(intensity01)) * maxRadius;
  const aa = Math.max(0.025, softness01 * 0.22 + 1.0 / pitch);
  // smoothstep coverage: 1 inside dot, 0 outside
  const t = clamp01((targetR - dist + aa * 0.5) / aa);
  return t * t * (3 - 2 * t);
}

function applyHalftoneCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: HalftoneData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const offX = coord?.offsetX || 0;
  const offY = coord?.offsetY || 0;
  const scaleX = coord?.scaleX ?? 1;
  const scaleY = coord?.scaleY ?? 1;

  const pitch = Math.max(2, (data.dotSize || 10) / Math.max(0.2, data.frequency || 1));
  const contrastFactor = Math.pow(1 + (data.contrast || 0) / 100, 1.5);
  const soft01 = clamp01((data.shapeSoftness ?? 12) / 100);
  const sep = clamp01((data.channelSeparation ?? 100) / 100);

  const [ir, ig, ib] = hexToRgb(data.inkColor || '#111111');
  const [pr, pg, pb] = hexToRgb(data.paperColor || '#f8f6f0');
  const ink = [ir / 255, ig / 255, ib / 255];
  const paper = [pr / 255, pg / 255, pb / 255];

  const applyContrast = (v: number) => clamp01((v - 0.5) * contrastFactor + 0.5);

  for (let y = 0; y < h; y++) {
    const docY = offY + y * scaleY;
    for (let x = 0; x < w; x++) {
      const docX = offX + x * scaleX;
      const p = (y * w + x) * 4;
      const alpha = src[p + 3];
      if (alpha === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const r = src[p] / 255;
      const g = src[p + 1] / 255;
      const b = src[p + 2] / 255;

      let outR = r, outG = g, outB = b;

      if (data.mode === 'cmyk') {
        // Graphic CMYK simulation (explicitly not ICC pre-press print separation)
        const kRaw = 1 - Math.max(r, g, b);
        const invK = 1 - kRaw > 1e-4 ? 1 / (1 - kRaw) : 0;
        const cRaw = clamp01((1 - r - kRaw) * invK);
        const mRaw = clamp01((1 - g - kRaw) * invK);
        const yRaw = clamp01((1 - b - kRaw) * invK);

        const covC = halftoneCoverage(docX, docY, pitch, data.cmykAngles.c, applyContrast(cRaw), 'circle', soft01);
        const covM = halftoneCoverage(docX, docY, pitch, data.cmykAngles.m, applyContrast(mRaw), 'circle', soft01);
        const covY = halftoneCoverage(docX, docY, pitch, data.cmykAngles.y, applyContrast(yRaw), 'circle', soft01);
        const covK = halftoneCoverage(docX, docY, pitch, data.cmykAngles.k, applyContrast(kRaw), 'circle', soft01);

        const subR = paper[0] * (1 - covC * 0.92 * sep) * (1 - covM * 0.14 * sep) * (1 - covK);
        const subG = paper[1] * (1 - covM * 0.92 * sep) * (1 - covC * 0.16 * sep) * (1 - covK);
        const subB = paper[2] * (1 - covY * 0.92 * sep) * (1 - covM * 0.12 * sep) * (1 - covK);

        outR = r * (1 - sep) + subR * sep;
        outG = g * (1 - sep) + subG * sep;
        outB = b * (1 - sep) + subB * sep;
      } else {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const darkness = applyContrast(1 - lum);
        const cov = halftoneCoverage(
          docX,
          docY,
          pitch,
          data.angle,
          darkness,
          data.mode,
          soft01
        );
        if (data.preserveSourceColor) {
          outR = paper[0] * (1 - cov) + r * cov;
          outG = paper[1] * (1 - cov) + g * cov;
          outB = paper[2] * (1 - cov) + b * cov;
        } else {
          outR = paper[0] * (1 - cov) + ink[0] * cov;
          outG = paper[1] * (1 - cov) + ink[1] * cov;
          outB = paper[2] * (1 - cov) + ink[2] * cov;
        }
      }

      out[p] = clampByte(outR * 255);
      out[p + 1] = clampByte(outG * 255);
      out[p + 2] = clampByte(outB * 255);
      out[p + 3] = alpha;
    }
  }

  return out;
}

// ---------- 8. Liquify ----------

function applyLiquifyCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  data: LiquifyData,
  coord?: FilterCoordContext,
  liveField?: LiquifyFieldState | null
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const meshIntensity = clamp01((data.meshIntensity ?? 100) / 100);
  if (meshIntensity <= 0.001 || (!liveField && !data.encodedFieldBase64)) {
    out.set(src);
    return out;
  }

  const field =
    liveField ??
    decodeLiquifyFieldFromBase64(
      data.gridWidth,
      data.gridHeight,
      data.maxDisplacementPx,
      data.encodedFieldBase64,
      data.encodedFreezeBase64
    );

  const premul = toPremulFloat(src);
  const res = new Float32Array(premul.length);

  const docW = Math.max(1, coord?.docWidth || w);
  const docH = Math.max(1, coord?.docHeight || h);
  const offX = coord?.offsetX || 0;
  const offY = coord?.offsetY || 0;
  const scaleX = coord?.scaleX ?? 1;
  const scaleY = coord?.scaleY ?? 1;
  const edge = data.edgeMode === 'transparent' ? 'transparent' : 'clamp';

  for (let y = 0; y < h; y++) {
    const docY = offY + y * scaleY;
    const v01 = docY / docH;
    for (let x = 0; x < w; x++) {
      const docX = offX + x * scaleX;
      const u01 = docX / docW;
      const disp = sampleLiquifyDisplacement(field, u01, v01);
      const sx = x - (disp.dx * meshIntensity) / scaleX;
      const sy = y - (disp.dy * meshIntensity) / scaleY;
      const c = samplePremulBilinear(premul, w, h, sx, sy, edge);
      const dp = (y * w + x) * 4;
      res[dp] = c[0];
      res[dp + 1] = c[1];
      res[dp + 2] = c[2];
      res[dp + 3] = c[3];
    }
  }

  premulFloatToRgba(res, out);
  return out;
}

// ---------- Unified CPU Dispatcher ----------

export function applyProfessionalFilterCpu(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  filter: ProfessionalFilterData,
  coord?: FilterCoordContext,
  liveLiquifyField?: LiquifyFieldState | null,
  extraOptions?: CpuFilterExtraOptions
): Uint8ClampedArray {
  switch (filter.type) {
    case 'camera-raw': {
      const { before, after } = rawSteps(filter);
      const run = (src: Uint8ClampedArray, step: ProfessionalFilterData) =>
        applyProfessionalFilterCpu(src, width, height, step, coord);
      const src = before.reduce(run, srcRgba);
      const blur = (radius: number) => run(src, { type: 'gaussian-blur', radius, intensity: 100, edgeMode: 'clamp', quality: 'balanced' });
      const color = renderRawColor(src, width, height, filter, filter.texture ? blur(2) : src, filter.clarity ? blur(12) : src, coord);
      if (filter.lensProfile && (filter.lensProfile.amount || filter.lensProfile.lcp?.vignette || filter.lensProfile.lcp?.chromatic)) {
        const w = coord?.docWidth ?? width, h = coord?.docHeight ?? height;
        const sx = coord?.scaleX ?? 1, sy = coord?.scaleY ?? 1;
        const lens = lensMapping(filter.lensProfile, w, h);
        const premul = toPremulFloat(color);
        const result = new Float32Array(premul.length);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const u = ((x + .5) * sx + (coord?.offsetX ?? 0)) / w;
          const v = ((y + .5) * sy + (coord?.offsetY ?? 0)) / h;
          const pt = lens.source(u, v);
          const pixel = samplePremulBilinear(premul, width, height,
            x + (pt.x - u) * w / sx, y + (pt.y - v) * h / sy, 'clamp');
          if (lens.lcp && pixel[3] > 0 && u >= 0 && u <= 1 && v >= 0 && v <= 1) {
            if (lens.lcp.strength) for (const band of [0, 2] as const) {
              const at = lens.lcp.shift(pt.x, pt.y, band);
              const rgb = samplePremulBilinear(premul, width, height,
                x + (at.x - u) * w / sx, y + (at.y - v) * h / sy, 'clamp');
              if (rgb[3] > 0) pixel[band] = rgb[band] * pixel[3] / rgb[3];
            }
            const gain = lens.gain(pt.x, pt.y);
            if (gain !== 1) for (let i = 0; i < 3; i++)
              pixel[i] = linearToSrgb(srgbToLinear(pixel[i] / pixel[3]) * gain) * pixel[3];
          }
          result.set(pixel, (y * width + x) * 4);
        }
        premulFloatToRgba(result, color);
      }
      return after.reduce(run, color);
    }
    case 'field-blur': {
      const max = Math.max(...filter.pins.map(p => p.radius));
      if (!(max > 0)) return srcRgba.slice();
      const original = toPremulFloat(srcRgba);
      const sx = coord?.scaleX ?? 1, sy = coord?.scaleY ?? sx;
      const blur = (r: number) => separableGaussianPremul(original, width, height, r / sx, 'clamp', r / sx > 26 ? 'fast' : 'high');
      const mid = blur(max * 0.3), full = blur(max);
      const points = filter.pins.map(p => ({
        x: p.x * (coord?.docWidth ?? width), y: p.y * (coord?.docHeight ?? height), t: p.radius / max,
      }));
      // Inverse distance weighting in document space keeps cropped export bands aligned.
      for (let y = 0; y < height; y++) {
        const py = (coord?.offsetY ?? 0) + (y + 0.5) * sy;
        for (let x = 0; x < width; x++) {
          const px = (coord?.offsetX ?? 0) + (x + 0.5) * sx;
          let weights = 0, sum = 0;
          for (const p of points) {
            const weight = 1 / Math.max(0.0001, (px - p.x) ** 2 + (py - p.y) ** 2) ** 2;
            weights += weight;
            sum += weight * p.t;
          }
          const t = sum / weights;
          const a = t < 0.3 ? original : mid, b = t < 0.3 ? mid : full;
          const f = t < 0.3 ? t / 0.3 : (t - 0.3) / 0.7;
          const i = (y * width + x) * 4;
          for (let k = i; k < i + 4; k++) original[k] = a[k] + f * (b[k] - a[k]);
        }
      }
      const result = new Uint8ClampedArray(srcRgba.length);
      premulFloatToRgba(original, result);
      return result;
    }
    case 'gaussian-blur':
      return applyGaussianBlurCpu(srcRgba, width, height, filter, coord);
    case 'motion-blur':
      return applyMotionBlurCpu(srcRgba, width, height, filter, coord);
    case 'smart-sharpen':
      return applySmartSharpenCpu(srcRgba, width, height, filter);
    case 'median': {
      const r = Math.min(8, Math.round(filter.radius / (coord?.scaleX || 1)));
      const result = new Uint8ClampedArray(srcRgba);
      if (r <= 0) return result;
      // Slide a histogram along each scanline. A coarse index limits lookup to 32 bins.
      const counts = new Uint16Array(256);
      const blocks = new Uint16Array(16);
      const middle = ((2*r + 1) ** 2) >> 1;
      for (let y = 0; y < height; y++) for (let c = 0; c < 4; c++) {
        counts.fill(0);
        blocks.fill(0);
        const column = (x: number, delta: number) => {
          const offset = 4 * Math.max(0, Math.min(width - 1, x)) + c;
          for (let j = y - r; j <= y + r; j++) {
            const v = srcRgba[4 * width * Math.max(0, Math.min(height - 1, j)) + offset];
            counts[v] += delta;
            blocks[v >> 4] += delta;
          }
        };
        for (let x = -r; x < r; x++) column(x, 1);
        for (let x = 0; x < width; x++) {
          column(x + r, 1);
          let k = middle, block = 0;
          while (k >= blocks[block]) k -= blocks[block++];
          let value = block << 4;
          while (k >= counts[value]) k -= counts[value++];
          result[4 * (y * width + x) + c] = value;
          column(x - r, -1);
        }
      }
      return result;
    }
    case 'reduce-noise':
      return applyReduceNoiseCpu(srcRgba, width, height, filter);
    case 'bloom':
      return applyBloomCpu(srcRgba, width, height, filter, coord);
    case 'mosaic':
      return applyMosaicCpu(srcRgba, width, height, filter, coord);
    case 'halftone':
      return applyHalftoneCpu(srcRgba, width, height, filter, coord);
    case 'liquify':
      return applyLiquifyCpu(srcRgba, width, height, filter, coord, liveLiquifyField);
    case 'normal-map':
    case 'height-map':
    case 'roughness-map':
    case 'ambient-occlusion':
    case 'curvature-map':
    case 'seamless-texture':
    case 'channel-packing':
      return evaluatePbrFilter(
        {
          width,
          height,
          rgba: srcRgba,
          u16: extraOptions?.u16,
          u16Channels: extraOptions?.u16Channels,
          maskAlpha: extraOptions?.maskAlpha,
        },
        filter,
        {
          layerResolver: extraOptions?.layerResolver,
          includeVisualPreview: extraOptions?.includeVisualPreview ?? false,
        }
      ).rgba;
    default:
      if (isStage15CreativeFilterType(filter.type)) {
        return applyCreativeFilterCpu(srcRgba, width, height, filter, coord, {
          layerResolver: extraOptions?.layerResolver,
          backdropRgba: extraOptions?.backdropRgba,
        });
      }
      return new Uint8ClampedArray(srcRgba);
  }
}
