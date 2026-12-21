import { PrecisionPlane, type NativeChange } from './highPrecision';
/**
 * Sparse 256x256 Copy-on-Write Tiled Pixel Surface for Camaleon Graphics Engine.
 * Eliminates full-document 33MB+ allocations on 4K layers & masks by allocating,
 * painting, dirty-tracking, and snapshotting only modified 256x256 blocks.
 */

import type { TechnicalMapChange } from '../pbr/technicalMapStore';
import { decompressTileRgba } from './tileDeltaCompression';

export const TILE_SIZE = 256;

export type RgbaTuple = [number, number, number, number];

const sharedTileBuffers = new WeakSet<Uint8ClampedArray>();

export function markTileBufferShared(buf: Uint8ClampedArray | null | undefined): void {
  if (buf) sharedTileBuffers.add(buf);
}

export function isTileBufferShared(buf: Uint8ClampedArray | null | undefined): boolean {
  return Boolean(buf && sharedTileBuffers.has(buf));
}

export interface CompressedTileEntry {
  key: number;
  expectedBytes: number;
  packed: Uint8Array;
}

export interface TileCoords {
  key: number;
  tx: number;
  ty: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TileRectIntersection extends TileCoords {
  /** Clip region inside the tile (local coordinates 0..width, 0..height) */
  localX: number;
  localY: number;
  localW: number;
  localH: number;
  /** Document coordinates of the clipped intersection */
  docX: number;
  docY: number;
}

export interface TileSurfaceDelta {
  nativeChanges?: NativeChange[];
  /** Native PBR changes associated with this preview edit, retained during tile compression. */
  technicalMaps?: TechnicalMapChange[];
  surfaceId: string;
  prevDefaultFill: RgbaTuple;
  nextDefaultFill: RgbaTuple;
  beforeTiles: Array<[number, Uint8ClampedArray | null]>;
  afterTiles: Array<[number, Uint8ClampedArray | null]>;
  /** When true (e.g. fillSolid), applying forward clears any unmentioned tiles */
  resetOnForward?: boolean;
  /** Full snapshot fallback if restoring after a clear operation */
  clearedTilesBefore?: Array<[number, Uint8ClampedArray]>;
  /** Optional compressed pixel payloads produced during idle compression */
  compressedBeforeTiles?: CompressedTileEntry[];
  compressedAfterTiles?: CompressedTileEntry[];
  compressedClearedTilesBefore?: CompressedTileEntry[];
  isCompressed?: boolean;
}

export interface ContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TileLocalBounds {
  minLx: number;
  minLy: number;
  maxLx: number;
  maxLy: number;
}

interface ThresholdBoundsState {
  defaultFillKey: string;
  tileBounds: Map<number, TileLocalBounds>;
  dirtyTiles: Set<number>;
  fullRecomputeNeeded: boolean;
  hasCachedResult: boolean;
  cachedResult: ContentRect | null;
  docMinX: number;
  docMinY: number;
  docMaxX: number;
  docMaxY: number;
}

export class TiledSurface {
  public precision?: PrecisionPlane;
  public readonly id: string;
  public expansionOffset?: { x: number; y: number };
  public readonly width: number;
  public readonly height: number;
  public readonly cols: number;
  public readonly rows: number;
  public readonly channels: 1 | 4;
  public defaultFill: RgbaTuple;
  public readonly tiles: Map<number, Uint8ClampedArray> = new Map();
  public readonly tileVersions: Map<number, number> = new Map();
  public readonly dirtyGpuTiles: Set<number> = new Set();
  private readonly gpuPatches = new Map<number, { from: number; to: number; rect: ContentRect }>();
  public gpuNeedsFullReset = true;
  public version = 1;
  /** Increments on full clears or full bulk reloads so incremental persistence detects surface resets */
  public resetEpoch = 0;
  /** Number of 256x256 tiles whose pixels were scanned in the last computeContentBounds() call */
  public lastBoundsScanTileCount = 0;
  private readonly boundsStateByThreshold = new Map<number, ThresholdBoundsState>();

  constructor(
    id: string,
    width: number,
    height: number,
    defaultFill: RgbaTuple = [0, 0, 0, 0],
    channels: 1 | 4 = 4
  ) {
    this.id = id;
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.cols = Math.ceil(this.width / TILE_SIZE);
    this.rows = Math.ceil(this.height / TILE_SIZE);
    this.channels = channels;
    this.defaultFill = [...defaultFill] as RgbaTuple;
  }

  public getTileKey(tx: number, ty: number): number {
    return ty * this.cols + tx;
  }

  public decodeTileKey(key: number): { tx: number; ty: number } {
    const ty = Math.floor(key / this.cols);
    const tx = key - ty * this.cols;
    return { tx, ty };
  }

  public getTileCoords(tx: number, ty: number): TileCoords {
    const x = tx * TILE_SIZE;
    const y = ty * TILE_SIZE;
    return {
      key: this.getTileKey(tx, ty),
      tx,
      ty,
      x,
      y,
      width: Math.min(TILE_SIZE, this.width - x),
      height: Math.min(TILE_SIZE, this.height - y),
    };
  }

  public getTileCoordsByKey(key: number): TileCoords {
    const { tx, ty } = this.decodeTileKey(key);
    return this.getTileCoords(tx, ty);
  }

