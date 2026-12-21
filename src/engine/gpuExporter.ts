/**
 * GPU-accelerated Banded Document Export, Surface Materialization, and Scaled Thumbnail Helper.
 * Routes full-document rasterization, layer merging, mask baking, and thumbnails through
 * the active WebGL2Compositor (preserving interactive caches) with automatic fallback to
 * the Canvas 2D banded exporter when WebGL2 is unavailable.
 */
import type { DocumentSettings, Layer } from '../types/editor';
import type { BlendColorPolicy } from '../utils/colorManagement/types';
import { canvasPixelOptions, get2DContextWithColorSpace, WorkingColorSpace } from '../utils/imageColorManagement';
import { renderFullDocumentToCanvas } from './DocumentExporter';
import type { SurfaceStore } from './SurfaceStore';
import type { TiledSurface } from './TiledSurface';
import type { WebGL2Compositor } from './WebGL2Compositor';

export interface GpuBandRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Splits a document into contiguous GPU-safe rectangles bounded by `maxTexDim` horizontally
 * and `bandHeight` vertically.
 */
export function computeGpuBandRects(
  docWidth: number,
  docHeight: number,
  bandHeight = 512,
  maxTexDim = 4096
): GpuBandRect[] {
  const safeW = Math.max(1, Math.round(docWidth));
  const safeH = Math.max(1, Math.round(docHeight));
  const safeMaxTex = Math.max(64, Math.round(maxTexDim));
  const stepX = Math.min(safeW, safeMaxTex);
  const stepY = Math.max(32, Math.min(Math.round(bandHeight), safeMaxTex));

  const rects: GpuBandRect[] = [];
  for (let y = 0; y < safeH; y += stepY) {
    const h = Math.min(stepY, safeH - y);
    for (let x = 0; x < safeW; x += stepX) {
      const w = Math.min(stepX, safeW - x);
      rects.push({ x, y, w, h });
    }
  }
  return rects;
}

/**
 * Converts a bottom-up premultiplied RGBA band read from a WebGL2 FBO via `gl.readPixels`
 * into straight-alpha top-down RGBA written into `dstStraightTopDown` at `(dstX, dstY)`.
 */
export function unpremultiplyFlipBandRgba(
  srcPremulBottomUp: Uint8Array | Uint8ClampedArray,
  bandW: number,
  bandH: number,
  dstStraightTopDown: Uint8ClampedArray,
  dstFullWidth: number,
  dstX = 0,
  dstY = 0
): void {
  const srcStride = bandW * 4;
  const dstStride = dstFullWidth * 4;

  for (let localY = 0; localY < bandH; localY++) {
    const srcRow = bandH - 1 - localY;
    let sOff = srcRow * srcStride;
    let dOff = (dstY + localY) * dstStride + dstX * 4;

    for (let x = 0; x < bandW; x++, sOff += 4, dOff += 4) {
      const a = srcPremulBottomUp[sOff + 3];
      if (a === 0) {
        dstStraightTopDown[dOff] = 0;
        dstStraightTopDown[dOff + 1] = 0;
        dstStraightTopDown[dOff + 2] = 0;
        dstStraightTopDown[dOff + 3] = 0;
      } else if (a === 255) {
        dstStraightTopDown[dOff] = srcPremulBottomUp[sOff];
        dstStraightTopDown[dOff + 1] = srcPremulBottomUp[sOff + 1];
        dstStraightTopDown[dOff + 2] = srcPremulBottomUp[sOff + 2];
        dstStraightTopDown[dOff + 3] = 255;
      } else {
        const inv = 255 / a;
        const r = Math.round(srcPremulBottomUp[sOff] * inv);
        const g = Math.round(srcPremulBottomUp[sOff + 1] * inv);
        const b = Math.round(srcPremulBottomUp[sOff + 2] * inv);
        dstStraightTopDown[dOff] = r > 255 ? 255 : r;
        dstStraightTopDown[dOff + 1] = g > 255 ? 255 : g;
        dstStraightTopDown[dOff + 2] = b > 255 ? 255 : b;
        dstStraightTopDown[dOff + 3] = a;
      }
    }
  }
}

let activeCompositor: WebGL2Compositor | null = null;

export function registerGpuExporterCompositor(compositor: WebGL2Compositor | null): void {
  activeCompositor = compositor;
}

export function getRegisteredGpuExporterCompositor(): WebGL2Compositor | null {
  if (activeCompositor && activeCompositor.isWebGL2Available()) {
    return activeCompositor;
  }
  return null;
}

export interface SmartRenderOptions {
  includeBackground?: boolean;
  bandHeight?: number;
  blendColorPolicy?: BlendColorPolicy;
  onProgress?: (progress01: number) => void;
}

/**
 * Renders the document at full resolution using WebGL2 GPU bands when available,
 * falling back seamlessly to `renderFullDocumentToCanvas` on CPU otherwise.
 */
