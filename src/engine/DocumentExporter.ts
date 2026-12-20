/**
 * Full-Resolution Banded & Worker-Accelerated Document Exporter & Surface Materializer.
 * Invoked ONLY when the user exports PNG/JPG/WEBP/SVG, saves a .cami project,
 * or bakes/flattens layers — completely off the interactive render path.
 *
 * Uses horizontal streaming bands (256px) + reusable scratch canvases + tile-culled
 * TiledSurface drawing + Web Worker offloading (adjustments & mask processing) so 4K
 * multi-layer exports avoid main-thread stalls and 250MB+ memory spikes.
 */
import { DocumentSettings, Layer, LayerMask } from '../types/editor';
import { ColorFillData, GradientFillData } from '../types/adjustments';
import { applyAdjustmentLayer, normalizeGradientStops } from '../utils/adjustmentEngine';
import {
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  buildProcessedMaskAlphaData,
  renderProcessedMaskToDocumentCanvas,
} from '../utils/maskEngine';
import { flattenAlphaToOpaqueInRgba } from '../utils/clippingMasks';
import { renderVectorObjectToContext } from '../utils/vector';
import { renderGradientBandToRgba } from '../utils/gradientEngine';
import { isRasterBackedLayer } from '../utils/rasterBounds';
import { applySmartFilterStackToRgba, hasActiveSmartFilters } from '../utils/smartFilterEngine';
import { lensPadding } from '../filters/rawLens';
import { computeSmartFiltersMaxExtentPx } from '../filters/registry';
import { createLayerPbrResolver, PbrSourceImage } from '../pbr';
import { SurfaceStore } from './SurfaceStore';
import { TiledSurface } from './TiledSurface';
import { imageWorkerClient } from './workerClient';
import { get2DContextWithColorSpace, WorkingColorSpace } from '../utils/imageColorManagement';
import {
  computeLayerStyleMaxExtentPx,
  hasActiveLayerStyles,
  renderLayerWithStylesCanvas2D,
} from '../utils/layerStyles';
import {
  buildStandardIccProfileBytes,
  getProfileDisplayName,
  normalizeBuiltinProfileId,
} from '../utils/colorManagement/iccProfiles';
import {
  estimateBufferOutOfGamutPct,
  transformRgbaBuffer,
} from '../utils/colorManagement/lcmsService';
import { injectColorAndDpiMetadataIntoBlob } from '../utils/imageMetadata';
import { getDefaultWorkerConcurrency, runWithConcurrency } from '../utils/concurrency';
import { camiSaveCache } from '../utils/camiTilesFormat';
import type { ProjectBinaryAssets } from '../utils/projectFile';
import type {
  BlendColorPolicy,
  ColorProfileId,
  ProfileSpec,
  RenderingIntent,
} from '../utils/colorManagement/types';
import {
  DEFAULT_EXPORT_BAND_HEIGHT,
  assembleTiledSurfaceRegionRgba,
  computeExportBands,
  computeMaskBandHaloPx,
  computeMaskSrcWindowForBand,
  computeSurfaceSourceRegionForBand,
  doesLayerRectIntersectBand,
} from './exportBands';

interface PreloadedAssets {
  images: Map<string, HTMLImageElement | null>;
}

interface BandScratchCanvases {
  bandOut: HTMLCanvasElement;
  bandOutCtx: CanvasRenderingContext2D;
  bandLayer: HTMLCanvasElement;
  bandLayerCtx: CanvasRenderingContext2D;
  bandGroup: HTMLCanvasElement;
  bandGroupCtx: CanvasRenderingContext2D;
  bandTemp: HTMLCanvasElement;
  bandTempCtx: CanvasRenderingContext2D;
  bandMask: HTMLCanvasElement;
  bandMaskCtx: CanvasRenderingContext2D;
  tileScratch: HTMLCanvasElement;
  tileScratchCtx: CanvasRenderingContext2D;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function preloadExportAssets(layers: Layer[]): Promise<PreloadedAssets> {
  const urls = new Set<string>();
  for (const l of layers) {
    if (!l.visible || l.opacity <= 0) continue;
    const effRasterUrl =
      l.imageDataUrl ||
      (l.type === 'smart_object' ? l.smartObjectData?.originalImageDataUrl : undefined);
    const effSvgUrl =
      l.svgDataUrl ||
      (l.type === 'smart_object' ? l.smartObjectData?.originalSvgDataUrl : undefined);
    if (effRasterUrl) urls.add(effRasterUrl);
    if (effSvgUrl) urls.add(effSvgUrl);
    if (l.mask?.enabled && l.mask.imageDataUrl) urls.add(l.mask.imageDataUrl);
    if (l.smartFiltersMask?.enabled && l.smartFiltersMask.imageDataUrl) {
      urls.add(l.smartFiltersMask.imageDataUrl);
    }
  }

  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    Array.from(urls).map(async url => {
      images.set(url, await loadImage(url));
    })
  );
  return { images };
}

