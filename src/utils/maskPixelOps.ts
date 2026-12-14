/**
 * Pure, DOM-free & dependency-free pixel operations for Layer Masks.
 * Safe to import from Web Workers (imageWorker.ts) and Node unit tests.
 */

export interface MaskMorphologyOptions {
  expandContractPx?: number;
  smoothPx?: number;
  edgeFill?: number;
}

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Converts RGB (0..255) to perceptual grayscale luminance (0..255).
 */
export function rgbToGrayscaleValue(r: number, g: number, b: number): number {
  return clampByte(0.299 * r + 0.587 * g + 0.114 * b);
}

/**
 * Evaluates effective alpha (0..255) from a grayscale mask value (0..255) and mask density (0..100).
 */
export function evaluateEffectiveMaskAlpha(luminance: number, densityPct: number): number {
  const lum = Math.max(0, Math.min(255, luminance));
  const d = Math.max(0, Math.min(100, densityPct)) / 100;
  return clampByte(255 - (1 - lum / 255) * d * 255);
}

/**
 * Fast separable 3-pass box blur approximating Gaussian blur on a single-channel 0..255 buffer.
 */
export function blurGrayscaleBuffer(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  edgeFill: number = 255
): Uint8ClampedArray {
  const r = Math.max(0, Math.min(120, Math.round(radius)));
  if (r <= 0 || width <= 0 || height <= 0) {
    return new Uint8ClampedArray(src);
  }

  const current = new Uint8ClampedArray(src);
  const temp = new Uint8ClampedArray(width * height);
  const next = new Uint8ClampedArray(width * height);

  const passRadius = Math.max(1, Math.round(r * 0.55));
  const windowSize = passRadius * 2 + 1;
  const fill = clampByte(edgeFill);

  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < height; y++) {
      const rowOffset = y * width;
      let sum = 0;
      for (let k = -passRadius; k <= passRadius; k++) {
        const sx = k < 0 ? -1 : k >= width ? -1 : k;
        sum += sx === -1 ? fill : current[rowOffset + sx];
      }
      for (let x = 0; x < width; x++) {
        temp[rowOffset + x] = Math.round(sum / windowSize);
        const outIdx = x - passRadius;
        const inIdx = x + passRadius + 1;
        const outVal = outIdx < 0 || outIdx >= width ? fill : current[rowOffset + outIdx];
        const inVal = inIdx < 0 || inIdx >= width ? fill : current[rowOffset + inIdx];
        sum += inVal - outVal;
      }
    }

    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -passRadius; k <= passRadius; k++) {
        sum += k < 0 || k >= height ? fill : temp[k * width + x];
      }
      for (let y = 0; y < height; y++) {
        next[y * width + x] = Math.round(sum / windowSize);
        const outIdx = y - passRadius;
        const inIdx = y + passRadius + 1;
        const outVal = outIdx < 0 || outIdx >= height ? fill : temp[outIdx * width + x];
        const inVal = inIdx < 0 || inIdx >= height ? fill : temp[inIdx * width + x];
        sum += inVal - outVal;
      }
    }

    current.set(next);
  }

  return current;
}

/**
 * Exact O(W * H) 2D Euclidean Distance Transform squared (Felzenszwalb & Huttenlocher).
 */
export function computeSquaredEdt2D(
  binaryTargets: Uint8Array,
  w: number,
  h: number
): Float32Array {
  const INF = 1e12;
  const d2 = new Float32Array(w * h);
  const f = new Float32Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float32Array(Math.max(w, h) + 1);

  const dt1d = (len: number, out: Float32Array, stride: number, offset: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = 0;
      while (true) {
        const r = v[k];
        s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r);
        if (s <= z[k]) {
          k--;
        } else {
          break;
        }
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const r = v[k];
      out[offset + q * stride] = (q - r) * (q - r) + f[r];
    }
  };

  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      f[y] = binaryTargets[y * w + x] ? 0 : INF;
    }
    dt1d(h, d2, w, x);
  }
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      f[x] = d2[rowOff + x];
    }
    dt1d(w, d2, 1, rowOff);
  }

  return d2;
}

/**
 * Applies non-destructive morphological smoothing (corner rounding) and bidirectional
 * expansion/contraction to a 1-channel 0..255 grayscale mask buffer.
 */
