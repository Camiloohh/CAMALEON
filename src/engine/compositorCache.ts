/**
 * Pure Compositor Caching, Stack-Split Planning, Region Scissor Math,
 * and Adaptive Preview-to-Full Quality Budget calculations for WebGL2Compositor.
 */
import { DocumentSettings, Layer, LayerMask, Point, VectorObject } from '../types/editor';
import { GradientLayerData } from '../types/gradient';
import { SurfaceStore } from './SurfaceStore';
import { TiledSurface } from './TiledSurface';
import { isRasterBackedLayer } from '../utils/rasterBounds';
import { getClippingRunRange } from '../utils/clippingMasks';
import { serializeLayerStyles } from '../utils/layerStyles';
import { getFilterUpstreamLayerIds } from '../pbr/dependencyGraph';
import { isProfessionalFilterType } from '../types/adjustments';
import { ProfessionalFilterData } from '../filters/types';

export function hasActiveGlassmorphismEffect(
  layer: Layer,
  override?: LiveOverrideSigInput
): boolean {
  const filters =
    override?.smartFiltersOverride !== undefined
      ? override.smartFiltersOverride
      : layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
      ? layer.smartFilters
      : undefined;
  return Boolean(
    filters?.some(f => f.enabled && (f.opacity ?? 1) > 0 && f.data?.type === 'glassmorphism')
  );
}

export function hasActiveLensFlareEffect(
  layer: Layer,
  override?: LiveOverrideSigInput
): boolean {
  const filters =
    override?.smartFiltersOverride !== undefined
      ? override.smartFiltersOverride
      : layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
      ? layer.smartFilters
      : undefined;
  return Boolean(
    filters?.some(f => f.enabled && (f.opacity ?? 1) > 0 && f.data?.type === 'lens-flare')
  );
}

export type CompositorQualityMode = 'interactive' | 'settled' | 'full';

export interface QualityBudgets {
  mode: CompositorQualityMode;
  maxFboDim: number;
  maskFeatherCap: number;
  maskMorphologyCap: number;
  effectivePreviewScale: number;
}

export interface DocRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScissorBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiveOverrideSigInput {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  quadCorners?: [Point, Point, Point, Point];
  surfaceId?: string;
  objects?: VectorObject[];
  mask?: LayerMask;
  filterMask?: LayerMask;
  gradientData?: GradientLayerData;
  layerStyles?: import('../utils/layerStyles').LayerStylesConfig;
  smartFiltersOverride?: import('../types/adjustments').SmartFilterItem[];
  liveLiquifyField?: {
    width: number;
    height: number;
    rgba: Uint8Array;
    version: number;
    maxDisplacementPx: number;
    meshIntensity: number;
    edgeMode: 'clamp' | 'transparent';
  };
  cutoutOverlay?: {
    surfaceId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  };
}

export interface CompositorStackPlan {
  rootLayers: Layer[];
  childrenByParent: Map<string, Layer[]>;
  focusRootIndex: number;
  focusRunStart: number;
  focusRunEnd: number;
  focusRootId: string | null;
  prefixSig: string;
  suffixSig: string;
  canCacheSuffix: boolean;
  hasVisibleSuffix: boolean;
  fullSig: string;
}

export interface VisDocRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_VRAM_BUDGET_BYTES = 320 * 1024 * 1024;

const objectJsonWeakCache = new WeakMap<object, string>();

export function fastSerializeRef(val: unknown): string {
  if (!val || typeof val !== 'object') return String(val ?? '');
  const cached = objectJsonWeakCache.get(val);
  if (cached !== undefined) return cached;
  const serialized = JSON.stringify(val);
  objectJsonWeakCache.set(val, serialized);
  return serialized;
}

/**
 * Premultiplies straight-alpha RGBA tile pixels into `dst` so WebGL2 `texSubImage3D`
 * can upload with `UNPACK_PREMULTIPLY_ALPHA_WEBGL = 0` while preserving fringe-free
 * hardware bilinear filtering.
 */
