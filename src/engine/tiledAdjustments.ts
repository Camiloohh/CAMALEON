/**
 * Tile-native, multi-worker-pool destructive image adjustments and LUT curves.
 * Processes only touched 256x256 tiles via zero-copy Transferable ArrayBuffers,
 * eliminating full-4K 33MB buffer copies and 66MB undo/redo deltas.
 */
import { ImageAdjustments } from '../types/editor';
import { AdjustmentLayerData } from '../types/adjustments';
import { ProfessionalFilterData } from '../filters/types';
import { computeFilterMaxExtentPx } from '../filters/registry';
import { applyAdjustmentsToImageData } from '../utils/filters';
import { applyAdjustmentLayer } from '../utils/adjustmentEngine';
import {
  RgbaTuple,
  TILE_SIZE,
  TileSurfaceDelta,
  TiledSurface,
  markTileBufferShared,
} from './TiledSurface';
import {
  SelectionClipContext,
  createSelectionDocStepper,
  writePremultSelectionBlend,
} from './selectionOps';
import { getSelectionAlphaAt } from './selectionEngine';
import { imageWorkerClient } from './workerClient';

function transformSinglePixelAdjustments(
  px: RgbaTuple,
  adjustments: ImageAdjustments,
  curveLut?: Uint8Array
): RgbaTuple {
  if (px[3] === 0) return [0, 0, 0, 0];
  const buf = new Uint8ClampedArray([px[0], px[1], px[2], px[3]]);
  const spatialFree: ImageAdjustments = { ...adjustments, blur: 0, sharpen: 0 };
  applyAdjustmentsToImageData(
    { data: buf, width: 1, height: 1 } as unknown as ImageData,
    spatialFree,
    curveLut
  );
  return [buf[0], buf[1], buf[2], buf[3]];
}

function transformSinglePixelAdjustmentLayer(
  px: RgbaTuple,
  adjustment: AdjustmentLayerData
): RgbaTuple {
  if (px[3] === 0) return [0, 0, 0, 0];
  const buf = new Uint8ClampedArray([px[0], px[1], px[2], px[3]]);
  applyAdjustmentLayer(
    { data: buf, width: 1, height: 1 } as unknown as ImageData,
    adjustment
  );
  return [buf[0], buf[1], buf[2], buf[3]];
}

function blendTileWithSelectionClip(
  beforeBuf: Uint8ClampedArray,
  afterBuf: Uint8ClampedArray,
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number,
  selectionClip: SelectionClipContext
): boolean {
  const stepper = createSelectionDocStepper(selectionClip);
  const selSurface = stepper.selSurface;
  let anyChanged = false;
  for (let ly = 0; ly < tileH; ly++) {
    const sy = tileY + ly;
    let docX = stepper.originDocX + tileX * stepper.dDocX_dx + sy * stepper.dDocX_dy;
    let docY = stepper.originDocY + tileX * stepper.dDocY_dx + sy * stepper.dDocY_dy;
    const rowOff = ly * tileW * 4;
    for (let lx = 0; lx < tileW; lx++) {
      const p = rowOff + lx * 4;
      const selA =
        stepper.uniformAlpha !== null
          ? stepper.uniformAlpha
          : getSelectionAlphaAt(selSurface, docX, docY);
      docX += stepper.dDocX_dx;
      docY += stepper.dDocY_dx;
      if (selA === 0) {
        afterBuf[p] = beforeBuf[p];
        afterBuf[p + 1] = beforeBuf[p + 1];
        afterBuf[p + 2] = beforeBuf[p + 2];
        afterBuf[p + 3] = beforeBuf[p + 3];
      } else if (selA < 255) {
        writePremultSelectionBlend(
          afterBuf,
          p,
          beforeBuf[p],
          beforeBuf[p + 1],
          beforeBuf[p + 2],
          beforeBuf[p + 3],
          afterBuf[p],
          afterBuf[p + 1],
          afterBuf[p + 2],
          afterBuf[p + 3],
          selA / 255
        );
        if (
          afterBuf[p] !== beforeBuf[p] ||
          afterBuf[p + 1] !== beforeBuf[p + 1] ||
          afterBuf[p + 2] !== beforeBuf[p + 2] ||
          afterBuf[p + 3] !== beforeBuf[p + 3]
        ) {
          anyChanged = true;
        }
      } else if (
        afterBuf[p] !== beforeBuf[p] ||
        afterBuf[p + 1] !== beforeBuf[p + 1] ||
        afterBuf[p + 2] !== beforeBuf[p + 2] ||
        afterBuf[p + 3] !== beforeBuf[p + 3]
      ) {
        anyChanged = true;
      }
    }
  }
  return anyChanged;
}

