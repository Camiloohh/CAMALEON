/**
 * Incremental Per-Tile (256x256) Brush, Eraser, Mask & FloodFill Runner.
 * Isolates all pixel updates, Float32 stroke alpha accumulators, and Undo/Redo deltas
 * strictly to the 256x256 tiles intersected by the cursor/brush bounds.
 */
import { Point, SelectionMode } from '../types/editor';
import {
  DirtyRect,
  TipMask,
  compositeDirtyRect,
  stampAnalyticRoundDabIntoFloatBuffer,
  stampCapsulePolylineIntoFloatBuffer,
  stampTipMaskIntoFloatBuffer,
} from '../utils/brushEngine';
import { clampByte, compositeMaskDirtyRect, compositeMaskGrayDirtyRect } from '../utils/maskEngine';
import { TileSurfaceDelta, TiledSurface, markTileBufferShared } from './TiledSurface';
import {
  SelectionClipContext,
  SelectionDocStepper,
  createSelectionDocStepper,
  writePremultSelectionBlend,
} from './selectionOps';
import { getSelectionAlphaAt } from './selectionEngine';

export type TiledStrokeMode = 'brush' | 'eraser' | 'mask' | 'selection';

export interface TiledBrushCommitResult {
  delta: TileSurfaceDelta;
  touchedTileKeys: number[];
  dirtyDocRect: DirtyRect | null;
}


export class TiledBrushSession {
  public readonly strokeId: string;
  public readonly surface: TiledSurface;
  public readonly mode: TiledStrokeMode;
  public readonly rgb: [number, number, number];
  public readonly maskTargetLum: number;
  public readonly opacityPct: number;
  public readonly selectionClip?: SelectionClipContext;
  public readonly selectionBrushMode: SelectionMode;
  private readonly selectionStepper: SelectionDocStepper | null;

  private readonly baseTiles = new Map<number, Uint8ClampedArray>();
  private readonly hadTileBefore = new Map<number, boolean>();
  private readonly strokeAlphaTiles = new Map<number, Float32Array>();
  private readonly touchedKeys = new Set<number>();
  private readonly pendingCompositeRects = new Map<number, DirtyRect>();
  private batchDepth = 0;
  private dirtyDocRect: DirtyRect | null = null;
  private frameDirtyRect: DirtyRect | null = null;

  constructor(
    surface: TiledSurface,
    mode: TiledStrokeMode,
    rgb: [number, number, number],
    maskTargetLum: number,
    opacityPct: number,
    selectionClip?: SelectionClipContext,
    selectionBrushMode: SelectionMode = 'add'
  ) {
    this.strokeId = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.surface = surface;
    this.mode = mode;
    this.rgb = rgb;
    this.maskTargetLum = maskTargetLum;
    this.opacityPct = opacityPct;
    this.selectionClip = selectionClip;
    this.selectionBrushMode = selectionBrushMode;
    this.selectionStepper =
      mode !== 'selection' && selectionClip ? createSelectionDocStepper(selectionClip) : null;
  }

  public beginFrameBatch(): void {
    this.batchDepth += 1;
  }

  public flushFrameComposites(): number[] {
    if (this.batchDepth > 0) {
      this.batchDepth -= 1;
    }
    if (this.batchDepth > 0 || this.pendingCompositeRects.size === 0) {
      return [];
    }
    const flushed: number[] = [];
    for (const [key, dirty] of this.pendingCompositeRects.entries()) {
      this.compositeTileDirty(key, dirty);
      flushed.push(key);
    }
    this.pendingCompositeRects.clear();
    return flushed;
  }

  private enqueueComposite(key: number, localDirty: DirtyRect): void {
    if (this.batchDepth <= 0) {
      this.compositeTileDirty(key, localDirty);
      return;
    }
    const existing = this.pendingCompositeRects.get(key);
    if (!existing) {
      this.pendingCompositeRects.set(key, { ...localDirty });
      return;
    }
    const x0 = Math.min(existing.x, localDirty.x);
    const y0 = Math.min(existing.y, localDirty.y);
    const x1 = Math.max(existing.x + existing.width, localDirty.x + localDirty.width);
    const y1 = Math.max(existing.y + existing.height, localDirty.y + localDirty.height);
    existing.x = x0;
    existing.y = y0;
    existing.width = x1 - x0;
    existing.height = y1 - y0;
  }