export async function renderDocumentToRgbaSmart(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: SmartRenderOptions = {}
): Promise<Uint8ClampedArray> {
  if(doc.bitDepth===16||doc.bitDepth===32){
    const native=await import('./linearComposite');
    return native.renderPreview(doc,layers,store,options);
  }
  const docW = Math.max(1, Math.round(doc.width));
  const docH = Math.max(1, Math.round(doc.height));
  const comp = getRegisteredGpuExporterCompositor();
  if (comp) {
    const gpuRgba = await comp.renderDocumentToRgbaBandedGpu(doc, layers, store, options);
    if (gpuRgba) {
      return gpuRgba;
    }
  }

  const canvas = await renderFullDocumentToCanvas(doc, layers, store, options);
  const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
  const ctx = get2DContextWithColorSpace(canvas, docSpace, { willReadFrequently: true });
  if (!ctx) {
    return new Uint8ClampedArray(docW * docH * 4);
  }
  return new Uint8ClampedArray(ctx.getImageData(0, 0, docW, docH, canvasPixelOptions(ctx)).data);
}

// Exposure belongs to the document. Baking it into a merged layer would apply it twice.
export async function renderEditablePixels(doc:DocumentSettings,layers:Layer[],store:SurfaceStore,options:SmartRenderOptions={}) {
  if(doc.bitDepth!==16 && doc.bitDepth!==32)return renderDocumentToRgbaSmart(doc,layers,store,options);
  const {renderLinear}=await import('./linearComposite');
  const {convertSamples}=await import('./highPrecision');
  const {normalizeBuiltinProfileId}=await import('../utils/colorManagement/iccProfiles');
  const space=normalizeBuiltinProfileId(doc.workingProfile??doc.colorSpace);
  const linear=await renderLinear({...doc,exposureEV:0},layers,store,options);
  return convertSamples(linear,doc.bitDepth,space,space);
}

/**
 * Renders the document at full resolution directly into a new or existing `TiledSurface`.
 */
export async function renderDocumentToSurfaceSmart(
  surfaceId: string,
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: SmartRenderOptions = {}
): Promise<TiledSurface> {
  const docW = Math.max(1, Math.round(doc.width));
  const docH = Math.max(1, Math.round(doc.height));
  const rgba = await renderEditablePixels(doc, layers, store, options);
  const surf = store.create(surfaceId, docW, docH, [0, 0, 0, 0]);
  if(rgba instanceof Uint8ClampedArray)surf.loadFromFullRgba(rgba);
  else (await import('./highPrecision')).loadSamples(surf,rgba,doc.workingProfile??doc.colorSpace);
  return surf;
}

/**
 * Renders a full-resolution `<canvas>` using WebGL2 GPU bands when available, falling back to CPU.
 */
export async function renderDocumentToCanvasSmart(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: SmartRenderOptions = {}
): Promise<HTMLCanvasElement> {
  if(doc.bitDepth===16||doc.bitDepth===32){
    const native=await import('./linearComposite');
    return native.previewCanvas(doc,layers,store,options);
  }
  const docW = Math.max(1, Math.round(doc.width));
  const docH = Math.max(1, Math.round(doc.height));
  const comp = getRegisteredGpuExporterCompositor();
  if (comp) {
    const gpuRgba = await comp.renderDocumentToRgbaBandedGpu(doc, layers, store, options);
    if (gpuRgba) {
      const canvas = window.document.createElement('canvas');
      canvas.width = docW;
      canvas.height = docH;
      const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
      const ctx = get2DContextWithColorSpace(canvas, docSpace, { willReadFrequently: true });
      if (ctx) {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(gpuRgba), docW, docH, canvasPixelOptions(ctx)), 0, 0);
        return canvas;
      }
    }
  }
  return renderFullDocumentToCanvas(doc, layers, store, options);
}

/**
 * Renders a downsampled preview/thumbnail `<canvas>` directly on the GPU in a single small FBO pass.
 * Falls back to full Canvas2D export only when no WebGL2 compositor is active.
 */
export async function renderDocumentThumbnailCanvasSmart(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: {
    includeBackground?: boolean;
    maxSize?: number;
    blendColorPolicy?: BlendColorPolicy;
  } = {}
): Promise<HTMLCanvasElement> {
  if (doc.bitDepth === 16 || doc.bitDepth === 32) {
    const ratio = Math.min(1, (options.maxSize ?? 256) / Math.max(doc.width, doc.height));
    const native = await import('./linearComposite');
    return native.previewCanvas(doc, layers, store, {
      ...options,
      width: Math.max(1, Math.round(doc.width * ratio)),
      height: Math.max(1, Math.round(doc.height * ratio)),
    });
  }
  const maxSize = Math.max(32, Math.round(options.maxSize ?? 256));
  const comp = getRegisteredGpuExporterCompositor();
  if (comp) {
    const gpuCanvas = await comp.renderThumbnailCanvasGpu(doc, layers, store, {
      includeBackground: options.includeBackground,
      maxSize,
      blendColorPolicy: options.blendColorPolicy,
    });
    if (gpuCanvas) {
      return gpuCanvas;
    }
  }

  const full = await renderFullDocumentToCanvas(doc, layers, store, {
    includeBackground: options.includeBackground,
  });
  const scale = Math.min(1, maxSize / Math.max(1, full.width, full.height));
  if (scale >= 0.999) return full;

  const w = Math.max(1, Math.round(full.width * scale));
  const h = Math.max(1, Math.round(full.height * scale));
  const scaled = window.document.createElement('canvas');
  scaled.width = w;
  scaled.height = h;
  const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
  const ctx = get2DContextWithColorSpace(scaled, docSpace, { willReadFrequently: true });
  if (ctx) {
    ctx.drawImage(full, 0, 0, w, h);
    return scaled;
  }
  return full;
}
