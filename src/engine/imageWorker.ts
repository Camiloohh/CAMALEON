/**
 * Dedicated Web Worker for off-main-thread raster decoding, PNG/WebP encoding,
 * pixel adjustment layers, and high-resolution mask morphology/band processing.
 */
import { applyAdjustmentsToImageData } from '../utils/filters';
import { applyAdjustmentLayer } from '../utils/adjustmentEngine';
import {
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  buildProcessedMaskAlphaData,
  processMaskMorphology,
} from '../utils/maskPixelOps';
import { ImageAdjustments } from '../types/editor';
import { AdjustmentLayerData } from '../types/adjustments';
import { applyProfessionalFilterCpu } from '../filters/cpuFilters';
import type { FilterCoordContext, ProfessionalFilterData } from '../filters/types';
import { canvasPixelOptions, get2DContextWithColorSpace, WorkingColorSpace } from '../utils/imageColorManagement';
import {
  DecodeColorOptions,
  decodeImageBlobToColorManagedRgba,
} from '../utils/decodeColorManagedRgba';

import { floodFillFlatRgbaInPlace } from './floodFillOps';
import {
  CTIL_HEADER_BYTES,
  CTIL_INDEX_ENTRY_BYTES,
  CtilCodec,
  decodeSingleTilePayload,
  encodeSingleTilePayload,
  inspectCtilHeader,
} from '../utils/camiTilesFormat';

export type ImageWorkerRequest =
  | {
      id: number;
      type: 'decode-to-rgba';
      dataUrl: string;
      targetWidth: number;
      targetHeight: number;
      colorSpace?: WorkingColorSpace;
      colorOptions?: DecodeColorOptions;
    }
  | {
      id: number;
      type: 'decode-bytes-to-rgba';
      bytes: ArrayBuffer;
      mimeType?: string;
      targetWidth: number;
      targetHeight: number;
      colorSpace?: WorkingColorSpace;
      colorOptions?: DecodeColorOptions;
    }
  | {
      id: number;
      type: 'encode-rgba-to-dataurl';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      mimeType?: string;
      quality?: number;
      colorSpace?: WorkingColorSpace;
    }
  | {
      id: number;
      type: 'encode-rgba-to-buffer';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      mimeType?: string;
      quality?: number;
      colorSpace?: WorkingColorSpace;
    }
  | {
      id: number;
      type: 'apply-adjustments';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      adjustments: ImageAdjustments;
      curveLut?: Uint8Array;
    }
  | {
      id: number;
      type: 'flood-fill-buffer';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      startX: number;
      startY: number;
      fillR: number;
      fillG: number;
      fillB: number;
      fillA: number;
      tolerance: number;
    }
  | {
      id: number;
      type: 'process-mask-morphology';
      gray: Uint8ClampedArray;
      width: number;
      height: number;
      smoothPx: number;
      expandContractPx: number;
      edgeFill: number;
    }
  | {
      id: number;
      type: 'process-mask-band';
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
    }
  | {
      id: number;
      type: 'apply-adjustment-layer-band';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      adjustment: AdjustmentLayerData;
      maskAlphaBuffer?: Uint8ClampedArray;
    }
  | {
      id: number;
      type: 'apply-alpha-mask-band';
      rgba: Uint8ClampedArray;
      maskAlphaBuffer: Uint8ClampedArray;
    }
  | {
      id: number;
      type: 'apply-professional-filter';
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
      filterData: ProfessionalFilterData;
      coordContext?: FilterCoordContext;
    }
  | {
      id: number;
      type: 'encode-tiles-batch';
      jobs: Array<{
        key: number;
        tx: number;
        ty: number;
        channels: 1 | 4;
        buffer: Uint8ClampedArray;
      }>;
    }
  | {
      id: number;
      type: 'decode-tiles-binary';
      bytes: ArrayBuffer;
      maxImageDimension: number;
      maxPixelsPerSurface: number;
      label: string;
    };

export type ImageWorkerResponse =
  | {
      id: number;
      ok: true;
      rgba?: Uint8ClampedArray;
      gray?: Uint8ClampedArray;
      alphaBuffer?: Uint8ClampedArray;
      dataUrl?: string;
      buffer?: ArrayBuffer;
      mimeType?: string;
      bounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
      encodedTiles?: Array<{
        key: number;
        tx: number;
        ty: number;
        codec: CtilCodec;
        payload: Uint8Array;
      }>;
      decodedTilesSurface?: {
        width: number;
        height: number;
        channels: 1 | 4;
        defaultFill: [number, number, number, number];
        tiles: Array<{ tx: number; ty: number; key: number; buffer: Uint8ClampedArray }>;
      };
    }
  | { id: number; ok: false; error: string };

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

