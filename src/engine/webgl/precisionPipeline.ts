/**
 * Linear 16-bit / 32-bit Float GPU Pipeline helpers (RGBA16F / RGBA32F detection + IEEE-754 float16).
 */

export type FboPrecision = '8u' | '16f';

export interface GpuPrecisionSupport {
  supportsRGBA16F: boolean;
  supportsRGBA32F: boolean;
  supportsHalfFloatLinear: boolean;
  preferredPrecision: FboPrecision;
}

export function probeWebGL2PrecisionSupport(gl: WebGL2RenderingContext | null): GpuPrecisionSupport {
  if (!gl) {
    return {
      supportsRGBA16F: false,
      supportsRGBA32F: false,
      supportsHalfFloatLinear: false,
      preferredPrecision: '8u',
    };
  }
  let colorBufFloat = false;
  let colorBufHalfFloat = false;
  let halfFloatLinear = false;
  try {
    colorBufFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));
    colorBufHalfFloat = Boolean(gl.getExtension('EXT_color_buffer_half_float'));
    halfFloatLinear = Boolean(gl.getExtension('OES_texture_half_float_linear'));
  } catch {
    colorBufFloat = false;
    colorBufHalfFloat = false;
  }

  const supportsRGBA16F = colorBufFloat || colorBufHalfFloat;
  return {
    supportsRGBA16F,
    supportsRGBA32F: colorBufFloat,
    supportsHalfFloatLinear: halfFloatLinear || supportsRGBA16F,
    preferredPrecision: supportsRGBA16F ? '16f' : '8u',
  };
}

export function resolveActiveFboPrecision(
  support: GpuPrecisionSupport,
  prefer16f: boolean
): FboPrecision {
  return prefer16f && support.supportsRGBA16F ? '16f' : '8u';
}

export function getBytesPerChannelForPrecision(precision: FboPrecision): number {
  return precision === '16f' ? 2 : 1;
}

export function computeFboByteSize(
  width: number,
  height: number,
  channels: 1 | 4 = 4,
  precision: FboPrecision = '8u'
): number {
  return Math.max(0, width) * Math.max(0, height) * channels * getBytesPerChannelForPrecision(precision);
}

/**
 * Exact sRGB -> Linear float transfer (IEC 61966-2-1).
 */
export function srgbToLinear(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/**
 * Exact Linear -> sRGB float transfer (IEC 61966-2-1).
 */
export function linearToSrgb(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

const F32_BUF = new Float32Array(1);
const U32_VIEW = new Uint32Array(F32_BUF.buffer);

/**
 * Encodes an IEEE-754 float32 into an IEEE-754 binary16 (half float) uint16.
 */
export function float32ToFloat16(value: number): number {
  F32_BUF[0] = value;
  const x = U32_VIEW[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = ((x >>> 23) & 0xff) - 127 + 15;
  let mant = x & 0x007fffff;

  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x00800000) >>> (1 - exp);
    if (mant & 0x00001000) mant += 0x00002000;
    return sign | (mant >>> 13);
  }
  if (exp >= 31) {
    if (((x >>> 23) & 0xff) === 0xff && mant !== 0) {
      return sign | 0x7e00; // quiet NaN
    }
    return sign | 0x7c00; // +/- Infinity
  }
  if (mant & 0x00001000) {
    mant += 0x00002000;
    if (mant & 0x00800000) {
      mant = 0;
      exp += 1;
      if (exp >= 31) return sign | 0x7c00;
    }
  }
  return sign | (exp << 10) | (mant >>> 13);
}

/**
 * Decodes an IEEE-754 binary16 (half float) uint16 into a JS float32 number.
 */
export function float16ToFloat32(half: number): number {
  const s = (half & 0x8000) >> 15;
  const e = (half & 0x7c00) >> 10;
  const f = half & 0x03ff;

  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 31) {
    return f ? NaN : (s ? -Infinity : Infinity);
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}