  public createFilledTileBuffer(tw: number, th: number, fill: RgbaTuple = this.defaultFill): Uint8ClampedArray {
    if (this.channels === 1) {
      const buf = new Uint8ClampedArray(tw * th);
      if (fill[0] !== 0) {
        buf.fill(fill[0]);
      }
      return buf;
    }
    const buf = new Uint8ClampedArray(tw * th * 4);
    const [r, g, b, a] = fill;
    if (r !== 0 || g !== 0 || b !== 0 || a !== 0) {
      if (r === g && g === b && b === a) {
        buf.fill(r);
      } else {
        for (let i = 0; i < buf.length; i += 4) {
          buf[i] = r;
          buf[i + 1] = g;
          buf[i + 2] = b;
          buf[i + 3] = a;
        }
      }
    }
    return buf;
  }

  public getTile(key: number): Uint8ClampedArray | undefined {
    return this.tiles.get(key);
  }

  public getOrCreateTile(key: number): Uint8ClampedArray {
    let buf = this.tiles.get(key);
    if (!buf) {
      const { width, height } = this.getTileCoordsByKey(key);
      buf = this.createFilledTileBuffer(width, height, this.defaultFill);
      this.tiles.set(key, buf);
      return buf;
    }
    if (sharedTileBuffers.has(buf)) {
      buf = new Uint8ClampedArray(buf);
      this.tiles.set(key, buf);
    }
    return buf;
  }

  private invalidateTileBounds(key: number): void {
    for (const state of this.boundsStateByThreshold.values()) {
      state.dirtyTiles.add(key);
    }
  }

  private invalidateAllBounds(): void {
    this.boundsStateByThreshold.clear();
  }

  public clearGpuChanges(): void {
    this.dirtyGpuTiles.clear();
    this.gpuPatches.clear();
  }

  // Only patch a slot if every edit since its cached version has known bounds.
  public gpuPatchSince(key: number, version: number): ContentRect | undefined {
    const patch = this.gpuPatches.get(key);
    return patch && patch.from === version && patch.to === this.tileVersions.get(key)
      ? patch.rect : undefined;
  }

  public markTileDirty(key: number, localRect?: ContentRect): void {
    const version = this.tileVersions.get(key) || 0;
    const pending = this.gpuPatches.get(key);
    if (!localRect || this.gpuNeedsFullReset) {
      this.gpuPatches.delete(key);
    } else if (!this.dirtyGpuTiles.has(key)) {
      this.gpuPatches.set(key, { from: version, to: version + 1, rect: { ...localRect } });
    } else if (pending && pending.to === version) {
      const r = pending.rect;
      const right = Math.max(r.x + r.width, localRect.x + localRect.width);
      const bottom = Math.max(r.y + r.height, localRect.y + localRect.height);
      r.x = Math.min(r.x, localRect.x);
      r.y = Math.min(r.y, localRect.y);
      r.width = right - r.x;
      r.height = bottom - r.y;
      pending.to++;
    }
    this.tileVersions.set(key, version + 1);
    this.dirtyGpuTiles.add(key);
    this.version += 1;
    this.invalidateTileBounds(key);
  }

