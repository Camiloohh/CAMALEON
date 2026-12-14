import type {
  ChannelPackResample,
  ChannelPackingData,
  ChannelRouteConfig,
} from '../filters/types';
import type { PbrSourceImage } from './types';
import { clamp01, clampByte, clampU16, extractScalarField } from './sampling';

export interface ChannelPackingResult {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  u16: Uint16Array;
}

function cubicWeight(x: number): number {
  const ax = Math.abs(x);
  if (ax <= 1) return (1.5 * ax - 2.5) * ax * ax + 1;
  if (ax < 2) return ((-0.5 * ax + 2.5) * ax - 4) * ax + 2;
  return 0;
}

function resampleScalarAt(
  scalar: Float32Array,
  srcW: number,
  srcH: number,
  u01: number,
  v01: number,
  mode: ChannelPackResample
): number {
  const fx = clamp01(u01) * (srcW - 1);
  const fy = clamp01(v01) * (srcH - 1);
  if (mode === 'nearest') {
    const ix = Math.max(0, Math.min(srcW - 1, Math.round(fx)));
    const iy = Math.max(0, Math.min(srcH - 1, Math.round(fy)));
    return scalar[iy * srcW + ix];
  }

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);

  if (mode === 'bilinear') {
    const x1 = Math.min(srcW - 1, x0 + 1);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const s00 = scalar[y0 * srcW + x0];
    const s10 = scalar[y0 * srcW + x1];
    const s01 = scalar[y1 * srcW + x0];
    const s11 = scalar[y1 * srcW + x1];
    return (s00 * (1 - tx) + s10 * tx) * (1 - ty) + (s01 * (1 - tx) + s11 * tx) * ty;
  }

  // Bicubic Catmull-Rom
  const tx = fx - x0;
  const ty = fy - y0;
  let sum = 0;
  let wSum = 0;
  for (let j = -1; j <= 2; j++) {
    const sy = Math.max(0, Math.min(srcH - 1, y0 + j));
    const wy = cubicWeight(ty - j);
    for (let i = -1; i <= 2; i++) {
      const sx = Math.max(0, Math.min(srcW - 1, x0 + i));
      const wx = cubicWeight(tx - i);
      const w = wx * wy;
      sum += scalar[sy * srcW + sx] * w;
      wSum += w;
    }
  }
  return wSum > 1e-6 ? clamp01(sum / wSum) : scalar[y0 * srcW + x0];
}

function buildRouteScalarField(
  route: ChannelRouteConfig,
  selfSrc: PbrSourceImage,
  layerResolver?: (layerId: string) => PbrSourceImage | null | undefined
): { scalar: Float32Array; w: number; h: number } | null {
  if (route.kind === 'constant') {
    return null;
  }

  const targetSrc =
    route.kind === 'self' || !route.layerId
      ? selfSrc
      : layerResolver?.(route.layerId) ?? selfSrc;

  if (route.kind === 'mask' && targetSrc.maskAlpha) {
    const count = targetSrc.width * targetSrc.height;
    const out = new Float32Array(count);
    const inv = 1 / 255;
    for (let i = 0; i < count; i++) {
      out[i] = targetSrc.maskAlpha[i] * inv;
    }
    return { scalar: out, w: targetSrc.width, h: targetSrc.height };
  }

  return {
    scalar: extractScalarField(targetSrc, route.sourceChannel),
    w: targetSrc.width,
    h: targetSrc.height,
  };
}

