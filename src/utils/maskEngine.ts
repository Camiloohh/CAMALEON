/**
 * Pure non-destructive Layer Mask Engine for Camaleon
 * Handles grayscale enforcement, feather Gaussian-approx blur, density scaling,
 * mask compositing, dirty-rect grayscale brushing, and linked/unlinked geometry transforms.
 */
import { LayerMask, ToolType } from '../types/editor';
import { DirtyRect } from './brushEngine';
import { surfaceStore } from '../engine/SurfaceStore';
import {
  clampByte,
  rgbToGrayscaleValue,
  evaluateEffectiveMaskAlpha,
  blurGrayscaleBuffer,
  computeSquaredEdt2D,
  processMaskMorphology,
  buildProcessedMaskAlphaData,
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  type MaskMorphologyOptions,
} from './maskPixelOps';

export {
  clampByte,
  rgbToGrayscaleValue,
  evaluateEffectiveMaskAlpha,
  blurGrayscaleBuffer,
  computeSquaredEdt2D,
  processMaskMorphology,
  buildProcessedMaskAlphaData,
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  type MaskMorphologyOptions,
};

export interface BoundingBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Formats a single 0..255 luminance value as a strict grayscale #LLllLL hex string.
 */
export function grayValueToHex(lum: number): string {
  const byte = clampByte(lum);
  const h = byte.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}

/**
 * Clamps any #RGB or #RRGGBB hex string into pure grayscale #LLllLL.
 */
export function hexToGrayscaleHex(hex: string): string {
  const clean = (hex || '').replace('#', '').trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16) || 0;
    g = parseInt(clean[1] + clean[1], 16) || 0;
    b = parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length === 6) {
    r = parseInt(clean.slice(0, 2), 16) || 0;
    g = parseInt(clean.slice(2, 4), 16) || 0;
    b = parseInt(clean.slice(4, 6), 16) || 0;
  }
  return grayValueToHex(rgbToGrayscaleValue(r, g, b));
}

/**
 * Inverts a grayscale mask RGBA buffer cleanly in-place (black <-> white, opaque alpha=255).
 */
export function invertMaskRgba(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const lum = rgbToGrayscaleValue(data[i], data[i + 1], data[i + 2]);
    const inv = 255 - lum;
    data[i] = inv;
    data[i + 1] = inv;
    data[i + 2] = inv;
    data[i + 3] = 255;
  }
}

/**
 * Fills a mask RGBA buffer with pure white (255 = reveal all) or pure black (0 = hide all).
 */
export function fillMaskRgba(data: Uint8ClampedArray, value: 0 | 255): void {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
}

/**
 * Composites brush/eraser stroke dab alpha into an opaque grayscale mask buffer.
 * Keeps alpha strictly 255 and blends R=G=B linearly toward targetGrayLum.
 */
export function compositeMaskDirtyRect(
  baseData: Uint8ClampedArray,
  strokeAlphaBuffer: Uint8ClampedArray | Float32Array,
  outData: Uint8ClampedArray,
  dirty: DirtyRect,
  bufferWidth: number,
  targetGrayLum: number,
  opacityPct: number
): void {
  const op = Math.max(0, Math.min(1, opacityPct / 100));
  const target = clampByte(targetGrayLum);
  const maxY = dirty.y + dirty.height;
  const maxX = dirty.x + dirty.width;
  const isFloat = strokeAlphaBuffer instanceof Float32Array;

  for (let y = dirty.y; y < maxY; y++) {
    const row = y * bufferWidth;
    for (let x = dirty.x; x < maxX; x++) {
      const idx = row + x;
      const rawSa = strokeAlphaBuffer[idx];
      const sa01 = isFloat ? (rawSa > 1 ? 1 : rawSa) : rawSa / 255;
      const strokeMask = Math.max(0, sa01) * op;
      const p = idx * 4;
      const baseL = baseData[p];
      if (strokeMask <= 0) {
        outData[p] = baseL;
        outData[p + 1] = baseL;
        outData[p + 2] = baseL;
        outData[p + 3] = 255;
        continue;
      }
      const nextL = clampByte(baseL + (target - baseL) * strokeMask);
      outData[p] = nextL;
      outData[p + 1] = nextL;
      outData[p + 2] = nextL;
      outData[p + 3] = 255;
    }
  }
}

/**
 * Composites brush/eraser stroke dab alpha directly into a 1-channel (1 byte/pixel) grayscale mask tile.
 */
