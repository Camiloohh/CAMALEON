/**
 * Multi-Worker Pool Client for imageWorker.ts with least-busy dispatch,
 * zero-copy Transferable ArrayBuffer APIs, binary Blob/Uint8Array encoding/decoding,
 * and seamless main-thread fallback in SSR or Node tests.
 */
import { ImageAdjustments } from '../types/editor';
import { AdjustmentLayerData } from '../types/adjustments';
import { applyProfessionalFilterCpu } from '../filters/cpuFilters';
import type { FilterCoordContext, ProfessionalFilterData } from '../filters/types';
import { applyAdjustmentsToImageData } from '../utils/filters';
import { applyAdjustmentLayer } from '../utils/adjustmentEngine';
import {
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  buildProcessedMaskAlphaData,
  processMaskMorphology,
} from '../utils/maskPixelOps';
import type { ImageWorkerRequest, ImageWorkerResponse } from './imageWorker';
import { canvasPixelOptions, get2DContextWithColorSpace, WorkingColorSpace } from '../utils/imageColorManagement';
import {
  DecodeColorOptions,
  decodeImageBlobToColorManagedRgba,
} from '../utils/decodeColorManagedRgba';
import { floodFillFlatRgbaInPlace } from './floodFillOps';
import {
  CtilDimensionLimits,
  TileEncodeJobInput,
  TileEncodeJobResult,
  decodeTiledSurfaceBinary,
  encodeSingleTilePayload,
} from '../utils/camiTilesFormat';
import { TiledSurface } from './TiledSurface';

type DistributeOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type ImageWorkerPayload = DistributeOmit<ImageWorkerRequest, 'id'>;

interface WorkerSlot {
  worker: Worker;
  inFlight: number;
  pending: Map<number, { resolve: (res: ImageWorkerResponse) => void; reject: (err: Error) => void }>;
}

class ImageWorkerClient {
  private pool: WorkerSlot[] = [];
  private nextId = 1;
  private rrIndex = 0;
  private workerBroken = false;
  private poolInitialized = false;

  public getPoolSize(): number {
    this.ensurePool();
    return this.pool.length;
  }

  public isWorkerAvailable(): boolean {
    this.ensurePool();
    return this.pool.length > 0;
  }

  private getTargetPoolCount(): number {
    if (typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number') {
      return Math.max(2, Math.min(4, navigator.hardwareConcurrency));
    }
    return 4;
  }

  private ensurePool(): WorkerSlot[] {
    if (this.workerBroken) return [];
    if (
      typeof window === 'undefined' ||
      typeof Worker === 'undefined' ||
      typeof OffscreenCanvas === 'undefined'
    ) {
      return [];
    }
    if (!this.poolInitialized) {
      this.poolInitialized = true;
      const count = this.getTargetPoolCount();
      for (let i = 0; i < count; i++) {
        try {
          const worker = new Worker(new URL('./imageWorker.ts', import.meta.url), {
            type: 'module',
          });
          const slot: WorkerSlot = {
            worker,
            inFlight: 0,
            pending: new Map(),
          };
          worker.onmessage = (e: MessageEvent<ImageWorkerResponse>) => {
            const entry = slot.pending.get(e.data.id);
            if (!entry) return;
            slot.pending.delete(e.data.id);
            slot.inFlight = Math.max(0, slot.inFlight - 1);
            entry.resolve(e.data);
          };
          worker.onerror = () => {
            for (const [, entry] of slot.pending) {
              entry.reject(new Error('Worker failed'));
            }
            slot.pending.clear();
            slot.inFlight = 0;
            worker.terminate();
            this.pool = this.pool.filter(s => s !== slot);
            if (this.pool.length === 0) {
              this.workerBroken = true;
            }
          };
          this.pool.push(slot);
        } catch {
          if (this.pool.length === 0) {
            this.workerBroken = true;
          }
          break;
        }
      }
    }
    return this.pool;
  }