function collectActiveTileKeys(
  surface: TiledSurface,
  haloPx: number,
  includeAllWhenNonEmptyDefault: boolean
): number[] {
  if (includeAllWhenNonEmptyDefault && surface.defaultFill[3] > 0) {
    const keys: number[] = [];
    for (let ty = 0; ty < surface.rows; ty++) {
      for (let tx = 0; tx < surface.cols; tx++) {
        keys.push(surface.getTileKey(tx, ty));
      }
    }
    return keys;
  }

  if (haloPx <= 0) {
    return Array.from(surface.tiles.keys());
  }

  const keySet = new Set<number>();
  const ring = Math.max(1, Math.ceil(haloPx / TILE_SIZE));
  for (const key of surface.tiles.keys()) {
    const { tx, ty } = surface.decodeTileKey(key);
    const tx0 = Math.max(0, tx - ring);
    const ty0 = Math.max(0, ty - ring);
    const tx1 = Math.min(surface.cols - 1, tx + ring);
    const ty1 = Math.min(surface.rows - 1, ty + ring);
    for (let nty = ty0; nty <= ty1; nty++) {
      for (let ntx = tx0; ntx <= tx1; ntx++) {
        keySet.add(surface.getTileKey(ntx, nty));
      }
    }
  }
  return Array.from(keySet);
}

/**
 * Applies ImageAdjustments (and optional tone-curve LUT) per-tile using the worker pool
 * with zero-copy Transferable buffers and sparse TileSurfaceDelta output.
 */
