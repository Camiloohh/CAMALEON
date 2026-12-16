import { CurvePoint, ImageAdjustments } from '../types/editor';
import { buildBrightnessContrastLut, buildCurveLut, pixelLuma } from './adjustmentEngine';

/**
 * Pure image manipulation functions operating on ImageData
 */

export function createCurveLookupTable(curvePoints: CurvePoint[]): Uint8Array {
  return buildCurveLut(curvePoints);
}

/**
 * Applies adjustments to an ImageData pixel buffer in-place.
 */
export function applyAdjustmentsToImageData(
  imageData: ImageData,
  adjustments: ImageAdjustments,
  curveLut?: Uint8Array
): ImageData {
  const data = imageData.data;
  const len = data.length;

  const toneLut = adjustments.brightness !== 0 || adjustments.contrast !== 0
    ? buildBrightnessContrastLut({
        type: 'brightness-contrast',
        brightness: adjustments.brightness,
        contrast: adjustments.contrast,
      })
    : null;

  const expFactor = Math.pow(2, adjustments.exposure / 50);
  const satFactor = 1 + adjustments.saturation / 100;

  // Pre-calculate hue rotation angle if any
  const hueRad = (adjustments.hue * Math.PI) / 180;
  const cosHue = Math.cos(hueRad);
  const sinHue = Math.sin(hueRad);

  for (let i = 0; i < len; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    const a = data[i + 3];

    if (a === 0) continue; // Skip fully transparent pixels

    // Exposure
    if (adjustments.exposure !== 0) {
      r = Math.min(255, r * expFactor);
      g = Math.min(255, g * expFactor);
      b = Math.min(255, b * expFactor);
    }

    if (toneLut) {
      r = toneLut[Math.round(r)];
      g = toneLut[Math.round(g)];
      b = toneLut[Math.round(b)];
    }

    // Invert
    if (adjustments.invert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    // Grayscale
    if (adjustments.grayscale) {
      const gray = pixelLuma(r, g, b);
      r = gray;
      g = gray;
      b = gray;
    }

    // Sepia
    if (adjustments.sepia) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      r = Math.min(255, sr);
      g = Math.min(255, sg);
      b = Math.min(255, sb);
    }

    // Saturation
    if (adjustments.saturation !== 0 && !adjustments.grayscale) {
      const gray = pixelLuma(r, g, b);
      r = Math.max(0, Math.min(255, gray + (r - gray) * satFactor));
      g = Math.max(0, Math.min(255, gray + (g - gray) * satFactor));
      b = Math.max(0, Math.min(255, gray + (b - gray) * satFactor));
    }

    // Hue rotation matrix
    if (adjustments.hue !== 0) {
      const hR =
        (0.213 + cosHue * 0.787 - sinHue * 0.213) * r +
        (0.715 - cosHue * 0.715 - sinHue * 0.715) * g +
        (0.072 - cosHue * 0.072 + sinHue * 0.928) * b;
      const hG =
        (0.213 - cosHue * 0.213 + sinHue * 0.143) * r +
        (0.715 + cosHue * 0.285 + sinHue * 0.140) * g +
        (0.072 - cosHue * 0.072 - sinHue * 0.283) * b;
      const hB =
        (0.213 - cosHue * 0.213 - sinHue * 0.787) * r +
        (0.715 - cosHue * 0.715 + sinHue * 0.715) * g +
        (0.072 + cosHue * 0.928 + sinHue * 0.072) * b;
      r = Math.max(0, Math.min(255, hR));
      g = Math.max(0, Math.min(255, hG));
      b = Math.max(0, Math.min(255, hB));
    }

    // Threshold
    if (adjustments.threshold > 0) {
      const lum = pixelLuma(r, g, b);
      const val = lum >= adjustments.threshold ? 255 : 0;
      r = val;
      g = val;
      b = val;
    }

    // Posterize
    if (adjustments.posterize > 1) {
      const levels = adjustments.posterize;
      const step = 255 / (levels - 1);
      r = Math.round(Math.round(r / step) * step);
      g = Math.round(Math.round(g / step) * step);
      b = Math.round(Math.round(b / step) * step);
    }

    // Curves LUT
    if (curveLut) {
      r = curveLut[Math.round(r)];
      g = curveLut[Math.round(g)];
      b = curveLut[Math.round(b)];
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }

  // Sharpen convolution (3x3 kernel)
  if (adjustments.sharpen > 0) {
    applySharpen(imageData, adjustments.sharpen);
  }

  // Gaussian Blur
  if (adjustments.blur > 0) {
    applyFastBlur(imageData, Math.min(20, Math.round(adjustments.blur)));
  }

  return imageData;
}

/**
 * 3x3 Convolution Sharpen filter
 */
function applySharpen(imageData: ImageData, intensity: number): void {
  const width = imageData.width;
  const height = imageData.height;
  const src = new Uint8ClampedArray(imageData.data);
  const dst = imageData.data;

  // Kernel: [0, -1, 0, -1, 5, -1, 0, -1, 0] scaled by intensity
  const factor = intensity / 5;
  const centerWeight = 1 + 4 * factor;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = src[((y - 1) * width + x) * 4 + c];
        const bottom = src[((y + 1) * width + x) * 4 + c];
        const left = src[(y * width + (x - 1)) * 4 + c];
        const right = src[(y * width + (x + 1)) * 4 + c];
        const mid = src[idx + c];

        const val = mid * centerWeight - (top + bottom + left + right) * factor;
        dst[idx + c] = Math.max(0, Math.min(255, val));
      }
    }
  }
}

// Two separable box passes, matching the two-radius halo in tiledAdjustments.
// Read an entire line before writing to it. Accumulate premultiplied samples
// so hidden RGB in transparent pixels never bleeds into visible edges.
function applyFastBlur({ width, height, data }: ImageData, radius: number): void {
  if (radius < 1 || !width || !height) return;
  const line = new Uint32Array(Math.max(width, height) * 4);
  const windowSize = 2 * radius + 1;

  function blurLine(start: number, stride: number, length: number) {
    for (let i = 0; i < length; i++) {
      const offset = start + stride * i;
      const a = data[offset + 3];
      line[i * 4] = data[offset] * a;
      line[i * 4 + 1] = data[offset + 1] * a;
      line[i * 4 + 2] = data[offset + 2] * a;
      line[i * 4 + 3] = a;
    }
    let red = 0, green = 0, blue = 0, alpha = 0;
    for (let i = -radius; i <= radius; i++) {
      const index = Math.min(length - 1, Math.max(0, i)) * 4;
      red += line[index];
      green += line[index + 1];
      blue += line[index + 2];
      alpha += line[index + 3];
    }
    for (let i = 0; i < length; i++) {
      const offset = start + stride * i;
      data[offset + 3] = alpha / windowSize;
      const inv = data[offset + 3] ? 1 / alpha : 0;
      data[offset] = red * inv;
      data[offset + 1] = green * inv;
      data[offset + 2] = blue * inv;
      const remove = Math.max(0, i - radius) * 4;
      const add = Math.min(length - 1, i + radius + 1) * 4;
      red += line[add] - line[remove];
      green += line[add + 1] - line[remove + 1];
      blue += line[add + 2] - line[remove + 2];
      alpha += line[add + 3] - line[remove + 3];
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) blurLine(y * width * 4, 4, width);
    for (let x = 0; x < width; x++) blurLine(x * 4, width * 4, height);
  }
}