  private pickLeastBusySlot(): WorkerSlot | null {
    const pool = this.ensurePool();
    if (pool.length === 0) return null;
    let best = pool[0];
    let bestLoad = best.inFlight;
    const len = pool.length;
    for (let offset = 1; offset < len; offset++) {
      const idx = (this.rrIndex + offset) % len;
      const cand = pool[idx];
      if (cand.inFlight < bestLoad) {
        best = cand;
        bestLoad = cand.inFlight;
      }
    }
    this.rrIndex = (this.rrIndex + 1) % len;
    return best;
  }

  private callWorker(
    req: ImageWorkerPayload,
    transfer: Transferable[] = []
  ): Promise<ImageWorkerResponse> {
    const slot = this.pickLeastBusySlot();
    if (!slot) {
      return Promise.reject(new Error('Worker unavailable'));
    }
    const id = this.nextId++;
    slot.inFlight += 1;
    return new Promise((resolve, reject) => {
      slot.pending.set(id, { resolve, reject });
      try {
        slot.worker.postMessage({ ...req, id } as ImageWorkerRequest, transfer);
      } catch (err) {
        slot.pending.delete(id);
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        reject(err instanceof Error ? err : new Error('Worker postMessage failed'));
      }
    });
  }

  public async decodeBytesToRgba(
    bytes: Uint8Array | ArrayBuffer,
    mimeType: string,
    targetWidth: number,
    targetHeight: number,
    colorSpaceOrOptions: WorkingColorSpace | DecodeColorOptions = 'srgb'
  ): Promise<Uint8ClampedArray> {
    const colorSpace: WorkingColorSpace =
      typeof colorSpaceOrOptions === 'string'
        ? colorSpaceOrOptions
        : colorSpaceOrOptions.workingProfile === 'display-p3'
          ? 'display-p3'
          : 'srgb';
    const colorOptions = typeof colorSpaceOrOptions === 'string' ? undefined : colorSpaceOrOptions;
    const rawView =
      bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
    const ownedCopy = new Uint8Array(rawView.byteLength);
    ownedCopy.set(rawView);

    try {
      const res = await this.callWorker(
        {
          type: 'decode-bytes-to-rgba',
          bytes: ownedCopy.buffer,
          mimeType,
          targetWidth,
          targetHeight,
          colorSpace,
          colorOptions,
        },
        [ownedCopy.buffer]
      );
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fallback to main thread decode
    }

    const blob = new Blob([rawView as Uint8Array<ArrayBuffer>], { type: mimeType || 'image/png' });
    return await decodeImageBlobToColorManagedRgba(
      blob,
      targetWidth,
      targetHeight,
      colorSpaceOrOptions
    );
  }

  public async decodeBlobToRgba(
    blob: Blob,
    targetWidth: number,
    targetHeight: number,
    colorSpaceOrOptions: WorkingColorSpace | DecodeColorOptions = 'srgb'
  ): Promise<Uint8ClampedArray> {
    const ab = await blob.arrayBuffer();
    return this.decodeBytesToRgba(
      ab,
      blob.type || 'image/png',
      targetWidth,
      targetHeight,
      colorSpaceOrOptions
    );
  }

  public async decodeDataUrlToRgba(
    dataUrl: string,
    targetWidth: number,
    targetHeight: number,
    colorSpaceOrOptions: WorkingColorSpace | DecodeColorOptions = 'srgb'
  ): Promise<Uint8ClampedArray> {
    const colorSpace: WorkingColorSpace =
      typeof colorSpaceOrOptions === 'string'
        ? colorSpaceOrOptions
        : colorSpaceOrOptions.workingProfile === 'display-p3'
          ? 'display-p3'
          : 'srgb';
    const colorOptions = typeof colorSpaceOrOptions === 'string' ? undefined : colorSpaceOrOptions;

    try {
      const res = await this.callWorker({
        type: 'decode-to-rgba',
        dataUrl,
        targetWidth,
        targetHeight,
        colorSpace,
        colorOptions,
      });
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fall through to main thread decode
    }

    try {
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      return await decodeImageBlobToColorManagedRgba(
        blob,
        targetWidth,
        targetHeight,
        colorSpaceOrOptions
      );
    } catch {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const w = Math.max(1, Math.round(targetWidth || img.naturalWidth || img.width));
          const h = Math.max(1, Math.round(targetHeight || img.naturalHeight || img.height));
          const c = window.document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = get2DContextWithColorSpace(c, 'srgb', { willReadFrequently: true });
          if (!ctx) {
            reject(new Error('Canvas 2d unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(ctx.getImageData(0, 0, w, h).data);
        };
        img.onerror = () => reject(new Error('Failed to decode image'));
        img.src = dataUrl;
      });
    }
  }