export function premultiplyTileRgba(
  src: Uint8ClampedArray,
  dst: Uint8Array,
  byteLength = src.byteLength
): Uint8Array {
  const len = Math.min(byteLength, src.byteLength, dst.byteLength);
  for (let i = 0; i < len; i += 4) {
    const a = src[i + 3];
    if (a === 255) {
      dst[i] = src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[i + 2];
      dst[i + 3] = 255;
    } else if (a === 0) {
      dst[i] = 0;
      dst[i + 1] = 0;
      dst[i + 2] = 0;
      dst[i + 3] = 0;
    } else {
      dst[i] = ((src[i] * a + 127) / 255) | 0;
      dst[i + 1] = ((src[i + 1] * a + 127) / 255) | 0;
      dst[i + 2] = ((src[i + 2] * a + 127) / 255) | 0;
      dst[i + 3] = a;
    }
  }
  return dst;
}

/**
 * Expands the visible document AABB by `marginRatio` on each side (default 25%) and clamps
 * to document bounds `[0, docWidth] x [0, docHeight]` so small pans hit the cached scene FBO.
 */
export function computePaddedCacheVisDoc(
  visDoc: VisDocRect,
  docWidth: number,
  docHeight: number,
  marginRatio = 0.25
): VisDocRect {
  const padX = Math.max(0, visDoc.w * marginRatio);
  const padY = Math.max(0, visDoc.h * marginRatio);
  const x0 = Math.max(0, visDoc.x - padX);
  const y0 = Math.max(0, visDoc.y - padY);
  const x1 = Math.min(docWidth, visDoc.x + visDoc.w + padX);
  const y1 = Math.min(docHeight, visDoc.y + visDoc.h + padY);
  return {
    x: x0,
    y: y0,
    w: Math.max(1, x1 - x0),
    h: Math.max(1, y1 - y0),
  };
}

/**
 * Returns true if `cacheVisDoc` completely contains `visDoc` within `epsilon` doc pixels.
 */
export function doesCacheVisDocCover(
  cacheVisDoc: VisDocRect,
  visDoc: VisDocRect,
  epsilon = 0.5
): boolean {
  return (
    cacheVisDoc.x <= visDoc.x + epsilon &&
    cacheVisDoc.y <= visDoc.y + epsilon &&
    cacheVisDoc.x + cacheVisDoc.w >= visDoc.x + visDoc.w - epsilon &&
    cacheVisDoc.y + cacheVisDoc.h >= visDoc.y + visDoc.h - epsilon
  );
}

/**
 * Tracks GPU cache VRAM allocations in LRU order and evicts oldest unpinned entries above budget.
 */
export class VramLruTracker<K = string> {
  private entries = new Map<K, number>();
  private totalBytes = 0;

  touch(key: K, bytes: number): void {
    const safeBytes = Math.max(0, bytes);
    const prev = this.entries.get(key);
    if (prev !== undefined) {
      this.totalBytes -= prev;
      this.entries.delete(key);
    }
    this.entries.set(key, safeBytes);
    this.totalBytes += safeBytes;
  }

  delete(key: K): number {
    const prev = this.entries.get(key);
    if (prev === undefined) return 0;
    this.entries.delete(key);
    this.totalBytes -= prev;
    return prev;
  }

  has(key: K): boolean {
    return this.entries.has(key);
  }

  getTotalBytes(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.totalBytes = 0;
  }

  evictToBudget(
    budgetBytes: number,
    pinnedKeys?: ReadonlySet<K>,
    onEvict?: (key: K, bytes: number) => void
  ): K[] {
    const evicted: K[] = [];
    if (this.totalBytes <= budgetBytes) return evicted;
    for (const [key, bytes] of Array.from(this.entries.entries())) {
      if (this.totalBytes <= budgetBytes) break;
      if (pinnedKeys?.has(key)) continue;
      this.entries.delete(key);
      this.totalBytes -= bytes;
      evicted.push(key);
      onEvict?.(key, bytes);
    }
    return evicted;
  }
}

