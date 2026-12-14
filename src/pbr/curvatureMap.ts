import type { CurvatureMapData, TechnicalEdgeMode } from '../filters/types';
import type { PbrSourceImage } from './types';
import {
  clamp01,
  extractScalarField,
  sampleScalar,
  scalarFieldToOutputs,
  separableGaussianScalar,
} from './sampling';

export interface CurvatureMapResult {
  width: number;
  height: number;
  scalar: Float32Array;
  u16: Uint16Array;
  rgba: Uint8ClampedArray;
}

/**
 * Computes true surface curvature via second-order discrete height derivatives (Laplacian)
 * or tangent-space normal vector divergence (`dNx/dx - dNy/dy`), NOT naive edge detection.
 *
 * Sign convention:
 * - Convex ridge/edge (`k > 0`) -> bright white in `convex` mode or `> 0.5` in `combined`
 * - Concave valley/crevice (`k < 0`) -> bright white in `concave` mode or `< 0.5` in `combined`
 */
export function generateCurvatureMap(
  src: PbrSourceImage,
  params: CurvatureMapData
): CurvatureMapResult {
  const { width, height } = src;
  const count = width * height;
  const edge: TechnicalEdgeMode = params.edgeMode || 'clamp';
  const rad = Math.max(1, Math.min(16, Math.round(params.radius || 2)));

  // Auto-detect whether source is a tangent-space normal map or scalar height field
  let useNormalDivergence = params.sourceKind === 'normal';
  if (params.sourceKind === 'auto') {
    if (src.role === 'normal') {
      useNormalDivergence = true;
    } else if (src.role === 'height') {
      useNormalDivergence = false;
    } else {
      // Heuristic: tangent-space normal maps always have high B channel (~0.5..1.0) and non-equal R/G/B
      let blueDom = 0;
      let chroma = 0;
      const step = Math.max(1, Math.floor(count / 256));
      let n = 0;
      for (let i = 0; i < count; i += step) {
        const p = i * 4;
        const r = src.rgba[p];
        const g = src.rgba[p + 1];
        const b = src.rgba[p + 2];
        if (b >= 175) blueDom++;
        chroma += Math.abs(r - b) + Math.abs(g - b);
        n++;
      }
      useNormalDivergence = n > 0 && blueDom / n > 0.85 && chroma / n > 12;
    }
  }

  const rawCurv = new Float32Array(count);

  if (useNormalDivergence) {
    // Divergence of tangent-space normals: convex edge has N tilting outward -> dNx/dx > 0
    const nxField = new Float32Array(count);
    const nyField = new Float32Array(count);
    if (src.u16 && src.u16Channels === 4 && src.u16.length >= count * 4) {
      const inv16 = 1 / 65535;
      for (let i = 0; i < count; i++) {
        const p = i * 4;
        nxField[i] = src.u16[p] * inv16 * 2 - 1;
        nyField[i] = src.u16[p + 1] * inv16 * 2 - 1;
      }
    } else {
      const inv8 = 1 / 255;
      for (let i = 0; i < count; i++) {
        const p = i * 4;
        nxField[i] = src.rgba[p] * inv8 * 2 - 1;
        nyField[i] = src.rgba[p + 1] * inv8 * 2 - 1;
      }
    }

    const invSpan = 1 / (2 * rad);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dNx =
          (sampleScalar(nxField, width, height, x + rad, y, edge) -
            sampleScalar(nxField, width, height, x - rad, y, edge)) *
          invSpan;
        // Normal Y+ tilts upward (-imageY), so outward convex divergence is -dNy/dy_image
        const dNy =
          -(
            sampleScalar(nyField, width, height, x, y + rad, edge) -
            sampleScalar(nyField, width, height, x, y - rad, edge)
          ) * invSpan;
        rawCurv[y * width + x] = (dNx + dNy) * 0.5;
      }
    }
  } else {
    // Height Laplacian: k = h(center) - mean(ring/neighborhood), positive = local ridge/convex peak, negative = cavity/concave
    let hField = extractScalarField(src, 'luminance');
    if ((params.smoothing ?? 0) > 0.15) {
      hField = separableGaussianScalar(hField, width, height, params.smoothing, edge);
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const h0 = hField[y * width + x];
        const hL = sampleScalar(hField, width, height, x - rad, y, edge);
        const hR = sampleScalar(hField, width, height, x + rad, y, edge);
        const hU = sampleScalar(hField, width, height, x, y - rad, edge);
        const hD = sampleScalar(hField, width, height, x, y + rad, edge);
        const hAvg = (hL + hR + hU + hD) * 0.25;
        // Positive when center is higher than surroundings (convex ridge); negative when lower (concave crevice)
        rawCurv[y * width + x] = (h0 - hAvg) * 2.0;
      }
    }
  }

  let smoothed: Float32Array = rawCurv;
  if (useNormalDivergence && (params.smoothing ?? 0) > 0.15) {
    smoothed = separableGaussianScalar(rawCurv, width, height, params.smoothing, edge);
  }

  const intensity = Math.max(0.1, params.intensity ?? 2.5);
  const posW = Math.max(0, (params.convexWeight ?? 100) / 100);
  const negW = Math.max(0, (params.concaveWeight ?? 100) / 100);
  const thresh = clamp01((params.threshold ?? 0) / 100) * 0.35;
  const contrastFactor = Math.pow(1 + (params.contrast ?? 0) / 100, 1.4);

  const scalar = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let k = smoothed[i] * intensity;
    const absK = Math.abs(k);
    if (absK <= thresh) {
      k = 0;
    } else {
      k = Math.sign(k) * (absK - thresh);
    }

    let out = 0.5;
    if (params.mode === 'convex') {
      out = clamp01(Math.max(0, k) * posW);
    } else if (params.mode === 'concave') {
      out = clamp01(Math.max(0, -k) * negW);
    } else if (params.mode === 'signed') {
      const signedVal = k >= 0 ? k * posW : k * negW;
      out = clamp01(0.5 + signedVal * 0.5);
    } else {
      // 'combined': neutral gray 0.5, bright white on convex ridges, dark on concave crevices
      const weighted = k >= 0 ? k * posW : k * negW;
      out = clamp01(0.5 + weighted * 0.5);
    }

    if (Math.abs(contrastFactor - 1) > 1e-3) {
      const pivot = params.mode === 'convex' || params.mode === 'concave' ? 0.5 : 0.5;
      out = clamp01((out - pivot) * contrastFactor + pivot);
    }
    if (params.invert) out = 1 - out;
    scalar[i] = out;
  }

  const { rgba, u16 } = scalarFieldToOutputs(
    scalar,
    src.rgba,
    width,
    height,
    params.bitDepth === 16 ? 16 : 8,
    false
  );

  return { width, height, scalar, u16, rgba };
}