  private ensureTileWorkingBuffers(key: number): {
    base: Uint8ClampedArray;
    alpha: Float32Array;
    out: Uint8ClampedArray;
    tw: number;
    th: number;
  } {
    const coords = this.surface.getTileCoordsByKey(key);
    let base = this.baseTiles.get(key);
    if (!base) {
      const existing = this.surface.getTile(key);
      this.hadTileBefore.set(key, Boolean(existing));
      if (existing) {
        markTileBufferShared(existing);
        base = existing;
      } else {
        base = this.surface.createFilledTileBuffer(
          coords.width,
          coords.height,
          this.surface.defaultFill
        );
      }
      this.baseTiles.set(key, base);
    }

    let alpha = this.strokeAlphaTiles.get(key);
    if (!alpha) {
      alpha = new Float32Array(coords.width * coords.height);
      this.strokeAlphaTiles.set(key, alpha);
    }

    const out = this.surface.getOrCreateTile(key);
    return { base, alpha, out, tw: coords.width, th: coords.height };
  }

  private compositeTileDirty(key: number, localDirty: DirtyRect): void {
    const { base, alpha, out, tw } = this.ensureTileWorkingBuffers(key);
    const tc = this.surface.getTileCoordsByKey(key);

    if (this.mode === 'selection') {
      const maxY = localDirty.y + localDirty.height;
      const maxX = localDirty.x + localDirty.width;
      const op = Math.max(0, Math.min(1, this.opacityPct / 100));
      for (let y = localDirty.y; y < maxY; y++) {
        const row = y * tw;
        for (let x = localDirty.x; x < maxX; x++) {
          const idx = row + x;
          const rawSa = alpha[idx];
          const strokeA = Math.min(1, Math.max(0, rawSa)) * op;
          const p = idx * 4;
          const oldA = base[p + 3];
          let nextA = oldA;
          if (this.selectionBrushMode === 'subtract') {
            nextA = Math.max(0, Math.round(oldA * (1 - strokeA)));
          } else if (this.selectionBrushMode === 'intersect') {
            nextA = Math.min(255, Math.round(oldA * strokeA));
          } else {
            // 'add' or 'new'
            nextA = clampByte(oldA + strokeA * (255 - oldA));
          }
          out[p] = 255;
          out[p + 1] = 255;
          out[p + 2] = 255;
          out[p + 3] = nextA;
        }
      }
    } else if (this.mode === 'mask') {
      if (this.surface.channels === 1) {
        compositeMaskGrayDirtyRect(
          base,
          alpha,
          out,
          localDirty,
          tw,
          this.maskTargetLum,
          this.opacityPct
        );
      } else {
        compositeMaskDirtyRect(
          base,
          alpha,
          out,
          localDirty,
          tw,
          this.maskTargetLum,
          this.opacityPct
        );
      }
    } else {
      compositeDirtyRect(
        base,
        alpha,
        out,
        localDirty,
        tw,
        this.mode,
        this.rgb,
        this.opacityPct
      );
    }

    // Clip brush / eraser / mask strictly to active 0..255 selection mask using affine row/col stepping
    if (this.selectionStepper) {
      const stepper = this.selectionStepper;
      const maxY = localDirty.y + localDirty.height;
      const maxX = localDirty.x + localDirty.width;
      const uniformAlpha = stepper.uniformAlpha;
      const isSingleCh = this.surface.channels === 1;

      if (uniformAlpha !== null) {
        if (uniformAlpha <= 0) {
          for (let y = localDirty.y; y < maxY; y++) {
            const p0 = (y * tw + localDirty.x) * (isSingleCh ? 1 : 4);
            out.set(base.subarray(p0, p0 + localDirty.width * (isSingleCh ? 1 : 4)), p0);
          }
        } else if (uniformAlpha < 255) {
          const t = uniformAlpha / 255;
          const inv = 1 - t;
          if (isSingleCh) {
            for (let y = localDirty.y; y < maxY; y++) {
              let p = y * tw + localDirty.x;
              for (let x = localDirty.x; x < maxX; x++, p++) {
                out[p] = Math.round(base[p] * inv + out[p] * t);
              }
            }
          } else {
            for (let y = localDirty.y; y < maxY; y++) {
              let p = (y * tw + localDirty.x) * 4;
              for (let x = localDirty.x; x < maxX; x++, p += 4) {
                writePremultSelectionBlend(
                  out,
                  p,
                  base[p],
                  base[p + 1],
                  base[p + 2],
                  base[p + 3],
                  out[p],
                  out[p + 1],
                  out[p + 2],
                  out[p + 3],
                  t
                );
              }
            }
          }
        }
      } else {
        const {
          selSurface,
          originDocX,
          originDocY,
          dDocX_dx,
          dDocY_dx,
          dDocX_dy,
          dDocY_dy,
        } = stepper;
        const baseSx = tc.x + localDirty.x;
        let rowDocX = originDocX + baseSx * dDocX_dx + (tc.y + localDirty.y) * dDocX_dy;
        let rowDocY = originDocY + baseSx * dDocY_dx + (tc.y + localDirty.y) * dDocY_dy;

        if (isSingleCh) {
          for (let y = localDirty.y; y < maxY; y++) {
            let docX = rowDocX;
            let docY = rowDocY;
            let p = y * tw + localDirty.x;
            for (let x = localDirty.x; x < maxX; x++, p++) {
              const selA = getSelectionAlphaAt(selSurface, docX, docY);
              if (selA <= 0) {
                out[p] = base[p];
              } else if (selA < 255) {
                const t = selA / 255;
                out[p] = Math.round(base[p] * (1 - t) + out[p] * t);
              }
              docX += dDocX_dx;
              docY += dDocY_dx;
            }
            rowDocX += dDocX_dy;
            rowDocY += dDocY_dy;
          }
        } else {
          for (let y = localDirty.y; y < maxY; y++) {
            let docX = rowDocX;
            let docY = rowDocY;
            let p = (y * tw + localDirty.x) * 4;
            for (let x = localDirty.x; x < maxX; x++, p += 4) {
              const selA = getSelectionAlphaAt(selSurface, docX, docY);
              if (selA <= 0) {
                out[p] = base[p];
                out[p + 1] = base[p + 1];
                out[p + 2] = base[p + 2];
                out[p + 3] = base[p + 3];
              } else if (selA < 255) {
                writePremultSelectionBlend(
                  out,
                  p,
                  base[p],
                  base[p + 1],
                  base[p + 2],
                  base[p + 3],
                  out[p],
                  out[p + 1],
                  out[p + 2],
                  out[p + 3],
                  selA / 255
                );
              }
              docX += dDocX_dx;
              docY += dDocY_dx;
            }
            rowDocX += dDocX_dy;
            rowDocY += dDocY_dy;
          }
        }
      }
    }

    this.surface.markTileDirty(key, localDirty);
    this.touchedKeys.add(key);

    this.expandDocDirtyRect({
      x: tc.x + localDirty.x,
      y: tc.y + localDirty.y,
      width: localDirty.width,
      height: localDirty.height,
    });
  }

