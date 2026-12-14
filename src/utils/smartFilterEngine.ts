/**
 * Pure Non-Destructive Smart Filters Engine & Document Image Transform Helpers.
 * - Stack CRUD/reorder/duplicate operations (immutable)
 * - CPU sequential filter evaluation with per-filter blend mode, opacity, and shared filter mask
 * - Image Size, Canvas Size, and Full Document Rotation/Flip math & buffer transforms
 */
import { BlendMode, Layer, LayerMask, VectorObject } from '../types/editor';
import {
  AdjustmentLayerData,
  ProfessionalFilterData,
  SmartFilterData,
  SmartFilterEffectType,
  SmartFilterItem,
  createDefaultAdjustmentData,
  createDefaultFilterData,
  getAdjustmentTypeName,
  getFilterTypeName,
  isPixelAdjustmentType,
  isProfessionalFilterType,
  isSmartFilterEffectType,
} from '../types/adjustments';
import { applyProfessionalFilterCpu } from '../filters/cpuFilters';
import type { FilterCoordContext } from '../filters/types';
import { applyAdjustmentLayer } from './adjustmentEngine';
import { blendAdjustedPixelsWithMask } from './maskPixelOps';
import { cloneGradientData } from './gradientEngine';

export type DocumentRotateOp = 'cw90' | 'ccw90' | '180' | 'flip-h' | 'flip-v';

export type CanvasAnchor =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br';

let filterSeq = 0;

export function getSmartFilterEffectName(type: SmartFilterEffectType): string {
  return isProfessionalFilterType(type) ? getFilterTypeName(type) : getAdjustmentTypeName(type);
}

export function createDefaultSmartFilterData(
  type: SmartFilterEffectType,
  docSize?: { width: number; height: number }
): SmartFilterData {
  return isProfessionalFilterType(type)
    ? createDefaultFilterData(type, docSize)
    : createDefaultAdjustmentData(type);
}