export async function applyImageAdjustmentsTiled(
  surface: TiledSurface,
  adjustments: ImageAdjustments,
  options?: {
    curveLut?: Uint8Array;
    selectionClip?: SelectionClipContext;
  }
): Promise<TileSurfaceDelta | null> {
  const curveLut = options?.curveLut;
  const rawClip = options?.selectionClip;
  const selectionClip: SelectionClipContext | undefined = rawClip
    ? {
        ...rawClip,
        surfWidth: rawClip.surfWidth || surface.width,
        surfHeight: rawClip.surfHeight || surface.height,
      }
    : undefined;
  const prevDefaultFill: RgbaTuple = [...surface.defaultFill] as RgbaTuple;
  const hasSpatial = adjustments.blur > 0 || adjustments.sharpen > 0;

  // Fast O(1) path for uniform empty/solid surfaces when unclipped
  if (surface.tiles.size === 0 && !selectionClip) {
    if (prevDefaultFill[3] === 0) return null;
    const nextFill = transformSinglePixelAdjustments(prevDefaultFill, adjustments, curveLut);
    if (
      nextFill[0] === prevDefaultFill[0] &&
      nextFill[1] === prevDefaultFill[1] &&
      nextFill[2] === prevDefaultFill[2] &&
      nextFill[3] === prevDefaultFill[3]
    ) {
      return null;
    }
    return surface.fillSolidWithDelta(nextFill);
  }

  // If spatial filter (blur/sharpen) on uniform surface with selection clip, still need active tiles
  const haloPx = 2 * Math.min(20, Math.max(0, Math.round(adjustments.blur))) +
    (adjustments.sharpen > 0 ? 1 : 0);

  const activeKeys = collectActiveTileKeys(surface, haloPx, true);
  if (activeKeys.length === 0) return null;

  const nextDefaultFill: RgbaTuple =
    !selectionClip && prevDefaultFill[3] > 0
      ? transformSinglePixelAdjustments(prevDefaultFill, adjustments, curveLut)
      : [...prevDefaultFill] as RgbaTuple;

  const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
  const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];

  // Process tiles in concurrent worker-pool batches to bound peak transfer RAM
  const CONCURRENCY = 8;
  // Later batches must sample unfiltered neighbors. clone() shares tile buffers
  // until a write, so this does not duplicate the document's pixels.
  const source = hasSpatial && activeKeys.length > CONCURRENCY ? surface.clone(surface.id) : surface;
  for (let i = 0; i < activeKeys.length; i += CONCURRENCY) {
    const chunk = activeKeys.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async key => {
        const tc = surface.getTileCoordsByKey(key);
        const existing = surface.getTile(key) ?? null;

        let outTile: Uint8ClampedArray;
        if (!hasSpatial) {
          const srcCopy = existing
            ? new Uint8ClampedArray(existing)
            : surface.createFilledTileBuffer(tc.width, tc.height, prevDefaultFill);
          outTile = await imageWorkerClient.applyAdjustmentsOffThread(
            srcCopy,
            tc.width,
            tc.height,
            adjustments,
            curveLut,
            true
          );
        } else {
          const px0 = Math.max(0, tc.x - haloPx);
          const py0 = Math.max(0, tc.y - haloPx);
          const px1 = Math.min(surface.width, tc.x + tc.width + haloPx);
          const py1 = Math.min(surface.height, tc.y + tc.height + haloPx);
          const pw = px1 - px0;
          const ph = py1 - py0;
          const patch = source.readRect(px0, py0, pw, ph);
          const processedPatch = await imageWorkerClient.applyAdjustmentsOffThread(
            patch,
            pw,
            ph,
            adjustments,
            curveLut,
            true
          );
          outTile = new Uint8ClampedArray(tc.width * tc.height * 4);
          const ox = tc.x - px0;
          const oy = tc.y - py0;
          for (let row = 0; row < tc.height; row++) {
            const srcStart = ((oy + row) * pw + ox) * 4;
            outTile.set(
              processedPatch.subarray(srcStart, srcStart + tc.width * 4),
              row * tc.width * 4
            );
          }
        }

        if (selectionClip) {
          const baseBuf = existing ?? surface.createFilledTileBuffer(tc.width, tc.height, prevDefaultFill);
          const changed = blendTileWithSelectionClip(
            baseBuf,
            outTile,
            tc.x,
            tc.y,
            tc.width,
            tc.height,
            selectionClip
          );
          if (!changed) {
            return { key, existing, outTile: null as Uint8ClampedArray | null, changed: false };
          }
        }

        return { key, existing, outTile, changed: true };
      })
    );

    for (const item of results) {
      if (!item.changed || !item.outTile) continue;
      if (item.existing) markTileBufferShared(item.existing);
      beforeTiles.push([item.key, item.existing]);

      if (surface.isTileSolidFill(item.outTile, nextDefaultFill)) {
        surface.tiles.delete(item.key);
        afterTiles.push([item.key, null]);
      } else {
        markTileBufferShared(item.outTile);
        surface.tiles.set(item.key, item.outTile);
        afterTiles.push([item.key, item.outTile]);
      }
      surface.markTileDirty(item.key);
    }
  }

  const defaultChanged =
    nextDefaultFill[0] !== prevDefaultFill[0] ||
    nextDefaultFill[1] !== prevDefaultFill[1] ||
    nextDefaultFill[2] !== prevDefaultFill[2] ||
    nextDefaultFill[3] !== prevDefaultFill[3];

  if (!defaultChanged && beforeTiles.length === 0) {
    return null;
  }

  if (defaultChanged) {
    surface.defaultFill = nextDefaultFill;
    surface.gpuNeedsFullReset = true;
    surface.version += 1;
  }

  return {
    surfaceId: surface.id,
    prevDefaultFill,
    nextDefaultFill: [...surface.defaultFill] as RgbaTuple,
    beforeTiles,
    afterTiles,
  };
}

/**
 * Applies a destructive AdjustmentLayerData operation per-tile using the worker pool
 * with zero-copy Transferable buffers and sparse TileSurfaceDelta output.
 */