/**
 * Computes GPU FBO & Mask resolution budgets for interactive vs. settled vs. full-precision renders.
 * - interactive: capped at 768px (morphology), 1024px (GPU feather), 2048px (FBO) for 60fps interaction
 * - settled: raises FBO & GPU feather up to min(maxTexSize, 4096) and morphology up to 2048px (or 4096px when zoomed in)
 * - full: full document precision up to min(maxTexSize, 4096) across all passes
 */
export function computeQualityBudgets(params: {
  docWidth: number;
  docHeight: number;
  zoom: number;
  dpr?: number;
  previewScale?: number;
  qualityMode?: CompositorQualityMode;
  maxTextureSize?: number;
}): QualityBudgets {
  const hwMax = Math.max(1024, Math.min(8192, Math.round(params.maxTextureSize ?? 4096)));
  const docMax = Math.max(1, Math.round(Math.max(params.docWidth, params.docHeight)));
  const zoom = Math.max(0.05, params.zoom || 1);
  const dpr = Math.max(1, params.dpr || 1);
  const pScale = params.previewScale ?? 1;

  let mode: CompositorQualityMode;
  if (params.qualityMode) {
    mode = params.qualityMode;
  } else {
    mode = pScale < 0.999 ? 'interactive' : 'settled';
  }

  if (mode === 'interactive') {
    return {
      mode,
      maxFboDim: Math.min(hwMax, 2048),
      maskFeatherCap: Math.min(hwMax, docMax, 1024),
      maskMorphologyCap: Math.min(hwMax, docMax, 768),
      effectivePreviewScale: Math.max(0.25, Math.min(1, pScale)),
    };
  }

  if (mode === 'full') {
    const fullCap = Math.min(hwMax, docMax, 4096);
    return {
      mode,
      maxFboDim: Math.min(hwMax, 4096),
      maskFeatherCap: fullCap,
      maskMorphologyCap: fullCap,
      effectivePreviewScale: 1,
    };
  }

  // 'settled': full FBO & GPU feather resolution (up to 4096), high-res morphology (2048 default, up to 4096 when zoomed in)
  const zoomedIn = zoom * dpr > 1.15;
  const morphCap = Math.min(hwMax, docMax, zoomedIn ? 4096 : 2048);
  return {
    mode: 'settled',
    maxFboDim: Math.min(hwMax, 4096),
    maskFeatherCap: Math.min(hwMax, docMax, 4096),
    maskMorphologyCap: morphCap,
    effectivePreviewScale: 1,
  };
}

export function computeMaskBaseSignature(
  mask: LayerMask | undefined,
  layerId: string,
  doc: DocumentSettings,
  surfaceStore: SurfaceStore
): string {
  if (!mask || !mask.enabled) return 'nomask';
  const surf = mask.surfaceId ? surfaceStore.get(mask.surfaceId) : undefined;
  const surfVer = surf ? `${surf.id}:${surf.version}:${surf.tiles.size}` : `${mask.imageDataUrl?.length || 0}`;
  return [
    layerId,
    surfVer,
    mask.feather ?? 0,
    mask.expandContract ?? 0,
    mask.smooth ?? 0,
    mask.density ?? 100,
    mask.x || 0,
    mask.y || 0,
    mask.width || doc.width,
    mask.height || doc.height,
    mask.rotation || 0,
    mask.backgroundValue ?? 255,
    doc.width,
    doc.height,
  ].join(':');
}