  private expandDocDirtyRect(r: DirtyRect): void {
    if (!this.dirtyDocRect) {
      this.dirtyDocRect = { ...r };
    } else {
      const x0 = Math.min(this.dirtyDocRect.x, r.x);
      const y0 = Math.min(this.dirtyDocRect.y, r.y);
      const x1 = Math.max(this.dirtyDocRect.x + this.dirtyDocRect.width, r.x + r.width);
      const y1 = Math.max(this.dirtyDocRect.y + this.dirtyDocRect.height, r.y + r.height);
      this.dirtyDocRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }

    if (!this.frameDirtyRect) {
      this.frameDirtyRect = { ...r };
    } else {
      const x0 = Math.min(this.frameDirtyRect.x, r.x);
      const y0 = Math.min(this.frameDirtyRect.y, r.y);
      const x1 = Math.max(this.frameDirtyRect.x + this.frameDirtyRect.width, r.x + r.width);
      const y1 = Math.max(this.frameDirtyRect.y + this.frameDirtyRect.height, r.y + r.height);
      this.frameDirtyRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
  }

  public consumeFrameDirtyRect(): DirtyRect | null {
    const r = this.frameDirtyRect;
    this.frameDirtyRect = null;
    return r;
  }

  public getStrokeDirtyRect(): DirtyRect | null {
    return this.dirtyDocRect ? { ...this.dirtyDocRect } : null;
  }

  /**
   * Returns a lightweight stroke-only tile slice (premultiplied or straight RGBA) or null
   * for tiles touched by this active stroke, usable for temporary stroke overlay rendering.
   */
  public getStrokeDeltaSurfaceRect(): {
    keys: number[];
    dirtyRect: DirtyRect | null;
  } {
    return {
      keys: Array.from(this.touchedKeys),
      dirtyRect: this.dirtyDocRect ? { ...this.dirtyDocRect } : null,
    };
  }

  public stampAnalyticDab(
    cx: number,
    cy: number,
    size: number,
    hardnessPct: number,
    angleDeg: number,
    roundness: number,
    flowPct: number,
    spacingRatio: number,
    blendMode: 'source-over' | 'max' = 'source-over'
  ): number[] {
    const r = Math.max(0.5, size / 2) + 3;
    const hits = this.surface.getTilesInRect(cx - r, cy - r, r * 2, r * 2);
    const modified: number[] = [];

    for (const hit of hits) {
      const { alpha, tw, th } = this.ensureTileWorkingBuffers(hit.key);
      const localDirty = stampAnalyticRoundDabIntoFloatBuffer(
        alpha,
        tw,
        th,
        cx - hit.x,
        cy - hit.y,
        size,
        hardnessPct,
        angleDeg,
        roundness,
        flowPct,
        spacingRatio,
        blendMode
      );
      if (localDirty) {
        this.enqueueComposite(hit.key, localDirty);
        modified.push(hit.key);
      }
    }
    return modified;
  }

  public stampCapsulePolyline(
    polyline: Point[],
    size: number,
    hardnessPct: number,
    angleDeg: number,
    roundness: number
  ): number[] {
    if (polyline.length === 0) return [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of polyline) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    const pad = Math.max(0.5, size / 2) + 3;
    const hits = this.surface.getTilesInRect(
      minX - pad,
      minY - pad,
      maxX - minX + pad * 2,
      maxY - minY + pad * 2
    );
    const modified: number[] = [];

    for (const hit of hits) {
      // Long diagonal strokes can span a whole document. Reject empty parts of
      // the bounding box before allocating the tile, history copy and alpha.
      if (hits.length > 4 && polyline.length > 1) {
        let intersects = false;
        for (let i = 1; i < polyline.length; i++) {
          const a = polyline[i - 1], b = polyline[i];
          if (Math.max(a.x, b.x) + pad < hit.x || Math.min(a.x, b.x) - pad >= hit.x + hit.width ||
              Math.max(a.y, b.y) + pad < hit.y || Math.min(a.y, b.y) - pad >= hit.y + hit.height) continue;
          intersects = true;
          break;
        }
        if (!intersects) continue;
      }
      const { alpha, tw, th } = this.ensureTileWorkingBuffers(hit.key);
      const localDirty = stampCapsulePolylineIntoFloatBuffer(
        alpha,
        tw,
        th,
        polyline,
        size,
        hardnessPct,
        angleDeg,
        roundness,
        -hit.x,
        -hit.y
      );
      if (localDirty) {
        this.enqueueComposite(hit.key, localDirty);
        modified.push(hit.key);
      }
    }
    return modified;
  }

  public stampTipMask(
    cx: number,
    cy: number,
    tipMask: TipMask,
    flowPct: number,
    spacingRatio: number,
    preferSoftBlend = false
  ): number[] {
    const halfW = tipMask.width / 2 + 2;
    const halfH = tipMask.height / 2 + 2;
    const hits = this.surface.getTilesInRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);
    const modified: number[] = [];

    for (const hit of hits) {
      const { alpha, tw, th } = this.ensureTileWorkingBuffers(hit.key);
      const localDirty = stampTipMaskIntoFloatBuffer(
        alpha,
        tw,
        th,
        cx - hit.x,
        cy - hit.y,
        tipMask,
        flowPct,
        spacingRatio,
        preferSoftBlend
      );
      if (localDirty) {
        this.enqueueComposite(hit.key, localDirty);
        modified.push(hit.key);
      }
    }
    return modified;
  }