export async function applyAdjustmentLayerTiled(
  surface: TiledSurface,
  adjustment: AdjustmentLayerData,
  options?: {
    selectionClip?: SelectionClipContext;
  }
): Promise<TileSurfaceDelta | null> {
  const rawClip = options?.selectionClip;
  const selectionClip: SelectionClipContext | undefined = rawClip
    ? {
        ...rawClip,
        surfWidth: rawClip.surfWidth || surface.width,
        surfHeight: rawClip.surfHeight || surface.height,
      }
    : undefined;
  const prevDefaultFill: RgbaTuple = [...surface.defaultFill] as RgbaTuple;

  if (surface.tiles.size === 0 && !selectionClip) {
    if (prevDefaultFill[3] === 0) return null;
    const nextFill = transformSinglePixelAdjustmentLayer(prevDefaultFill, adjustment);
    if (
      nextFill[0] === prevDefaultFill[0] &&
      nextFill[1] === prevDefaultFill[1] &&
      nextFill[2] === prevDefaultFill[2] &&
      nextFill[3] === prevDefaultFill[3]
    ) {
      return null;
    }
    return surface.fillSolidWithDelta(nextFill);
  }

  const activeKeys = collectActiveTileKeys(surface, 0, true);
  if (activeKeys.length === 0) return null;

  const nextDefaultFill: RgbaTuple =
    !selectionClip && prevDefaultFill[3] > 0
      ? transformSinglePixelAdjustmentLayer(prevDefaultFill, adjustment)
      : [...prevDefaultFill] as RgbaTuple;

  const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
  const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];

  const CONCURRENCY = 8;
  for (let i = 0; i < activeKeys.length; i += CONCURRENCY) {
    const chunk = activeKeys.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async key => {
        const tc = surface.getTileCoordsByKey(key);
        const existing = surface.getTile(key) ?? null;
        const srcCopy = existing
          ? new Uint8ClampedArray(existing)
          : surface.createFilledTileBuffer(tc.width, tc.height, prevDefaultFill);
        const outTile = await imageWorkerClient.applyAdjustmentLayerBandOffThread(
          srcCopy,
          tc.width,
          tc.height,
          adjustment,
          undefined,
          true
        );

        if (selectionClip) {
          const baseBuf = existing ?? surface.createFilledTileBuffer(tc.width, tc.height, prevDefaultFill);
          const changed = blendTileWithSelectionClip(
            baseBuf,
            outTile,
            tc.x,
            tc.y,
            tc.width,
            tc.height,
            selectionClip
          );
          if (!changed) {
            return { key, existing, outTile: null as Uint8ClampedArray | null, changed: false };
          }
        }
        return { key, existing, outTile, changed: true };
      })
    );

    for (const item of results) {
      if (!item.changed || !item.outTile) continue;
      if (item.existing) markTileBufferShared(item.existing);
      beforeTiles.push([item.key, item.existing]);

      if (surface.isTileSolidFill(item.outTile, nextDefaultFill)) {
        surface.tiles.delete(item.key);
        afterTiles.push([item.key, null]);
      } else {
        markTileBufferShared(item.outTile);
        surface.tiles.set(item.key, item.outTile);
        afterTiles.push([item.key, item.outTile]);
      }
      surface.markTileDirty(item.key);
    }
  }

  const defaultChanged =
    nextDefaultFill[0] !== prevDefaultFill[0] ||
    nextDefaultFill[1] !== prevDefaultFill[1] ||
    nextDefaultFill[2] !== prevDefaultFill[2] ||
    nextDefaultFill[3] !== prevDefaultFill[3];

  if (!defaultChanged && beforeTiles.length === 0) {
    return null;
  }

  if (defaultChanged) {
    surface.defaultFill = nextDefaultFill;
    surface.gpuNeedsFullReset = true;
    surface.version += 1;
  }

  return {
    surfaceId: surface.id,
    prevDefaultFill,
    nextDefaultFill: [...surface.defaultFill] as RgbaTuple,
    beforeTiles,
    afterTiles,
  };
}

/**
 * Applies a Stage 1 Professional Filter destructively onto a TiledSurface using
 * padded tile neighborhoods across the multi-worker pool with zero-copy transfers,
 * document-space coordinates (for Mosaic/Halftone/Motion Blur/Liquify),
 * optional active selection clipping, and sparse TileSurfaceDelta Undo/Redo output.
 */