function drawTiledSurfaceInBand(
  ctx: CanvasRenderingContext2D,
  surface: TiledSurface,
  lx: number,
  ly: number,
  lw: number,
  lh: number,
  rotDeg: number,
  bandY: number,
  bandH: number,
  tileCanvas: HTMLCanvasElement,
  tileCtx: CanvasRenderingContext2D
): void {
  const sx = lw / Math.max(1, surface.width);
  const sy = lh / Math.max(1, surface.height);
  const unrotated = Math.abs(rotDeg) < 0.001;
  const targetWidth = Math.max(1, ctx.canvas?.width || Math.ceil(lw));

  const region = computeSurfaceSourceRegionForBand(
    surface,
    lx,
    ly,
    lw,
    lh,
    rotDeg,
    bandY,
    bandH,
    targetWidth
  );
  if (!region) {
    if (surface.defaultFill[3] > 0) {
      const [dfR, dfG, dfB, dfA] = surface.defaultFill;
      ctx.save();
      ctx.translate(0, -bandY);
      if (!unrotated) {
        const cx = lx + lw / 2;
        const cy = ly + lh / 2;
        ctx.translate(cx, cy);
        ctx.rotate((rotDeg * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      ctx.fillStyle = `rgba(${dfR},${dfG},${dfB},${dfA / 255})`;
      ctx.fillRect(lx, ly, lw, lh);
      ctx.restore();
    }
    return;
  }

  if (tileCanvas.width !== region.srcW || tileCanvas.height !== region.srcH) {
    tileCanvas.width = region.srcW;
    tileCanvas.height = region.srcH;
  }
  const regionRgba = assembleTiledSurfaceRegionRgba(surface, region);
  tileCtx.putImageData(new ImageData(regionRgba, region.srcW, region.srcH), 0, 0);

  ctx.save();
  ctx.translate(0, -bandY);
  if (!unrotated) {
    const cx = lx + lw / 2;
    const cy = ly + lh / 2;
    ctx.translate(cx, cy);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  } else if (
    Math.abs(sx - 1) < 1e-6 &&
    Math.abs(sy - 1) < 1e-6 &&
    Math.abs(lx - Math.round(lx)) < 1e-6 &&
    Math.abs(ly - Math.round(ly)) < 1e-6
  ) {
    ctx.imageSmoothingEnabled = false;
  }

  const dx = lx + region.srcX * sx;
  const dy = ly + region.srcY * sy;
  const dw = region.srcW * sx;
  const dh = region.srcH * sy;
  ctx.drawImage(tileCanvas, 0, 0, region.srcW, region.srcH, dx, dy, dw, dh);
  ctx.restore();
}

async function resolveLayerMaskAlpha(
  mask: LayerMask,
  docWidth: number,
  docHeight: number,
  store: SurfaceStore
): Promise<{ canvas: HTMLCanvasElement; alphaBuffer: Uint8ClampedArray }> {
  let rawCanvas: HTMLCanvasElement | null = mask.surfaceId ? store.toCanvas(mask.surfaceId) : null;
  if (!rawCanvas && mask.imageDataUrl) {
    const img = await loadImage(mask.imageDataUrl);
    rawCanvas = window.document.createElement('canvas');
    rawCanvas.width = Math.max(1, Math.round(mask.width || docWidth));
    rawCanvas.height = Math.max(1, Math.round(mask.height || docHeight));
    const ctx = rawCanvas.getContext('2d');
    if (ctx && img) ctx.drawImage(img, 0, 0, rawCanvas.width, rawCanvas.height);
  }
  if (!rawCanvas) {
    rawCanvas = window.document.createElement('canvas');
    rawCanvas.width = Math.max(1, Math.round(mask.width || docWidth));
    rawCanvas.height = Math.max(1, Math.round(mask.height || docHeight));
    const ctx = rawCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = (mask.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff';
      ctx.fillRect(0, 0, rawCanvas.width, rawCanvas.height);
    }
  }
  return renderProcessedMaskToDocumentCanvas(rawCanvas, mask, docWidth, docHeight);
}

async function resolveLayerMaskAlphaForBand(
  mask: LayerMask,
  docWidth: number,
  docHeight: number,
  bandY: number,
  bandH: number,
  store: SurfaceStore,
  assets: PreloadedAssets,
  scratch: BandScratchCanvases,
  useWorker: boolean
): Promise<Uint8ClampedArray> {
  const halo = computeMaskBandHaloPx(mask);
  const win = computeMaskSrcWindowForBand(bandY, bandH, docHeight, halo);

  if (scratch.bandMask.width !== docWidth || scratch.bandMask.height !== win.srcH) {
    scratch.bandMask.width = docWidth;
    scratch.bandMask.height = win.srcH;
  }
  const mCtx = scratch.bandMaskCtx;
  const edgeFill = mask.backgroundValue ?? 255;
  mCtx.setTransform(1, 0, 0, 1, 0, 0);
  mCtx.fillStyle = edgeFill === 0 ? '#000000' : '#ffffff';
  mCtx.fillRect(0, 0, docWidth, win.srcH);

  const mw = mask.width || docWidth;
  const mh = mask.height || docHeight;
  const mx = mask.x || 0;
  const my = mask.y || 0;
  const mrot = mask.rotation || 0;

  const maskSurf = mask.surfaceId ? store.get(mask.surfaceId) : undefined;
  if (maskSurf) {
    drawTiledSurfaceInBand(
      mCtx,
      maskSurf,
      mx,
      my,
      mw,
      mh,
      mrot,
      win.srcY,
      win.srcH,
      scratch.tileScratch,
      scratch.tileScratchCtx
    );
  } else if (mask.imageDataUrl) {
    const img = assets.images.get(mask.imageDataUrl) ?? (await loadImage(mask.imageDataUrl));
    if (img) {
      mCtx.save();
      mCtx.translate(0, -win.srcY);
      mCtx.translate(mx + mw / 2, my + mh / 2);
      if (mrot) mCtx.rotate((mrot * Math.PI) / 180);
      mCtx.drawImage(img, -mw / 2, -mh / 2, mw, mh);
      mCtx.restore();
    }
  }

  const rawImgData = mCtx.getImageData(0, 0, docWidth, win.srcH);
  const densityPct = mask.density ?? 100;
  const featherPx = mask.feather ?? 0;
  const expandContractPx = mask.expandContract ?? 0;
  const smoothPx = mask.smooth ?? 0;

  if (useWorker) {
    return imageWorkerClient.processMaskBandOffThread({
      rawMaskRgba: rawImgData.data,
      width: docWidth,
      height: win.srcH,
      sliceOffsetRow: win.sliceOffsetRow,
      sliceHeight: win.sliceHeight,
      densityPct,
      featherPx,
      edgeFill,
      expandContractPx,
      smoothPx,
    });
  }

  const { alphaBuffer } = buildProcessedMaskAlphaData(
    rawImgData.data,
    docWidth,
    win.srcH,
    densityPct,
    featherPx,
    edgeFill,
    expandContractPx,
    smoothPx
  );
  const start = win.sliceOffsetRow * docWidth;
  return new Uint8ClampedArray(alphaBuffer.subarray(start, start + win.sliceHeight * docWidth));
}

function drawFillAdjustmentInBand(
  ctx: CanvasRenderingContext2D,
  adj: ColorFillData | GradientFillData,
  doc: DocumentSettings,
  bandY: number,
  bandH: number
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, doc.width, bandH);

  if (adj.type === 'color-fill') {
    ctx.fillStyle = adj.color || '#ffffff';
    ctx.fillRect(0, 0, doc.width, bandH);
    return;
  }

  ctx.save();
  ctx.translate(0, -bandY);
  const stops = normalizeGradientStops(adj.stops, adj.reverse);
  const scale = Math.max(0.01, (Number.isFinite(adj.scale) ? adj.scale : 100) / 100);
  const cx = doc.width * 0.5;
  const cy = doc.height * 0.5;
  let grad: CanvasGradient;
  if (adj.gradientType === 'radial') {
    const rad = Math.max(1, Math.max(doc.width, doc.height) * 0.5 * scale);
    grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
  } else {
    const radAngle = (((Number.isFinite(adj.angle) ? adj.angle : 90) + 90) * Math.PI) / 180;
    const diag = Math.max(1, Math.hypot(doc.width, doc.height) * 0.5 * scale);
    const dx = Math.cos(radAngle) * diag;
    const dy = Math.sin(radAngle) * diag;
    grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  }
  for (const s of stops) {
    grad.addColorStop(
      Math.max(0, Math.min(1, s.position / 100)),
      `rgba(${s.r},${s.g},${s.b},${s.opacity})`
    );
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, bandY, doc.width, bandH);
  ctx.restore();
}

/**
 * Renders a layer's processed grayscale mask (feather, expand/contract, smooth, density, transform)
 * into a document-sized PNG data URL for lossless SVG export.
 */
export async function renderLayerMaskToPngDataUrl(
  layer: Layer,
  docWidth: number,
  docHeight: number,
  store: SurfaceStore
): Promise<string | undefined> {
  if (!layer.mask || !layer.mask.enabled) return undefined;
  const { canvas } = await resolveLayerMaskAlpha(layer.mask, docWidth, docHeight, store);
  return canvas.toDataURL('image/png');
}

export async function renderFilterMaskToPngDataUrl(
  layer: Layer,
  docWidth: number,
  docHeight: number,
  store: SurfaceStore
): Promise<string | undefined> {
  if (!layer.smartFiltersMask || !layer.smartFiltersMask.enabled) return undefined;
  const { canvas } = await resolveLayerMaskAlpha(
    layer.smartFiltersMask,
    docWidth,
    docHeight,
    store
  );
  return canvas.toDataURL('image/png');
}

async function renderLeafSilhouetteToCtx(
  lCtx: CanvasRenderingContext2D,
  layer: Layer,
  doc: DocumentSettings,
  store: SurfaceStore,
  bandY: number,
  bandH: number,
  assets: PreloadedAssets,
  scratch: BandScratchCanvases,
  useWorker: boolean,
  pbrResolver?: (layerId: string) => PbrSourceImage | null,
  backdropRgba?: Uint8ClampedArray
): Promise<boolean> {
  // Cull layers completely outside this horizontal band before allocating/drawing anything
  if (!doesLayerRectIntersectBand(layer, doc.width, doc.height, bandY, bandH)) {
    return false;
  }

  lCtx.setTransform(1, 0, 0, 1, 0, 0);
  lCtx.clearRect(0, 0, doc.width, bandH);

  const lx = layer.x || 0;
  const ly = layer.y || 0;
  const lw = layer.width || doc.width;
  const lh = layer.height || doc.height;
  const rotDeg = layer.rotation || 0;

  let hasDrawn = false;
  const effRasterUrl =
    layer.imageDataUrl ||
    (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
  const effObjects =
    layer.objects && layer.objects.length > 0
      ? layer.objects
      : layer.type === 'smart_object'
      ? layer.smartObjectData?.originalObjects
      : undefined;
  const effSvgUrl =
    layer.svgDataUrl ||
    (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);

  const effGradData =
    layer.type === 'gradient'
      ? layer.gradientData
      : layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'gradient'
      ? layer.gradientData ?? layer.smartObjectData.originalGradientData
      : undefined;

  if (effGradData) {
    const gradRgba = new Uint8ClampedArray(doc.width * bandH * 4);
    renderGradientBandToRgba(gradRgba, doc.width, bandY, bandH, effGradData);
    lCtx.putImageData(new ImageData(gradRgba, doc.width, bandH), 0, 0);
    hasDrawn = true;
  } else if (isRasterBackedLayer(layer)) {
    const surf = layer.surfaceId ? store.get(layer.surfaceId) : undefined;
    if (surf) {
      drawTiledSurfaceInBand(
        lCtx,
        surf,
        lx,
        ly,
        lw,
        lh,
        rotDeg,
        bandY,
        bandH,
        scratch.tileScratch,
        scratch.tileScratchCtx
      );
      hasDrawn = true;
    } else if (effRasterUrl) {
      const img = assets.images.get(effRasterUrl) ?? (await loadImage(effRasterUrl));
      if (img) {
        lCtx.save();
        lCtx.translate(0, -bandY);
        if (rotDeg) {
          const cx = lx + lw / 2;
          const cy = ly + lh / 2;
          lCtx.translate(cx, cy);
          lCtx.rotate((rotDeg * Math.PI) / 180);
          lCtx.translate(-cx, -cy);
        }
        lCtx.drawImage(img, lx, ly, lw, lh);
        lCtx.restore();
        hasDrawn = true;
      }
    }
  }

  if (!hasDrawn && effObjects && effObjects.length > 0) {
    lCtx.save();
    lCtx.translate(0, -bandY);
    if (rotDeg) {
      const cx = lx + lw / 2;
      const cy = ly + lh / 2;
      lCtx.translate(cx, cy);
      lCtx.rotate((rotDeg * Math.PI) / 180);
      lCtx.translate(-cx, -cy);
    }
    for (const obj of effObjects) {
      renderVectorObjectToContext(lCtx, obj, lx, ly);
    }
    lCtx.restore();
    hasDrawn = true;
  } else if (!hasDrawn && effSvgUrl) {
    const img = assets.images.get(effSvgUrl) ?? (await loadImage(effSvgUrl));
    if (img) {
      lCtx.save();
      lCtx.translate(0, -bandY);
      if (rotDeg) {
        const cx = lx + lw / 2;
        const cy = ly + lh / 2;
        lCtx.translate(cx, cy);
        lCtx.rotate((rotDeg * Math.PI) / 180);
        lCtx.translate(-cx, -cy);
      }
      lCtx.drawImage(img, lx, ly, lw, lh);
      lCtx.restore();
      hasDrawn = true;
    }
  } else if (!hasDrawn && layer.type === 'smart_object' && effRasterUrl) {
    const img = assets.images.get(effRasterUrl) ?? (await loadImage(effRasterUrl));
    if (img) {
      lCtx.save();
      lCtx.translate(0, -bandY);
      if (rotDeg) {
        const cx = lx + lw / 2;
        const cy = ly + lh / 2;
        lCtx.translate(cx, cy);
        lCtx.rotate((rotDeg * Math.PI) / 180);
        lCtx.translate(-cx, -cy);
      }
      lCtx.drawImage(img, lx, ly, lw, lh);
      lCtx.restore();
      hasDrawn = true;
    }
  }

  const hasStandaloneLensFlare =
    hasActiveSmartFilters(layer) &&
    Boolean(layer.smartFilters?.some(f => f.enabled && f.data.type === 'lens-flare'));

  if (!hasDrawn && !hasStandaloneLensFlare) return false;

  if (hasActiveSmartFilters(layer)) {
    const sfImg = lCtx.getImageData(0, 0, doc.width, bandH);
    const filterMaskAlpha =
      layer.smartFiltersMask && layer.smartFiltersMask.enabled
        ? await resolveLayerMaskAlphaForBand(
            layer.smartFiltersMask,
            doc.width,
            doc.height,
            bandY,
            bandH,
            store,
            assets,
            scratch,
            useWorker
          )
        : null;
    const filteredRgba = applySmartFilterStackToRgba(
      sfImg.data,
      doc.width,
      bandH,
      layer,
      filterMaskAlpha,
      {
        docWidth: doc.width,
        docHeight: doc.height,
        offsetX: 0,
        offsetY: bandY,
        scaleX: 1,
        scaleY: 1,
      },
      pbrResolver
        ? { layerResolver: pbrResolver, includeVisualPreview: false, backdropRgba }
        : { includeVisualPreview: false, backdropRgba }
    );
    sfImg.data.set(filteredRgba);
    lCtx.putImageData(sfImg, 0, 0);
  }

  if (layer.mask && layer.mask.enabled) {
    const alphaBuffer = await resolveLayerMaskAlphaForBand(
      layer.mask,
      doc.width,
      doc.height,
      bandY,
      bandH,
      store,
      assets,
      scratch,
      useWorker
    );
    const imgData = lCtx.getImageData(0, 0, doc.width, bandH);
    if (useWorker) {
      const masked = await imageWorkerClient.applyAlphaMaskBandOffThread(imgData.data, alphaBuffer);
      imgData.data.set(masked);
    } else {
      applyAlphaMaskToRgba(imgData.data, alphaBuffer);
    }
    lCtx.putImageData(imgData, 0, 0);
  }

  return true;
}

async function renderLeafLayerBand(
  targetCtx: CanvasRenderingContext2D,
  layer: Layer,
  doc: DocumentSettings,
  store: SurfaceStore,
  bandY: number,
  bandH: number,
  assets: PreloadedAssets,
  scratch: BandScratchCanvases,
  useWorker: boolean,
  pbrResolver?: (layerId: string) => PbrSourceImage | null
): Promise<void> {
  if (!layer.visible || layer.opacity <= 0) return;

  if (layer.type === 'adjustment' && layer.adjustmentData) {
    const adj = layer.adjustmentData;
    const effAlpha =
      layer.mask && layer.mask.enabled
        ? await resolveLayerMaskAlphaForBand(
            layer.mask,
            doc.width,
            doc.height,
            bandY,
            bandH,
            store,
            assets,
            scratch,
            useWorker
          )
        : null;

    if (adj.type === 'color-fill' || adj.type === 'gradient-fill') {
      drawFillAdjustmentInBand(scratch.bandTempCtx, adj, doc, bandY, bandH);
      if (effAlpha) {
        const imgData = scratch.bandTempCtx.getImageData(0, 0, doc.width, bandH);
        if (useWorker) {
          const masked = await imageWorkerClient.applyAlphaMaskBandOffThread(imgData.data, effAlpha);
          imgData.data.set(masked);
        } else {
          applyAlphaMaskToRgba(imgData.data, effAlpha);
        }
        scratch.bandTempCtx.putImageData(imgData, 0, 0);
      }

      targetCtx.save();
      targetCtx.globalAlpha = layer.opacity;
      targetCtx.globalCompositeOperation =
        layer.blendMode && layer.blendMode !== 'normal'
          ? (layer.blendMode as GlobalCompositeOperation)
          : 'source-over';
      targetCtx.drawImage(scratch.bandTemp, 0, 0, doc.width, bandH, 0, 0, doc.width, bandH);
      targetCtx.restore();
      return;
    }

    const currentData = targetCtx.getImageData(0, 0, doc.width, bandH);
    let processedRgba: Uint8ClampedArray;
    if (useWorker) {
      processedRgba = await imageWorkerClient.applyAdjustmentLayerBandOffThread(
        currentData.data,
        doc.width,
        bandH,
        adj,
        effAlpha || undefined
      );
    } else {
      const adjImgData = new ImageData(new Uint8ClampedArray(currentData.data), doc.width, bandH);
      applyAdjustmentLayer(adjImgData, adj);
      if (effAlpha) {
        blendAdjustedPixelsWithMask(currentData.data, adjImgData.data, effAlpha, adjImgData.data);
      }
      processedRgba = adjImgData.data;
    }

    const tempImg = new ImageData(new Uint8ClampedArray(processedRgba), doc.width, bandH);
    scratch.bandTempCtx.setTransform(1, 0, 0, 1, 0, 0);
    scratch.bandTempCtx.clearRect(0, 0, doc.width, bandH);
    scratch.bandTempCtx.putImageData(tempImg, 0, 0);

    targetCtx.save();
    targetCtx.globalAlpha = layer.opacity;
    targetCtx.globalCompositeOperation =
      layer.blendMode && layer.blendMode !== 'normal'
        ? (layer.blendMode as GlobalCompositeOperation)
        : 'source-over';
    targetCtx.drawImage(scratch.bandTemp, 0, 0, doc.width, bandH, 0, 0, doc.width, bandH);
    targetCtx.restore();
    return;
  }

  const usesGlass =
    hasActiveSmartFilters(layer) &&
    Boolean(layer.smartFilters?.some(f => f.enabled && f.data.type === 'glassmorphism'));
  const styleHalo = hasActiveLayerStyles(layer.layerStyles)
    ? computeLayerStyleMaxExtentPx(layer.layerStyles)
    : 0;
  const filterHalo = hasActiveSmartFilters(layer)
    ? computeSmartFiltersMaxExtentPx(layer.smartFilters)
    : 0;
  const totalHalo = Math.min(320, styleHalo + filterHalo) + (hasActiveSmartFilters(layer)
    ? lensPadding(layer.smartFilters, layer.width || doc.width, layer.height || doc.height) : 0);

  if (totalHalo > 0) {
    if (!doesLayerRectIntersectBand(layer, doc.width, doc.height, bandY, bandH)) {
      return;
    }
    const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    const win = computeMaskSrcWindowForBand(bandY, bandH, doc.height, totalHalo);
    let backdropRgba: Uint8ClampedArray | undefined;
    if (usesGlass && bandY === 0 && win.srcY === 0 && win.srcH === bandH) {
      backdropRgba = targetCtx.getImageData(0, 0, doc.width, bandH).data;
    }
    const paddedCanvas = window.document.createElement('canvas');
    paddedCanvas.width = doc.width;
    paddedCanvas.height = win.srcH;
    const paddedCtx = get2DContextWithColorSpace(paddedCanvas, docSpace, { willReadFrequently: true });
    if (paddedCtx) {
      const drawn = await renderLeafSilhouetteToCtx(
        paddedCtx,
        layer,
        doc,
        store,
        win.srcY,
        win.srcH,
        assets,
        scratch,
        useWorker,
        pbrResolver,
        backdropRgba
      );
      if (!drawn) return;
      const sourceCanvas =
        styleHalo > 0 ? renderLayerWithStylesCanvas2D(paddedCanvas, layer.layerStyles, 1) : paddedCanvas;
      targetCtx.save();
      targetCtx.globalAlpha = layer.opacity;
      targetCtx.globalCompositeOperation =
        layer.blendMode && layer.blendMode !== 'normal'
          ? (layer.blendMode as GlobalCompositeOperation)
          : 'source-over';
      targetCtx.drawImage(
        sourceCanvas,
        0,
        win.sliceOffsetRow,
        doc.width,
        win.sliceHeight,
        0,
        0,
        doc.width,
        bandH
      );
      targetCtx.restore();
    }
    return;
  }

  const backdropRgba = usesGlass ? targetCtx.getImageData(0, 0, doc.width, bandH).data : undefined;
  const drawn = await renderLeafSilhouetteToCtx(
    scratch.bandLayerCtx,
    layer,
    doc,
    store,
    bandY,
    bandH,
    assets,
    scratch,
    useWorker,
    pbrResolver,
    backdropRgba
  );
  if (!drawn) return;

  targetCtx.save();
  targetCtx.globalAlpha = layer.opacity;
  targetCtx.globalCompositeOperation =
    layer.blendMode && layer.blendMode !== 'normal'
      ? (layer.blendMode as GlobalCompositeOperation)
      : 'source-over';
  targetCtx.drawImage(scratch.bandLayer, 0, 0, doc.width, bandH, 0, 0, doc.width, bandH);
  targetCtx.restore();
}

function createBandScratchCanvases(
  width: number,
  maxBandH: number,
  colorSpace: WorkingColorSpace = 'srgb'
): BandScratchCanvases | null {
  const mk = (w: number, h: number, willRead = true) => {
    const c = window.document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = get2DContextWithColorSpace(c, colorSpace, { willReadFrequently: willRead });
    return ctx ? { c, ctx } : null;
  };
  const outB = mk(width, maxBandH, true);
  const layB = mk(width, maxBandH, true);
  const grpB = mk(width, maxBandH, true);
  const tmpB = mk(width, maxBandH, true);
  const mskB = mk(width, maxBandH, true);
  const tileB = mk(256, 256, false);
  if (!outB || !layB || !grpB || !tmpB || !mskB || !tileB) return null;

  return {
    bandOut: outB.c,
    bandOutCtx: outB.ctx,
    bandLayer: layB.c,
    bandLayerCtx: layB.ctx,
    bandGroup: grpB.c,
    bandGroupCtx: grpB.ctx,
    bandTemp: tmpB.c,
    bandTempCtx: tmpB.ctx,
    bandMask: mskB.c,
    bandMaskCtx: mskB.ctx,
    tileScratch: tileB.c,
    tileScratchCtx: tileB.ctx,
  };
}

/**
 * Renders the full-resolution document canvas accurately at doc.width x doc.height
 * using streaming horizontal bands and Web Worker offloading on heavy adjustments & masks.
 */
export async function renderFullDocumentToCanvas(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: {
    includeBackground?: boolean;
    bandHeight?: number;
    onProgress?: (progress01: number) => void;
  } = {}
): Promise<HTMLCanvasElement> {
  const docW = Math.max(1, Math.round(doc.width));
  const docH = Math.max(1, Math.round(doc.height));
  const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
  const out = window.document.createElement('canvas');
  out.width = docW;
  out.height = docH;
  const outCtx = get2DContextWithColorSpace(out, docSpace, { willReadFrequently: true });
  if (!outCtx) return out;

  const normalizedDoc = docW === doc.width && docH === doc.height ? doc : { ...doc, width: docW, height: docH };
  const hasAnyGlassLayer = layers.some(
    l =>
      l.visible &&
      l.opacity > 0 &&
      hasActiveSmartFilters(l) &&
      l.smartFilters?.some(f => f.enabled && f.data.type === 'glassmorphism')
  );
  const bandHeight = hasAnyGlassLayer ? docH : options.bandHeight ?? DEFAULT_EXPORT_BAND_HEIGHT;
  const bands = computeExportBands(docH, bandHeight);
  const maxBandH = bands.reduce((m, b) => Math.max(m, b.bandH), 1);
  const scratch = createBandScratchCanvases(docW, maxBandH, docSpace);
  if (!scratch) return out;

  const assets = await preloadExportAssets(layers);
  const pbrResolver = createLayerPbrResolver(layers, store);
  const useWorker = docW * docH > 262_144 && imageWorkerClient.isWorkerAvailable();
  const rootLayers = layers.filter(l => !l.parentId);
  const childrenByParent = new Map<string, Layer[]>();
  for (const l of layers) {
    if (l.parentId && l.visible && l.opacity > 0) {
      let arr = childrenByParent.get(l.parentId);
      if (!arr) {
        arr = [];
        childrenByParent.set(l.parentId, arr);
      }
      arr.push(l);
    }
  }

  const renderGroupSilhouetteToCanvas = async (
    group: Layer,
    winY: number,
    winH: number
  ): Promise<HTMLCanvasElement | null> => {
    const children = childrenByParent.get(group.id);
    if (!children || children.length === 0) return null;
    const c = window.document.createElement('canvas');
    c.width = docW;
    c.height = winH;
    const gCtx = get2DContextWithColorSpace(c, docSpace, { willReadFrequently: true });
    if (!gCtx) return null;

    await renderSiblingScopeBand(children, gCtx, winY, winH);

    if (group.mask && group.mask.enabled) {
      const alphaBuffer = await resolveLayerMaskAlphaForBand(
        group.mask,
        docW,
        docH,
        winY,
        winH,
        store,
        assets,
        scratch,
        useWorker
      );
      const imgData = gCtx.getImageData(0, 0, docW, winH);
      if (useWorker) {
        const masked = await imageWorkerClient.applyAlphaMaskBandOffThread(
          imgData.data,
          alphaBuffer
        );
        imgData.data.set(masked);
      } else {
        applyAlphaMaskToRgba(imgData.data, alphaBuffer);
      }
      gCtx.putImageData(imgData, 0, 0);
    }
    return c;
  };

  const renderNodeSilhouetteToCanvas = async (
    node: Layer,
    winY: number,
    winH: number
  ): Promise<HTMLCanvasElement | null> => {
    if (node.type === 'group') {
      return renderGroupSilhouetteToCanvas(node, winY, winH);
    }
    const c = window.document.createElement('canvas');
    c.width = docW;
    c.height = winH;
    const ctx = get2DContextWithColorSpace(c, docSpace, { willReadFrequently: true });
    if (!ctx) return null;
    const ok = await renderLeafSilhouetteToCtx(
      ctx,
      node,
      normalizedDoc,
      store,
      winY,
      winH,
      assets,
      scratch,
      useWorker,
      pbrResolver
    );
    return ok ? c : null;
  };

  const renderSiblingScopeBand = async (
    nodes: Layer[],
    targetCtx: CanvasRenderingContext2D,
    bandY: number,
    bandH: number
  ): Promise<void> => {
    let i = 0;
    while (i < nodes.length) {
      const base = nodes[i];
      let runEnd = i;
      while (runEnd + 1 < nodes.length && nodes[runEnd + 1].clippingMask) {
        runEnd++;
      }

      if (!base.visible || base.opacity <= 0) {
        i = runEnd + 1;
        continue;
      }

      const clippedDeps: Layer[] = [];
      for (let k = i + 1; k <= runEnd; k++) {
        const dep = nodes[k];
        if (dep.visible && dep.opacity > 0) clippedDeps.push(dep);
      }

      if (clippedDeps.length > 0 && base.type !== 'adjustment') {
        const useStyles = hasActiveLayerStyles(base.layerStyles);
        const halo = useStyles ? Math.min(320, computeLayerStyleMaxExtentPx(base.layerStyles)) : 0;
        const win = computeMaskSrcWindowForBand(bandY, bandH, docH, halo);
        const baseSil = await renderNodeSilhouetteToCanvas(base, win.srcY, win.srcH);
        if (baseSil) {
          const stackCanvas = window.document.createElement('canvas');
          stackCanvas.width = docW;
          stackCanvas.height = win.srcH;
          const stackCtx = get2DContextWithColorSpace(stackCanvas, docSpace, { willReadFrequently: true });
          if (stackCtx) {
            stackCtx.drawImage(baseSil, 0, 0);
            const flatImg = stackCtx.getImageData(0, 0, docW, win.srcH);
            flattenAlphaToOpaqueInRgba(flatImg.data);
            stackCtx.putImageData(flatImg, 0, 0);
            for (const dep of clippedDeps) {
              if (dep.type === 'group') {
                const depGroup = await renderGroupSilhouetteToCanvas(dep, win.srcY, win.srcH);
                if (!depGroup) continue;
                const styledDep = hasActiveLayerStyles(dep.layerStyles)
                  ? renderLayerWithStylesCanvas2D(depGroup, dep.layerStyles, 1)
                  : depGroup;
                stackCtx.save();
                stackCtx.globalAlpha = dep.opacity;
                stackCtx.globalCompositeOperation =
                  dep.blendMode && dep.blendMode !== 'normal'
                    ? (dep.blendMode as GlobalCompositeOperation)
                    : 'source-over';
                stackCtx.drawImage(styledDep, 0, 0);
                stackCtx.restore();
              } else {
                await renderLeafLayerBand(
                  stackCtx,
                  dep,
                  normalizedDoc,
                  store,
                  win.srcY,
                  win.srcH,
                  assets,
                  scratch,
                  useWorker,
                  pbrResolver
                );
              }
            }
            stackCtx.save();
            stackCtx.setTransform(1, 0, 0, 1, 0, 0);
            stackCtx.globalCompositeOperation = 'destination-in';
            stackCtx.drawImage(baseSil, 0, 0);
            stackCtx.restore();

            const finalRun = useStyles
              ? renderLayerWithStylesCanvas2D(baseSil, base.layerStyles, 1, stackCanvas)
              : stackCanvas;

            targetCtx.save();
            targetCtx.globalAlpha = base.opacity;
            targetCtx.globalCompositeOperation =
              base.blendMode && base.blendMode !== 'normal'
                ? (base.blendMode as GlobalCompositeOperation)
                : 'source-over';
            targetCtx.drawImage(
              finalRun,
              0,
              win.sliceOffsetRow,
              docW,
              win.sliceHeight,
              0,
              0,
              docW,
              bandH
            );
            targetCtx.restore();
          }
        }
        i = runEnd + 1;
        continue;
      }

      if (base.type === 'group') {
        const useStyles = hasActiveLayerStyles(base.layerStyles);
        const halo = useStyles ? Math.min(320, computeLayerStyleMaxExtentPx(base.layerStyles)) : 0;
        const win = computeMaskSrcWindowForBand(bandY, bandH, docH, halo);
        const grpCanvas = await renderGroupSilhouetteToCanvas(base, win.srcY, win.srcH);
        if (grpCanvas) {
          const finalGrp = useStyles
            ? renderLayerWithStylesCanvas2D(grpCanvas, base.layerStyles, 1)
            : grpCanvas;
          targetCtx.save();
          targetCtx.globalAlpha = base.opacity;
          targetCtx.globalCompositeOperation =
            base.blendMode && base.blendMode !== 'normal'
              ? (base.blendMode as GlobalCompositeOperation)
              : 'source-over';
          targetCtx.drawImage(
            finalGrp,
            0,
            win.sliceOffsetRow,
            docW,
            win.sliceHeight,
            0,
            0,
            docW,
            bandH
          );
          targetCtx.restore();
        }
      } else {
        await renderLeafLayerBand(
          targetCtx,
          base,
          normalizedDoc,
          store,
          bandY,
          bandH,
          assets,
          scratch,
          useWorker,
          pbrResolver
        );
      }
      i = runEnd + 1;
    }
  };

  for (let bi = 0; bi < bands.length; bi++) {
    const { bandY, bandH } = bands[bi];
    const bCtx = scratch.bandOutCtx;
    bCtx.setTransform(1, 0, 0, 1, 0, 0);
    bCtx.clearRect(0, 0, docW, bandH);

    if (options.includeBackground && normalizedDoc.backgroundColor && normalizedDoc.backgroundColor !== 'transparent') {
      bCtx.fillStyle = normalizedDoc.backgroundColor;
      bCtx.fillRect(0, 0, docW, bandH);
    }

    await renderSiblingScopeBand(rootLayers, bCtx, bandY, bandH);

    outCtx.imageSmoothingEnabled = false;
    outCtx.drawImage(scratch.bandOut, 0, 0, docW, bandH, 0, bandY, docW, bandH);
    options.onProgress?.((bi + 1) / bands.length);

    if (bands.length > 1 && bi < bands.length - 1) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  return out;
}

export function collectLayersForExportScope(
  layers: Layer[],
  activeLayerId: string | undefined,
  scope: 'document' | 'active-layer'
): Layer[] {
  if (scope !== 'active-layer' || !activeLayerId) {
    return layers;
  }
  const active = layers.find(l => l.id === activeLayerId);
  if (!active) return layers;

  if (active.type === 'group') {
    const allowedIds = new Set<string>([active.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const l of layers) {
        if (l.parentId && allowedIds.has(l.parentId) && !allowedIds.has(l.id)) {
          allowedIds.add(l.id);
          changed = true;
        }
      }
    }
    return layers
      .filter(l => allowedIds.has(l.id))
      .map(l => (l.id === active.id ? { ...l, parentId: null, visible: true } : l));
  }

  return [{ ...active, parentId: null, clippingMask: false, visible: true }];
}

export interface ExportColorOptions {
  format: 'png' | 'jpeg' | 'webp';
  quality?: number;
  exportScale?: number;
  includeBackground?: boolean;
  workingProfile?: ColorProfileId;
  workingProfileName?: string;
  workingIccBytes?: Uint8Array | null;
  outputProfile?: ColorProfileId;
  outputProfileName?: string;
  customOutputIccBytes?: Uint8Array | null;
  convertToSrgb?: boolean;
  embedIccProfile?: boolean;
  intent?: RenderingIntent;
  blackPointCompensation?: boolean;
  blendColorPolicy?: BlendColorPolicy;
  onProgress?: (progress01: number) => void;
}

export interface ExportColorResult {
  blob: Blob;
  width: number;
  height: number;
  effectiveOutputProfile: ColorProfileId;
  effectiveOutputProfileName: string;
  outOfGamutPct: number;
  embeddedIccBytesLength: number;
}

/**
 * Full-resolution end-to-end color-managed export:
 * renders the document in working profile space, estimates gamut clipping when converting,
 * transforms pixels via LittleCMS 16-bit precision to the target output profile,
 * encodes PNG/JPEG/WebP, and injects both physical DPI and binary ICC profile chunks.
 */
export async function exportDocumentToBlobWithColorManagement(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: ExportColorOptions
): Promise<ExportColorResult> {
  const format = options.format;
  const includeBg = format === 'jpeg' ? true : (options.includeBackground ?? true);
  const workingCanvas = await renderFullDocumentToCanvas(doc, layers, store, {
    includeBackground: includeBg,
    onProgress: options.onProgress,
  });

  const safeScale =
    options.exportScale && Number.isFinite(options.exportScale)
      ? Math.max(0.25, Math.min(4, options.exportScale))
      : 1;
  const w = workingCanvas.width;
  const h = workingCanvas.height;
  const outW = Math.max(1, Math.round(w * safeScale));
  const outH = Math.max(1, Math.round(h * safeScale));
  const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';

  // Ensure JPEG never encodes transparent background as black, and apply exportScale cleanly
  const prepCanvas = window.document.createElement('canvas');
  prepCanvas.width = outW;
  prepCanvas.height = outH;
  const prepCtx = get2DContextWithColorSpace(prepCanvas, docSpace, { willReadFrequently: true });
  if (!prepCtx) {
    throw new Error('No se pudo inicializar el contexto de exportación.');
  }
  if (format === 'jpeg') {
    prepCtx.fillStyle =
      doc.backgroundColor && doc.backgroundColor !== 'transparent'
        ? doc.backgroundColor
        : '#ffffff';
    prepCtx.fillRect(0, 0, outW, outH);
  } else if (includeBg && doc.backgroundColor && doc.backgroundColor !== 'transparent') {
    prepCtx.fillStyle = doc.backgroundColor;
    prepCtx.fillRect(0, 0, outW, outH);
  }
  prepCtx.imageSmoothingEnabled = safeScale !== 1;
  if (safeScale !== 1) {
    prepCtx.imageSmoothingQuality = 'high';
  }
  prepCtx.drawImage(workingCanvas, 0, 0, w, h, 0, 0, outW, outH);

  const effectiveWorkingProfile: ColorProfileId =
    options.workingProfile || doc.colorSpace || 'srgb';
  const effectiveOutputProfile: ColorProfileId = options.convertToSrgb
    ? 'srgb'
    : options.outputProfile || effectiveWorkingProfile;

  const workingSpec: ProfileSpec = {
    id: effectiveWorkingProfile,
    name: getProfileDisplayName(effectiveWorkingProfile, options.workingProfileName),
    iccBytes: options.workingIccBytes ?? null,
  };
  const outputSpec: ProfileSpec = {
    id: effectiveOutputProfile,
    name: getProfileDisplayName(
      effectiveOutputProfile,
      options.convertToSrgb ? undefined : options.outputProfileName
    ),
    iccBytes: options.convertToSrgb ? null : (options.customOutputIccBytes ?? null),
  };

  const intent: RenderingIntent = options.intent ?? 'relative-colorimetric';
  const blackPointCompensation = options.blackPointCompensation ?? true;

  const workingImg = prepCtx.getImageData(0, 0, outW, outH);
  const needsTransform =
    normalizeBuiltinProfileId(workingSpec.id) !== normalizeBuiltinProfileId(outputSpec.id) ||
    Boolean(workingSpec.iccBytes) ||
    Boolean(outputSpec.iccBytes);

  let outOfGamutPct = 0;
  let finalRgba = workingImg.data;

  if (needsTransform) {
    outOfGamutPct = await estimateBufferOutOfGamutPct(
      workingImg.data,
      outW,
      outH,
      workingSpec,
      outputSpec,
      { intent, blackPointCompensation }
    );
    const converted = await transformRgbaBuffer(
      workingImg.data,
      outW,
      outH,
      workingSpec,
      outputSpec,
      { intent, blackPointCompensation }
    );
    finalRgba = new Uint8ClampedArray(converted);
  }

  // Write final numeric code values cleanly onto an 'srgb' backing canvas so canvas.toBlob()
  // does not implicitly re-transform wide-gamut values before we inject the target ICC chunk.
  const encodeCanvas = window.document.createElement('canvas');
  encodeCanvas.width = outW;
  encodeCanvas.height = outH;
  const encodeCtx = get2DContextWithColorSpace(encodeCanvas, 'srgb', { willReadFrequently: true });
  if (!encodeCtx) {
    throw new Error('No se pudo preparar el búfer de codificación.');
  }
  encodeCtx.putImageData(new ImageData(new Uint8ClampedArray(finalRgba), outW, outH), 0, 0);

  const mimeType =
    format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const qFactor = Math.max(0.1, Math.min(1, (options.quality ?? 92) / 100));

  const rawBlob = await new Promise<Blob | null>(resolve =>
    encodeCanvas.toBlob(resolve, mimeType, qFactor)
  );
  if (!rawBlob) {
    throw new Error('No se pudo codificar el archivo de salida.');
  }

  const embedIcc = options.embedIccProfile ?? true;
  const iccBytes = embedIcc
    ? (outputSpec.iccBytes && outputSpec.iccBytes.length >= 128
        ? outputSpec.iccBytes
        : buildStandardIccProfileBytes(normalizeBuiltinProfileId(outputSpec.id)))
    : null;

  const finalBlob = await injectColorAndDpiMetadataIntoBlob(rawBlob, format, {
    dpi: doc.dpi,
    iccBytes,
    profileName: outputSpec.name || getProfileDisplayName(effectiveOutputProfile),
  });

  return {
    blob: finalBlob,
    width: outW,
    height: outH,
    effectiveOutputProfile,
    effectiveOutputProfileName: outputSpec.name || getProfileDisplayName(effectiveOutputProfile),
    outOfGamutPct,
    embeddedIccBytesLength: iccBytes?.length || 0,
  };
}

/**
 * Materializes tile surfaces into PNG dataUrls ONLY at project save time (.cami).
 */
export async function materializeLayersForProjectSave(
  layers: Layer[],
  store: SurfaceStore,
  colorSpace: WorkingColorSpace = 'srgb'
): Promise<Layer[]> {
  return Promise.all(
    layers.map(async layer => {
      let nextLayer = layer;
      if (isRasterBackedLayer(layer) && layer.surfaceId && store.has(layer.surfaceId)) {
        const surf = store.get(layer.surfaceId)!;
        const pngUrl = await store.toPngDataUrlAsync(layer.surfaceId, colorSpace);
        nextLayer = {
          ...nextLayer,
          imageDataUrl: pngUrl,
          surfaceWidth: surf.width,
          surfaceHeight: surf.height,
        };
      }
      if (layer.mask && layer.mask.surfaceId && store.has(layer.mask.surfaceId)) {
        const maskUrl = await store.toPngDataUrlAsync(layer.mask.surfaceId);
        nextLayer = {
          ...nextLayer,
          mask: { ...layer.mask, imageDataUrl: maskUrl },
        };
      }
      if (
        layer.smartFiltersMask &&
        layer.smartFiltersMask.surfaceId &&
        store.has(layer.smartFiltersMask.surfaceId)
      ) {
        const fmaskUrl = await store.toPngDataUrlAsync(layer.smartFiltersMask.surfaceId);
        nextLayer = {
          ...nextLayer,
          smartFiltersMask: { ...layer.smartFiltersMask, imageDataUrl: fmaskUrl },
        };
      }
      return nextLayer;
    })
  );
}

/**
 * Materializes tile surfaces directly into sparse binary `.tiles` (CTIL) payloads
 * using incremental per-tile/per-surface caching and bounded concurrency.
 */
export async function materializeLayersForProjectSaveBinary(
  layers: Layer[],
  store: SurfaceStore,
  _colorSpace: WorkingColorSpace = 'srgb',
  onProgress?: (progress01: number) => void
): Promise<{ layers: Layer[]; binaryAssets: ProjectBinaryAssets }> {
  const layerRaster = new Map<string, Blob | Uint8Array>();
  const layerMask = new Map<string, Blob | Uint8Array>();
  const layerSmartFiltersMask = new Map<string, Blob | Uint8Array>();

  let totalSurfaces = 0;
  for (const layer of layers) {
    if (isRasterBackedLayer(layer) && layer.surfaceId && store.has(layer.surfaceId)) {
      totalSurfaces += 1;
    }
    if (layer.mask && layer.mask.surfaceId && store.has(layer.mask.surfaceId)) {
      totalSurfaces += 1;
    }
    if (
      layer.smartFiltersMask &&
      layer.smartFiltersMask.surfaceId &&
      store.has(layer.smartFiltersMask.surfaceId)
    ) {
      totalSurfaces += 1;
    }
  }
  let completedSurfaces = 0;
  const tickSurface = () => {
    completedSurfaces += 1;
    if (totalSurfaces > 0) {
      onProgress?.(Math.max(0, Math.min(1, completedSurfaces / totalSurfaces)));
    }
  };

  if (totalSurfaces === 0) {
    onProgress?.(1);
  }

  const encodeBatch = (jobs: Parameters<typeof imageWorkerClient.encodeTileBatchOffThread>[0]) =>
    imageWorkerClient.encodeTileBatchOffThread(jobs);

  const outLayers = await runWithConcurrency(
    layers,
    getDefaultWorkerConcurrency(),
    async layer => {
      let nextLayer = layer;
      if (isRasterBackedLayer(layer) && layer.surfaceId && store.has(layer.surfaceId)) {
        const surf = store.get(layer.surfaceId)!;
        const encoded = await camiSaveCache.encodeSurfaceIncremental(surf, encodeBatch);
        layerRaster.set(layer.id, encoded.bytes);
        const thumbUrl = layer.thumbnailUrl || store.renderThumbnailDataUrl(layer.surfaceId);
        tickSurface();
        nextLayer = {
          ...nextLayer,
          imageDataUrl: '',
          thumbnailUrl: thumbUrl || undefined,
          surfaceWidth: surf.width,
          surfaceHeight: surf.height,
        };
      }
      if (layer.mask && layer.mask.surfaceId && store.has(layer.mask.surfaceId)) {
        const maskSurf = store.get(layer.mask.surfaceId)!;
        const encoded = await camiSaveCache.encodeSurfaceIncremental(maskSurf, encodeBatch);
        layerMask.set(layer.id, encoded.bytes);
        const maskThumbUrl =
          layer.mask.thumbnailUrl || store.renderThumbnailDataUrl(layer.mask.surfaceId);
        tickSurface();
        nextLayer = {
          ...nextLayer,
          mask: {
            ...layer.mask,
            imageDataUrl: '',
            thumbnailUrl: maskThumbUrl || undefined,
          },
        };
      }
      if (
        layer.smartFiltersMask &&
        layer.smartFiltersMask.surfaceId &&
        store.has(layer.smartFiltersMask.surfaceId)
      ) {
        const fmaskSurf = store.get(layer.smartFiltersMask.surfaceId)!;
        const encoded = await camiSaveCache.encodeSurfaceIncremental(fmaskSurf, encodeBatch);
        layerSmartFiltersMask.set(layer.id, encoded.bytes);
        const fmaskThumbUrl =
          layer.smartFiltersMask.thumbnailUrl ||
          store.renderThumbnailDataUrl(layer.smartFiltersMask.surfaceId);
        tickSurface();
        nextLayer = {
          ...nextLayer,
          smartFiltersMask: {
            ...layer.smartFiltersMask,
            imageDataUrl: '',
            thumbnailUrl: fmaskThumbUrl || undefined,
          },
        };
      }
      return nextLayer;
    }
  );

  return {
    layers: outLayers,
    binaryAssets: {
      layerRaster,
      layerMask,
      layerSmartFiltersMask,
    },
  };
}
