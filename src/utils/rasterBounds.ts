/**
 * High-performance calculation of visible content bounds for raster layers.
 * Trims transparent pixels (alpha = 0) to find the exact non-empty bounding box,
 * matching Photoshop's behavior for raster layers and painted strokes.
 */

import type { Layer, SmartObjectData, VectorObject } from '../types/editor';

export interface BoundingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Returns true when a layer renders from a raster TiledSurface / bitmap
 * (native raster layers as well as raster layers converted to Smart Objects).
 */
export function isRasterBackedLayer(layer: {
  type: Layer['type'];
  surfaceId?: string;
  imageDataUrl?: string;
  svgDataUrl?: string;
  objects?: VectorObject[];
  smartObjectData?: SmartObjectData;
}): boolean {
  if (layer.type === 'raster') return true;
  if (layer.type !== 'smart_object') return false;
  if (layer.surfaceId) return true;
  if (layer.smartObjectData?.originalType === 'raster') return true;
  const hasObjects = Boolean(
    (layer.objects && layer.objects.length > 0) ||
      (layer.smartObjectData?.originalObjects && layer.smartObjectData.originalObjects.length > 0)
  );
  const hasSvg = Boolean(layer.svgDataUrl || layer.smartObjectData?.originalSvgDataUrl);
  const hasRasterUrl = Boolean(layer.imageDataUrl || layer.smartObjectData?.originalImageDataUrl);
  return hasRasterUrl && !hasObjects && !hasSvg;
}

/**
 * Scans pixel buffer to find the minimal bounding box enclosing all non-transparent pixels.
 * Uses 32-bit integer array reading for near-instant sub-millisecond execution.
 */
export function getRawDataContentBounds(
  data: Uint8ClampedArray | Uint8Array | Uint16Array | Float32Array,
  width: number,
  height: number,
  alphaThreshold = 2
): BoundingRect | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }

  // Find top-most row (minY)
  let minY = -1;
  topLoop: for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOffset + x * 4 + 3] > alphaThreshold) {
        minY = y;
        break topLoop;
      }
    }
  }

  // Entirely transparent / empty
  if (minY === -1) {
    return null;
  }

  // Find bottom-most row (maxY)
  let maxY = minY;
  bottomLoop: for (let y = height - 1; y >= minY; y--) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOffset + x * 4 + 3] > alphaThreshold) {
        maxY = y;
        break bottomLoop;
      }
    }
  }

  // Find left-most column (minX) and right-most column (maxX) within [minY, maxY]
  let minX = width;
  let maxX = -1;

  for (let y = minY; y <= maxY; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[rowOffset + x * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }

  if (maxX < minX) {
    return null;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Crops a full-document straight-RGBA pixel buffer to its minimal non-transparent
 * bounding rectangle (`alpha > alphaThreshold`). Returns null when completely transparent.
 */
export function trimRgbaToTightBounds<T extends Uint8ClampedArray | Uint8Array | Uint16Array | Float32Array>(
  rgba: T, width: number, height: number, alphaThreshold = 0
): { bounds: BoundingRect; croppedRgba: T extends Uint16Array | Float32Array ? T : Uint8ClampedArray } | null {
  const bounds = getRawDataContentBounds(rgba, width, height, alphaThreshold);
  if (!bounds) return null;

  const BufferType = rgba instanceof Uint16Array ? Uint16Array : rgba instanceof Float32Array ? Float32Array : Uint8ClampedArray;
  const croppedRgba = new BufferType(bounds.width * bounds.height * 4) as T extends Uint16Array | Float32Array ? T : Uint8ClampedArray;
  const srcStride = width * 4;
  const dstStride = bounds.width * 4;
  for (let row = 0; row < bounds.height; row++) {
    const srcOff = (bounds.y + row) * srcStride + bounds.x * 4;
    const dstOff = row * dstStride;
    croppedRgba.set(rgba.subarray(srcOff, srcOff + dstStride), dstOff);
  }
  return { bounds, croppedRgba };
}

/**
 * Computes visible bounds from an HTMLCanvasElement
 */
export function getCanvasContentBounds(
  canvas: HTMLCanvasElement,
  alphaThreshold = 2
): BoundingRect | null {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return getRawDataContentBounds(imgData.data, canvas.width, canvas.height, alphaThreshold);
  } catch {
    return null;
  }
}

// In-memory cache for loaded dataUrl images to avoid repeated offscreen decoding
const imageBoundsCache = new Map<string, BoundingRect | null>();

/**
 * Computes visible bounds asynchronously from an image dataUrl
 */
export async function getImageContentBoundsAsync(
  dataUrl: string,
  layerWidth?: number,
  layerHeight?: number
): Promise<BoundingRect | null> {
  if (!dataUrl) return null;
  if (imageBoundsCache.has(dataUrl)) {
    return imageBoundsCache.get(dataUrl)!;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = layerWidth || img.naturalWidth || img.width;
      const h = layerHeight || img.naturalHeight || img.height;
      if (w <= 0 || h <= 0) {
        imageBoundsCache.set(dataUrl, null);
        resolve(null);
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        imageBoundsCache.set(dataUrl, null);
        resolve(null);
        return;
      }

      ctx.drawImage(img, 0, 0, w, h);
      const bounds = getCanvasContentBounds(canvas);
      imageBoundsCache.set(dataUrl, bounds);
      resolve(bounds);
    };
    img.onerror = () => {
      imageBoundsCache.set(dataUrl, null);
      resolve(null);
    };
    img.src = dataUrl;
  });
}

