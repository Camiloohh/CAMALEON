import type { AmbientOcclusionData, TechnicalEdgeMode } from '../filters/types';
import type { PbrSourceImage } from './types';
import {
  applyDirectionalReliefLighting,
  clamp01,
  extractScalarField,
  sampleScalar,
  scalarFieldToOutputs,
  separableGaussianScalar,
} from './sampling';

export interface AmbientOcclusionResult {
  width: number;
  height: number;
  scalar: Float32Array;
  u16: Uint16Array;
  rgba: Uint8ClampedArray;
}

/**
 * Real 2D Horizon-Based Ambient Occlusion (HBAO) over a Height field.
 * Marches directional rays around each pixel up to `radius` px, finds maximum horizon
 * elevation sin(theta_max) with distance attenuation, and integrates ambient sky visibility.
 *
 * White (1.0) = unoccluded flat/ridge; Black (0.0) = occluded deep crevice/cavity.
 * Note: Derived from 2D height field, not full 3D mesh raytracing.
 */
export function generateAmbientOcclusionMap(
  src: PbrSourceImage,
  params: AmbientOcclusionData,
  options?: { includeVisualPreview?: boolean }
): AmbientOcclusionResult {
  const { width, height } = src;
  const count = width * height;
  const edge: TechnicalEdgeMode = params.edgeMode || 'clamp';

  const hField = extractScalarField(src, 'luminance');

  const qMult = params.quality === 'high' ? 1.5 : params.quality === 'fast' ? 0.65 : 1.0;
  const dirs = Math.max(4, Math.min(24, Math.round((params.samples || 12) * qMult)));
  const radiusPx = Math.max(2, Math.min(64, Math.round(params.radius || 14)));
  const numSteps = params.quality === 'high' ? Math.min(16, radiusPx) : params.quality === 'fast' ? Math.min(6, radiusPx) : Math.min(10, radiusPx);

  const intensity = Math.max(0, (params.intensity ?? 120) / 100);
  const atten = clamp01((params.distanceAttenuation ?? 65) / 100);
  const heightScale = Math.max(4, radiusPx * 0.65) * intensity;

  // Precompute ray unit vectors with small deterministic per-pixel rotation jitter avoidance
  const dirCos = new Float32Array(dirs);
  const dirSin = new Float32Array(dirs);
  for (let d = 0; d < dirs; d++) {
    const a = (d * Math.PI * 2) / dirs;
    dirCos[d] = Math.cos(a);
    dirSin[d] = Math.sin(a);
  }

  let aoField: Float32Array = new Float32Array(count);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const h0 = hField[y * width + x];
      let occSum = 0;

      for (let d = 0; d < dirs; d++) {
        const dx = dirCos[d];
        const dy = dirSin[d];
        let maxSinH = 0;

        for (let s = 1; s <= numSteps; s++) {
          const dist = (s / numSteps) * radiusPx;
          const sx = Math.round(x + dx * dist);
          const sy = Math.round(y + dy * dist);
          const hs = sampleScalar(hField, width, height, sx, sy, edge);
          const dh = (hs - h0) * heightScale;
          if (dh > 0) {
            const sinTheta = dh / Math.hypot(dist, dh);
            const falloff = 1.0 - atten * Math.pow(dist / radiusPx, 1.5);
            const weightedSin = sinTheta * Math.max(0, falloff);
            if (weightedSin > maxSinH) maxSinH = weightedSin;
          }
        }
        occSum += maxSinH;
      }

      const avgOcc = clamp01((occSum / dirs) * 1.15);
      aoField[y * width + x] = clamp01(1.0 - avgOcc);
    }
  }

  if ((params.smoothing ?? 0) > 0.15) {
    aoField = separableGaussianScalar(aoField, width, height, params.smoothing, edge);
  }

  const contrastFactor = Math.pow(1 + (params.contrast ?? 0) / 100, 1.45);
  for (let i = 0; i < count; i++) {
    let v = clamp01(aoField[i]);
    if (Math.abs(contrastFactor - 1) > 1e-3) {
      v = clamp01((v - 0.5) * contrastFactor + 0.5);
    }
    if (params.invert) v = 1 - v;
    aoField[i] = v;
  }

  const { rgba: exportRgba, u16 } = scalarFieldToOutputs(
    aoField,
    src.rgba,
    width,
    height,
    params.bitDepth === 16 ? 16 : 8,
    false
  );

  let rgba = exportRgba;
  if (options?.includeVisualPreview && params.litPreviewEnabled) {
    const shaded = applyDirectionalReliefLighting(hField, width, height, -45, 50, 3.5);
    for (let i = 0; i < count; i++) {
      const p = i * 4;
      const ao = aoField[i];
      rgba[p] = Math.round(shaded[p] * (0.2 + 0.8 * ao));
      rgba[p + 1] = Math.round(shaded[p + 1] * (0.2 + 0.8 * ao));
      rgba[p + 2] = Math.round(shaded[p + 2] * (0.2 + 0.8 * ao));
      rgba[p + 3] = 255;
    }
  }

  return { width, height, scalar: aoField, u16, rgba };
}