export function compositeMaskGrayDirtyRect(
  baseData: Uint8ClampedArray,
  strokeAlphaBuffer: Uint8ClampedArray | Float32Array,
  outData: Uint8ClampedArray,
  dirty: DirtyRect,
  bufferWidth: number,
  targetGrayLum: number,
  opacityPct: number
): void {
  const op = Math.max(0, Math.min(1, opacityPct / 100));
  const target = clampByte(targetGrayLum);
  const maxY = dirty.y + dirty.height;
  const maxX = dirty.x + dirty.width;
  const isFloat = strokeAlphaBuffer instanceof Float32Array;

  for (let y = dirty.y; y < maxY; y++) {
    const row = y * bufferWidth;
    for (let x = dirty.x; x < maxX; x++) {
      const idx = row + x;
      const rawSa = strokeAlphaBuffer[idx];
      const sa01 = isFloat ? (rawSa > 1 ? 1 : rawSa) : rawSa / 255;
      const strokeMask = Math.max(0, sa01) * op;
      const baseL = baseData[idx];
      if (strokeMask <= 0) {
        outData[idx] = baseL;
        continue;
      }
      outData[idx] = clampByte(baseL + (target - baseL) * strokeMask);
    }
  }
}

// applyAlphaMaskToRgba and blendAdjustedPixelsWithMask are re-exported from ./maskPixelOps

/**
 * Translates mask position cleanly (used for both linked layer drags and unlinked mask drags).
 */
export function translateMask(mask: LayerMask, dx: number, dy: number): LayerMask {
  return {
    ...mask,
    x: Math.round(mask.x + dx),
    y: Math.round(mask.y + dy),
  };
}

/**
 * Transforms a linked mask proportionally when its owning layer scales from origBox -> nextBox.
 * When `rotation` is non-zero, offsets between mask center and box center are projected into the
 * rotated box's local coordinate axes so linked masks stay aligned with scaled rotated content.
 */
export function scaleMaskWithLayerBox(
  origMask: LayerMask,
  origBox: BoundingBoxRect,
  nextBox: BoundingBoxRect,
  rotation = 0
): LayerMask {
  const safeOrigW = Math.max(1e-4, origBox.width);
  const safeOrigH = Math.max(1e-4, origBox.height);
  const sx = nextBox.width / safeOrigW;
  const sy = nextBox.height / safeOrigH;
  const nextW = Math.max(4, Math.round(origMask.width * sx));
  const nextH = Math.max(4, Math.round(origMask.height * sy));

  const origBoxCx = origBox.x + origBox.width / 2;
  const origBoxCy = origBox.y + origBox.height / 2;
  const nextBoxCx = nextBox.x + nextBox.width / 2;
  const nextBoxCy = nextBox.y + nextBox.height / 2;

  const origMaskCx = origMask.x + origMask.width / 2;
  const origMaskCy = origMask.y + origMask.height / 2;
  const dvx = origMaskCx - origBoxCx;
  const dvy = origMaskCy - origBoxCy;

  let nextMaskCx: number;
  let nextMaskCy: number;

  if (Math.abs(rotation) > 1e-4) {
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const lvx = dvx * cos + dvy * sin;
    const lvy = -dvx * sin + dvy * cos;
    const sLocalX = lvx * sx;
    const sLocalY = lvy * sy;
    nextMaskCx = nextBoxCx + (sLocalX * cos - sLocalY * sin);
    nextMaskCy = nextBoxCy + (sLocalX * sin + sLocalY * cos);
  } else {
    nextMaskCx = nextBoxCx + dvx * sx;
    nextMaskCy = nextBoxCy + dvy * sy;
  }

  return {
    ...origMask,
    x: Math.round(nextMaskCx - nextW / 2),
    y: Math.round(nextMaskCy - nextH / 2),
    width: nextW,
    height: nextH,
  };
}

/**
 * Rotates a linked mask's center around an arbitrary pivot point and increments its rotation angle.
 */
export function rotateMaskAroundPivot(
  origMask: LayerMask,
  pivotX: number,
  pivotY: number,
  angleDiffDeg: number
): LayerMask {
  const rad = (angleDiffDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = origMask.x + origMask.width / 2;
  const cy = origMask.y + origMask.height / 2;
  const dx = cx - pivotX;
  const dy = cy - pivotY;
  const nextCx = pivotX + dx * cos - dy * sin;
  const nextCy = pivotY + dx * sin + dy * cos;

  return {
    ...origMask,
    x: Math.round(nextCx - origMask.width / 2),
    y: Math.round(nextCy - origMask.height / 2),
    rotation: Math.round((((origMask.rotation || 0) + angleDiffDeg) % 360 + 360) % 360),
  };
}

/**
 * Creates a new white (255 = reveal all) or black (0 = hide all) opaque mask PNG dataUrl.
 */
export function createSolidMaskDataUrl(
  width: number,
  height: number,
  value: 0 | 255 = 255
): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const canvas = window.document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = value === 255 ? '#ffffff' : '#000000';
  ctx.fillRect(0, 0, w, h);
  return canvas.toDataURL('image/png');
}