/**
 * Bakes a rotation into a raster canvas around its visible content center,
 * resetting rotation to 0 and returning the updated dataUrl, new bounds, and new canvas.
 */
export function bakeRotatedCanvas(
  sourceCanvas: HTMLCanvasElement,
  rotation: number,
  contentBounds: BoundingRect | null,
  docWidth: number,
  docHeight: number
): { dataUrl: string; bounds: BoundingRect | null; canvas: HTMLCanvasElement } {
  const canvas = document.createElement('canvas');
  canvas.width = docWidth;
  canvas.height = docHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { dataUrl: sourceCanvas.toDataURL('image/png'), bounds: contentBounds, canvas: sourceCanvas };
  }

  const cx = (contentBounds?.x ?? 0) + (contentBounds?.width ?? docWidth) / 2;
  const cy = (contentBounds?.y ?? 0) + (contentBounds?.height ?? docHeight) / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.translate(-cx, -cy);
  ctx.drawImage(sourceCanvas, 0, 0);
  ctx.restore();

  const bounds = getCanvasContentBounds(canvas);
  return {
    dataUrl: canvas.toDataURL('image/png'),
    bounds,
    canvas,
  };
}

export interface RasterOrientedBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  fullW: number;
  fullH: number;
}

/**
 * Computes the exact oriented bounding box in canvas document space for a raster layer's
 * visible content (contentBounds), accounting for WebGL2Compositor's rotation pivot around
 * the FULL layer center (layerX + layerW/2, layerY + layerH/2).
 * Returns null when contentBounds is explicitly null (entirely transparent layer).
 */
export function computeRasterElementOrientedBox(params: {
  layerX: number;
  layerY: number;
  layerW: number;
  layerH: number;
  rotation?: number;
  surfW: number;
  surfH: number;
  contentBounds: BoundingRect | null | undefined;
}): RasterOrientedBox | null {
  const {
    layerX,
    layerY,
    layerW,
    layerH,
    rotation = 0,
    surfW,
    surfH,
    contentBounds,
  } = params;

  if (contentBounds === null) {
    return null;
  }

  const fullW = Math.max(1, layerW);
  const fullH = Math.max(1, layerH);

  if (!contentBounds) {
    return {
      x: layerX,
      y: layerY,
      width: fullW,
      height: fullH,
      rotation,
      fullW,
      fullH,
    };
  }

  const sx = surfW > 0 ? fullW / surfW : 1;
  const sy = surfH > 0 ? fullH / surfH : 1;
  const tightW = Math.max(1, contentBounds.width * sx);
  const tightH = Math.max(1, contentBounds.height * sy);

  const fullCx = layerX + fullW / 2;
  const fullCy = layerY + fullH / 2;
  const unrotTightCx = layerX + (contentBounds.x + contentBounds.width / 2) * sx;
  const unrotTightCy = layerY + (contentBounds.y + contentBounds.height / 2) * sy;

  let worldCx = unrotTightCx;
  let worldCy = unrotTightCy;
  if (rotation) {
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dcx = unrotTightCx - fullCx;
    const dcy = unrotTightCy - fullCy;
    worldCx = fullCx + dcx * cos - dcy * sin;
    worldCy = fullCy + dcx * sin + dcy * cos;
  }

  return {
    x: worldCx - tightW / 2,
    y: worldCy - tightH / 2,
    width: tightW,
    height: tightH,
    rotation,
    fullW,
    fullH,
  };
}

/**
 * Computes updated { x, y, rotation } for a raster layer when rotated around an arbitrary
 * crosshair pivot (pivotX, pivotY) by angleDiff degrees, keeping the visible content locked
 * to the pivot instead of orbiting around the full layer canvas center.
 */