export function computeSmartFiltersSignature(
  layer: Layer,
  doc: DocumentSettings,
  surfaceStore: SurfaceStore,
  override?: LiveOverrideSigInput,
  maskMaxCap?: number,
  allLayers?: Layer[]
): string {
  const hasOverrideFilters = override?.smartFiltersOverride !== undefined;
  const effFilters = hasOverrideFilters
    ? override!.smartFiltersOverride!
    : layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
    ? layer.smartFilters || []
    : [];
  const active = effFilters.filter(f => f.enabled && (f.opacity ?? 1) > 0);
  const liqVer = override?.liveLiquifyField
    ? `|liq=${override.liveLiquifyField.version}:${override.liveLiquifyField.meshIntensity}:${override.liveLiquifyField.edgeMode}`
    : '';
  if (active.length === 0 && !liqVer) return 'nosf';

  const effFm = override?.filterMask ?? layer.smartFiltersMask;
  const fmSig = effFm?.enabled
    ? `${computeMaskBaseSignature(effFm, `${layer.id}:fmask`, doc, surfaceStore)}${maskMaxCap !== undefined ? `|cap=${maskMaxCap}` : ''}`
    : 'nofm';
  const filtersSig = active
    .map(f => {
      let depVer = '';
      if (allLayers && allLayers.length > 0 && isProfessionalFilterType(f.type)) {
        const upIds = getFilterUpstreamLayerIds(f.data as ProfessionalFilterData);
        if (upIds.length > 0) {
          depVer = `^${upIds
            .map(uid => {
              const ul = allLayers.find(x => x.id === uid);
              if (!ul) return `${uid}:missing`;
              const us = ul.surfaceId ? surfaceStore.get(ul.surfaceId) : undefined;
              return `${uid}@${us ? us.version : ul.surfaceVersion ?? 0}:${ul.visible ? 1 : 0}`;
            })
            .join('+')}`;
        }
      }
      return `${f.id}:${f.blendMode}:${f.opacity}:${fastSerializeRef(f.data)}${depVer}`;
    })
    .join(',');
  return `${filtersSig}|fm=${fmSig}${liqVer}`;
}

export function computeLeafRawContentSignature(
  layer: Layer,
  doc: DocumentSettings,
  surfaceStore: SurfaceStore,
  override?: LiveOverrideSigInput
): string {
  const lX = override?.x ?? layer.x ?? 0;
  const lY = override?.y ?? layer.y ?? 0;
  const lW = override?.width ?? layer.width ?? doc.width;
  const lH = override?.height ?? layer.height ?? doc.height;
  const lRot = override?.rotation ?? layer.rotation ?? 0;
  const effSurfaceId = override?.surfaceId ?? layer.surfaceId;

  let pixelSig = '';
  if (layer.type === 'adjustment' && layer.adjustmentData) {
    pixelSig = `adj:${fastSerializeRef(layer.adjustmentData)}`;
  } else if (layer.type === 'gradient') {
    const effGrad = override?.gradientData ?? layer.gradientData;
    pixelSig = `grad:${effGrad ? fastSerializeRef(effGrad) : 'none'}`;
  } else if (
    layer.type === 'smart_object' &&
    layer.smartObjectData?.originalType === 'gradient' &&
    layer.smartObjectData.originalGradientData
  ) {
    const effGrad =
      override?.gradientData ?? layer.gradientData ?? layer.smartObjectData.originalGradientData;
    pixelSig = `so_grad:${fastSerializeRef(effGrad)}`;
  } else {
    if (isRasterBackedLayer(layer)) {
      const surf: TiledSurface | undefined = effSurfaceId ? surfaceStore.get(effSurfaceId) : undefined;
      if (surf) {
        pixelSig += `surf:${surf.id}@${surf.version}#${surf.tiles.size}:${surf.defaultFill.join(',')}`;
      } else {
        const url =
          layer.imageDataUrl ||
          (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
        pixelSig += `url:${url ? `${url.length}:${url.slice(0, 32)}` : 'none'}`;
      }
      if (override?.cutoutOverlay) {
        const co = override.cutoutOverlay;
        const cs = surfaceStore.get(co.surfaceId);
        pixelSig += `|cut:${co.surfaceId}@${cs?.version || 0}:${co.x},${co.y},${co.width},${co.height},${co.rotation}`;
      }
    }

    const objs =
      override?.objects ??
      (layer.objects && layer.objects.length > 0
        ? layer.objects
        : layer.type === 'smart_object'
        ? layer.smartObjectData?.originalObjects
        : undefined);
    const svgUrl =
      layer.svgDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);

    if (objs && objs.length > 0) {
      pixelSig += `|vec:${fastSerializeRef(objs)}`;
    } else if (svgUrl) {
      pixelSig += `|svg:${svgUrl.length}:${svgUrl.slice(0, 32)}`;
    }
  }

  const quadSig = override?.quadCorners
    ? `|q=${override.quadCorners.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(';')}`
    : '';

  const techSig =
    (layer.technicalMapMeta ? `|tech=${fastSerializeRef(layer.technicalMapMeta)}` : '') +
    (layer.specialEffectMeta ? `|sfx=${fastSerializeRef(layer.specialEffectMeta)}` : '');

  return `${layer.id}|${layer.type}|${lX},${lY},${lW},${lH},${lRot}${quadSig}|${pixelSig}${techSig}`;
}

