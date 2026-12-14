import type { RoughnessMapData } from '../filters/types';
import type { PbrSourceImage } from './types';
import {
  bilateralDenoiseScalar,
  clamp01,
  clampByte,
  extractScalarField,
  scalarFieldToOutputs,
  separableGaussianScalar,
} from './sampling';

export interface RoughnessMapResult {
  width: number;
  height: number;
  scalar: Float32Array;
  u16: Uint16Array;
  rgba: Uint8ClampedArray;
}

/**
 * Artistic Roughness / Glossiness Map estimator from local surface texture variance,
 * micro-contrast, and luminance modulation.
 * Convention: Roughness (white = rough/1.0, black = smooth/0.0); Glossiness is exact inverse (1 - R).
 */
export function generateRoughnessMap(
  src: PbrSourceImage,
  params: RoughnessMapData,
  options?: { includeVisualPreview?: boolean }
): RoughnessMapResult {
  const { width, height } = src;
  const count = width * height;

  let base = extractScalarField(src, 'luminance');

  const noiseRed = clamp01((params.noiseReduction ?? 0) / 100);
  if (noiseRed > 0.01) {
    base = bilateralDenoiseScalar(base, width, height, noiseRed, 'clamp');
  }

  // Local micro-variance estimate via gradient + high-pass magnitude
  const smoothedForVar = separableGaussianScalar(base, width, height, 2.2, 'clamp');
  const localVar = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const idx = y * width + x;
      const gx = base[y * width + xp] - base[y * width + xm];
      const gy = base[yp * width + x] - base[ym * width + x];
      const grad = Math.hypot(gx, gy);
      const hp = Math.abs(base[idx] - smoothedForVar[idx]);
      localVar[idx] = clamp01(grad * 1.8 + hp * 2.6);
    }
  }

  const varBlurred = separableGaussianScalar(localVar, width, height, 1.5, 'clamp');
  const detailBoost = clamp01((params.detailStrength ?? 50) / 100);
  const varWeight = clamp01((params.varianceWeight ?? 55) / 100);
  const targetMean = clamp01((params.baseRoughness ?? 55) / 100);

  let field: Float32Array = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Combine base brightness variation with local micro-surface roughness estimate
    const lumOffset = (base[i] - 0.5) * 0.55;
    const micro = varBlurred[i] * detailBoost + localVar[i] * (detailBoost * 0.45);
    const roughEst = targetMean + lumOffset * (1 - varWeight * 0.5) + (micro - 0.18) * varWeight * 0.85;
    field[i] = clamp01(roughEst);
  }

  if ((params.smoothing ?? 0) > 0.15) {
    field = separableGaussianScalar(field, width, height, params.smoothing, 'clamp');
  }

  const minL = Math.max(0, Math.min(0.98, params.minLevel ?? 0));
  const maxL = Math.max(minL + 0.01, Math.min(1, params.maxLevel ?? 1));
  const span = maxL - minL;
  const contrastFactor = Math.pow(1 + (params.contrast ?? 0) / 100, 1.45);

  for (let i = 0; i < count; i++) {
    let v = clamp01(field[i]);
    if (Math.abs(contrastFactor - 1) > 1e-3) {
      v = clamp01((v - 0.5) * contrastFactor + 0.5);
    }
    v = clamp01(minL + v * span);
    if (params.invert) v = 1 - v;
    if (params.outputMode === 'glossiness') v = 1 - v;
    field[i] = v;
  }

  const { rgba: exportRgba, u16 } = scalarFieldToOutputs(
    field,
    src.rgba,
    width,
    height,
    params.bitDepth === 16 ? 16 : 8,
    false
  );

  if (options?.includeVisualPreview && params.specularPreviewEnabled) {
    const preview = renderRoughnessSpecularPreview(
      base,
      field,
      width,
      height,
      params.outputMode === 'glossiness',
      params.lightAzimuthDeg ?? -40,
      params.lightElevationDeg ?? 50
    );
    return { width, height, scalar: field, u16, rgba: preview };
  }

  return { width, height, scalar: field, u16, rgba: exportRgba };
}

function renderRoughnessSpecularPreview(
  heightBase: Float32Array,
  mapField: Float32Array,
  width: number,
  height: number,
  isGlossiness: boolean,
  azimuthDeg: number,
  elevationDeg: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (Math.max(5, Math.min(89, elevationDeg)) * Math.PI) / 180;
  const lx = Math.cos(el) * Math.cos(az);
  const ly = Math.cos(el) * Math.sin(az);
  const lz = Math.sin(el);
  const hLen = Math.hypot(lx, ly, lz + 1) || 1;
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;

  for (let y = 0; y < height; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const idx = y * width + x;
      const dx = (heightBase[y * width + xp] - heightBase[y * width + xm]) * 2.5;
      const dy = (heightBase[yp * width + x] - heightBase[ym * width + x]) * 2.5;
      const nLen = Math.hypot(-dx, -dy, 1.0) || 1;
      const nx = -dx / nLen;
      const ny = -dy / nLen;
      const nz = 1.0 / nLen;

      const rough = isGlossiness ? 1 - mapField[idx] : mapField[idx];
      const clampedR = Math.max(0.05, Math.min(1, rough));
      const shininess = Math.pow(2, (1 - clampedR) * 8 + 1);
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
      const specEnergy = Math.pow(ndoth, shininess) * (1.2 - clampedR * 0.95);
      const diff = (0.14 + 0.42 * ndotl) * (0.55 + 0.45 * clampedR);
      const c = clampByte((diff + specEnergy * 0.85) * 255);
      const p = idx * 4;
      out[p] = c;
      out[p + 1] = c;
      out[p + 2] = c;
      out[p + 3] = 255;
    }
  }
  return out;
}
