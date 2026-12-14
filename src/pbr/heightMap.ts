import type { HeightMapData } from '../filters/types';
import type { PbrSourceImage } from './types';
import {
  applyDirectionalReliefLighting,
  bilateralDenoiseScalar,
  clamp01,
  evaluateCurvePiecewise,
  extractScalarField,
  scalarFieldToOutputs,
  separableGaussianScalar,
} from './sampling';

export interface HeightMapResult {
  width: number;
  height: number;
  /** True linear [0..1] height field for downstream Normal / AO / Curvature */
  scalar: Float32Array;
  /** 16-bit grayscale heights [0..65535] */
  u16: Uint16Array;
  /** 8-bit grayscale RGBA (plus visual lighting preview if `includeVisualPreview` is true) */
  rgba: Uint8ClampedArray;
}

/**
 * Generates an editable, up to 16-bit Height Map from a layer/channel.
 * Note: Grayscale luminance conversion is a geometric approximation, not true 3D depth.
 */
export function generateHeightMap(
  src: PbrSourceImage,
  params: HeightMapData,
  options?: { includeVisualPreview?: boolean }
): HeightMapResult {
  const { width, height } = src;
  const count = width * height;
  let field = extractScalarField(src, params.sourceChannel || 'luminance');

  // 1. Optional bilateral noise guard before gradient/smoothing
  const noiseRed = clamp01((params.noiseReduction ?? 0) / 100);
  if (noiseRed > 0.01) {
    field = bilateralDenoiseScalar(field, width, height, noiseRed, 'clamp');
  }

  // 2. Macro smoothing vs high-frequency detail preservation + micro-detail boost
  const smoothRad = Math.max(0, params.smoothing ?? 0);
  const detailPres = clamp01((params.detailPreservation ?? 75) / 100);
  const microBoost = clamp01((params.microDetail ?? 0) / 100);

  if (smoothRad > 0.15) {
    const blurred = separableGaussianScalar(field, width, height, smoothRad, 'clamp');
    for (let i = 0; i < count; i++) {
      const highFreq = field[i] - blurred[i];
      field[i] = clamp01(blurred[i] + highFreq * detailPres);
    }
  }

  if (microBoost > 0.01) {
    const microBase = separableGaussianScalar(field, width, height, 1.4, 'clamp');
    for (let i = 0; i < count; i++) {
      const micro = field[i] - microBase[i];
      field[i] = clamp01(field[i] + micro * microBoost * 1.6);
    }
  }

  // 3. Levels (min/max), contrast, height curve, and invert
  const minL = Math.max(0, Math.min(0.98, params.minLevel ?? 0));
  const maxL = Math.max(minL + 0.01, Math.min(1, params.maxLevel ?? 1));
  const invSpan = 1 / (maxL - minL);
  const contrastFactor = Math.pow(1 + (params.contrast ?? 0) / 100, 1.6);
  const hasCustomCurve =
    Array.isArray(params.curvePoints) &&
    (params.curvePoints.length > 2 ||
      Math.abs(params.curvePoints[0]?.y ?? 0) > 1e-4 ||
      Math.abs((params.curvePoints[1]?.y ?? 1) - 1) > 1e-4);

  for (let i = 0; i < count; i++) {
    let v = clamp01((field[i] - minL) * invSpan);
    if (Math.abs(contrastFactor - 1) > 1e-3) {
      v = clamp01((v - 0.5) * contrastFactor + 0.5);
    }
    if (hasCustomCurve) {
      v = evaluateCurvePiecewise(params.curvePoints, v);
    }
    if (params.invert) {
      v = 1 - v;
    }
    field[i] = v;
  }

  const { rgba: exportRgba, u16 } = scalarFieldToOutputs(
    field,
    src.rgba,
    width,
    height,
    params.bitDepth === 8 ? 8 : 16,
    false
  );

  const rgba =
    options?.includeVisualPreview && params.reliefPreviewEnabled
      ? applyDirectionalReliefLighting(
          field,
          width,
          height,
          params.lightAzimuthDeg ?? -45,
          params.lightElevationDeg ?? 45,
          4.5
        )
      : exportRgba;

  return { width, height, scalar: field, u16, rgba };
}