export function computeLeafContentSignature(
  layer: Layer,
  doc: DocumentSettings,
  surfaceStore: SurfaceStore,
  override?: LiveOverrideSigInput,
  maskMaxCap?: number,
  compareOriginal = false,
  allLayers?: Layer[]
): string {
  const raw = computeLeafRawContentSignature(layer, doc, surfaceStore, override);
  if (compareOriginal) return raw;
  const sfSig = computeSmartFiltersSignature(layer, doc, surfaceStore, override, maskMaxCap, allLayers);
  return sfSig === 'nosf' ? raw : `${raw}|sf=${sfSig}`;
}

export function computeLeafLayerSignature(
  layer: Layer,
  doc: DocumentSettings,
  surfaceStore: SurfaceStore,
  override: LiveOverrideSigInput | undefined,
  maskMaxCap: number,
  compareOriginal = false,
  allLayers?: Layer[]
): string {
  if (!layer.visible || layer.opacity <= 0) return `${layer.id}:hidden`;
  if (compareOriginal && layer.type === 'adjustment') return `${layer.id}:hidden-orig`;
  const effMask = override?.mask ?? layer.mask;
  const maskSig = effMask?.enabled
    ? `${computeMaskBaseSignature(effMask, layer.id, doc, surfaceStore)}|cap=${maskMaxCap}`
    : 'nomask';
  const contentSig = computeLeafContentSignature(layer, doc, surfaceStore, override, maskMaxCap, compareOriginal, allLayers);
  const effStyles = override?.layerStyles ?? layer.layerStyles;
  const fxSig = compareOriginal ? 'none' : serializeLayerStyles(effStyles);
  return `${contentSig}|op=${layer.opacity}|bm=${layer.blendMode}|clip=${layer.clippingMask ? 1 : 0}|m=${maskSig}|fx=${fxSig}`;
}

export function computeGroupChildrenSignature(
  group: Layer,
  visibleChildren: Layer[],
  doc: DocumentSettings,
  surfaceStore: SurfaceStore,
  overrides: Map<string, LiveOverrideSigInput> | undefined,
  maskFeatherCap: number,
  maskMorphologyCap: number,
  compareOriginal = false,
  allLayers?: Layer[],
  childrenByParent?: Map<string, Layer[]>
): string {
  const childSigs = visibleChildren.map(c => {
    if (!c.visible || c.opacity <= 0) return `${c.id}:hidden:${!!c.clippingMask}`;
    const ov = overrides?.get(c.id);
    const m = ov?.mask ?? c.mask;
    const fm = ov?.filterMask ?? c.smartFiltersMask;
    const hasMorph =
      (m ? Math.abs(m.expandContract ?? 0) > 0.25 || (m.smooth ?? 0) > 0.25 : false) ||
      (fm ? Math.abs(fm.expandContract ?? 0) > 0.25 || (fm.smooth ?? 0) > 0.25 : false);
    const signature = computeLeafLayerSignature(
      c,
      doc,
      surfaceStore,
      ov,
      hasMorph ? maskMorphologyCap : maskFeatherCap,
      compareOriginal,
      allLayers
    );
    if (c.type !== 'group' || !childrenByParent) return signature;
    const nested = computeGroupChildrenSignature(
      c, childrenByParent.get(c.id) ?? [], doc, surfaceStore, overrides,
      maskFeatherCap, maskMorphologyCap, compareOriginal, allLayers, childrenByParent
    );
    return `${signature}|pass=${c.passThrough ? 1 : 0}|${nested}`;
  });
  return `${group.id}:children:[${childSigs.join(';')}]`;
}

