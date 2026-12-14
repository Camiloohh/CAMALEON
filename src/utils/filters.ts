import { CurvePoint, ImageAdjustments } from '../types/editor';
import { buildCurveLut } from './adjustmentEngine';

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

  const bFactor = adjustments.brightness * 1.28; // -128 to +128
  // Contrast factor: [-100..100] -> [0..3]
  const cFactor = adjustments.contrast > 0
    ? (259 * (adjustments.contrast + 255)) / (255 * (259 - adjustments.contrast))
    : (1 + adjustments.contrast / 100);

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

    // Brightness
    if (adjustments.brightness !== 0) {
      r = Math.max(0, Math.min(255, r + bFactor));
      g = Math.max(0, Math.min(255, g + bFactor));
      b = Math.max(0, Math.min(255, b + bFactor));
    }

    // Contrast
    if (adjustments.contrast !== 0) {
      r = Math.max(0, Math.min(255, (r - 128) * cFactor + 128));
      g = Math.max(0, Math.min(255, (g - 128) * cFactor + 128));
      b = Math.max(0, Math.min(255, (b - 128) * cFactor + 128));
    }

    // Invert
    if (adjustments.invert) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    // Grayscale
    if (adjustments.grayscale) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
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
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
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
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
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

/**
 * Multi-pass box blur to approximate Gaussian blur efficiently
 */
function applyFastBlur(imageData: ImageData, radius: number): void {
  if (radius < 1) return;
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;

  // 2 passes of 1D horizontal & vertical box blur
  boxBlurHorizontal(data, width, height, radius);
  boxBlurVertical(data, width, height, radius);
  boxBlurHorizontal(data, width, height, radius);
  boxBlurVertical(data, width, height, radius);
}

function boxBlurHorizontal(data: Uint8ClampedArray, width: number, height: number, radius: number) {
  const windowSize = radius * 2 + 1;
  for (let y = 0; y < height; y++) {
    let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
    const rowOffset = y * width * 4;

    // Seed window
    for (let i = -radius; i <= radius; i++) {
      const x = Math.min(width - 1, Math.max(0, i));
      const idx = rowOffset + x * 4;
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      aSum += data[idx + 3];
    }

    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      data[idx] = rSum / windowSize;
      data[idx + 1] = gSum / windowSize;
      data[idx + 2] = bSum / windowSize;
      data[idx + 3] = aSum / windowSize;

      const removeX = Math.max(0, x - radius);
      const addX = Math.min(width - 1, x + radius + 1);
      const removeIdx = rowOffset + removeX * 4;
      const addIdx = rowOffset + addX * 4;

      rSum += data[addIdx] - data[removeIdx];
      gSum += data[addIdx + 1] - data[removeIdx + 1];
      bSum += data[addIdx + 2] - data[removeIdx + 2];
      aSum += data[addIdx + 3] - data[removeIdx + 3];
    }
  }
}

function boxBlurVertical(data: Uint8ClampedArray, width: number, height: number, radius: number) {
  const windowSize = radius * 2 + 1;
  for (let x = 0; x < width; x++) {
    let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
    const colOffset = x * 4;

    for (let i = -radius; i <= radius; i++) {
      const y = Math.min(height - 1, Math.max(0, i));
      const idx = y * width * 4 + colOffset;
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      aSum += data[idx + 3];
    }

    for (let y = 0; y < height; y++) {
      const idx = y * width * 4 + colOffset;
      data[idx] = rSum / windowSize;
      data[idx + 1] = gSum / windowSize;
      data[idx + 2] = bSum / windowSize;
      data[idx + 3] = aSum / windowSize;

      const removeY = Math.max(0, y - radius);
      const addY = Math.min(height - 1, y + radius + 1);
      const removeIdx = removeY * width * 4 + colOffset;
      const addIdx = addY * width * 4 + colOffset;

      rSum += data[addIdx] - data[removeIdx];
      gSum += data[addIdx + 1] - data[removeIdx + 1];
      bSum += data[addIdx + 2] - data[removeIdx + 2];
      aSum += data[addIdx + 3] - data[removeIdx + 3];
    }
  }
}