export async function applyProfessionalFilterTiled(
  surface: TiledSurface,
  filterData: ProfessionalFilterData,
  options?: {
    selectionClip?: SelectionClipContext;
    docWidth?: number;
    docHeight?: number;
    layerX?: number;
    layerY?: number;
    layerWidth?: number;
    layerHeight?: number;
  }
): Promise<TileSurfaceDelta | null> {
  const rawClip = options?.selectionClip;
  const selectionClip: SelectionClipContext | undefined = rawClip
    ? {
        ...rawClip,
        surfWidth: rawClip.surfWidth || surface.width,
        surfHeight: rawClip.surfHeight || surface.height,
      }
    : undefined;
  const prevDefaultFill: RgbaTuple = [...surface.defaultFill] as RgbaTuple;
  const haloPx = Math.max(4, Math.min(280, computeFilterMaxExtentPx(filterData)));
  const activeKeys = collectActiveTileKeys(surface, haloPx, true);
  if (activeKeys.length === 0) return null;

  const docWidth = Math.max(1, options?.docWidth ?? surface.width);
  const docHeight = Math.max(1, options?.docHeight ?? surface.height);
  const layerX = options?.layerX ?? 0;
  const layerY = options?.layerY ?? 0;
  const scaleX = (options?.layerWidth ?? surface.width) / Math.max(1, surface.width);
  const scaleY = (options?.layerHeight ?? surface.height) / Math.max(1, surface.height);

  const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
  const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];

  const CONCURRENCY = 6;
  const source = activeKeys.length > CONCURRENCY ? surface.clone(surface.id) : surface;
  for (let i = 0; i < activeKeys.length; i += CONCURRENCY) {
    const chunk = activeKeys.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async key => {
        const tc = surface.getTileCoordsByKey(key);
        const existing = surface.getTile(key) ?? null;

        const px0 = Math.max(0, tc.x - haloPx);
        const py0 = Math.max(0, tc.y - haloPx);
        const px1 = Math.min(surface.width, tc.x + tc.width + haloPx);
        const py1 = Math.min(surface.height, tc.y + tc.height + haloPx);
        const pw = Math.max(1, px1 - px0);
        const ph = Math.max(1, py1 - py0);

        const patch = source.readRect(px0, py0, pw, ph);
        const processedPatch = await imageWorkerClient.applyProfessionalFilterOffThread(
          patch,
          pw,
          ph,
          filterData,
          {
            docWidth,
            docHeight,
            offsetX: layerX + px0 * scaleX,
            offsetY: layerY + py0 * scaleY,
            scaleX,
            scaleY,
          },
          true
        );

        const outTile = new Uint8ClampedArray(tc.width * tc.height * 4);
        const ox = tc.x - px0;
        const oy = tc.y - py0;
        for (let row = 0; row < tc.height; row++) {
          const srcStart = ((oy + row) * pw + ox) * 4;
          outTile.set(
            processedPatch.subarray(srcStart, srcStart + tc.width * 4),
            row * tc.width * 4
          );
        }

        if (selectionClip) {
          const baseBuf =
            existing ?? surface.createFilledTileBuffer(tc.width, tc.height, prevDefaultFill);
          const changed = blendTileWithSelectionClip(
            baseBuf,
            outTile,
            tc.x,
            tc.y,
            tc.width,
            tc.height,
            selectionClip
          );
          if (!changed) {
            return { key, existing, outTile: null as Uint8ClampedArray | null, changed: false };
          }
        }

        return { key, existing, outTile, changed: true };
      })
    );

    for (const item of results) {
      if (!item.changed || !item.outTile) continue;
      if (item.existing) markTileBufferShared(item.existing);
      beforeTiles.push([item.key, item.existing]);

      if (surface.isTileSolidFill(item.outTile, prevDefaultFill)) {
        surface.tiles.delete(item.key);
        afterTiles.push([item.key, null]);
      } else {
        markTileBufferShared(item.outTile);
        surface.tiles.set(item.key, item.outTile);
        afterTiles.push([item.key, item.outTile]);
      }
      surface.markTileDirty(item.key);
    }
  }

  if (beforeTiles.length === 0) {
    return null;
  }

  return {
    surfaceId: surface.id,
    prevDefaultFill,
    nextDefaultFill: [...surface.defaultFill] as RgbaTuple,
    beforeTiles,
    afterTiles,
  };
}