/**
 * Analyzes the layer stack around an active layer/root node to split rendering into:
 * - reusable `prefixSig` (everything below focus root)
 * - `focusRootIndex` (the active root leaf or group being painted/transformed)
 * - reusable `suffixSig` (everything above focus root when associative Porter-Duff 'normal' compositing applies)
 */
export function analyzeCompositorStackPlan(
  doc: DocumentSettings,
  layers: Layer[],
  surfaceStore: SurfaceStore,
  overrides: Map<string, LiveOverrideSigInput> | undefined,
  focusLayerId: string | null | undefined,
  maskFeatherCap: number,
  maskMorphologyCap: number,
  colorOptions?: { blendColorPolicy?: string; compareOriginal?: boolean }
): CompositorStackPlan {
  const compareOriginal = Boolean(colorOptions?.compareOriginal);
  const blendPolicy = colorOptions?.blendColorPolicy || 'srgb-companded';
  const rootLayers = layers.filter(l => !l.parentId);
  const childrenByParent = new Map<string, Layer[]>();
  for (const l of layers) {
    if (l.parentId) {
      let arr = childrenByParent.get(l.parentId);
      if (!arr) {
        arr = [];
        childrenByParent.set(l.parentId, arr);
      }
      arr.push(l);
    }
  }

  let focusRootIndex = -1;
  if (focusLayerId) {
    for (let i = 0; i < rootLayers.length; i++) {
      const r = rootLayers[i];
      if (r.id === focusLayerId) {
        focusRootIndex = i;
        break;
      }
      if (r.type === 'group') {
        const children = layers.filter(c => c.parentId === r.id);
        if (children.some(c => c.id === focusLayerId)) {
          focusRootIndex = i;
          break;
        }
      }
    }
  }

  const rootSignatures: string[] = new Array(rootLayers.length);
  const rootIsVisible: boolean[] = new Array(rootLayers.length);
  const rootIsAssociativeAbove: boolean[] = new Array(rootLayers.length);

  for (let i = 0; i < rootLayers.length; i++) {
    const r = rootLayers[i];
    if (!r.visible || r.opacity <= 0) {
      rootSignatures[i] = `${r.id}:hidden`;
      rootIsVisible[i] = false;
      rootIsAssociativeAbove[i] = true;
      continue;
    }

    if (r.type === 'group') {
      const visChildren = childrenByParent.get(r.id) || [];
      if (visChildren.length === 0) {
        rootSignatures[i] = `${r.id}:emptygroup`;
        rootIsVisible[i] = false;
        rootIsAssociativeAbove[i] = true;
        continue;
      }
      const gOv = overrides?.get(r.id);
      const gMask = gOv?.mask ?? r.mask;
      const gHasMorph = gMask
        ? Math.abs(gMask.expandContract ?? 0) > 0.25 || (gMask.smooth ?? 0) > 0.25
        : false;
      const gMaskSig = gMask?.enabled
        ? `${computeMaskBaseSignature(gMask, r.id, doc, surfaceStore)}|cap=${
            gHasMorph ? maskMorphologyCap : maskFeatherCap
          }`
        : 'nomask';
      const chSig = computeGroupChildrenSignature(
        r,
        visChildren,
        doc,
        surfaceStore,
        overrides,
        maskFeatherCap,
        maskMorphologyCap,
        compareOriginal,
        layers,
        childrenByParent
      );
      const effGStyles = gOv?.layerStyles ?? r.layerStyles;
      const gFxSig = compareOriginal ? 'none' : serializeLayerStyles(effGStyles);
      const groupHasGlass =
        !compareOriginal &&
        visChildren.some(c => hasActiveGlassmorphismEffect(c, overrides?.get(c.id)));
      rootSignatures[i] = `grp:${chSig}|pass=${r.passThrough ? 1 : 0}|op=${r.opacity}|bm=${r.blendMode}|clip=${r.clippingMask ? 1 : 0}|m=${gMaskSig}|fx=${gFxSig}`;
      rootIsVisible[i] = true;
      rootIsAssociativeAbove[i] = !r.passThrough && r.blendMode === 'normal' && !groupHasGlass;
    } else {
      if (compareOriginal && r.type === 'adjustment') {
        rootSignatures[i] = `${r.id}:hidden-orig`;
        rootIsVisible[i] = false;
        rootIsAssociativeAbove[i] = true;
        continue;
      }
      const ov = overrides?.get(r.id);
      const m = ov?.mask ?? r.mask;
      const fm = ov?.filterMask ?? r.smartFiltersMask;
      const hasMorph =
        (m ? Math.abs(m.expandContract ?? 0) > 0.25 || (m.smooth ?? 0) > 0.25 : false) ||
        (fm ? Math.abs(fm.expandContract ?? 0) > 0.25 || (fm.smooth ?? 0) > 0.25 : false);
      rootSignatures[i] = computeLeafLayerSignature(
        r,
        doc,
        surfaceStore,
        ov,
        hasMorph ? maskMorphologyCap : maskFeatherCap,
        compareOriginal,
        layers
      );
      rootIsVisible[i] = true;
      const hasGlass = !compareOriginal && hasActiveGlassmorphismEffect(r, ov);
      rootIsAssociativeAbove[i] = r.type !== 'adjustment' && r.blendMode === 'normal' && !hasGlass;
    }
  }

  const [focusRunStart, focusRunEnd] =
    focusRootIndex >= 0
      ? getClippingRunRange(rootLayers, focusRootIndex)
      : [rootLayers.length, -1];

  const splitIdx = focusRootIndex >= 0 ? focusRunStart : rootLayers.length;
  const docSpace = doc.colorSpace || 'srgb';
  const docHeaderSig = `cs=${docSpace}|bp=${blendPolicy}|cmp=${compareOriginal ? 1 : 0}|bg=${doc.backgroundColor || 'transparent'}`;
  const prefixParts: string[] = [docHeaderSig];
  for (let i = 0; i < splitIdx; i++) {
    if (rootIsVisible[i]) prefixParts.push(rootSignatures[i]);
  }
  const prefixSig = prefixParts.join('||');

  let canCacheSuffix = focusRootIndex >= 0 && focusRunEnd < rootLayers.length - 1;
  let hasVisibleSuffix = false;
  const suffixParts: string[] = [];
  if (canCacheSuffix) {
    for (let i = focusRunEnd + 1; i < rootLayers.length; i++) {
      if (!rootIsVisible[i]) continue;
      hasVisibleSuffix = true;
      if (!rootIsAssociativeAbove[i]) {
        canCacheSuffix = false;
        break;
      }
      suffixParts.push(rootSignatures[i]);
    }
  }
  if (!hasVisibleSuffix) canCacheSuffix = false;

  const suffixSig = canCacheSuffix ? suffixParts.join('||') : '';
  const fullSig = [
    docHeaderSig,
    ...rootSignatures,
  ].join('||');

  return {
    rootLayers,
    childrenByParent,
    focusRootIndex,
    focusRunStart,
    focusRunEnd,
    focusRootId: focusRootIndex >= 0 ? rootLayers[focusRootIndex].id : null,
    prefixSig,
    suffixSig,
    canCacheSuffix,
    hasVisibleSuffix,
    fullSig,
  };
}

