import {nativeTone} from './nativeTone';
import {linearAt,putLinear} from './highPrecision';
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

interface TileOperation {
  selectionClip?: SelectionClipContext;
  haloPx: number;
  concurrency: number;
  // Only point adjustments have a uniform-fill shortcut. Spatial professional
  // filters may depend on document coordinates even for a solid input.
  transformFill?: (fill: RgbaTuple) => RgbaTuple;
  process: (
    pixels: Uint8ClampedArray, width: number, height: number, x: number, y: number
  ) => Promise<Uint8ClampedArray>;
}

async function applyTileOperation(
  surface: TiledSurface,
  { selectionClip, haloPx, concurrency, transformFill, process }: TileOperation
): Promise<TileSurfaceDelta | null> {
  const clip = selectionClip && {
    ...selectionClip,
    surfWidth: selectionClip.surfWidth || surface.width,
    surfHeight: selectionClip.surfHeight || surface.height,
  };
  const prevDefaultFill: RgbaTuple = [...surface.defaultFill];
  const nextDefaultFill = transformFill && !clip && prevDefaultFill[3] > 0
    ? transformFill(prevDefaultFill)
    : prevDefaultFill;
  const defaultChanged = nextDefaultFill.some((v, i) => v !== prevDefaultFill[i]);
  if (transformFill && !clip && surface.tiles.size === 0) {
    return defaultChanged ? surface.fillSolidWithDelta(nextDefaultFill) : null;
  }

  const keys = collectActiveTileKeys(surface, haloPx, true);
  if (keys.length === 0) return null;
  // Keep original neighbors available across batches via copy-on-write.
  const source = haloPx > 0 && keys.length > concurrency ? surface.clone(surface.id) : surface;
  const beforeTiles: TileSurfaceDelta['beforeTiles'] = [];
  const afterTiles: TileSurfaceDelta['afterTiles'] = [];

  async function processTile(key: number) {
    const { x, y, width, height } = surface.getTileCoordsByKey(key);
    const existing = surface.getTile(key) ?? null;
    let outTile: Uint8ClampedArray;
    if (haloPx === 0) {
      // The worker takes ownership. Never transfer a tile used for undo.
      const copy = existing
        ? new Uint8ClampedArray(existing)
        : surface.createFilledTileBuffer(width, height, prevDefaultFill);
      outTile = await process(copy, width, height, x, y);
    } else {
      const left = Math.max(0, x - haloPx);
      const top = Math.max(0, y - haloPx);
      const pw = Math.min(surface.width, x + width + haloPx) - left;
      const ph = Math.min(surface.height, y + height + haloPx) - top;
      const patch = await process(source.readRect(left, top, pw, ph), pw, ph, left, top);
      outTile = new Uint8ClampedArray(width * height * 4);
      for (let row = 0; row < height; row++) {
        const start = ((y - top + row) * pw + x - left) * 4;
        outTile.set(patch.subarray(start, start + width * 4), row * width * 4);
      }
    }

    if (clip) {
      const base = existing ?? surface.createFilledTileBuffer(width, height, prevDefaultFill);
      if (!blendTileWithSelectionClip(base, outTile, x, y, width, height, clip)) return null;
    }
    return { key, existing, outTile };
  }

  for (let i = 0; i < keys.length; i += concurrency) {
    const results = await Promise.all(keys.slice(i, i + concurrency).map(processTile));
    for (const item of results) {
      if (!item) continue;
      const { key, existing, outTile } = item;
      if (existing) markTileBufferShared(existing);
      beforeTiles.push([key, existing]);
      if (surface.isTileSolidFill(outTile, nextDefaultFill)) {
        surface.tiles.delete(key);
        afterTiles.push([key, null]);
      } else {
        markTileBufferShared(outTile);
        surface.tiles.set(key, outTile);
        afterTiles.push([key, outTile]);
      }
      surface.markTileDirty(key);
    }
  }

  if (!defaultChanged && beforeTiles.length === 0) return null;
  if (defaultChanged) {
    surface.defaultFill = nextDefaultFill;
    surface.gpuNeedsFullReset = true;
    surface.version += 1;
  }
  return {
    surfaceId: surface.id,
    prevDefaultFill,
    nextDefaultFill: [...surface.defaultFill],
    beforeTiles,
    afterTiles,
  };
}