/**
 * Helper to create a default white LayerMask matching document dimensions.
 * Backed by a sparse 0-tile TiledSurface (O(1) creation cost even on 4K+).
 */
export function createWhiteLayerMask(docWidth: number, docHeight: number): LayerMask {
  const w = Math.max(1, Math.round(docWidth));
  const h = Math.max(1, Math.round(docHeight));
  const id = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const surfaceId = `surf_${id}`;
  surfaceStore.create(surfaceId, w, h, [255, 255, 255, 255], 1);
  const thumbnailUrl = surfaceStore.renderThumbnailDataUrl(surfaceId);
  return {
    id,
    imageDataUrl: '',
    surfaceId,
    surfaceVersion: 0,
    thumbnailUrl,
    enabled: true,
    linked: true,
    density: 100,
    feather: 0,
    backgroundValue: 255,
    x: 0,
    y: 0,
    width: w,
    height: h,
    rotation: 0,
  };
}

/**
 * Inverts a mask image dataUrl asynchronously and returns a new PNG dataUrl.
 */
export function invertMaskDataUrl(dataUrl: string): Promise<string> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width || 1;
      const h = img.naturalHeight || img.height || 1;
      const canvas = window.document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      invertMaskRgba(imgData.data);
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Renders a LayerMask into a document-sized canvas with processed RGBA alpha
 * (incorporating position, scale, rotation, backgroundValue extension, feather, and density).
 */
export function renderProcessedMaskToDocumentCanvas(
  rawCanvas: HTMLCanvasElement,
  mask: LayerMask,
  docWidth: number,
  docHeight: number
): { canvas: HTMLCanvasElement; alphaBuffer: Uint8ClampedArray } {
  const docCanvas = window.document.createElement('canvas');
  docCanvas.width = docWidth;
  docCanvas.height = docHeight;
  const ctx = docCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { canvas: docCanvas, alphaBuffer: new Uint8ClampedArray(docWidth * docHeight) };
  }

  const edgeFill = mask.backgroundValue ?? 255;
  ctx.fillStyle = edgeFill === 0 ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, docWidth, docHeight);

  const mw = mask.width || docWidth;
  const mh = mask.height || docHeight;
  const mx = mask.x || 0;
  const my = mask.y || 0;
  const mrot = mask.rotation || 0;

  ctx.save();
  ctx.translate(mx + mw / 2, my + mh / 2);
  if (mrot) {
    ctx.rotate((mrot * Math.PI) / 180);
  }
  ctx.drawImage(rawCanvas, -mw / 2, -mh / 2, mw, mh);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, docWidth, docHeight);
  const { alphaBuffer, rgbaData } = buildProcessedMaskAlphaData(
    imgData.data,
    docWidth,
    docHeight,
    mask.density ?? 100,
    mask.feather ?? 0,
    edgeFill,
    mask.expandContract ?? 0,
    mask.smooth ?? 0
  );
  imgData.data.set(rgbaData);
  ctx.putImageData(imgData, 0, 0);

  return { canvas: docCanvas, alphaBuffer };
}

/**
 * Loads a mask's raw imageDataUrl onto an offscreen canvas (used for async export/apply/merge).
 */
export function loadMaskRawCanvas(mask: LayerMask, fallbackW: number, fallbackH: number): Promise<HTMLCanvasElement> {
  return new Promise(resolve => {
    const canvas = window.document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(mask.width || fallbackW));
    canvas.height = Math.max(1, Math.round(mask.height || fallbackH));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(canvas);
      return;
    }
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.onerror = () => {
      ctx.fillStyle = (mask.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.src = mask.imageDataUrl;
  });
}

export function resolveEffectiveBrushPaintColor(
  activeEditTarget: 'layer' | 'mask' | 'filter-mask',
  activeTool: ToolType,
  maskFgColor: string,
  maskBgColor: string,
  rgbBrushColor: string
): string {
  if (activeEditTarget !== 'mask' && activeEditTarget !== 'filter-mask') return rgbBrushColor;
  if (activeTool === 'eraser') return hexToGrayscaleHex(maskBgColor);
  return hexToGrayscaleHex(maskFgColor);
}