  public async encodeRgbaToBlob(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    mimeType = 'image/png',
    quality?: number,
    colorSpace: WorkingColorSpace = 'srgb',
    takeOwnership = false
  ): Promise<Blob> {
    try {
      const bufRgba = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
      const res = await this.callWorker(
        {
          type: 'encode-rgba-to-buffer',
          rgba: bufRgba,
          width,
          height,
          mimeType,
          quality,
          colorSpace,
        },
        [bufRgba.buffer]
      );
      if (res.ok && res.buffer) {
        return new Blob([res.buffer], { type: res.mimeType || mimeType });
      }
    } catch {
      // Main thread fallback
    }

    const c = window.document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = get2DContextWithColorSpace(c, colorSpace);
    if (!ctx) return new Blob([], { type: mimeType });
    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height, canvasPixelOptions(ctx));
    ctx.putImageData(imgData, 0, 0);
    return await new Promise<Blob>(resolve => {
      c.toBlob(
        b => resolve(b || new Blob([], { type: mimeType })),
        mimeType,
        quality
      );
    });
  }

  public async encodeRgbaToDataUrl(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    mimeType = 'image/png',
    quality?: number,
    colorSpace: WorkingColorSpace = 'srgb'
  ): Promise<string> {
    try {
      const copy = new Uint8ClampedArray(rgba);
      const res = await this.callWorker(
        {
          type: 'encode-rgba-to-dataurl',
          rgba: copy,
          width,
          height,
          mimeType,
          quality,
          colorSpace,
        },
        [copy.buffer]
      );
      if (res.ok && res.dataUrl) return res.dataUrl;
    } catch {
      // Main thread fallback
    }

    const c = window.document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = get2DContextWithColorSpace(c, colorSpace);
    if (!ctx) return '';
    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height, canvasPixelOptions(ctx));
    ctx.putImageData(imgData, 0, 0);
    return c.toDataURL(mimeType, quality);
  }

  public async applyAdjustmentsOffThread(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    adjustments: ImageAdjustments,
    curveLut?: Uint8Array,
    takeOwnership = false
  ): Promise<Uint8ClampedArray> {
    try {
      const buf = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
      const res = await this.callWorker(
        {
          type: 'apply-adjustments',
          rgba: buf,
          width,
          height,
          adjustments,
          curveLut,
        },
        [buf.buffer]
      );
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fallback
    }

    const bufCopy = new Uint8ClampedArray(rgba);
    const imgData =
      typeof ImageData !== 'undefined'
        ? new ImageData(bufCopy, width, height)
        : ({ data: bufCopy, width, height } as unknown as ImageData);
    applyAdjustmentsToImageData(imgData, adjustments, curveLut);
    return bufCopy;
  }

  public async floodFillBufferOffThread(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    startX: number,
    startY: number,
    fillR: number,
    fillG: number,
    fillB: number,
    fillA: number,
    tolerance: number,
    takeOwnership = false
  ): Promise<{
    rgba: Uint8ClampedArray;
    bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  }> {
    try {
      const buf = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
      const res = await this.callWorker(
        {
          type: 'flood-fill-buffer',
          rgba: buf,
          width,
          height,
          startX,
          startY,
          fillR,
          fillG,
          fillB,
          fillA,
          tolerance,
        },
        [buf.buffer]
      );
      if (res.ok && res.rgba) {
        return { rgba: res.rgba, bounds: res.bounds ?? null };
      }
    } catch {
      // Fallback
    }

    const out = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
    const bounds = floodFillFlatRgbaInPlace(
      out,
      width,
      height,
      startX,
      startY,
      fillR,
      fillG,
      fillB,
      fillA,
      tolerance
    );
    return { rgba: out, bounds };
  }

  public async processMaskMorphologyOffThread(
    gray: Uint8ClampedArray,
    width: number,
    height: number,
    smoothPx: number,
    expandContractPx: number,
    edgeFill: number
  ): Promise<Uint8ClampedArray> {
    try {
      const copy = new Uint8ClampedArray(gray);
      const res = await this.callWorker(
        {
          type: 'process-mask-morphology',
          gray: copy,
          width,
          height,
          smoothPx,
          expandContractPx,
          edgeFill,
        },
        [copy.buffer]
      );
      if (res.ok && res.gray) return res.gray;
    } catch {
      // Fallback
    }
    return processMaskMorphology(gray, width, height, {
      smoothPx,
      expandContractPx,
      edgeFill,
    });
  }

  public async processMaskBandOffThread(params: {
    rawMaskRgba: Uint8ClampedArray;
    width: number;
    height: number;
    sliceOffsetRow: number;
    sliceHeight: number;
    densityPct: number;
    featherPx: number;
    edgeFill: number;
    expandContractPx: number;
    smoothPx: number;
  }): Promise<Uint8ClampedArray> {
    try {
      const copy = new Uint8ClampedArray(params.rawMaskRgba);
      const res = await this.callWorker(
        {
          type: 'process-mask-band',
          ...params,
          rawMaskRgba: copy,
        },
        [copy.buffer]
      );
      if (res.ok && res.alphaBuffer) return res.alphaBuffer;
    } catch {
      // Fallback
    }

    const { alphaBuffer } = buildProcessedMaskAlphaData(
      params.rawMaskRgba,
      params.width,
      params.height,
      params.densityPct,
      params.featherPx,
      params.edgeFill,
      params.expandContractPx,
      params.smoothPx
    );
    const start = params.sliceOffsetRow * params.width;
    const len = params.sliceHeight * params.width;
    return new Uint8ClampedArray(alphaBuffer.subarray(start, start + len));
  }

  public async applyAdjustmentLayerBandOffThread(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    adjustment: AdjustmentLayerData,
    maskAlphaBuffer?: Uint8ClampedArray,
    takeOwnership = false
  ): Promise<Uint8ClampedArray> {
    try {
      const copy = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
      const maskCopy = maskAlphaBuffer
        ? (takeOwnership ? maskAlphaBuffer : new Uint8ClampedArray(maskAlphaBuffer))
        : undefined;
      const transfer: Transferable[] = [copy.buffer];
      if (maskCopy) transfer.push(maskCopy.buffer);
      const res = await this.callWorker(
        {
          type: 'apply-adjustment-layer-band',
          rgba: copy,
          width,
          height,
          adjustment,
          maskAlphaBuffer: maskCopy,
        },
        transfer
      );
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fallback
    }

    const origCopy = maskAlphaBuffer ? new Uint8ClampedArray(rgba) : null;
    const bufCopy = new Uint8ClampedArray(rgba);
    const imgData =
      typeof ImageData !== 'undefined'
        ? new ImageData(bufCopy, width, height)
        : ({ data: bufCopy, width, height } as unknown as ImageData);
    applyAdjustmentLayer(imgData, adjustment);
    if (origCopy && maskAlphaBuffer) {
      blendAdjustedPixelsWithMask(origCopy, imgData.data, maskAlphaBuffer, imgData.data);
    }
    return bufCopy;
  }

  public async applyAlphaMaskBandOffThread(
    rgba: Uint8ClampedArray,
    maskAlphaBuffer: Uint8ClampedArray
  ): Promise<Uint8ClampedArray> {
    try {
      const copy = new Uint8ClampedArray(rgba);
      const maskCopy = new Uint8ClampedArray(maskAlphaBuffer);
      const res = await this.callWorker(
        {
          type: 'apply-alpha-mask-band',
          rgba: copy,
          maskAlphaBuffer: maskCopy,
        },
        [copy.buffer, maskCopy.buffer]
      );
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fallback
    }

    const out = new Uint8ClampedArray(rgba);
    applyAlphaMaskToRgba(out, maskAlphaBuffer);
    return out;
  }

  public async applyProfessionalFilterOffThread(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    filterData: ProfessionalFilterData,
    coordContext?: FilterCoordContext,
    takeOwnership = false
  ): Promise<Uint8ClampedArray> {
    try {
      const copy = takeOwnership ? rgba : new Uint8ClampedArray(rgba);
      const res = await this.callWorker(
        {
          type: 'apply-professional-filter',
          rgba: copy,
          width,
          height,
          filterData,
          coordContext,
        },
        [copy.buffer]
      );
      if (res.ok && res.rgba) return res.rgba;
    } catch {
      // Fallback
    }

    return applyProfessionalFilterCpu(rgba, width, height, filterData, coordContext);
  }

  public async encodeTileBatchOffThread(
    jobs: TileEncodeJobInput[]
  ): Promise<TileEncodeJobResult[]> {
    if (jobs.length === 0) return [];
    const pool = this.ensurePool();
    if (pool.length > 0) {
      try {
        const clonedJobs = jobs.map(j => ({
          key: j.key,
          tx: j.tx,
          ty: j.ty,
          channels: j.channels,
          buffer: new Uint8ClampedArray(j.buffer),
        }));
        const transfer = clonedJobs.map(j => j.buffer.buffer);
        const res = await this.callWorker(
          {
            type: 'encode-tiles-batch',
            jobs: clonedJobs,
          },
          transfer
        );
        if (res.ok && res.encodedTiles) {
          return res.encodedTiles;
        }
      } catch {
        // Fall through to synchronous fallback
      }
    }

    return jobs.map(j => {
      const encoded = encodeSingleTilePayload(j.buffer, j.channels);
      return {
        key: j.key,
        tx: j.tx,
        ty: j.ty,
        codec: encoded.codec,
        payload: encoded.payload,
      };
    });
  }

  public async decodeTilesBinaryOffThread(
    bytes: Uint8Array,
    surfaceId: string,
    limits: CtilDimensionLimits,
    label = surfaceId
  ): Promise<TiledSurface> {
    // The v1 worker protocol only returns 8-bit previews. CTIL v2 carries native samples.
    if (bytes[4] === 2) return decodeTiledSurfaceBinary(bytes, surfaceId, limits, label);
    const pool = this.ensurePool();
    if (pool.length > 0) {
      try {
        const ownedCopy = new Uint8Array(bytes.byteLength);
        ownedCopy.set(bytes);
        const res = await this.callWorker(
          {
            type: 'decode-tiles-binary',
            bytes: ownedCopy.buffer,
            maxImageDimension: limits.maxImageDimension,
            maxPixelsPerSurface: limits.maxPixelsPerSurface,
            label,
          },
          [ownedCopy.buffer]
        );
        if (res.ok && res.decodedTilesSurface) {
          const decoded = res.decodedTilesSurface;
          const surf = new TiledSurface(
            surfaceId,
            decoded.width,
            decoded.height,
            decoded.defaultFill,
            decoded.channels
          );
          for (const t of decoded.tiles) {
            surf.tiles.set(t.key, t.buffer);
            surf.tileVersions.set(t.key, 1);
            surf.dirtyGpuTiles.add(t.key);
          }
          return surf;
        }
      } catch (err) {
        // Re-throw genuine validation errors rather than masking corrupt CTIL payloads
        if (err instanceof Error && err.message && err.message !== 'Worker unavailable' && err.message !== 'Worker failed') {
          throw err;
        }
      }
    }

    return decodeTiledSurfaceBinary(bytes, surfaceId, limits, label);
  }
}

export const imageWorkerClient = new ImageWorkerClient();