export async function applyImageAdjustmentsTiled(
  surface: TiledSurface,
  adjustments: ImageAdjustments,
  options?: {
    curveLut?: Uint8Array;
    selectionClip?: SelectionClipContext;
  }
): Promise<TileSurfaceDelta | null> {
  const curveLut = options?.curveLut;
  return applyTileOperation(surface, {
    selectionClip: options?.selectionClip,
    haloPx: 2 * Math.min(20, Math.max(0, Math.round(adjustments.blur))) +
      (adjustments.sharpen > 0 ? 1 : 0),
    concurrency: 8,
    transformFill: fill => transformSinglePixelAdjustments(fill, adjustments, curveLut),
    process: (data, w, h) =>
      imageWorkerClient.applyAdjustmentsOffThread(data, w, h, adjustments, curveLut, true),
  });
}

function applyNativeTone(
  surface: TiledSurface,
  tone: (v: number, c: number) => number,
  selection?: SelectionClipContext
) {
  const plane = surface.precision!;
  const step =
    selection &&
    createSelectionDocStepper({ ...selection, surfWidth: surface.width, surfHeight: surface.height });
  const delta = surface.beginDelta();
  for (const key of collectActiveTileKeys(surface, 0, true)) {
    const { x, y, width, height } = surface.getTileCoordsByKey(key);
    const existing = surface.getTile(key) ?? null;
    const before = plane.resolve(
      surface,
      key,
      existing ?? surface.createFilledTileBuffer(width, height, surface.defaultFill)
    );
    const after = before.slice();
    for (let i = 0; i < after.length; i += 4) {
      if (!before[i + 3]) continue;
      const u = x + ((i / 4) % width),
        v = y + Math.floor(i / 4 / width);
      const mix = step
        ? (step.uniformAlpha ??
            getSelectionAlphaAt(
              step.selSurface,
              step.originDocX + u * step.dDocX_dx + v * step.dDocX_dy,
              step.originDocY + u * step.dDocY_dx + v * step.dDocY_dy
            )) / 255
        : 1;
      if (!mix) continue;
      for (let c = 0; c < 3; c++) {
        const source = linearAt(before, i, c, plane.profile);
        putLinear(after, i, c, source + mix * (tone(source, c) - source), plane.profile);
      }
    }
    if (!after.some((value, i) => value !== before[i])) continue;
    markTileBufferShared(existing);
    delta.beforeTiles.push([key, existing]);
    (delta.nativeChanges ??= []).push({ key, before: existing ? before : undefined, after });
    plane.install(surface, key, after);
  }
  return delta.beforeTiles.length ? surface.commitDelta(delta) : null;
}

export async function applyAdjustmentLayerTiled(
  surface: TiledSurface,
  adjustment: AdjustmentLayerData,
  options?: {
    selectionClip?: SelectionClipContext;
  }
): Promise<TileSurfaceDelta | null> {
  if(surface.precision){
    const tone=nativeTone(adjustment,surface.precision.profile);
    if(tone)return applyNativeTone(surface,tone,options?.selectionClip);
  }
  return applyTileOperation(surface, {
    selectionClip: options?.selectionClip,
    haloPx: 0,
    concurrency: 8,
    transformFill: fill => transformSinglePixelAdjustmentLayer(fill, adjustment),
    process: (data, w, h) =>
      imageWorkerClient.applyAdjustmentLayerBandOffThread(data, w, h, adjustment, undefined, true),
  });
}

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
  const docWidth = Math.max(1, options?.docWidth ?? surface.width);
  const docHeight = Math.max(1, options?.docHeight ?? surface.height);
  const layerX = options?.layerX ?? 0;
  const layerY = options?.layerY ?? 0;
  const scaleX = (options?.layerWidth ?? surface.width) / Math.max(1, surface.width);
  const scaleY = (options?.layerHeight ?? surface.height) / Math.max(1, surface.height);

  return applyTileOperation(surface, {
    selectionClip: options?.selectionClip,
    haloPx: Math.max(4, Math.min(280, computeFilterMaxExtentPx(filterData))),
    concurrency: 6,
    process: (data, w, h, x, y) =>
      imageWorkerClient.applyProfessionalFilterOffThread(data, w, h, filterData, {
        docWidth,
        docHeight,
        offsetX: layerX + x * scaleX,
        offsetY: layerY + y * scaleY,
        scaleX,
        scaleY,
      }, true),
  });
}