export function createSmartFilterItem(
  type: SmartFilterEffectType,
  customId?: string,
  initialData?: SmartFilterData,
  docSize?: { width: number; height: number }
): SmartFilterItem {
  filterSeq = (filterSeq + 1) % 100000;
  const id = customId || `sf_${Date.now()}_${filterSeq}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    type,
    version: 1,
    name: getSmartFilterEffectName(type),
    data: initialData
      ? structuredClone(initialData)
      : createDefaultSmartFilterData(type, docSize),
    enabled: true,
    opacity: 1,
    blendMode: 'normal',
  };
}

export function cloneSmartFilters(
  filters: SmartFilterItem[] | undefined
): SmartFilterItem[] | undefined {
  if (!filters) return undefined;
  return filters.map(f => ({
    ...f,
    id: `sf_${Date.now()}_${++filterSeq}_${Math.random().toString(36).slice(2, 5)}`,
    data: structuredClone(f.data),
  }));
}

export function hasActiveSmartFilters(layer: Layer | undefined | null): boolean {
  if (!layer || layer.type !== 'smart_object') return false;
  if (layer.smartFiltersEnabled === false) return false;
  return Boolean(
    layer.smartFilters &&
      layer.smartFilters.some(f => f.enabled && (f.opacity ?? 1) > 0)
  );
}

export function addSmartFilterToLayer(
  layer: Layer,
  filter: SmartFilterItem,
  createDefaultMask?: () => LayerMask
): Layer {
  if (layer.type !== 'smart_object') return layer;
  const existing = layer.smartFilters ? [...layer.smartFilters] : [];
  const nextMask = layer.smartFiltersMask ?? (createDefaultMask ? createDefaultMask() : undefined);
  return {
    ...layer,
    smartFilters: [...existing, filter],
    smartFiltersEnabled: layer.smartFiltersEnabled ?? true,
    smartFiltersCollapsed: false,
    ...(nextMask ? { smartFiltersMask: nextMask } : {}),
  };
}

export function updateSmartFilterInLayer(
  layer: Layer,
  filterId: string,
  updates: Partial<SmartFilterItem>
): Layer {
  if (!layer.smartFilters || layer.smartFilters.length === 0) return layer;
  let changed = false;
  const nextFilters = layer.smartFilters.map(f => {
    if (f.id !== filterId) return f;
    changed = true;
    return { ...f, ...updates };
  });
  return changed ? { ...layer, smartFilters: nextFilters } : layer;
}

export function removeSmartFilterFromLayer(layer: Layer, filterId: string): Layer {
  if (!layer.smartFilters || layer.smartFilters.length === 0) return layer;
  const nextFilters = layer.smartFilters.filter(f => f.id !== filterId);
  if (nextFilters.length === layer.smartFilters.length) return layer;
  if (nextFilters.length === 0) {
    const { smartFilters: _removed, smartFiltersMask: _rmMask, smartFiltersEnabled: _en, smartFiltersCollapsed: _col, ...rest } = layer;
    return rest as Layer;
  }
  return {
    ...layer,
    smartFilters: nextFilters,
  };
}

export function reorderSmartFiltersInLayer(
  layer: Layer,
  sourceFilterId: string,
  targetFilterId: string,
  position: 'above' | 'below'
): Layer {
  if (!layer.smartFilters || sourceFilterId === targetFilterId) return layer;
  const srcIdx = layer.smartFilters.findIndex(f => f.id === sourceFilterId);
  const tgtIdx = layer.smartFilters.findIndex(f => f.id === targetFilterId);
  if (srcIdx === -1 || tgtIdx === -1) return layer;

  const list = [...layer.smartFilters];
  const [moved] = list.splice(srcIdx, 1);
  const adjustedTarget = list.findIndex(f => f.id === targetFilterId);
  const insertAt = position === 'above' ? adjustedTarget + 1 : adjustedTarget;
  list.splice(Math.max(0, Math.min(list.length, insertAt)), 0, moved);
  return {
    ...layer,
    smartFilters: list,
  };
}

export function duplicateSmartFilterInLayer(
  layer: Layer,
  filterId: string
): { layer: Layer; duplicated: SmartFilterItem | null } {
  if (!layer.smartFilters) return { layer, duplicated: null };
  const idx = layer.smartFilters.findIndex(f => f.id === filterId);
  if (idx === -1) return { layer, duplicated: null };
  const orig = layer.smartFilters[idx];
  const duplicated: SmartFilterItem = {
    ...orig,
    id: `sf_${Date.now()}_${++filterSeq}_${Math.random().toString(36).slice(2, 5)}`,
    data: structuredClone(orig.data),
  };
  const nextFilters = [...layer.smartFilters];
  nextFilters.splice(idx + 1, 0, duplicated);
  return {
    layer: { ...layer, smartFilters: nextFilters },
    duplicated,
  };
}

export function toggleAllSmartFiltersInLayer(layer: Layer, forceEnabled?: boolean): Layer {
  if (layer.type !== 'smart_object') return layer;
  const current = layer.smartFiltersEnabled ?? true;
  return {
    ...layer,
    smartFiltersEnabled: forceEnabled !== undefined ? forceEnabled : !current,
  };
}

export function canLayerReceiveSmartFilters(layer: Layer | undefined | null): boolean {
  if (!layer) return false;
  return (
    layer.type !== 'group' &&
    layer.type !== 'adjustment' &&
    layer.type !== 'empty'
  );
}

function ensureSmartObjectLayerForFilterCopy(layer: Layer): Layer {
  if (layer.type === 'smart_object') return layer;
  const originalType =
    layer.type === 'raster' ||
    layer.type === 'vector' ||
    layer.type === 'text' ||
    layer.type === 'shape' ||
    layer.type === 'adjustment' ||
    layer.type === 'gradient'
      ? layer.type
      : 'raster';
  return {
    ...layer,
    type: 'smart_object',
    smartObjectData: {
      originalType,
      originalObjects: layer.objects ? JSON.parse(JSON.stringify(layer.objects)) : [],
      originalImageDataUrl: layer.imageDataUrl,
      originalSvgDataUrl: layer.svgDataUrl,
      originalWidth: layer.width,
      originalHeight: layer.height,
      originalAdjustmentData: layer.adjustmentData
        ? JSON.parse(JSON.stringify(layer.adjustmentData))
        : undefined,
      originalGradientData: layer.gradientData
        ? cloneGradientData(layer.gradientData)
        : undefined,
    },
  };
}

export function copySmartFiltersBetweenLayers(
  layers: Layer[],
  sourceLayerId: string,
  filterId: string | null,
  targetLayerId: string,
  options?: {
    createDefaultMask?: () => LayerMask;
    cloneFilterMask?: (mask: LayerMask) => LayerMask;
  }
): { layers: Layer[]; copiedFilters: SmartFilterItem[]; copiedStack: boolean } | null {
  const source = layers.find(l => l.id === sourceLayerId);
  const target = layers.find(l => l.id === targetLayerId);
  if (!source || source.type !== 'smart_object' || !source.smartFilters?.length) {
    return null;
  }
  if (!canLayerReceiveSmartFilters(target)) {
    return null;
  }

  // Single filter duplication onto same layer
  if (sourceLayerId === targetLayerId) {
    if (!filterId) return null;
    const { layer: updated, duplicated } = duplicateSmartFilterInLayer(source, filterId);
    if (!duplicated) return null;
    return {
      layers: layers.map(l => (l.id === sourceLayerId ? updated : l)),
      copiedFilters: [duplicated],
      copiedStack: false,
    };
  }

  let itemsToCopy: SmartFilterItem[];
  if (filterId) {
    const found = source.smartFilters.find(f => f.id === filterId);
    if (!found) return null;
    itemsToCopy = cloneSmartFilters([found]) ?? [];
  } else {
    itemsToCopy = cloneSmartFilters(source.smartFilters) ?? [];
  }
  if (itemsToCopy.length === 0) return null;

  const targetAsSo = ensureSmartObjectLayerForFilterCopy(target!);
  const existingFilters = targetAsSo.smartFilters ? [...targetAsSo.smartFilters] : [];
  const nextMask =
    targetAsSo.smartFiltersMask ??
    (!filterId && source.smartFiltersMask && options?.cloneFilterMask
      ? options.cloneFilterMask(source.smartFiltersMask)
      : options?.createDefaultMask?.());

  const updatedTarget: Layer = {
    ...targetAsSo,
    smartFilters: [...existingFilters, ...itemsToCopy],
    smartFiltersEnabled:
      existingFilters.length > 0
        ? targetAsSo.smartFiltersEnabled ?? true
        : filterId
        ? true
        : source.smartFiltersEnabled ?? true,
    smartFiltersCollapsed: false,
    ...(nextMask ? { smartFiltersMask: nextMask } : {}),
  };

  return {
    layers: layers.map(l => (l.id === targetLayerId ? updatedTarget : l)),
    copiedFilters: itemsToCopy,
    copiedStack: filterId === null,
  };
}

export function validateSmartFilterType(t: unknown): t is SmartFilterEffectType {
  return isSmartFilterEffectType(t);
}

// ---------- CPU Blend Mode & Filter Stack Evaluation ----------

function softLightChannel(cb: number, cs: number): number {
  if (cs <= 0.5) {
    return cb - (1 - 2 * cs) * cb * (1 - cb);
  }
  const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(Math.max(0, cb));
  return cb + (2 * cs - 1) * (d - cb);
}

/**
 * Matches W3C Compositing / WebGL2 `applyBlendMode` formulas per normalized [0..1] channel.
 */
export function blendChannel01(cb: number, cs: number, mode: BlendMode): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'overlay':
      return cb < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken':
      return Math.min(cb, cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'color-dodge':
      if (cb <= 0.0001) return 0;
      if (cs >= 0.9999) return 1;
      return Math.min(1, cb / Math.max(0.0001, 1 - cs));
    case 'color-burn':
      if (cb >= 0.9999) return 1;
      if (cs <= 0.0001) return 0;
      return 1 - Math.min(1, (1 - cb) / Math.max(0.0001, cs));
    case 'hard-light':
      return cs < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light':
      return softLightChannel(cb, cs);
    case 'difference':
      return Math.abs(cb - cs);
    case 'exclusion':
      return cb + cs - 2 * cb * cs;
    case 'normal':
    default:
      return cs;
  }
}

/**
 * Applies a sequence of Smart Filters (and optional shared grayscale filterMaskAlpha 0..255)
 * to a straight-alpha RGBA buffer without mutating the input array.
 * Note: `filterMaskAlpha` only blends between unfiltered `baseRgba` and filtered output;
 * it NEVER modifies `baseRgba`'s original alpha channel.
 */
export function applySmartFilterStackToRgba(
  baseRgba: Uint8ClampedArray,
  width: number,
  height: number,
  layer: Pick<Layer, 'smartFilters' | 'smartFiltersEnabled'>,
  filterMaskAlpha?: Uint8ClampedArray | null,
  coordContext?: FilterCoordContext,
  pbrOptions?: {
    layerResolver?: (layerId: string) => import('../pbr/types').PbrSourceImage | null | undefined;
    includeVisualPreview?: boolean;
    backdropRgba?: Uint8ClampedArray;
  }
): Uint8ClampedArray {
  const work = new Uint8ClampedArray(baseRgba);
  if (layer.smartFiltersEnabled === false || !layer.smartFilters || layer.smartFilters.length === 0) {
    return work;
  }

  const activeFilters = layer.smartFilters.filter(
    f => f.enabled && Number.isFinite(f.opacity) && f.opacity > 0
  );
  if (activeFilters.length === 0) {
    return work;
  }

  const effCoord: FilterCoordContext = coordContext ?? {
    docWidth: width,
    docHeight: height,
    offsetX: 0,
    offsetY: 0,
    scaleX: 1,
    scaleY: 1,
  };

  let scratch: Uint8ClampedArray = new Uint8ClampedArray(work.length);

  for (const filter of activeFilters) {
    if (isProfessionalFilterType(filter.data.type)) {
      scratch = applyProfessionalFilterCpu(
        work,
        width,
        height,
        filter.data as ProfessionalFilterData,
        effCoord,
        null,
        pbrOptions
      );
    } else if (isPixelAdjustmentType(filter.data.type)) {
      scratch.set(work);
      const imgDataLike = {
        data: scratch,
        width,
        height,
      } as unknown as ImageData;
      applyAdjustmentLayer(imgDataLike, filter.data as AdjustmentLayerData);
    } else {
      continue;
    }

    const op = Math.max(0, Math.min(1, filter.opacity));
    const mode = filter.blendMode || 'normal';

    if (mode === 'normal' && op >= 0.9999) {
      work.set(scratch);
      continue;
    }

    for (let i = 0; i < work.length; i += 4) {
      const wa = work[i + 3];
      const sa = scratch[i + 3];
      if (wa === 0 && sa === 0) continue;

      if (mode === 'normal') {
        if (wa === sa) {
          work[i] = Math.round(work[i] + (scratch[i] - work[i]) * op);
          work[i + 1] = Math.round(work[i + 1] + (scratch[i + 1] - work[i + 1]) * op);
          work[i + 2] = Math.round(work[i + 2] + (scratch[i + 2] - work[i + 2]) * op);
        } else {
          // Premultiplied mix when spatial filter changed pixel alpha (blur/bloom/liquify)
          const wA01 = wa / 255;
          const sA01 = sa / 255;
          const outA01 = wA01 + (sA01 - wA01) * op;
          if (outA01 <= 1e-4) {
            work[i] = work[i + 1] = work[i + 2] = work[i + 3] = 0;
          } else {
            const pr = work[i] * wA01 * (1 - op) + scratch[i] * sA01 * op;
            const pg = work[i + 1] * wA01 * (1 - op) + scratch[i + 1] * sA01 * op;
            const pb = work[i + 2] * wA01 * (1 - op) + scratch[i + 2] * sA01 * op;
            work[i] = Math.max(0, Math.min(255, Math.round(pr / outA01)));
            work[i + 1] = Math.max(0, Math.min(255, Math.round(pg / outA01)));
            work[i + 2] = Math.max(0, Math.min(255, Math.round(pb / outA01)));
            work[i + 3] = Math.max(0, Math.min(255, Math.round(outA01 * 255)));
          }
        }
      } else {
        const bR = blendChannel01(work[i] / 255, scratch[i] / 255, mode) * 255;
        const bG = blendChannel01(work[i + 1] / 255, scratch[i + 1] / 255, mode) * 255;
        const bB = blendChannel01(work[i + 2] / 255, scratch[i + 2] / 255, mode) * 255;
        work[i] = Math.max(0, Math.min(255, Math.round(work[i] + (bR - work[i]) * op)));
        work[i + 1] = Math.max(0, Math.min(255, Math.round(work[i + 1] + (bG - work[i + 1]) * op)));
        work[i + 2] = Math.max(0, Math.min(255, Math.round(work[i + 2] + (bB - work[i + 2]) * op)));
        work[i + 3] = Math.max(0, Math.min(255, Math.round(wa + (sa - wa) * op)));
      }
    }
  }

  if (filterMaskAlpha && filterMaskAlpha.length >= width * height) {
    blendAdjustedPixelsWithMask(baseRgba, work, filterMaskAlpha, work);
  }

  return work;
}

// ---------- Document Image Size, Canvas Size, and Rotation Math ----------

export function computeCanvasResizeOffset(
  oldW: number,
  oldH: number,
  newW: number,
  newH: number,
  anchor: CanvasAnchor
): { dx: number; dy: number } {
  const dw = newW - oldW;
  const dh = newH - oldH;
  let dx = 0;
  let dy = 0;

  if (anchor.endsWith('c')) dx = Math.round(dw / 2);
  else if (anchor.endsWith('r')) dx = Math.round(dw);

  if (anchor.startsWith('m')) dy = Math.round(dh / 2);
  else if (anchor.startsWith('b')) dy = Math.round(dh);

  return { dx, dy };
}

export function rotateOrFlipRgbaBuffer(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  op: DocumentRotateOp
): { data: Uint8ClampedArray; width: number; height: number } {
  const dstW = op === 'cw90' || op === 'ccw90' ? srcH : srcW;
  const dstH = op === 'cw90' || op === 'ccw90' ? srcW : srcH;
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  for (let sy = 0; sy < srcH; sy++) {
    for (let sx = 0; sx < srcW; sx++) {
      let dx = sx;
      let dy = sy;
      switch (op) {
        case 'cw90':
          dx = srcH - 1 - sy;
          dy = sx;
          break;
        case 'ccw90':
          dx = sy;
          dy = srcW - 1 - sx;
          break;
        case '180':
          dx = srcW - 1 - sx;
          dy = srcH - 1 - sy;
          break;
        case 'flip-h':
          dx = srcW - 1 - sx;
          dy = sy;
          break;
        case 'flip-v':
          dx = sx;
          dy = srcH - 1 - sy;
          break;
      }
      const sIdx = (sy * srcW + sx) * 4;
      const dIdx = (dy * dstW + dx) * 4;
      out[dIdx] = src[sIdx];
      out[dIdx + 1] = src[sIdx + 1];
      out[dIdx + 2] = src[sIdx + 2];
      out[dIdx + 3] = src[sIdx + 3];
    }
  }

  return { data: out, width: dstW, height: dstH };
}

export function resizeRgbaBufferBilinear(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const w = Math.max(1, Math.round(dstW));
  const h = Math.max(1, Math.round(dstH));
  if (w === srcW && h === srcH) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(w * h * 4);
  const scaleX = srcW / w;
  const scaleY = srcH / h;

  for (let dy = 0; dy < h; dy++) {
    const fy = Math.max(0, Math.min(srcH - 1, (dy + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const ty = fy - y0;

    for (let dx = 0; dx < w; dx++) {
      const fx = Math.max(0, Math.min(srcW - 1, (dx + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const tx = fx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dIdx = (dy * w + dx) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src[i00 + c] + (src[i10 + c] - src[i00 + c]) * tx;
        const bot = src[i01 + c] + (src[i11 + c] - src[i01 + c]) * tx;
        out[dIdx + c] = Math.max(0, Math.min(255, Math.round(top + (bot - top) * ty)));
      }
    }
  }
  return out;
}

export function transformRectForDocumentOp(
  x: number,
  y: number,
  w: number,
  h: number,
  rotation: number,
  docW: number,
  docH: number,
  op: DocumentRotateOp
): { x: number; y: number; width: number; height: number; rotation: number } {
  const rotNorm = (((rotation || 0) % 360) + 360) % 360;
  switch (op) {
    case 'cw90':
      return {
        x: docH - (y + h),
        y: x,
        width: h,
        height: w,
        rotation: (rotNorm + 90) % 360,
      };
    case 'ccw90':
      return {
        x: y,
        y: docW - (x + w),
        width: h,
        height: w,
        rotation: (rotNorm + 270) % 360,
      };
    case '180':
      return {
        x: docW - (x + w),
        y: docH - (y + h),
        width: w,
        height: h,
        rotation: (rotNorm + 180) % 360,
      };
    case 'flip-h':
      return {
        x: docW - (x + w),
        y,
        width: w,
        height: h,
        rotation: (360 - rotNorm) % 360,
      };
    case 'flip-v':
      return {
        x,
        y: docH - (y + h),
        width: w,
        height: h,
        rotation: (360 - rotNorm) % 360,
      };
  }
}

function mapDocPointForOp(
  px: number,
  py: number,
  docW: number,
  docH: number,
  op: DocumentRotateOp
): { x: number; y: number } {
  switch (op) {
    case 'cw90':
      return { x: docH - py, y: px };
    case 'ccw90':
      return { x: py, y: docW - px };
    case '180':
      return { x: docW - px, y: docH - py };
    case 'flip-h':
      return { x: docW - px, y: py };
    case 'flip-v':
      return { x: px, y: docH - py };
  }
}

export function transformVectorObjectForDocumentOp(
  obj: VectorObject,
  layerX: number,
  layerY: number,
  nextLayerX: number,
  nextLayerY: number,
  docW: number,
  docH: number,
  op: DocumentRotateOp
): VectorObject {
  const absX = layerX + obj.x;
  const absY = layerY + obj.y;
  const cx = absX + obj.width / 2;
  const cy = absY + obj.height / 2;
  const mappedCenter = mapDocPointForOp(cx, cy, docW, docH, op);

  const isSwap = op === 'cw90' || op === 'ccw90';
  const nextW = obj.width;
  const nextH = obj.height;
  const rotNorm = (((obj.rotation || 0) % 360) + 360) % 360;
  let nextRot = rotNorm;
  if (op === 'cw90') nextRot = (rotNorm + 90) % 360;
  else if (op === 'ccw90') nextRot = (rotNorm + 270) % 360;
  else if (op === '180') nextRot = (rotNorm + 180) % 360;
  else if (op === 'flip-h' || op === 'flip-v') nextRot = (360 - rotNorm) % 360;

  let nextPoints = obj.points;
  if (obj.points && obj.points.length > 0) {
    nextPoints = obj.points.map(pt => {
      const m = mapDocPointForOp(layerX + pt.x, layerY + pt.y, docW, docH, op);
      const mIn = pt.handleIn
        ? mapDocPointForOp(layerX + pt.handleIn.x, layerY + pt.handleIn.y, docW, docH, op)
        : undefined;
      const mOut = pt.handleOut
        ? mapDocPointForOp(layerX + pt.handleOut.x, layerY + pt.handleOut.y, docW, docH, op)
        : undefined;
      return {
        x: Math.round((m.x - nextLayerX) * 10) / 10,
        y: Math.round((m.y - nextLayerY) * 10) / 10,
        handleIn: mIn
          ? {
              x: Math.round((mIn.x - nextLayerX) * 10) / 10,
              y: Math.round((mIn.y - nextLayerY) * 10) / 10,
            }
          : undefined,
        handleOut: mOut
          ? {
              x: Math.round((mOut.x - nextLayerX) * 10) / 10,
              y: Math.round((mOut.y - nextLayerY) * 10) / 10,
            }
          : undefined,
      };
    });
  }

  return {
    ...obj,
    x: Math.round(mappedCenter.x - nextW / 2 - nextLayerX),
    y: Math.round(mappedCenter.y - nextH / 2 - nextLayerY),
    width: isSwap && obj.type === 'path' ? obj.height : nextW,
    height: isSwap && obj.type === 'path' ? obj.width : nextH,
    rotation: nextRot,
    ...(nextPoints ? { points: nextPoints } : {}),
  };
}