  public getTouchedTileCount(): number {
    return this.touchedKeys.size;
  }

  public getWorkingMemoryBytes(): number {
    let bytes = 0;
    for (const b of this.baseTiles.values()) bytes += b.byteLength;
    for (const a of this.strokeAlphaTiles.values()) bytes += a.byteLength;
    return bytes;
  }

  /**
   * Aborts the in-flight stroke and restores every modified tile to its pre-stroke contents.
   */
  public abort(): void {
    this.pendingCompositeRects.clear();
    this.batchDepth = 0;
    for (const key of this.touchedKeys) {
      const hadBefore = this.hadTileBefore.get(key) ?? false;
      const beforeBuf = this.baseTiles.get(key);
      if (hadBefore && beforeBuf) {
        this.surface.tiles.set(key, new Uint8ClampedArray(beforeBuf));
      } else {
        this.surface.tiles.delete(key);
      }
      this.surface.markTileDirty(key);
    }
    this.touchedKeys.clear();
    this.baseTiles.clear();
    this.strokeAlphaTiles.clear();
    this.hadTileBefore.clear();
    this.dirtyDocRect = null;
    this.frameDirtyRect = null;
  }

  /**
   * Commits the stroke and returns a compact TileSurfaceDelta containing ONLY modified tiles.
   */
  public commit(): TiledBrushCommitResult {
    this.flushFrameComposites();
    const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const touchedTileKeys = Array.from(this.touchedKeys);

    for (const key of touchedTileKeys) {
      const hadBefore = this.hadTileBefore.get(key) ?? false;
      const beforeBuf = this.baseTiles.get(key) || null;
      beforeTiles.push([key, hadBefore ? beforeBuf : null]);

      // Prune tile if eraser wiped it back to defaultFill
      this.surface.pruneIfUniform(key);
      const afterTile = this.surface.getTile(key) ?? null;
      if (afterTile) {
        markTileBufferShared(afterTile);
      }
      afterTiles.push([key, afterTile]);
    }

    const delta: TileSurfaceDelta = {
      surfaceId: this.surface.id,
      prevDefaultFill: [...this.surface.defaultFill],
      nextDefaultFill: [...this.surface.defaultFill],
      beforeTiles,
      afterTiles,
    };

    this.baseTiles.clear();
    this.strokeAlphaTiles.clear();
    this.hadTileBefore.clear();

    return {
      delta,
      touchedTileKeys,
      dirtyDocRect: this.dirtyDocRect,
    };
  }
}