  public isTileSolidFill(buf: Uint8ClampedArray, fill: RgbaTuple): boolean {
    if (this.channels === 1) {
      const v = fill[0];
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] !== v) return false;
      }
      return true;
    }
    const [r, g, b, a] = fill;
    for (let i = 0; i < buf.length; i += 4) {
      if (buf[i] !== r || buf[i + 1] !== g || buf[i + 2] !== b || buf[i + 3] !== a) {
        return false;
      }
    }
    return true;
  }

  /**
   * Drops a tile from sparse storage if all pixels match defaultFill, saving RAM & VRAM.
   */
  public pruneIfUniform(key: number): boolean {
    const buf = this.tiles.get(key);
    if (!buf) return false;
    if (this.isTileSolidFill(buf, this.defaultFill)) {
      this.tiles.delete(key);
      this.tileVersions.set(key, (this.tileVersions.get(key) || 0) + 1);
      this.dirtyGpuTiles.add(key);
      this.invalidateTileBounds(key);
      return true;
    }
    return false;
  }

  /**
   * Enumerates all tiles overlapping a document-space rectangle.
   */
  public getTilesInRect(rx: number, ry: number, rw: number, rh: number): TileRectIntersection[] {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(this.width, Math.ceil(rx + rw));
    const y1 = Math.min(this.height, Math.ceil(ry + rh));
    if (x1 <= x0 || y1 <= y0) return [];

    const tx0 = Math.floor(x0 / TILE_SIZE);
    const ty0 = Math.floor(y0 / TILE_SIZE);
    const tx1 = Math.floor((x1 - 1) / TILE_SIZE);
    const ty1 = Math.floor((y1 - 1) / TILE_SIZE);

    const out: TileRectIntersection[] = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const coords = this.getTileCoords(tx, ty);
        const ix0 = Math.max(x0, coords.x);
        const iy0 = Math.max(y0, coords.y);
        const ix1 = Math.min(x1, coords.x + coords.width);
        const iy1 = Math.min(y1, coords.y + coords.height);
        if (ix1 > ix0 && iy1 > iy0) {
          out.push({
            ...coords,
            localX: ix0 - coords.x,
            localY: iy0 - coords.y,
            localW: ix1 - ix0,
            localH: iy1 - iy0,
            docX: ix0,
            docY: iy0,
          });
        }
      }
    }
    return out;
  }

  /**
   * Reads a 1-channel grayscale rectangle directly from sparse tiles into a contiguous buffer.
   */
  public readGrayRect(rx: number, ry: number, rw: number, rh: number): Uint8ClampedArray {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(this.width, Math.ceil(rx + rw));
    const y1 = Math.min(this.height, Math.ceil(ry + rh));
    const outW = Math.max(0, x1 - x0);
    const outH = Math.max(0, y1 - y0);
    const out = new Uint8ClampedArray(outW * outH);
    const defLum =
      this.channels === 1
        ? this.defaultFill[0]
        : Math.round(0.299 * this.defaultFill[0] + 0.587 * this.defaultFill[1] + 0.114 * this.defaultFill[2]);
    if (defLum !== 0) out.fill(defLum);
    if (outW === 0 || outH === 0) return out;

    const hits = this.getTilesInRect(x0, y0, outW, outH);
    for (const hit of hits) {
      const tile = this.tiles.get(hit.key);
      if (!tile) continue;
      if (this.channels === 1) {
        for (let row = 0; row < hit.localH; row++) {
          const srcOff = (hit.localY + row) * hit.width + hit.localX;
          const dstOff = ((hit.docY - y0) + row) * outW + (hit.docX - x0);
          out.set(tile.subarray(srcOff, srcOff + hit.localW), dstOff);
        }
      } else {
        for (let row = 0; row < hit.localH; row++) {
          let srcOff = ((hit.localY + row) * hit.width + hit.localX) * 4;
          let dstOff = ((hit.docY - y0) + row) * outW + (hit.docX - x0);
          for (let col = 0; col < hit.localW; col++, srcOff += 4, dstOff++) {
            out[dstOff] = Math.round(0.299 * tile[srcOff] + 0.587 * tile[srcOff + 1] + 0.114 * tile[srcOff + 2]);
          }
        }
      }
    }
    return out;
  }

  /**
   * Reads an RGBA rectangle directly from sparse tiles into a contiguous buffer.
   */
  public readRect(rx: number, ry: number, rw: number, rh: number): Uint8ClampedArray {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(this.width, Math.ceil(rx + rw));
    const y1 = Math.min(this.height, Math.ceil(ry + rh));
    const outW = Math.max(0, x1 - x0);
    const outH = Math.max(0, y1 - y0);
    const out = new Uint8ClampedArray(outW * outH * 4);
    const [dfR, dfG, dfB, dfA] = this.defaultFill;
    if (dfR !== 0 || dfG !== 0 || dfB !== 0 || dfA !== 0) {
      if (dfR === dfG && dfG === dfB && dfB === dfA) {
        out.fill(dfR);
      } else {
        for (let i = 0; i < out.length; i += 4) {
          out[i] = dfR;
          out[i + 1] = dfG;
          out[i + 2] = dfB;
          out[i + 3] = dfA;
        }
      }
    }
    if (outW === 0 || outH === 0) return out;

    const hits = this.getTilesInRect(x0, y0, outW, outH);
    for (const hit of hits) {
      const tile = this.tiles.get(hit.key);
      if (!tile) continue;
      if (this.channels === 1) {
        for (let row = 0; row < hit.localH; row++) {
          let srcOff = (hit.localY + row) * hit.width + hit.localX;
          let dstOff = (((hit.docY - y0) + row) * outW + (hit.docX - x0)) * 4;
          for (let col = 0; col < hit.localW; col++, srcOff++, dstOff += 4) {
            const v = tile[srcOff];
            out[dstOff] = v;
            out[dstOff + 1] = v;
            out[dstOff + 2] = v;
            out[dstOff + 3] = 255;
          }
        }
      } else {
        for (let row = 0; row < hit.localH; row++) {
          const srcOff = ((hit.localY + row) * hit.width + hit.localX) * 4;
          const dstOff = (((hit.docY - y0) + row) * outW + (hit.docX - x0)) * 4;
          out.set(tile.subarray(srcOff, srcOff + hit.localW * 4), dstOff);
        }
      }
    }
    return out;
  }

  public beginDelta(): TileSurfaceDelta {
    return {
      surfaceId: this.id,
      prevDefaultFill: [...this.defaultFill] as RgbaTuple,
      nextDefaultFill: [...this.defaultFill] as RgbaTuple,
      beforeTiles: [],
      afterTiles: [],
    };
  }

  public commitDelta(delta: TileSurfaceDelta): TileSurfaceDelta {
    delta.nextDefaultFill = [...this.defaultFill] as RgbaTuple;
    delta.afterTiles = [];
    for (const [key] of delta.beforeTiles) {
      const cur = this.tiles.get(key) ?? null;
      if (cur) markTileBufferShared(cur);
      delta.afterTiles.push([key, cur]);
    }
    return delta;
  }

  /**
   * Writes a contiguous RGBA rectangle into intersecting tiles (allocating only non-uniform tiles).
   * Returns keys of tiles modified.
   */
  public writeRect(
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    src: Uint8ClampedArray,
    delta?: TileSurfaceDelta
  ): number[] {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(this.width, Math.ceil(rx + rw));
    const y1 = Math.min(this.height, Math.ceil(ry + rh));
    const outW = Math.max(0, x1 - x0);
    const outH = Math.max(0, y1 - y0);
    if (outW === 0 || outH === 0) return [];

    const recordedKeys = delta ? new Set(delta.beforeTiles.map(([k]) => k)) : null;
    const touched: number[] = [];
    const hits = this.getTilesInRect(x0, y0, outW, outH);
    const srcIsGray = this.channels === 1 && src.length < outW * outH * 4;

    for (const hit of hits) {
      if (delta && recordedKeys && !recordedKeys.has(hit.key)) {
        const prev = this.tiles.get(hit.key) ?? null;
        if (prev) markTileBufferShared(prev);
        delta.beforeTiles.push([hit.key, prev]);
        recordedKeys.add(hit.key);
      }
      const tile = this.getOrCreateTile(hit.key);
      if (this.channels === 1) {
        if (srcIsGray) {
          for (let row = 0; row < hit.localH; row++) {
            const srcOff = ((hit.docY - y0) + row) * outW + (hit.docX - x0);
            const dstOff = (hit.localY + row) * hit.width + hit.localX;
            tile.set(src.subarray(srcOff, srcOff + hit.localW), dstOff);
          }
        } else {
          for (let row = 0; row < hit.localH; row++) {
            let srcOff = (((hit.docY - y0) + row) * outW + (hit.docX - x0)) * 4;
            let dstOff = (hit.localY + row) * hit.width + hit.localX;
            for (let col = 0; col < hit.localW; col++, srcOff += 4, dstOff++) {
              const r = src[srcOff];
              const g = src[srcOff + 1];
              const b = src[srcOff + 2];
              tile[dstOff] =
                r === g && g === b ? r : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
            }
          }
        }
      } else {
        for (let row = 0; row < hit.localH; row++) {
          const srcOff = (((hit.docY - y0) + row) * outW + (hit.docX - x0)) * 4;
          const dstOff = ((hit.localY + row) * hit.width + hit.localX) * 4;
          tile.set(src.subarray(srcOff, srcOff + hit.localW * 4), dstOff);
        }
      }
      this.pruneIfUniform(hit.key);
      this.markTileDirty(hit.key);
      touched.push(hit.key);
    }
    return touched;
  }

  /**
   * Reads a full-document RGBA buffer (expanding 1-channel surfaces to grayscale RGBA).
   */
  public readFullRgba(): Uint8ClampedArray {
    return this.readRect(0, 0, this.width, this.height);
  }

  /**
   * Bulk loads a full-document RGBA (or 1-channel grayscale when channels===1) pixel buffer
   * into sparse tiles (skipping solid defaultFill tiles!).
   */
  public loadFromFullRgba(rgba: Uint8ClampedArray): void {
    this.tiles.clear();
    this.clearGpuChanges();
    this.invalidateAllBounds();
    this.gpuNeedsFullReset = true;
    this.resetEpoch += 1;

    if (this.channels === 1) {
      const dfLum = this.defaultFill[0];
      const inputIsGray = rgba.length === this.width * this.height;
      for (let ty = 0; ty < this.rows; ty++) {
        for (let tx = 0; tx < this.cols; tx++) {
          const coords = this.getTileCoords(tx, ty);
          let matchesDefault = true;
          if (inputIsGray) {
            checkGrayLoop: for (let row = 0; row < coords.height; row++) {
              const docRowOff = (coords.y + row) * this.width + coords.x;
              for (let col = 0; col < coords.width; col++) {
                if (rgba[docRowOff + col] !== dfLum) {
                  matchesDefault = false;
                  break checkGrayLoop;
                }
              }
            }
          } else {
            checkRgbaGrayLoop: for (let row = 0; row < coords.height; row++) {
              const docRowOff = ((coords.y + row) * this.width + coords.x) * 4;
              for (let col = 0; col < coords.width; col++) {
                const p = docRowOff + col * 4;
                const r = rgba[p];
                const g = rgba[p + 1];
                const b = rgba[p + 2];
                const lum = r === g && g === b ? r : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                if (lum !== dfLum) {
                  matchesDefault = false;
                  break checkRgbaGrayLoop;
                }
              }
            }
          }
          if (matchesDefault) continue;

          const tileBuf = new Uint8ClampedArray(coords.width * coords.height);
          if (inputIsGray) {
            for (let row = 0; row < coords.height; row++) {
              const srcOff = (coords.y + row) * this.width + coords.x;
              const dstOff = row * coords.width;
              tileBuf.set(rgba.subarray(srcOff, srcOff + coords.width), dstOff);
            }
          } else {
            for (let row = 0; row < coords.height; row++) {
              let srcOff = ((coords.y + row) * this.width + coords.x) * 4;
              let dstOff = row * coords.width;
              for (let col = 0; col < coords.width; col++, srcOff += 4, dstOff++) {
                const r = rgba[srcOff];
                const g = rgba[srcOff + 1];
                const b = rgba[srcOff + 2];
                tileBuf[dstOff] =
                  r === g && g === b ? r : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
              }
            }
          }
          this.tiles.set(coords.key, tileBuf);
          this.tileVersions.set(coords.key, (this.tileVersions.get(coords.key) || 0) + 1);
          this.dirtyGpuTiles.add(coords.key);
        }
      }
      this.version += 1;
      return;
    }

    const [dfR, dfG, dfB, dfA] = this.defaultFill;
    for (let ty = 0; ty < this.rows; ty++) {
      for (let tx = 0; tx < this.cols; tx++) {
        const coords = this.getTileCoords(tx, ty);
        let matchesDefault = true;
        checkLoop: for (let row = 0; row < coords.height; row++) {
          const docRowOff = ((coords.y + row) * this.width + coords.x) * 4;
          for (let col = 0; col < coords.width; col++) {
            const p = docRowOff + col * 4;
            if (
              rgba[p] !== dfR ||
              rgba[p + 1] !== dfG ||
              rgba[p + 2] !== dfB ||
              rgba[p + 3] !== dfA
            ) {
              matchesDefault = false;
              break checkLoop;
            }
          }
        }
        if (matchesDefault) continue;

        const tileBuf = new Uint8ClampedArray(coords.width * coords.height * 4);
        for (let row = 0; row < coords.height; row++) {
          const srcOff = ((coords.y + row) * this.width + coords.x) * 4;
          const dstOff = row * coords.width * 4;
          tileBuf.set(rgba.subarray(srcOff, srcOff + coords.width * 4), dstOff);
        }
        this.tiles.set(coords.key, tileBuf);
        this.tileVersions.set(coords.key, (this.tileVersions.get(coords.key) || 0) + 1);
        this.dirtyGpuTiles.add(coords.key);
      }
    }
    this.version += 1;
  }

  /**
   * Bulk loads a full-document RGBA (or 1-channel grayscale when channels===1) pixel buffer
   * and returns a complete CoW-safe TileSurfaceDelta for Undo/Redo.
   */
  public loadFromFullRgbaWithDelta(rgba: Uint8ClampedArray): TileSurfaceDelta {
    const prevDefaultFill: RgbaTuple = [...this.defaultFill] as RgbaTuple;
    const prevMap = new Map<number, Uint8ClampedArray>();
    for (const [k, buf] of this.tiles.entries()) {
      markTileBufferShared(buf);
      prevMap.set(k, buf);
    }

    this.loadFromFullRgba(rgba);

    const allKeys = new Set<number>([...prevMap.keys(), ...this.tiles.keys()]);
    const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];
    for (const key of allKeys) {
      beforeTiles.push([key, prevMap.get(key) ?? null]);
      const afterBuf = this.tiles.get(key) ?? null;
      if (afterBuf) markTileBufferShared(afterBuf);
      afterTiles.push([key, afterBuf]);
    }

    return {
      surfaceId: this.id,
      prevDefaultFill,
      nextDefaultFill: [...this.defaultFill] as RgbaTuple,
      beforeTiles,
      afterTiles,
    };
  }

  /**
   * Resets entire surface (or a rectangular region when rect is given) to a solid color and returns an undoable delta.
   */
  public fillSolidWithDelta(fill: RgbaTuple, rect?: ContentRect): TileSurfaceDelta {
    if (rect) {
      const delta = this.beginDelta();
      const hits = this.getTilesInRect(rect.x, rect.y, rect.width, rect.height);
      const [fr, fg, fb, fa] = fill;
      const lum = fr === fg && fg === fb ? fr : Math.round(0.299 * fr + 0.587 * fg + 0.114 * fb);
      for (const hit of hits) {
        const prev = this.tiles.get(hit.key) ?? null;
        if (prev) markTileBufferShared(prev);
        delta.beforeTiles.push([hit.key, prev]);
        const tile = this.getOrCreateTile(hit.key);
        if (this.channels === 1) {
          for (let row = 0; row < hit.localH; row++) {
            const off = (hit.localY + row) * hit.width + hit.localX;
            tile.fill(lum, off, off + hit.localW);
          }
        } else {
          for (let row = 0; row < hit.localH; row++) {
            let off = ((hit.localY + row) * hit.width + hit.localX) * 4;
            for (let col = 0; col < hit.localW; col++, off += 4) {
              tile[off] = fr;
              tile[off + 1] = fg;
              tile[off + 2] = fb;
              tile[off + 3] = fa;
            }
          }
        }
        this.pruneIfUniform(hit.key);
        this.markTileDirty(hit.key);
      }
      return this.commitDelta(delta);
    }

    const prevDefaultFill: RgbaTuple = [...this.defaultFill] as RgbaTuple;
    const clearedTilesBefore: Array<[number, Uint8ClampedArray]> = [];
    for (const [k, buf] of this.tiles.entries()) {
      markTileBufferShared(buf);
      clearedTilesBefore.push([k, buf]);
    }
    this.tiles.clear();
    this.defaultFill = [...fill] as RgbaTuple;
    this.clearGpuChanges();
    this.invalidateAllBounds();
    this.gpuNeedsFullReset = true;
    this.resetEpoch += 1;
    this.version += 1;

    return {
      surfaceId: this.id,
      prevDefaultFill,
      nextDefaultFill: [...fill] as RgbaTuple,
      beforeTiles: [],
      afterTiles: [],
      resetOnForward: true,
      clearedTilesBefore,
    };
  }

  /**
   * Inverts grayscale RGB values across defaultFill and all allocated tiles, returning an undoable delta.
   */
  public invertGrayscaleWithDelta(): TileSurfaceDelta {
    const prevDefaultFill: RgbaTuple = [...this.defaultFill] as RgbaTuple;
    const nextDefaultFill: RgbaTuple = [
      255 - prevDefaultFill[0],
      255 - prevDefaultFill[1],
      255 - prevDefaultFill[2],
      255,
    ];
    const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];

    for (const [key, buf] of this.tiles.entries()) {
      const beforeCopy = new Uint8ClampedArray(buf);
      const afterCopy = new Uint8ClampedArray(buf.length);
      if (this.channels === 1) {
        for (let i = 0; i < buf.length; i++) {
          afterCopy[i] = 255 - buf[i];
        }
      } else {
        for (let i = 0; i < buf.length; i += 4) {
          const lum = Math.round(0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]);
          const inv = 255 - Math.max(0, Math.min(255, lum));
          afterCopy[i] = inv;
          afterCopy[i + 1] = inv;
          afterCopy[i + 2] = inv;
          afterCopy[i + 3] = 255;
        }
      }
      this.tiles.set(key, afterCopy);
      this.markTileDirty(key);
      beforeTiles.push([key, beforeCopy]);
      afterTiles.push([key, afterCopy]);
    }

    this.defaultFill = nextDefaultFill;
    this.invalidateAllBounds();
    this.gpuNeedsFullReset = true;
    this.version += 1;

    return {
      surfaceId: this.id,
      prevDefaultFill,
      nextDefaultFill,
      beforeTiles,
      afterTiles,
    };
  }

  /**
   * Applies a recorded delta forward (Redo). Uses zero-copy CoW buffer sharing
   * and decompresses archived compressed tiles on demand.
   */
  public applyDeltaForward(delta: TileSurfaceDelta): void {
    for (const edit of delta.nativeChanges ?? []) this.precision?.set(edit.key,edit.after);
    const dfChanged =
      this.defaultFill[0] !== delta.nextDefaultFill[0] ||
      this.defaultFill[1] !== delta.nextDefaultFill[1] ||
      this.defaultFill[2] !== delta.nextDefaultFill[2] ||
      this.defaultFill[3] !== delta.nextDefaultFill[3];
    this.defaultFill = [...delta.nextDefaultFill] as RgbaTuple;
    if (delta.resetOnForward) {
      this.tiles.clear();
      this.tileVersions.clear();
      this.clearGpuChanges();
      this.invalidateAllBounds();
      this.gpuNeedsFullReset = true;
      this.resetEpoch += 1;
    } else {
      if (dfChanged) this.invalidateAllBounds();
      for (const [key, buf] of delta.afterTiles) {
        if (buf === null) {
          this.tiles.delete(key);
        } else {
          markTileBufferShared(buf);
          this.tiles.set(key, buf);
        }
        this.markTileDirty(key);
      }
      if (delta.compressedAfterTiles) {
        for (const entry of delta.compressedAfterTiles) {
          const decompressed = decompressTileRgba(entry.packed, entry.expectedBytes);
          markTileBufferShared(decompressed);
          this.tiles.set(entry.key, decompressed);
          this.markTileDirty(entry.key);
        }
      }
    }
    this.version += 1;
  }

  /**
   * Applies a recorded delta backward (Undo). Uses zero-copy CoW buffer sharing
   * and decompresses archived compressed tiles on demand.
   */
  public applyDeltaBackward(delta: TileSurfaceDelta): void {
    for (const edit of delta.nativeChanges ?? []) this.precision?.set(edit.key,edit.before);
    const dfChanged =
      this.defaultFill[0] !== delta.prevDefaultFill[0] ||
      this.defaultFill[1] !== delta.prevDefaultFill[1] ||
      this.defaultFill[2] !== delta.prevDefaultFill[2] ||
      this.defaultFill[3] !== delta.prevDefaultFill[3];
    this.defaultFill = [...delta.prevDefaultFill] as RgbaTuple;
    if (delta.resetOnForward) {
      this.tiles.clear();
      this.tileVersions.clear();
      this.clearGpuChanges();
      this.invalidateAllBounds();
      if (delta.clearedTilesBefore) {
        for (const [key, buf] of delta.clearedTilesBefore) {
          markTileBufferShared(buf);
          this.tiles.set(key, buf);
          this.markTileDirty(key);
        }
      }
      if (delta.compressedClearedTilesBefore) {
        for (const entry of delta.compressedClearedTilesBefore) {
          const decompressed = decompressTileRgba(entry.packed, entry.expectedBytes);
          markTileBufferShared(decompressed);
          this.tiles.set(entry.key, decompressed);
          this.markTileDirty(entry.key);
        }
      }
      this.gpuNeedsFullReset = true;
      this.resetEpoch += 1;
    } else {
      if (dfChanged) this.invalidateAllBounds();
      for (const [key, buf] of delta.beforeTiles) {
        if (buf === null) {
          this.tiles.delete(key);
        } else {
          markTileBufferShared(buf);
          this.tiles.set(key, buf);
        }
        this.markTileDirty(key);
      }
      if (delta.compressedBeforeTiles) {
        for (const entry of delta.compressedBeforeTiles) {
          const decompressed = decompressTileRgba(entry.packed, entry.expectedBytes);
          markTileBufferShared(decompressed);
          this.tiles.set(entry.key, decompressed);
          this.markTileDirty(entry.key);
        }
      }
    }
    this.version += 1;
  }

  /**
   * Clones this surface cleanly (new arrays for isolated edits/layer duplication).
   */
  public clone(newId: string): TiledSurface {
    const copy = new TiledSurface(newId, this.width, this.height, this.defaultFill, this.channels);
    copy.precision = this.precision?.clone();
    copy.version = this.version;
    copy.resetEpoch = this.resetEpoch;
    for (const [k, buf] of this.tiles.entries()) {
      markTileBufferShared(buf);
      copy.tiles.set(k, buf);
      copy.tileVersions.set(k, this.tileVersions.get(k) ?? 1);
      copy.dirtyGpuTiles.add(k);
    }
    return copy;
  }

  /**
   * Clones this surface into a larger bounding box padded by integer TILE_SIZE multiples
   * on the left/top so interior tiles move without pixel resampling.
   */
  public cloneExpanded(
    newId: string,
    padLeftTiles: number,
    padTopTiles: number,
    newWidth: number,
    newHeight: number
  ): TiledSurface {
    const safePadL = Math.max(0, Math.round(padLeftTiles));
    const safePadT = Math.max(0, Math.round(padTopTiles));
    const copy = new TiledSurface(newId, newWidth, newHeight, this.defaultFill, this.channels);
    if (this.precision) copy.precision = new PrecisionPlane(this.precision.depth,this.precision.profile);
    copy.expansionOffset = { x: safePadL * TILE_SIZE, y: safePadT * TILE_SIZE };
    const ch = this.channels;

    for (const [key, buf] of this.tiles.entries()) {
      const oldTc = this.getTileCoordsByKey(key);
      const newTx = oldTc.tx + safePadL;
      const newTy = oldTc.ty + safePadT;
      if (newTx >= copy.cols || newTy >= copy.rows) continue;
      const newTc = copy.getTileCoords(newTx, newTy);

      if (oldTc.width === newTc.width && oldTc.height === newTc.height) {
        copy.tiles.set(newTc.key, new Uint8ClampedArray(buf));
      } else {
        const dst = copy.createFilledTileBuffer(newTc.width, newTc.height, this.defaultFill);
        const copyW = Math.min(oldTc.width, newTc.width);
        const copyH = Math.min(oldTc.height, newTc.height);
        for (let row = 0; row < copyH; row++) {
          const srcOff = row * oldTc.width * ch;
          const dstOff = row * newTc.width * ch;
          dst.set(buf.subarray(srcOff, srcOff + copyW * ch), dstOff);
        }
        copy.tiles.set(newTc.key, dst);
      }
      if (this.precision && copy.precision) {
        const src = this.precision.resolve(this, key, buf);
        const values = copy.precision.resolve(copy, newTc.key, copy.tiles.get(newTc.key)!).slice();
        for (let y = 0; y < Math.min(oldTc.height, newTc.height); y++) {
          const start = y * oldTc.width * 4;
          values.set(src.subarray(start, start + 4 * Math.min(oldTc.width, newTc.width)), y * newTc.width * 4);
        }
        copy.precision.set(newTc.key, values);
      }
      copy.tileVersions.set(newTc.key, 1);
      copy.dirtyGpuTiles.add(newTc.key);
    }

    return copy;
  }

  private scanTileLocalBounds(
    key: number,
    buf: Uint8ClampedArray,
    coords: TileCoords,
    alphaThreshold: number
  ): TileLocalBounds | null {
    let minLx = coords.width;
    let minLy = coords.height;
    let maxLx = -1;
    let maxLy = -1;

    if (this.channels === 1) {
      for (let ly = 0; ly < coords.height; ly++) {
        const rowOff = ly * coords.width;
        for (let lx = 0; lx < coords.width; lx++) {
          if (buf[rowOff + lx] > alphaThreshold) {
            if (lx < minLx) minLx = lx;
            if (lx > maxLx) maxLx = lx;
            if (ly < minLy) minLy = ly;
            if (ly > maxLy) maxLy = ly;
          }
        }
      }
    } else {
      for (let ly = 0; ly < coords.height; ly++) {
        const rowOff = ly * coords.width * 4;
        for (let lx = 0; lx < coords.width; lx++) {
          if (buf[rowOff + lx * 4 + 3] > alphaThreshold) {
            if (lx < minLx) minLx = lx;
            if (lx > maxLx) maxLx = lx;
            if (ly < minLy) minLy = ly;
            if (ly > maxLy) maxLy = ly;
          }
        }
      }
    }

    if (maxLx < minLx || maxLy < minLy) {
      // Opportunistic cleanup if a cleared tile remained uniform defaultFill
      if (this.isTileSolidFill(buf, this.defaultFill)) {
        this.tiles.delete(key);
        this.tileVersions.set(key, (this.tileVersions.get(key) || 0) + 1);
        this.dirtyGpuTiles.add(key);
        this.version += 1;
      }
      return null;
    }

    return { minLx, minLy, maxLx, maxLy };
  }

  private recomputeUnionFromCachedTiles(state: ThresholdBoundsState): void {
    let minX = this.width;
    let minY = this.height;
    let maxX = -1;
    let maxY = -1;

    for (const [key, tb] of state.tileBounds.entries()) {
      if (!this.tiles.has(key)) {
        state.tileBounds.delete(key);
        continue;
      }
      const coords = this.getTileCoordsByKey(key);
      const dx0 = coords.x + tb.minLx;
      const dy0 = coords.y + tb.minLy;
      const dx1 = coords.x + tb.maxLx;
      const dy1 = coords.y + tb.maxLy;
      if (dx0 < minX) minX = dx0;
      if (dx1 > maxX) maxX = dx1;
      if (dy0 < minY) minY = dy0;
      if (dy1 > maxY) maxY = dy1;
    }

    if (maxX < minX || maxY < minY) {
      state.cachedResult = null;
      state.docMinX = this.width;
      state.docMinY = this.height;
      state.docMaxX = -1;
      state.docMaxY = -1;
    } else {
      state.docMinX = minX;
      state.docMinY = minY;
      state.docMaxX = maxX;
      state.docMaxY = maxY;
      state.cachedResult = {
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      };
    }
    state.hasCachedResult = true;
  }

  /**
   * Computes exact non-transparent bounds using incremental per-tile caching.
   * Only scans 256x256 tiles modified since the previous query, and only recalculates
   * the tile-rect union when erasure shrinks an outer boundary edge.
   */
  public computeContentBounds(alphaThreshold = 2): ContentRect | null {
    if (this.defaultFill[3] > alphaThreshold) {
      this.lastBoundsScanTileCount = 0;
      return { x: 0, y: 0, width: this.width, height: this.height };
    }
    if (this.tiles.size === 0) {
      this.lastBoundsScanTileCount = 0;
      this.boundsStateByThreshold.delete(alphaThreshold);
      return null;
    }

    const dfKey = `${this.defaultFill[0]},${this.defaultFill[1]},${this.defaultFill[2]},${this.defaultFill[3]}`;
    let state = this.boundsStateByThreshold.get(alphaThreshold);

    if (!state || state.defaultFillKey !== dfKey) {
      state = {
        defaultFillKey: dfKey,
        tileBounds: new Map(),
        dirtyTiles: new Set(),
        fullRecomputeNeeded: true,
        hasCachedResult: false,
        cachedResult: null,
        docMinX: this.width,
        docMinY: this.height,
        docMaxX: -1,
        docMaxY: -1,
      };
      this.boundsStateByThreshold.set(alphaThreshold, state);
    }

    // Fast path: nothing modified since last call
    if (state.hasCachedResult && !state.fullRecomputeNeeded && state.dirtyTiles.size === 0) {
      this.lastBoundsScanTileCount = 0;
      return state.cachedResult ? { ...state.cachedResult } : null;
    }

    // Initial cold build: scan every allocated tile once
    if (state.fullRecomputeNeeded || !state.hasCachedResult) {
      state.tileBounds.clear();
      state.dirtyTiles.clear();
      let scanned = 0;
      for (const [key, buf] of Array.from(this.tiles.entries())) {
        const coords = this.getTileCoordsByKey(key);
        const tb = this.scanTileLocalBounds(key, buf, coords, alphaThreshold);
        scanned++;
        if (tb) {
          state.tileBounds.set(key, tb);
        }
      }
      state.fullRecomputeNeeded = false;
      this.lastBoundsScanTileCount = scanned;
      this.recomputeUnionFromCachedTiles(state);
      return state.cachedResult ? { ...state.cachedResult } : null;
    }

    // Incremental update: scan ONLY dirty tiles
    let scanned = 0;
    let needsUnionRecalc = false;
    let hasAny = state.cachedResult !== null;
    let nextMinX = state.docMinX;
    let nextMinY = state.docMinY;
    let nextMaxX = state.docMaxX;
    let nextMaxY = state.docMaxY;

    for (const key of state.dirtyTiles) {
      const prevTb = state.tileBounds.get(key) || null;
      const coords = this.getTileCoordsByKey(key);
      const buf = this.tiles.get(key);
      const nextTb = buf ? this.scanTileLocalBounds(key, buf, coords, alphaThreshold) : null;
      if (buf) scanned++;

      if (nextTb) {
        state.tileBounds.set(key, nextTb);
      } else {
        state.tileBounds.delete(key);
      }

      if (hasAny && prevTb) {
        const prevMinX = coords.x + prevTb.minLx;
        const prevMinY = coords.y + prevTb.minLy;
        const prevMaxX = coords.x + prevTb.maxLx;
        const prevMaxY = coords.y + prevTb.maxLy;

        const curMinX = nextTb ? coords.x + nextTb.minLx : Infinity;
        const curMinY = nextTb ? coords.y + nextTb.minLy : Infinity;
        const curMaxX = nextTb ? coords.x + nextTb.maxLx : -Infinity;
        const curMaxY = nextTb ? coords.y + nextTb.maxLy : -Infinity;

        if (
          (prevMinX === state.docMinX && curMinX > state.docMinX) ||
          (prevMinY === state.docMinY && curMinY > state.docMinY) ||
          (prevMaxX === state.docMaxX && curMaxX < state.docMaxX) ||
          (prevMaxY === state.docMaxY && curMaxY < state.docMaxY)
        ) {
          needsUnionRecalc = true;
        }
      }

      if (!needsUnionRecalc && nextTb) {
        const dx0 = coords.x + nextTb.minLx;
        const dy0 = coords.y + nextTb.minLy;
        const dx1 = coords.x + nextTb.maxLx;
        const dy1 = coords.y + nextTb.maxLy;
        if (!hasAny) {
          hasAny = true;
          nextMinX = dx0;
          nextMinY = dy0;
          nextMaxX = dx1;
          nextMaxY = dy1;
        } else {
          if (dx0 < nextMinX) nextMinX = dx0;
          if (dy0 < nextMinY) nextMinY = dy0;
          if (dx1 > nextMaxX) nextMaxX = dx1;
          if (dy1 > nextMaxY) nextMaxY = dy1;
        }
      }
    }

    state.dirtyTiles.clear();
    this.lastBoundsScanTileCount = scanned;

    if (needsUnionRecalc) {
      this.recomputeUnionFromCachedTiles(state);
    } else if (!hasAny) {
      state.cachedResult = null;
      state.docMinX = this.width;
      state.docMinY = this.height;
      state.docMaxX = -1;
      state.docMaxY = -1;
      state.hasCachedResult = true;
    } else {
      state.docMinX = nextMinX;
      state.docMinY = nextMinY;
      state.docMaxX = nextMaxX;
      state.docMaxY = nextMaxY;
      state.cachedResult = {
        x: nextMinX,
        y: nextMinY,
        width: nextMaxX - nextMinX + 1,
        height: nextMaxY - nextMinY + 1,
      };
      state.hasCachedResult = true;
    }

    return state.cachedResult ? { ...state.cachedResult } : null;
  }

  /**
   * Computes total RAM occupied by allocated pixel tile buffers in bytes.
   */
  public getMemoryBytes(): number {
    let bytes = 0;
    if(this.precision)for(const data of this.precision.tiles.values())bytes+=data.byteLength;
    for (const buf of this.tiles.values()) {
      bytes += buf.byteLength;
    }
    return bytes;
  }
}