/**
 * Converts a document-space dirty rectangle into WebGL bottom-left gl.scissor(x, y, w, h) FBO coordinates.
 * Returns null if the rectangle does not intersect visDoc.
 */
export function computeDocRectScissorBox(
  dirtyDocRect: DocRect,
  visDoc: { x: number; y: number; w: number; h: number },
  fboW: number,
  fboH: number,
  padDocPx = 4
): ScissorBox | null {
  if (dirtyDocRect.width <= 0 || dirtyDocRect.height <= 0 || visDoc.w <= 0 || visDoc.h <= 0) {
    return null;
  }

  const dx0 = dirtyDocRect.x - padDocPx;
  const dy0 = dirtyDocRect.y - padDocPx;
  const dx1 = dirtyDocRect.x + dirtyDocRect.width + padDocPx;
  const dy1 = dirtyDocRect.y + dirtyDocRect.height + padDocPx;

  const ix0 = Math.max(visDoc.x, dx0);
  const iy0 = Math.max(visDoc.y, dy0);
  const ix1 = Math.min(visDoc.x + visDoc.w, dx1);
  const iy1 = Math.min(visDoc.y + visDoc.h, dy1);
  if (ix1 <= ix0 || iy1 <= iy0) return null;

  const sx0 = Math.max(0, Math.floor(((ix0 - visDoc.x) / visDoc.w) * fboW));
  const sx1 = Math.min(fboW, Math.ceil(((ix1 - visDoc.x) / visDoc.w) * fboW));
  const topPx = Math.max(0, Math.floor(((iy0 - visDoc.y) / visDoc.h) * fboH));
  const bottomPx = Math.min(fboH, Math.ceil(((iy1 - visDoc.y) / visDoc.h) * fboH));

  // WebGL gl.scissor origin (0,0) is bottom-left while top-down doc coords start at topPx=0 -> GL y = fboH
  const glY = Math.max(0, fboH - bottomPx);
  const glW = sx1 - sx0;
  const glH = bottomPx - topPx;
  if (glW <= 0 || glH <= 0) return null;

  return {
    x: sx0,
    y: glY,
    width: glW,
    height: glH,
  };
}