export function computeRasterLayerUpdateForRotation(params: {
  origLayerX: number;
  origLayerY: number;
  fullW: number;
  fullH: number;
  origRot: number;
  pivotX: number;
  pivotY: number;
  angleDiff: number;
  snap15?: boolean;
}): { x: number; y: number; rotation: number } {
  const {
    origLayerX,
    origLayerY,
    fullW,
    fullH,
    origRot,
    pivotX,
    pivotY,
    angleDiff,
    snap15 = false,
  } = params;

  const rawNextRot = (origRot + angleDiff + 360) % 360;
  const nextRot = snap15
    ? Math.round(rawNextRot / 15) * 15
    : Math.round(rawNextRot);
  const actualDelta = nextRot - origRot;

  const origFullCx = origLayerX + fullW / 2;
  const origFullCy = origLayerY + fullH / 2;
  const rad = (actualDelta * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = origFullCx - pivotX;
  const dy = origFullCy - pivotY;
  const nextFullCx = pivotX + dx * cos - dy * sin;
  const nextFullCy = pivotY + dx * sin + dy * cos;

  return {
    x: Math.round(nextFullCx - fullW / 2),
    y: Math.round(nextFullCy - fullH / 2),
    rotation: ((nextRot % 360) + 360) % 360,
  };
}

/**
 * Computes updated { x, y, width, height } for a raster layer when scaling an enclosing
 * box from origJointBox to nextJointBox, preserving exact proportional offsets without
 * double-rounding drift (works accurately for both unrotated and rotated raster layers).
 */
export function computeRasterLayerUpdateForBoxScale(params: {
  origLayerX: number;
  origLayerY: number;
  origFullW: number;
  origFullH: number;
  origJointBox: BoundingRect;
  nextJointBox: BoundingRect;
  rotation?: number;
}): BoundingRect {
  const {
    origLayerX,
    origLayerY,
    origFullW,
    origFullH,
    origJointBox,
    nextJointBox,
    rotation = 0,
  } = params;

  const origJW = Math.max(1e-4, origJointBox.width);
  const origJH = Math.max(1e-4, origJointBox.height);
  const scaleX = nextJointBox.width / origJW;
  const scaleY = nextJointBox.height / origJH;

  const nextW = Math.max(1, Math.round(origFullW * scaleX));
  const nextH = Math.max(1, Math.round(origFullH * scaleY));

  const origJointCx = origJointBox.x + origJW / 2;
  const origJointCy = origJointBox.y + origJH / 2;
  const nextJointCx = nextJointBox.x + nextJointBox.width / 2;
  const nextJointCy = nextJointBox.y + nextJointBox.height / 2;

  const origFullCx = origLayerX + origFullW / 2;
  const origFullCy = origLayerY + origFullH / 2;
  const dvx = origFullCx - origJointCx;
  const dvy = origFullCy - origJointCy;

  let worldScaledOffsetX: number;
  let worldScaledOffsetY: number;

  if (Math.abs(rotation) > 1e-4) {
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localX = dvx * cos + dvy * sin;
    const localY = -dvx * sin + dvy * cos;
    const sLocalX = localX * scaleX;
    const sLocalY = localY * scaleY;
    worldScaledOffsetX = sLocalX * cos - sLocalY * sin;
    worldScaledOffsetY = sLocalX * sin + sLocalY * cos;
  } else {
    worldScaledOffsetX = dvx * scaleX;
    worldScaledOffsetY = dvy * scaleY;
  }

  const nextFullCx = nextJointCx + worldScaledOffsetX;
  const nextFullCy = nextJointCy + worldScaledOffsetY;

  return {
    x: Math.round(nextFullCx - nextW / 2),
    y: Math.round(nextFullCy - nextH / 2),
    width: nextW,
    height: nextH,
  };
}

/**
 * Returns true when a source image shares the same aspect ratio as the target canvas
 * within a small rounding tolerance, so matching-ratio assets auto-fit edge-to-edge.
 */
export function hasSameAspectRatio(
  srcWidth: number,
  srcHeight: number,
  docWidth: number,
  docHeight: number,
  tolerance = 0.005
): boolean {
  const sw = Math.max(1, Math.round(srcWidth));
  const sh = Math.max(1, Math.round(srcHeight));
  const dw = Math.max(1, Math.round(docWidth));
  const dh = Math.max(1, Math.round(docHeight));

  if (sw === dw && sh === dh) return true;

  const srcRatio = sw / sh;
  const docRatio = dw / dh;
  if (Math.abs(srcRatio - docRatio) <= tolerance) {
    return true;
  }

  const scaledHAtDocW = Math.round((sh * dw) / sw);
  const scaledWAtDocH = Math.round((sw * dh) / sh);
  return Math.abs(scaledHAtDocW - dh) <= 1 && Math.abs(scaledWAtDocH - dw) <= 1;
}

/**
 * Computes canvas display transform (x, y, width, height) fitting an imported image
 * cleanly inside `maxFitFraction` (default 85%) of the document without altering or
 * downsampling its native pixel dimensions (`nativeWidth x nativeHeight`).
 * Images with matching pixel dimensions or matching aspect ratio fill the canvas cleanly.
 */
export function computeFittedLayerPlacement(
  nativeWidth: number,
  nativeHeight: number,
  docWidth: number,
  docHeight: number,
  maxFitFraction = 0.85
): {
  x: number;
  y: number;
  width: number;
  height: number;
  nativeWidth: number;
  nativeHeight: number;
} {
  const safeNativeW = Math.max(1, Math.round(nativeWidth));
  const safeNativeH = Math.max(1, Math.round(nativeHeight));
  const safeDocW = Math.max(1, Math.round(docWidth));
  const safeDocH = Math.max(1, Math.round(docHeight));

  if (hasSameAspectRatio(safeNativeW, safeNativeH, safeDocW, safeDocH)) {
    return {
      x: 0,
      y: 0,
      width: safeDocW,
      height: safeDocH,
      nativeWidth: safeNativeW,
      nativeHeight: safeNativeH,
    };
  }

  const maxWidth = Math.max(100, Math.round(docWidth * maxFitFraction));
  const maxHeight = Math.max(100, Math.round(docHeight * maxFitFraction));

  let displayW = safeNativeW;
  let displayH = safeNativeH;
  if (displayW > maxWidth || displayH > maxHeight) {
    const ratio = Math.min(maxWidth / displayW, maxHeight / displayH);
    displayW = Math.max(1, Math.round(displayW * ratio));
    displayH = Math.max(1, Math.round(displayH * ratio));
  }

  return {
    x: Math.round((docWidth - displayW) / 2),
    y: Math.round((docHeight - displayH) / 2),
    width: displayW,
    height: displayH,
    nativeWidth: safeNativeW,
    nativeHeight: safeNativeH,
  };
}

export interface ImportedImageSmartObjectParams {
  id: string;
  fileName: string;
  dataUrl: string;
  surfaceId: string;
  thumbnailUrl: string;
  nativeWidth: number;
  nativeHeight: number;
  docWidth: number;
  docHeight: number;
  contentBounds?: BoundingRect | null;
  detectedColorProfile?: string;
  colorProfileInfo?: import('./colorManagement/types').LayerColorProfileInfo;
  baseLayer?: Partial<Layer>;
  placementOverride?: { x: number; y: number; width: number; height: number };
}

/**
 * Builds a Smart Object Layer for any imported/dropped raster image, preserving full
 * original native pixels in the backing TiledSurface and originalImageDataUrl while
 * fitting its initial viewport transform to the canvas.
 */
export function buildImportedImageSmartObjectLayer(
  params: ImportedImageSmartObjectParams
): Layer {
  const fitted = computeFittedLayerPlacement(
    params.nativeWidth,
    params.nativeHeight,
    params.docWidth,
    params.docHeight
  );
  const placement = {
    ...fitted,
    ...(params.placementOverride ?? {}),
  };
  const cleanName = (params.fileName || 'Imagen').replace(/\.[^/.]+$/, '').trim() || 'Imagen';
  const base = params.baseLayer;

  return {
    id: base?.id ?? params.id,
    name: cleanName,
    type: 'smart_object',
    visible: base?.visible ?? true,
    locked: base?.locked ?? false,
    opacity: base?.opacity ?? 1,
    blendMode: base?.blendMode ?? 'normal',
    parentId: base?.parentId,
    collapsed: base?.collapsed,
    mask: base?.mask,
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    rotation: 0,
    surfaceId: params.surfaceId,
    surfaceVersion: 0,
    surfaceWidth: placement.nativeWidth,
    surfaceHeight: placement.nativeHeight,
    thumbnailUrl: params.thumbnailUrl,
    imageDataUrl: '',
    contentBounds: params.contentBounds ?? null,
    smartObjectData: {
      originalType: 'raster',
      originalImageDataUrl: params.dataUrl,
      originalWidth: placement.nativeWidth,
      originalHeight: placement.nativeHeight,
      ...(params.detectedColorProfile ? { detectedColorProfile: params.detectedColorProfile } : {}),
    },
    ...(params.colorProfileInfo ? { colorProfileInfo: params.colorProfileInfo } : {}),
  };
}