function evaluateChannelArray(
  route: ChannelRouteConfig,
  selfSrc: PbrSourceImage,
  outW: number,
  outH: number,
  resampleMode: ChannelPackResample,
  layerResolver?: (layerId: string) => PbrSourceImage | null | undefined
): Float32Array {
  const count = outW * outH;
  const out = new Float32Array(count);
  const minOut = Math.max(0, Math.min(0.99, route.minOut ?? 0));
  const maxOut = Math.max(minOut + 0.01, Math.min(1, route.maxOut ?? 1));
  const span = maxOut - minOut;

  if (route.kind === 'constant') {
    let val = clamp01(route.constantValue ?? 0);
    if (route.invert) val = 1 - val;
    val = clamp01(minOut + val * span);
    out.fill(val);
    return out;
  }

  const srcData = buildRouteScalarField(route, selfSrc, layerResolver);
  if (!srcData) {
    out.fill(0);
    return out;
  }

  const sameRes = srcData.w === outW && srcData.h === outH;
  for (let y = 0; y < outH; y++) {
    const v01 = outH > 1 ? y / (outH - 1) : 0;
    for (let x = 0; x < outW; x++) {
      const idx = y * outW + x;
      let val = sameRes
        ? srcData.scalar[idx]
        : resampleScalarAt(
            srcData.scalar,
            srcData.w,
            srcData.h,
            outW > 1 ? x / (outW - 1) : 0,
            v01,
            resampleMode
          );
      if (route.invert) val = 1 - val;
      out[idx] = clamp01(minOut + val * span);
    }
  }
  return out;
}

/**
 * Exact linear Channel Packing (ORM, RMA, Unreal, Unity, Custom).
 * Strictly operates in linear numeric space with ZERO sRGB/ICC remapping.
 */
export function generateChannelPackedMap(
  selfSrc: PbrSourceImage,
  params: ChannelPackingData,
  options?: {
    layerResolver?: (layerId: string) => PbrSourceImage | null | undefined;
    includeVisualPreview?: boolean;
  }
): ChannelPackingResult {
  const { width, height } = selfSrc;
  const count = width * height;

  const rArr = evaluateChannelArray(params.r, selfSrc, width, height, params.resampleMode, options?.layerResolver);
  const gArr = evaluateChannelArray(params.g, selfSrc, width, height, params.resampleMode, options?.layerResolver);
  const bArr = evaluateChannelArray(params.b, selfSrc, width, height, params.resampleMode, options?.layerResolver);
  const aArr = evaluateChannelArray(params.a, selfSrc, width, height, params.resampleMode, options?.layerResolver);

  const rgba = new Uint8ClampedArray(count * 4);
  const u16 = new Uint16Array(count * 4);

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r8 = clampByte(rArr[i] * 255);
    const g8 = clampByte(gArr[i] * 255);
    const b8 = clampByte(bArr[i] * 255);
    const a8 = clampByte(aArr[i] * 255);

    rgba[p] = r8;
    rgba[p + 1] = g8;
    rgba[p + 2] = b8;
    rgba[p + 3] = a8;

    if (params.bitDepth === 16) {
      u16[p] = clampU16(rArr[i] * 65535);
      u16[p + 1] = clampU16(gArr[i] * 65535);
      u16[p + 2] = clampU16(bArr[i] * 65535);
      u16[p + 3] = clampU16(aArr[i] * 65535);
    } else {
      u16[p] = r8 * 257;
      u16[p + 1] = g8 * 257;
      u16[p + 2] = b8 * 257;
      u16[p + 3] = a8 * 257;
    }
  }

  if (options?.includeVisualPreview && params.previewChannel && params.previewChannel !== 'rgba') {
    const preview = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i++) {
      const p = i * 4;
      if (params.previewChannel === 'rgb') {
        preview[p] = rgba[p];
        preview[p + 1] = rgba[p + 1];
        preview[p + 2] = rgba[p + 2];
        preview[p + 3] = 255;
      } else {
        const ch =
          params.previewChannel === 'r'
            ? rgba[p]
            : params.previewChannel === 'g'
            ? rgba[p + 1]
            : params.previewChannel === 'b'
            ? rgba[p + 2]
            : rgba[p + 3];
        preview[p] = ch;
        preview[p + 1] = ch;
        preview[p + 2] = ch;
        preview[p + 3] = 255;
      }
    }
    return { width, height, rgba: preview, u16 };
  }

  return { width, height, rgba, u16 };
}