self.onmessage = async (event: MessageEvent<ImageWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'decode-to-rgba') {
      const resp = await fetch(msg.dataUrl);
      const blob = await resp.blob();
      const out = await decodeImageBlobToColorManagedRgba(
        blob,
        msg.targetWidth,
        msg.targetHeight,
        msg.colorOptions ?? msg.colorSpace ?? 'srgb'
      );
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'decode-bytes-to-rgba') {
      const blob = new Blob([msg.bytes], { type: msg.mimeType || 'image/png' });
      const out = await decodeImageBlobToColorManagedRgba(
        blob,
        msg.targetWidth,
        msg.targetHeight,
        msg.colorOptions ?? msg.colorSpace ?? 'srgb'
      );
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'encode-rgba-to-buffer') {
      const canvas = new OffscreenCanvas(msg.width, msg.height);
      const ctx = get2DContextWithColorSpace(canvas, msg.colorSpace ?? 'srgb');
      if (!ctx) throw new Error('OffscreenCanvas 2d unavailable');
      const clamped = new Uint8ClampedArray(msg.rgba.buffer, msg.rgba.byteOffset, msg.rgba.byteLength);
      const imgData = new ImageData(clamped as Uint8ClampedArray<ArrayBuffer>, msg.width, msg.height, canvasPixelOptions(ctx));
      ctx.putImageData(imgData, 0, 0);
      const mimeType = msg.mimeType || 'image/png';
      const blob = await canvas.convertToBlob({
        type: mimeType,
        quality: msg.quality,
      });
      const buf = await blob.arrayBuffer();
      (self as unknown as Worker).postMessage(
        {
          id: msg.id,
          ok: true,
          buffer: buf,
          mimeType,
        } satisfies ImageWorkerResponse,
        [buf]
      );
      return;
    }

    if (msg.type === 'encode-rgba-to-dataurl') {
      const canvas = new OffscreenCanvas(msg.width, msg.height);
      const ctx = get2DContextWithColorSpace(canvas, msg.colorSpace ?? 'srgb');
      if (!ctx) throw new Error('OffscreenCanvas 2d unavailable');
      const clamped = new Uint8ClampedArray(msg.rgba.buffer, msg.rgba.byteOffset, msg.rgba.byteLength);
      const imgData = new ImageData(clamped as Uint8ClampedArray<ArrayBuffer>, msg.width, msg.height, canvasPixelOptions(ctx));
      ctx.putImageData(imgData, 0, 0);
      const mimeType = msg.mimeType || 'image/png';
      const blob = await canvas.convertToBlob({
        type: mimeType,
        quality: msg.quality,
      });
      const buf = await blob.arrayBuffer();
      const dataUrl = `data:${mimeType};base64,${arrayBufferToBase64(buf)}`;
      (self as unknown as Worker).postMessage({
        id: msg.id,
        ok: true,
        dataUrl,
      } satisfies ImageWorkerResponse);
      return;
    }

    if (msg.type === 'apply-adjustments') {
      const clamped = new Uint8ClampedArray(msg.rgba.buffer, msg.rgba.byteOffset, msg.rgba.byteLength);
      const imgData = new ImageData(clamped as Uint8ClampedArray<ArrayBuffer>, msg.width, msg.height);
      applyAdjustmentsToImageData(imgData, msg.adjustments, msg.curveLut);
      const out = imgData.data;
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'flood-fill-buffer') {
      const bounds = floodFillFlatRgbaInPlace(
        msg.rgba,
        msg.width,
        msg.height,
        msg.startX,
        msg.startY,
        msg.fillR,
        msg.fillG,
        msg.fillB,
        msg.fillA,
        msg.tolerance
      );
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: msg.rgba, bounds } satisfies ImageWorkerResponse,
        [msg.rgba.buffer]
      );
      return;
    }

    if (msg.type === 'process-mask-morphology') {
      const out = processMaskMorphology(msg.gray, msg.width, msg.height, {
        smoothPx: msg.smoothPx,
        expandContractPx: msg.expandContractPx,
        edgeFill: msg.edgeFill,
      });
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, gray: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'process-mask-band') {
      const { alphaBuffer } = buildProcessedMaskAlphaData(
        msg.rawMaskRgba,
        msg.width,
        msg.height,
        msg.densityPct,
        msg.featherPx,
        msg.edgeFill,
        msg.expandContractPx,
        msg.smoothPx
      );
      const start = msg.sliceOffsetRow * msg.width;
      const len = msg.sliceHeight * msg.width;
      const sliced = new Uint8ClampedArray(alphaBuffer.subarray(start, start + len));
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, alphaBuffer: sliced } satisfies ImageWorkerResponse,
        [sliced.buffer]
      );
      return;
    }

    if (msg.type === 'apply-adjustment-layer-band') {
      const origCopy = msg.maskAlphaBuffer ? new Uint8ClampedArray(msg.rgba) : null;
      const clamped = new Uint8ClampedArray(msg.rgba.buffer, msg.rgba.byteOffset, msg.rgba.byteLength);
      const imgData = new ImageData(clamped as Uint8ClampedArray<ArrayBuffer>, msg.width, msg.height);
      applyAdjustmentLayer(imgData, msg.adjustment);
      if (origCopy && msg.maskAlphaBuffer) {
        blendAdjustedPixelsWithMask(origCopy, imgData.data, msg.maskAlphaBuffer, imgData.data);
      }
      const out = imgData.data;
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'apply-alpha-mask-band') {
      const out = msg.rgba;
      applyAlphaMaskToRgba(out, msg.maskAlphaBuffer);
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'apply-professional-filter') {
      const clamped = new Uint8ClampedArray(msg.rgba.buffer, msg.rgba.byteOffset, msg.rgba.byteLength);
      const out = applyProfessionalFilterCpu(
        clamped,
        msg.width,
        msg.height,
        msg.filterData,
        msg.coordContext
      );
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, rgba: out } satisfies ImageWorkerResponse,
        [out.buffer]
      );
      return;
    }

    if (msg.type === 'encode-tiles-batch') {
      const encodedTiles: Array<{
        key: number;
        tx: number;
        ty: number;
        codec: CtilCodec;
        payload: Uint8Array;
      }> = [];
      const transfer: Transferable[] = [];
      for (const job of msg.jobs) {
        const res = encodeSingleTilePayload(job.buffer, job.channels);
        encodedTiles.push({
          key: job.key,
          tx: job.tx,
          ty: job.ty,
          codec: res.codec,
          payload: res.payload,
        });
        transfer.push(res.payload.buffer);
      }
      (self as unknown as Worker).postMessage(
        { id: msg.id, ok: true, encodedTiles } satisfies ImageWorkerResponse,
        transfer
      );
      return;
    }

    if (msg.type === 'decode-tiles-binary') {
      const bytes = new Uint8Array(msg.bytes);
      const header = inspectCtilHeader(
        bytes,
        {
          maxImageDimension: msg.maxImageDimension,
          maxPixelsPerSurface: msg.maxPixelsPerSurface,
        },
        msg.label
      );
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let payloadOff = CTIL_HEADER_BYTES + header.tileCount * CTIL_INDEX_ENTRY_BYTES;
      const tiles: Array<{ tx: number; ty: number; key: number; buffer: Uint8ClampedArray }> = [];
      const transfer: Transferable[] = [];
      for (let i = 0; i < header.tileCount; i++) {
        const idxOff = CTIL_HEADER_BYTES + i * CTIL_INDEX_ENTRY_BYTES;
        const tx = view.getUint16(idxOff, true);
        const ty = view.getUint16(idxOff + 2, true);
        const codec = bytes[idxOff + 4];
        const payloadLen = view.getUint32(idxOff + 8, true);
        const tw = Math.min(header.tileSize, header.width - tx * header.tileSize);
        const th = Math.min(header.tileSize, header.height - ty * header.tileSize);
        const expectedBytes = tw * th * header.channels;
        const payloadSlice = bytes.subarray(payloadOff, payloadOff + payloadLen);
        const tileBuf = decodeSingleTilePayload(payloadSlice, codec, expectedBytes);
        tiles.push({ tx, ty, key: ty * header.cols + tx, buffer: tileBuf });
        transfer.push(tileBuf.buffer);
        payloadOff += payloadLen;
      }
      (self as unknown as Worker).postMessage(
        {
          id: msg.id,
          ok: true,
          decodedTilesSurface: {
            width: header.width,
            height: header.height,
            channels: header.channels,
            defaultFill: header.defaultFill,
            tiles,
          },
        } satisfies ImageWorkerResponse,
        transfer
      );
      return;
    }
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      id: msg.id,
      ok: false,
      error: err?.message || 'Worker error',
    } satisfies ImageWorkerResponse);
  }
};