export function processMaskMorphology(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  options: MaskMorphologyOptions = {}
): Uint8ClampedArray {
  const pixelCount = width * height;
  if (pixelCount <= 0 || width <= 0 || height <= 0) {
    return new Uint8ClampedArray(gray);
  }

  const smoothPx = Math.max(0, Math.min(80, options.smoothPx ?? 0));
  const expandContractPx = Math.max(-100, Math.min(100, options.expandContractPx ?? 0));
  const edgeFill = clampByte(options.edgeFill ?? 255);

  let work = new Uint8ClampedArray(gray);

  if (smoothPx > 0.25) {
    const blurred = blurGrayscaleBuffer(work, width, height, smoothPx, edgeFill);
    const rounded = new Uint8ClampedArray(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const v = blurred[i];
      if (v <= 112) rounded[i] = 0;
      else if (v >= 144) rounded[i] = 255;
      else rounded[i] = Math.round(((v - 112) / 32) * 255);
    }
    work = rounded;
  }

  if (expandContractPx > 0.25) {
    const radius = expandContractPx;
    const fg = new Uint8Array(pixelCount);
    let anyFg = false;
    let allFg = true;
    for (let i = 0; i < pixelCount; i++) {
      if (work[i] >= 128) {
        fg[i] = 1;
        anyFg = true;
      } else {
        allFg = false;
      }
    }
    if (anyFg && !allFg) {
      const d2 = computeSquaredEdt2D(fg, width, height);
      const outerR = radius + 0.5;
      const innerR = Math.max(0, radius - 0.5);
      const out = new Uint8ClampedArray(pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        if (work[i] >= 255) {
          out[i] = 255;
          continue;
        }
        const dist = Math.sqrt(d2[i]);
        if (dist <= innerR) {
          out[i] = 255;
        } else if (dist < outerR) {
          const aa = Math.round((1 - (dist - innerR) / (outerR - innerR)) * 255);
          out[i] = Math.max(work[i], aa);
        } else {
          out[i] = work[i];
        }
      }
      work = out;
    }
  } else if (expandContractPx < -0.25) {
    const radius = Math.abs(expandContractPx);
    const bg = new Uint8Array(pixelCount);
    let anyBg = false;
    let allBg = true;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const onDocEdge =
          edgeFill < 128 && (x === 0 || y === 0 || x === width - 1 || y === height - 1);
        if (work[i] < 128 || (onDocEdge && work[i] < 255)) {
          bg[i] = 1;
          anyBg = true;
        } else {
          allBg = false;
        }
      }
    }
    if (anyBg && !allBg) {
      const d2 = computeSquaredEdt2D(bg, width, height);
      const outerR = radius + 0.5;
      const innerR = Math.max(0, radius - 0.5);
      const out = new Uint8ClampedArray(pixelCount);
      for (let i = 0; i < pixelCount; i++) {
        if (work[i] === 0) {
          out[i] = 0;
          continue;
        }
        const dist = Math.sqrt(d2[i]);
        if (dist <= innerR) {
          out[i] = 0;
        } else if (dist < outerR) {
          const keep = Math.round(((dist - innerR) / (outerR - innerR)) * work[i]);
          out[i] = Math.min(work[i], keep);
        } else {
          out[i] = work[i];
        }
      }
      work = out;
    }
  }

  return work;
}

/**
 * Builds both the 1-channel effective alpha buffer (0..255) and an RGBA canvas-ready buffer.
 */
export function buildProcessedMaskAlphaData(
  rawMaskRgba: Uint8ClampedArray,
  width: number,
  height: number,
  densityPct: number,
  featherPx: number,
  edgeFill: number = 255,
  expandContractPx: number = 0,
  smoothPx: number = 0
): { alphaBuffer: Uint8ClampedArray; rgbaData: Uint8ClampedArray } {
  const pixelCount = width * height;
  const gray = new Uint8ClampedArray(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    gray[i] = rgbToGrayscaleValue(rawMaskRgba[p], rawMaskRgba[p + 1], rawMaskRgba[p + 2]);
  }

  const morphed =
    smoothPx > 0.25 || Math.abs(expandContractPx) > 0.25
      ? processMaskMorphology(gray, width, height, {
          smoothPx,
          expandContractPx,
          edgeFill,
        })
      : gray;

  const feathered =
    featherPx > 0.25 ? blurGrayscaleBuffer(morphed, width, height, featherPx, edgeFill) : morphed;

  const alphaBuffer = new Uint8ClampedArray(pixelCount);
  const rgbaData = new Uint8ClampedArray(pixelCount * 4);

  for (let i = 0; i < pixelCount; i++) {
    const alpha = evaluateEffectiveMaskAlpha(feathered[i], densityPct);
    alphaBuffer[i] = alpha;
    const p = i * 4;
    rgbaData[p] = 255;
    rgbaData[p + 1] = 255;
    rgbaData[p + 2] = 255;
    rgbaData[p + 3] = alpha;
  }

  return { alphaBuffer, rgbaData };
}

/**
 * Multiplies an RGBA image buffer's alpha channel by a 1-channel effective mask alpha buffer.
 */
export function applyAlphaMaskToRgba(
  targetRgba: Uint8ClampedArray,
  maskAlphaBuffer: Uint8ClampedArray
): void {
  const count = Math.min(maskAlphaBuffer.length, targetRgba.length >> 2);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    targetRgba[p + 3] = Math.round((targetRgba[p + 3] * maskAlphaBuffer[i]) / 255);
  }
}

/**
 * Blends original pixels with adjustment-layer processed pixels per pixel using effective mask alpha.
 */
export function blendAdjustedPixelsWithMask(
  origRgba: Uint8ClampedArray,
  adjustedRgba: Uint8ClampedArray,
  maskAlphaBuffer: Uint8ClampedArray,
  outRgba: Uint8ClampedArray
): void {
  const count = Math.min(maskAlphaBuffer.length, origRgba.length >> 2);
  for (let i = 0; i < count; i++) {
    const m = maskAlphaBuffer[i] / 255;
    const inv = 1 - m;
    const p = i * 4;
    outRgba[p] = clampByte(origRgba[p] * inv + adjustedRgba[p] * m);
    outRgba[p + 1] = clampByte(origRgba[p + 1] * inv + adjustedRgba[p + 1] * m);
    outRgba[p + 2] = clampByte(origRgba[p + 2] * inv + adjustedRgba[p + 2] * m);
    outRgba[p + 3] = clampByte(origRgba[p + 3] * inv + adjustedRgba[p + 3] * m);
  }
}