/**
 * Maps a surface-space dirty rectangle into a conservative document-space AABB
 * accounting for layer position, scale, and rotation.
 */
export function surfaceDirtyRectToDocRect(
  surfaceDirty: DocRect,
  layerRect: { x: number; y: number; width: number; height: number; rotation?: number },
  surfaceWidth: number,
  surfaceHeight: number
): DocRect {
  const sw = Math.max(1, surfaceWidth);
  const sh = Math.max(1, surfaceHeight);
  const lx0 = layerRect.x + (surfaceDirty.x / sw) * layerRect.width;
  const ly0 = layerRect.y + (surfaceDirty.y / sh) * layerRect.height;
  const lw = (surfaceDirty.width / sw) * layerRect.width;
  const lh = (surfaceDirty.height / sh) * layerRect.height;
  const rotDeg = layerRect.rotation || 0;

  if (Math.abs(rotDeg) < 0.001) {
    return {
      x: lx0 - 2,
      y: ly0 - 2,
      width: lw + 4,
      height: lh + 4,
    };
  }

  const cx = layerRect.x + layerRect.width * 0.5;
  const cy = layerRect.y + layerRect.height * 0.5;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    [lx0, ly0],
    [lx0 + lw, ly0],
    [lx0 + lw, ly0 + lh],
    [lx0, ly0 + lh],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of corners) {
    const dx = px - cx;
    const dy = py - cy;
    const rx = cx + dx * cos - dy * sin;
    const ry = cy + dx * sin + dy * cos;
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx > maxX) maxX = rx;
    if (ry > maxY) maxY = ry;
  }

  return {
    x: minX - 2,
    y: minY - 2,
    width: maxX - minX + 4,
    height: maxY - minY + 4,
  };
}