import { tiledFloodFillZeroAlloc } from './floodFillOps';
import { imageWorkerClient } from './workerClient';

/**
 * Tile-native scanline Flood Fill operating directly on a TiledSurface without per-pixel tuple allocations.
 */
export function tiledFloodFill(
  surface: TiledSurface,
  startX: number,
  startY: number,
  fillColor: { r: number; g: number; b: number; a: number },
  tolerance = 32,
  selectionClip?: SelectionClipContext
): TileSurfaceDelta | null {
  return tiledFloodFillZeroAlloc(surface, startX, startY, fillColor, tolerance, selectionClip);
}

/**
 * Asynchronous flood fill that offloads dense large-surface fills (4K) to a Web Worker
 * via transferable buffers, falling back to zero-allocation tile scanline fill when faster.
 */
export async function tiledFloodFillAsync(
  surface: TiledSurface,
  startX: number,
  startY: number,
  fillColor: { r: number; g: number; b: number; a: number },
  tolerance = 32,
  selectionClip?: SelectionClipContext
): Promise<TileSurfaceDelta | null> {
  const pixelCount = surface.width * surface.height;
  // For uniform surfaces (O(1) fillSolidWithDelta), small surfaces, or selection-clipped fills,
  // zero-alloc sparse tile fill runs instantaneously without serializing full buffer.
  if (
    surface.channels === 1 ||
    selectionClip ||
    surface.tiles.size <= 4 ||
    pixelCount <= 512 * 512 ||
    !imageWorkerClient.isWorkerAvailable()
  ) {
    return tiledFloodFillZeroAlloc(surface, startX, startY, fillColor, tolerance, selectionClip);
  }

  const rgba = surface.readRect(0, 0, surface.width, surface.height);
  const res = await imageWorkerClient.floodFillBufferOffThread(
    rgba,
    surface.width,
    surface.height,
    startX,
    startY,
    fillColor.r,
    fillColor.g,
    fillColor.b,
    fillColor.a,
    tolerance,
    true
  );
  if (!res.bounds) return null;
  const { minX, minY, maxX, maxY } = res.bounds;
  const dirtyW = maxX - minX + 1;
  const dirtyH = maxY - minY + 1;
  const patch = new Uint8ClampedArray(dirtyW * dirtyH * 4);
  for (let row = 0; row < dirtyH; row++) {
    const srcOff = ((minY + row) * surface.width + minX) * 4;
    patch.set(res.rgba.subarray(srcOff, srcOff + dirtyW * 4), row * dirtyW * 4);
  }
  const delta = surface.beginDelta();
  surface.writeRect(minX, minY, dirtyW, dirtyH, patch, delta);
  surface.commitDelta(delta);
  return delta;
}
