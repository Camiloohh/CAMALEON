/**
 * Sparse 256x256 0-255 Raster Selection Engine for Camaleon.
 * Stores soft & hard selection masks inside TiledSurface ([255, 255, 255, alpha])
 * for O(1) Select All/Clear, tiny RAM footprint on 4K docs, and full tile-delta Undo/Redo.
 */
import {
  Layer,
  LayerMask,
  MaskSelectionConflictAction,
  ModifySelectionKind,
  Point,
  SelectionMode,
} from '../types/editor';
import { blurGrayscaleBuffer, clampByte, computeSquaredEdt2D } from '../utils/maskEngine';
import { ContentRect, TILE_SIZE, TileSurfaceDelta, TiledSurface } from './TiledSurface';
import { SurfaceStore } from './SurfaceStore';

export interface RasterizedMaskPatch {
  rect: ContentRect;
  alpha: Uint8ClampedArray;
}

export interface LayerSpatialRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

/**
 * Reads the 0..255 selection alpha at an integer document coordinate (x, y).
 */
export function getSelectionAlphaAt(selSurface: TiledSurface, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= selSurface.width || iy >= selSurface.height) {
    return 0;
  }
  const tx = Math.floor(ix / TILE_SIZE);
  const ty = Math.floor(iy / TILE_SIZE);
  const key = selSurface.getTileKey(tx, ty);
  const tile = selSurface.getTile(key);
  if (!tile) return selSurface.defaultFill[3];
  const tw = Math.min(TILE_SIZE, selSurface.width - tx * TILE_SIZE);
  const lx = ix - tx * TILE_SIZE;
  const ly = iy - ty * TILE_SIZE;
  return tile[(ly * tw + lx) * 4 + 3];
}

/**
 * Computes exact selection bounds & whether any pixel has alpha > 0.
 */
export function evaluateSelectionBounds(selSurface: TiledSurface): {
  hasSelection: boolean;
  bounds: ContentRect | null;
} {
  const bounds = selSurface.computeContentBounds(0);
  return {
    hasSelection: bounds !== null && bounds.width > 0 && bounds.height > 0,
    bounds,
  };
}

/**
 * Selects the entire document in O(1) using sparse surface defaultFill.
 */
export function selectAllWithDelta(selSurface: TiledSurface): TileSurfaceDelta {
  return selSurface.fillSolidWithDelta([255, 255, 255, 255]);
}

/**
 * Clears the entire selection in O(1) using sparse surface defaultFill.
 */
export function clearSelectionWithDelta(selSurface: TiledSurface): TileSurfaceDelta {
  return selSurface.fillSolidWithDelta([255, 255, 255, 0]);
}

/**
 * Inverts a 0..255 selection mask across defaultFill and all allocated tiles.
 */
export function invertSelectionWithDelta(selSurface: TiledSurface): TileSurfaceDelta {
  const prevDefaultFill: [number, number, number, number] = [...selSurface.defaultFill];
  const nextDefaultAlpha = 255 - prevDefaultFill[3];
  const nextDefaultFill: [number, number, number, number] = [255, 255, 255, nextDefaultAlpha];

  const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
  const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];

  // Prune uniform tiles against the inverted background, including fully selected blocks.
  selSurface.defaultFill = nextDefaultFill;
  for (const [key, buf] of selSurface.tiles.entries()) {
    const beforeCopy = new Uint8ClampedArray(buf);
    const afterCopy = new Uint8ClampedArray(buf.length);
    for (let i = 0; i < buf.length; i += 4) {
      afterCopy[i] = 255;
      afterCopy[i + 1] = 255;
      afterCopy[i + 2] = 255;
      afterCopy[i + 3] = 255 - buf[i + 3];
    }
    selSurface.tiles.set(key, afterCopy);
    selSurface.pruneIfUniform(key);
    selSurface.markTileDirty(key);
    const persisted = selSurface.getTile(key);
    beforeTiles.push([key, beforeCopy]);
    afterTiles.push([key, persisted ? new Uint8ClampedArray(persisted) : null]);
  }

  selSurface.gpuNeedsFullReset = true;
  selSurface.version += 1;

  return {
    surfaceId: selSurface.id,
    prevDefaultFill,
    nextDefaultFill,
    beforeTiles,
    afterTiles,
  };
}

/**
 * Materializes a full-document Select-All defaultFill into explicit tiles inside a delta-tracked change,
 * or clears outside-rect tiles when mode is 'new' or 'intersect'.
 */
export function applyAlphaPatchToSelectionWithDelta(
  selSurface: TiledSurface,
  patchRect: ContentRect,
  patchAlpha: Uint8ClampedArray,
  mode: SelectionMode
): TileSurfaceDelta {
  const docW = selSurface.width;
  const docH = selSurface.height;
  const x0 = Math.max(0, Math.floor(patchRect.x));
  const y0 = Math.max(0, Math.floor(patchRect.y));
  const x1 = Math.min(docW, Math.ceil(patchRect.x + patchRect.width));
  const y1 = Math.min(docH, Math.ceil(patchRect.y + patchRect.height));
  const rw = Math.max(0, x1 - x0);
  const rh = Math.max(0, y1 - y0);

  if (mode === 'new') {
    // Snapshot prior state completely if defaultFill[3] > 0 or there are existing tiles
    const prevDefaultFill: [number, number, number, number] = [...selSurface.defaultFill];
    const clearedTilesBefore: Array<[number, Uint8ClampedArray]> = [];
    for (const [k, buf] of selSurface.tiles.entries()) {
      clearedTilesBefore.push([k, new Uint8ClampedArray(buf)]);
    }

    // Reset surface to empty, write patch directly, then record atomic delta
    // If previous surface had NO non-zero defaultFill, track per-tile diff cleanly;
    // otherwise capture touched beforeTiles for all previously allocated + newly touched tiles.
    if (prevDefaultFill[3] === 0) {
      const delta = selSurface.beginDelta();
      const touchedSet = new Set<number>(selSurface.tiles.keys());
      const hits = rw > 0 && rh > 0 ? selSurface.getTilesInRect(x0, y0, rw, rh) : [];
      for (const hit of hits) touchedSet.add(hit.key);

      for (const key of touchedSet) {
        const existing = selSurface.getTile(key);
        delta.beforeTiles.push([key, existing ? new Uint8ClampedArray(existing) : null]);
      }

      // Clear previously allocated tiles that don't intersect patch
      const hitKeys = new Set(hits.map(h => h.key));
      for (const key of Array.from(selSurface.tiles.keys())) {
        if (!hitKeys.has(key)) {
          selSurface.tiles.delete(key);
          selSurface.markTileDirty(key);
        }
      }

      for (const hit of hits) {
        const tile = selSurface.getOrCreateTile(hit.key);
        // Zero everything in this tile outside patch intersection first
        for (let row = 0; row < hit.height; row++) {
          const docY = hit.y + row;
          const insideY = docY >= y0 && docY < y1;
          for (let col = 0; col < hit.width; col++) {
            const docX = hit.x + col;
            const p = (row * hit.width + col) * 4;
            let a = 0;
            if (insideY && docX >= x0 && docX < x1) {
              const px = docX - Math.floor(patchRect.x);
              const py = docY - Math.floor(patchRect.y);
              if (px >= 0 && px < patchRect.width && py >= 0 && py < patchRect.height) {
                a = patchAlpha[py * patchRect.width + px];
              }
            }
            tile[p] = 255;
            tile[p + 1] = 255;
            tile[p + 2] = 255;
            tile[p + 3] = a;
          }
        }
        selSurface.pruneIfUniform(hit.key);
        selSurface.markTileDirty(hit.key);
      }

      return selSurface.commitDelta(delta);
    } else {
      // Previous defaultFill had alpha > 0 (e.g. after Ctrl+A). Clear via reset delta semantics then populate new tiles:
      // To keep a single standard delta that works with applyDeltaForward/Backward, clear + fill all tiles manually isn't needed if we convert to explicit tiles when needed, OR simpler:
      // Actually if we use fillSolidWithDelta([255,255,255,0]), forward clears tiles; we want forward to also set new tiles.
      // So capture every non-uniform tile in beforeTiles? On 4K, Ctrl+A has 0 tiles, just prevDefaultFill = [255,255,255,255].
      // Wait: applyDeltaForward checks `!delta.resetOnForward`. If defaultFill changes from 255 -> 0, any tile NOT in afterTiles falls back to nextDefaultFill (0)! And any tile in beforeTiles was `null` (which in prevDefaultFill=255 means 255)!
      // Let's verify TiledSurface.applyDeltaBackward(d):
      // It restores `defaultFill = prevDefaultFill` (255), then sets every key in `beforeTiles` (`null` => delete key => falls back to prevDefaultFill = 255!).
      // THAT'S BRILLIANT AND O(touched tiles)!
      const delta = selSurface.beginDelta();
      selSurface.defaultFill = [255, 255, 255, 0];
      const existingKeys = Array.from(selSurface.tiles.keys());
      const hits = rw > 0 && rh > 0 ? selSurface.getTilesInRect(x0, y0, rw, rh) : [];
      const hitKeys = new Set(hits.map(h => h.key));

      for (const k of existingKeys) {
        const prev = selSurface.tiles.get(k) || null;
        delta.beforeTiles.push([k, prev ? new Uint8ClampedArray(prev) : null]);
        if (!hitKeys.has(k)) {
          selSurface.tiles.delete(k);
          selSurface.markTileDirty(k);
        }
      }
      const recorded = new Set(existingKeys);
      for (const hit of hits) {
        if (!recorded.has(hit.key)) {
          const prev = selSurface.tiles.get(hit.key) || null;
          delta.beforeTiles.push([hit.key, prev ? new Uint8ClampedArray(prev) : null]);
          recorded.add(hit.key);
        }
        const tile = selSurface.createFilledTileBuffer(hit.width, hit.height, [255, 255, 255, 0]);
        for (let row = 0; row < hit.localH; row++) {
          const docY = hit.docY + row;
          const py = docY - Math.floor(patchRect.y);
          for (let col = 0; col < hit.localW; col++) {
            const docX = hit.docX + col;
            const px = docX - Math.floor(patchRect.x);
            const a = patchAlpha[py * patchRect.width + px];
            const p = ((hit.localY + row) * hit.width + (hit.localX + col)) * 4;
            tile[p] = 255;
            tile[p + 1] = 255;
            tile[p + 2] = 255;
            tile[p + 3] = a;
          }
        }
        selSurface.tiles.set(hit.key, tile);
        selSurface.pruneIfUniform(hit.key);
        selSurface.markTileDirty(hit.key);
      }
      selSurface.gpuNeedsFullReset = true;
      return selSurface.commitDelta(delta);
    }
  }

  if (mode === 'intersect') {
    const delta = selSurface.beginDelta();
    const prevDefaultA = selSurface.defaultFill[3];
    selSurface.defaultFill = [255, 255, 255, 0];

    const hits = rw > 0 && rh > 0 ? selSurface.getTilesInRect(x0, y0, rw, rh) : [];
    const hitByKey = new Map(hits.map(h => [h.key, h]));
    const recorded = new Set<number>();

    for (const k of Array.from(selSurface.tiles.keys())) {
      const prev = selSurface.tiles.get(k)!;
      delta.beforeTiles.push([k, new Uint8ClampedArray(prev)]);
      recorded.add(k);
      if (!hitByKey.has(k)) {
        selSurface.tiles.delete(k);
        selSurface.markTileDirty(k);
      }
    }

    for (const hit of hits) {
      let tile = selSurface.tiles.get(hit.key);
      if (!recorded.has(hit.key)) {
        delta.beforeTiles.push([hit.key, tile ? new Uint8ClampedArray(tile) : null]);
        recorded.add(hit.key);
      }
      if (!tile) {
        if (prevDefaultA === 0) continue; // 0 * patch = 0
        tile = selSurface.createFilledTileBuffer(hit.width, hit.height, [255, 255, 255, prevDefaultA]);
        selSurface.tiles.set(hit.key, tile);
      }
      // Zero out pixels inside this tile outside patchRect, intersect inside patchRect
      for (let row = 0; row < hit.height; row++) {
        const docY = hit.y + row;
        const inY = docY >= y0 && docY < y1;
        for (let col = 0; col < hit.width; col++) {
          const docX = hit.x + col;
          const p = (row * hit.width + col) * 4;
          const oldA = tile[p + 3];
          let nextA = 0;
          if (inY && docX >= x0 && docX < x1) {
            const px = docX - Math.floor(patchRect.x);
            const py = docY - Math.floor(patchRect.y);
            const patchA = patchAlpha[py * patchRect.width + px];
            nextA = Math.round((oldA * patchA) / 255);
          }
          tile[p] = 255;
          tile[p + 1] = 255;
          tile[p + 2] = 255;
          tile[p + 3] = nextA;
        }
      }
      selSurface.pruneIfUniform(hit.key);
      selSurface.markTileDirty(hit.key);
    }

    if (prevDefaultA !== 0) selSurface.gpuNeedsFullReset = true;
    return selSurface.commitDelta(delta);
  }

  // 'add' or 'subtract': touch ONLY tiles intersecting patchRect!
  const delta = selSurface.beginDelta();
  if (rw === 0 || rh === 0) return selSurface.commitDelta(delta);

  const hits = selSurface.getTilesInRect(x0, y0, rw, rh);
  const recorded = new Set<number>();
  for (const hit of hits) {
    if (!recorded.has(hit.key)) {
      const prev = selSurface.tiles.get(hit.key);
      delta.beforeTiles.push([hit.key, prev ? new Uint8ClampedArray(prev) : null]);
      recorded.add(hit.key);
    }
    const tile = selSurface.getOrCreateTile(hit.key);
    for (let row = 0; row < hit.localH; row++) {
      const docY = hit.docY + row;
      const py = docY - Math.floor(patchRect.y);
      for (let col = 0; col < hit.localW; col++) {
        const docX = hit.docX + col;
        const px = docX - Math.floor(patchRect.x);
        const patchA = patchAlpha[py * patchRect.width + px];
        if (patchA === 0) continue;
        const p = ((hit.localY + row) * hit.width + (hit.localX + col)) * 4;
        const oldA = tile[p + 3];
        const nextA =
          mode === 'add'
            ? clampByte(oldA + patchA * (1 - oldA / 255))
            : Math.max(0, Math.round(oldA * (1 - patchA / 255)));
        tile[p] = 255;
        tile[p + 1] = 255;
        tile[p + 2] = 255;
        tile[p + 3] = nextA;
      }
    }
    selSurface.pruneIfUniform(hit.key);
    selSurface.markTileDirty(hit.key);
  }
  return selSurface.commitDelta(delta);
}

/**
 * Rasterizes an arbitrary closed polygon into a tight-bounded 0..255 alpha patch.
 * Uses fast scanline winding with optional 4x4 supersampling antialias and separable feather blur.
 */
export function rasterizePolygonSelection(
  docWidth: number,
  docHeight: number,
  polygon: Point[],
  antialias = true,
  featherPx = 0
): RasterizedMaskPatch | null {
  if (polygon.length < 3 || docWidth <= 0 || docHeight <= 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of polygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const feather = Math.max(0, featherPx);
  const pad = Math.ceil(feather * 1.8) + 2;
  const rx0 = Math.max(0, Math.floor(minX) - pad);
  const ry0 = Math.max(0, Math.floor(minY) - pad);
  const rx1 = Math.min(docWidth, Math.ceil(maxX) + pad);
  const ry1 = Math.min(docHeight, Math.ceil(maxY) + pad);
  const w = rx1 - rx0;
  const h = ry1 - ry0;
  if (w <= 0 || h <= 0) return null;

  const alpha = new Uint8ClampedArray(w * h);
  const n = polygon.length;
  const subSteps = antialias ? 8 : 1;
  const intersections: number[] = [];
  const accum = antialias ? new Float32Array(w) : null;

  for (let py = 0; py < h; py++) {
    const baseY = ry0 + py;
    const rowOff = py * w;

    if (!antialias || !accum) {
      const sy = baseY + 0.5;
      intersections.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const y0 = polygon[j].y;
        const y1 = polygon[i].y;
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
          const x = polygon[j].x + ((sy - y0) / (y1 - y0)) * (polygon[i].x - polygon[j].x);
          intersections.push(x);
        }
      }
      if (intersections.length < 2) continue;
      intersections.sort((a, b) => a - b);
      for (let k = 0; k + 1 < intersections.length; k += 2) {
        const sx0 = Math.max(0, Math.floor(intersections[k] - rx0 + 0.5));
        const sx1 = Math.min(w, Math.floor(intersections[k + 1] - rx0 + 0.5));
        for (let px = sx0; px < sx1; px++) {
          alpha[rowOff + px] = 255;
        }
      }
    } else {
      // 8-subrow continuous X-span coverage accumulation -> smooth 256-level anti-aliasing
      accum.fill(0);
      for (let syi = 0; syi < subSteps; syi++) {
        const sy = baseY + (syi + 0.5) / subSteps;
        intersections.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const y0 = polygon[j].y;
          const y1 = polygon[i].y;
          if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
            const x = polygon[j].x + ((sy - y0) / (y1 - y0)) * (polygon[i].x - polygon[j].x);
            intersections.push(x);
          }
        }
        if (intersections.length < 2) continue;
        intersections.sort((a, b) => a - b);
        for (let k = 0; k + 1 < intersections.length; k += 2) {
          const leftDocX = intersections[k];
          const rightDocX = intersections[k + 1];
          const firstPx = Math.max(0, Math.floor(leftDocX - rx0));
          const lastPx = Math.min(w - 1, Math.floor(rightDocX - rx0));
          for (let px = firstPx; px <= lastPx; px++) {
            const cellX0 = rx0 + px;
            const cov = Math.max(0, Math.min(cellX0 + 1, rightDocX) - Math.max(cellX0, leftDocX));
            accum[px] += cov;
          }
        }
      }
      const invSub = 255 / subSteps;
      for (let px = 0; px < w; px++) {
        if (accum[px] > 0) {
          alpha[rowOff + px] = Math.min(255, Math.round(accum[px] * invSub));
        }
      }
    }
  }

  const finalAlpha = feather > 0.25 ? blurGrayscaleBuffer(alpha, w, h, feather, 0) : alpha;
  return {
    rect: { x: rx0, y: ry0, width: w, height: h },
    alpha: finalAlpha,
  };
}

/**
 * Rasterizes an axis-aligned rectangular marquee into a tight-bounded 0..255 alpha patch
 * with optional subpixel antialiasing and Gaussian feathering.
 */
export function rasterizeRectSelection(
  docWidth: number,
  docHeight: number,
  rect: { x: number; y: number; width: number; height: number },
  antialias = true,
  featherPx = 0
): RasterizedMaskPatch | null {
  if (docWidth <= 0 || docHeight <= 0 || rect.width <= 0 || rect.height <= 0) return null;

  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(docWidth, rect.x + rect.width);
  const bottom = Math.min(docHeight, rect.y + rect.height);
  if (right <= left || bottom <= top) return null;

  const feather = Math.max(0, featherPx);
  const pad = feather > 0.25 ? Math.ceil(feather * 1.8) + 2 : 0;
  const rx0 = Math.max(0, Math.floor(left) - pad);
  const ry0 = Math.max(0, Math.floor(top) - pad);
  const rx1 = Math.min(docWidth, Math.ceil(right) + pad);
  const ry1 = Math.min(docHeight, Math.ceil(bottom) + pad);
  const w = rx1 - rx0;
  const h = ry1 - ry0;
  if (w <= 0 || h <= 0) return null;

  const alpha = new Uint8ClampedArray(w * h);
  const useFractionalAA =
    antialias &&
    (Math.abs(left - Math.round(left)) > 1e-3 ||
      Math.abs(top - Math.round(top)) > 1e-3 ||
      Math.abs(right - Math.round(right)) > 1e-3 ||
      Math.abs(bottom - Math.round(bottom)) > 1e-3);

  const fx0 = Math.max(0, Math.floor(left) - rx0);
  const fy0 = Math.max(0, Math.floor(top) - ry0);
  const fx1 = Math.min(w, Math.ceil(right) - rx0);
  const fy1 = Math.min(h, Math.ceil(bottom) - ry0);

  if (!useFractionalAA) {
    const ix0 = Math.max(0, Math.round(left) - rx0);
    const iy0 = Math.max(0, Math.round(top) - ry0);
    const ix1 = Math.min(w, Math.round(right) - rx0);
    const iy1 = Math.min(h, Math.round(bottom) - ry0);
    for (let py = iy0; py < iy1; py++) {
      alpha.fill(255, py * w + ix0, py * w + ix1);
    }
  } else {
    for (let py = fy0; py < fy1; py++) {
      const docY0 = ry0 + py;
      const covY = Math.max(0, Math.min(docY0 + 1, bottom) - Math.max(docY0, top));
      if (covY <= 0) continue;
      const rowOff = py * w;
      for (let px = fx0; px < fx1; px++) {
        const docX0 = rx0 + px;
        const covX = Math.max(0, Math.min(docX0 + 1, right) - Math.max(docX0, left));
        if (covX > 0) {
          alpha[rowOff + px] = clampByte(covX * covY * 255);
        }
      }
    }
  }

  const finalAlpha = feather > 0.25 ? blurGrayscaleBuffer(alpha, w, h, feather, 0) : alpha;
  return {
    rect: { x: rx0, y: ry0, width: w, height: h },
    alpha: finalAlpha,
  };
}

/**
 * Rasterizes an axis-aligned elliptical marquee into a tight-bounded 0..255 alpha patch
 * with analytical Euclidean SDF antialiasing and optional Gaussian feathering.
 */
export function rasterizeEllipseSelection(
  docWidth: number,
  docHeight: number,
  rect: { x: number; y: number; width: number; height: number },
  antialias = true,
  featherPx = 0
): RasterizedMaskPatch | null {
  if (docWidth <= 0 || docHeight <= 0 || rect.width <= 0 || rect.height <= 0) return null;

  const rx = rect.width * 0.5;
  const ry = rect.height * 0.5;
  if (rx <= 0 || ry <= 0) return null;
  const cx = rect.x + rx;
  const cy = rect.y + ry;

  const feather = Math.max(0, featherPx);
  const pad = feather > 0.25 ? Math.ceil(feather * 1.8) + 2 : 1;
  const rx0 = Math.max(0, Math.floor(rect.x) - pad);
  const ry0 = Math.max(0, Math.floor(rect.y) - pad);
  const rx1 = Math.min(docWidth, Math.ceil(rect.x + rect.width) + pad);
  const ry1 = Math.min(docHeight, Math.ceil(rect.y + rect.height) + pad);
  const w = rx1 - rx0;
  const h = ry1 - ry0;
  if (w <= 0 || h <= 0) return null;

  const alpha = new Uint8ClampedArray(w * h);
  const invRx2 = 1 / (rx * rx);
  const invRy2 = 1 / (ry * ry);

  for (let py = 0; py < h; py++) {
    const dy = ry0 + py + 0.5 - cy;
    const ny2 = dy * dy * invRy2;
    const gy = dy * invRy2;
    const rowOff = py * w;
    for (let px = 0; px < w; px++) {
      const dx = rx0 + px + 0.5 - cx;
      const nx2 = dx * dx * invRx2;
      const f = nx2 + ny2;
      if (!antialias) {
        if (f <= 1.0) alpha[rowOff + px] = 255;
      } else {
        const gx = dx * invRx2;
        const grad = Math.hypot(gx, gy) * 2;
        // Signed pixel distance to ellipse boundary (< 0 inside, > 0 outside)
        const sdf = grad > 1e-6 ? (f - 1.0) / grad : f <= 1.0 ? -1 : 1;
        if (sdf <= -0.5) {
          alpha[rowOff + px] = 255;
        } else if (sdf < 0.5) {
          alpha[rowOff + px] = clampByte((0.5 - sdf) * 255);
        }
      }
    }
  }

  const finalAlpha = feather > 0.25 ? blurGrayscaleBuffer(alpha, w, h, feather, 0) : alpha;
  return {
    rect: { x: rx0, y: ry0, width: w, height: h },
    alpha: finalAlpha,
  };
}

export interface MagicWandOptions {
  tolerance?: number; // 0..255
  contiguous?: boolean;
  antialias?: boolean;
  feather?: number; // 0..100 px
}

/**
 * Performs a zero-per-pixel-allocation Magic Wand selection over an RGBA buffer.
 * Supports contiguous flood-fill (scanline/BFS) or global color selection,
 * soft antialias ramp near tolerance boundary, and Gaussian feathering.
 */
export function magicWandSelectRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  options: MagicWandOptions = {}
): RasterizedMaskPatch | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;

  const tolerance = Math.max(0, Math.min(255, Math.round(options.tolerance ?? 32)));
  const contiguous = options.contiguous !== false;
  const antialias = options.antialias !== false;
  const feather = Math.max(0, options.feather ?? 0);

  const seedIdx = (sy * width + sx) * 4;
  const sr = rgba[seedIdx];
  const sg = rgba[seedIdx + 1];
  const sb = rgba[seedIdx + 2];
  const sa = rgba[seedIdx + 3];

  const totalPixels = width * height;
  const mask = new Uint8Array(totalPixels);
  const softStart = antialias && tolerance > 2 ? tolerance * 0.85 : tolerance;

  const evalCoverage = (p4: number): number => {
    const r = rgba[p4];
    const g = rgba[p4 + 1];
    const b = rgba[p4 + 2];
    const a = rgba[p4 + 3];
    let diff: number;
    if (sa === 0) {
      diff = a;
    } else {
      const dr = Math.abs(r - sr);
      const dg = Math.abs(g - sg);
      const db = Math.abs(b - sb);
      const da = Math.abs(a - sa);
      diff = dr > dg ? dr : dg;
      if (db > diff) diff = db;
      if (da > diff) diff = da;
    }
    if (diff <= softStart) return 255;
    if (diff <= tolerance) {
      if (!antialias || tolerance <= softStart) return 255;
      const t = 1 - (diff - softStart) / Math.max(1e-3, tolerance - softStart);
      return Math.max(1, clampByte(t * 255));
    }
    return 0;
  };

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  if (!contiguous) {
    for (let y = 0; y < height; y++) {
      const rowPix = y * width;
      for (let x = 0; x < width; x++) {
        const cov = evalCoverage((rowPix + x) * 4);
        if (cov > 0) {
          mask[rowPix + x] = cov;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  } else {
    const visited = new Uint8Array(totalPixels);
    const queue = new Int32Array(totalPixels);
    let head = 0;
    let tail = 0;

    const startFlat = sy * width + sx;
    visited[startFlat] = 1;
    mask[startFlat] = 255;
    queue[tail++] = startFlat;

    while (head < tail) {
      const flat = queue[head++];
      const y = (flat / width) | 0;
      const x = flat - y * width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // 4-connected neighbors
      if (x > 0) {
        const n = flat - 1;
        if (visited[n] === 0) {
          visited[n] = 1;
          const cov = evalCoverage(n * 4);
          if (cov > 0) {
            mask[n] = cov;
            queue[tail++] = n;
          }
        }
      }
      if (x + 1 < width) {
        const n = flat + 1;
        if (visited[n] === 0) {
          visited[n] = 1;
          const cov = evalCoverage(n * 4);
          if (cov > 0) {
            mask[n] = cov;
            queue[tail++] = n;
          }
        }
      }
      if (y > 0) {
        const n = flat - width;
        if (visited[n] === 0) {
          visited[n] = 1;
          const cov = evalCoverage(n * 4);
          if (cov > 0) {
            mask[n] = cov;
            queue[tail++] = n;
          }
        }
      }
      if (y + 1 < height) {
        const n = flat + width;
        if (visited[n] === 0) {
          visited[n] = 1;
          const cov = evalCoverage(n * 4);
          if (cov > 0) {
            mask[n] = cov;
            queue[tail++] = n;
          }
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const pad = feather > 0.25 ? Math.ceil(feather * 1.8) + 2 : 0;
  const rx0 = Math.max(0, minX - pad);
  const ry0 = Math.max(0, minY - pad);
  const rx1 = Math.min(width, maxX + 1 + pad);
  const ry1 = Math.min(height, maxY + 1 + pad);
  const pw = rx1 - rx0;
  const ph = ry1 - ry0;
  if (pw <= 0 || ph <= 0) return null;

  const patch = new Uint8ClampedArray(pw * ph);
  for (let row = 0; row < ph; row++) {
    const srcStart = (ry0 + row) * width + rx0;
    patch.set(mask.subarray(srcStart, srcStart + pw), row * pw);
  }

  const finalAlpha = feather > 0.25 ? blurGrayscaleBuffer(patch, pw, ph, feather, 0) : patch;
  return {
    rect: { x: rx0, y: ry0, width: pw, height: ph },
    alpha: finalAlpha,
  };
}

/**
 * Translates only the selection mask by (dx, dy) document pixels, clipping to document bounds.
 */
export function translateSelectionMaskWithDelta(
  selSurface: TiledSurface,
  dx: number,
  dy: number
): TileSurfaceDelta | null {
  const shiftX = Math.round(dx);
  const shiftY = Math.round(dy);
  if (shiftX === 0 && shiftY === 0) return null;

  const { hasSelection, bounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !bounds) return null;

  const docW = selSurface.width;
  const docH = selSurface.height;
  const srcRgba = selSurface.readRect(bounds.x, bounds.y, bounds.width, bounds.height);

  const dstX0 = Math.max(0, bounds.x + shiftX);
  const dstY0 = Math.max(0, bounds.y + shiftY);
  const dstX1 = Math.min(docW, bounds.x + bounds.width + shiftX);
  const dstY1 = Math.min(docH, bounds.y + bounds.height + shiftY);

  if (dstX1 <= dstX0 || dstY1 <= dstY0) {
    return clearSelectionWithDelta(selSurface);
  }

  const rw = dstX1 - dstX0;
  const rh = dstY1 - dstY0;
  const shiftedAlpha = new Uint8ClampedArray(rw * rh);
  for (let y = 0; y < rh; y++) {
    const sy = dstY0 + y - shiftY - bounds.y;
    if (sy < 0 || sy >= bounds.height) continue;
    for (let x = 0; x < rw; x++) {
      const sx = dstX0 + x - shiftX - bounds.x;
      if (sx < 0 || sx >= bounds.width) continue;
      shiftedAlpha[y * rw + x] = srcRgba[(sy * bounds.width + sx) * 4 + 3];
    }
  }

  return applyAlphaPatchToSelectionWithDelta(
    selSurface,
    { x: dstX0, y: dstY0, width: rw, height: rh },
    shiftedAlpha,
    'new'
  );
}

// Uses shared O(W * H) computeSquaredEdt2D from ../utils/maskEngine

/**
 * Modifies active selection: Expand, Contract, Smooth (round corners), or Feather.
 */
export function modifySelectionWithDelta(
  selSurface: TiledSurface,
  op: ModifySelectionKind,
  radiusPx: number
): TileSurfaceDelta | null {
  const radius = Math.max(0.5, Math.min(200, radiusPx));
  const { hasSelection, bounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !bounds) return null;

  const docW = selSurface.width;
  const docH = selSurface.height;
  const pad = Math.ceil(radius * 2) + 4;
  const rx0 = Math.max(0, bounds.x - pad);
  const ry0 = Math.max(0, bounds.y - pad);
  const rx1 = Math.min(docW, bounds.x + bounds.width + pad);
  const ry1 = Math.min(docH, bounds.y + bounds.height + pad);
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;
  if (rw <= 0 || rh <= 0) return null;

  const rgba = selSurface.readRect(rx0, ry0, rw, rh);
  const alpha = new Uint8ClampedArray(rw * rh);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = rgba[i * 4 + 3];
  }

  let nextAlpha: Uint8ClampedArray = new Uint8ClampedArray(alpha.length);

  if (op === 'feather') {
    nextAlpha = blurGrayscaleBuffer(alpha, rw, rh, radius, selSurface.defaultFill[3]);
  } else if (op === 'smooth') {
    const blurred = blurGrayscaleBuffer(alpha, rw, rh, radius, selSurface.defaultFill[3]);
    for (let i = 0; i < blurred.length; i++) {
      const v = blurred[i];
      // Crisp smooth sigmoid around 128 preserving antialiased boundary
      if (v <= 112) nextAlpha[i] = 0;
      else if (v >= 144) nextAlpha[i] = 255;
      else nextAlpha[i] = Math.round(((v - 112) / 32) * 255);
    }
  } else if (op === 'expand') {
    const fg = new Uint8Array(rw * rh);
    for (let i = 0; i < fg.length; i++) fg[i] = alpha[i] >= 128 ? 1 : 0;
    const d2 = computeSquaredEdt2D(fg, rw, rh);
    const outerR = radius + 0.5;
    const innerR = Math.max(0, radius - 0.5);
    for (let i = 0; i < nextAlpha.length; i++) {
      if (alpha[i] >= 255) {
        nextAlpha[i] = 255;
        continue;
      }
      const dist = Math.sqrt(d2[i]);
      if (dist <= innerR) {
        nextAlpha[i] = 255;
      } else if (dist < outerR) {
        const aa = Math.round((1 - (dist - innerR) / (outerR - innerR)) * 255);
        nextAlpha[i] = Math.max(alpha[i], aa);
      } else {
        nextAlpha[i] = alpha[i];
      }
    }
  } else if (op === 'contract') {
    // Seeds are background (< 128) OR outside document border
    const bg = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++) {
      const dy = ry0 + y;
      for (let x = 0; x < rw; x++) {
        const dx = rx0 + x;
        const onDocEdge =
          selSurface.defaultFill[3] < 128 &&
          (dx === 0 || dy === 0 || dx === docW - 1 || dy === docH - 1);
        const i = y * rw + x;
        bg[i] = alpha[i] < 128 || (onDocEdge && alpha[i] < 255) ? 1 : 0;
      }
    }
    const d2 = computeSquaredEdt2D(bg, rw, rh);
    const outerR = radius + 0.5;
    const innerR = Math.max(0, radius - 0.5);
    for (let i = 0; i < nextAlpha.length; i++) {
      if (alpha[i] === 0) {
        nextAlpha[i] = 0;
        continue;
      }
      const dist = Math.sqrt(d2[i]);
      if (dist <= innerR) {
        nextAlpha[i] = 0;
      } else if (dist < outerR) {
        const keep = Math.round(((dist - innerR) / (outerR - innerR)) * alpha[i]);
        nextAlpha[i] = Math.min(alpha[i], keep);
      } else {
        nextAlpha[i] = alpha[i];
      }
    }
  }

  return applyAlphaPatchToSelectionWithDelta(
    selSurface,
    { x: rx0, y: ry0, width: rw, height: rh },
    nextAlpha,
    'new'
  );
}

/**
 * Bilinearly samples the 0..255 alpha channel from a TiledSurface at continuous coordinates (fx, fy),
 * returning 0 cleanly outside surface bounds to preserve smooth anti-aliased & feathered edges.
 */
export function getBilinearAlphaAt(surface: TiledSurface, fx: number, fy: number): number {
  const sx = fx - 0.5;
  const sy = fy - 0.5;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const tx = sx - x0;
  const ty = sy - y0;

  const a00 = getSelectionAlphaAt(surface, x0, y0);
  const a10 = getSelectionAlphaAt(surface, x0 + 1, y0);
  const a01 = getSelectionAlphaAt(surface, x0, y0 + 1);
  const a11 = getSelectionAlphaAt(surface, x0 + 1, y0 + 1);

  const top = a00 + (a10 - a00) * tx;
  const bottom = a01 + (a11 - a01) * tx;
  return clampByte(top + (bottom - top) * ty);
}

/**
 * Loads a full-document 0..255 alpha buffer (e.g. processed layer mask, filter mask, text/vector rasterization)
 * into the sparse selection surface, preserving soft/feathered alpha values across all SelectionModes.
 */
export function selectFromAlphaBufferWithDelta(
  selSurface: TiledSurface,
  alphaBuffer: Uint8ClampedArray,
  docW: number,
  docH: number,
  mode: SelectionMode = 'new'
): TileSurfaceDelta | null {
  const w = Math.max(1, Math.round(docW));
  const h = Math.max(1, Math.round(docH));
  if (alphaBuffer.length < w * h) return null;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let allOpaque = true;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const a = alphaBuffer[rowOff + x];
      if (a < 255) allOpaque = false;
      if (a > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurface).hasSelection) {
      return clearSelectionWithDelta(selSurface);
    }
    return null;
  }

  if (allOpaque && mode === 'new') {
    return selectAllWithDelta(selSurface);
  }

  const pw = maxX - minX + 1;
  const ph = maxY - minY + 1;
  const patch = new Uint8ClampedArray(pw * ph);
  for (let row = 0; row < ph; row++) {
    const srcStart = (minY + row) * w + minX;
    patch.set(alphaBuffer.subarray(srcStart, srcStart + pw), row * pw);
  }

  return applyAlphaPatchToSelectionWithDelta(
    selSurface,
    { x: minX, y: minY, width: pw, height: ph },
    patch,
    mode
  );
}

/**
 * Loads a layer's non-transparent alpha silhouette into the document selection surface,
 * preserving soft/feathered edges with bilinear sampling for rotated or scaled surfaces.
 */
export function selectFromLayerTransparencyWithDelta(
  selSurface: TiledSurface,
  layer: Layer,
  sourceSurface: TiledSurface | undefined,
  docW: number,
  docH: number,
  mode: SelectionMode = 'new'
): TileSurfaceDelta | null {
  if (!sourceSurface) {
    if (layer.type === 'empty' || layer.type === 'group' || layer.type === 'adjustment') {
      return null;
    }
    const lx = Math.max(0, Math.floor(layer.x || 0));
    const ly = Math.max(0, Math.floor(layer.y || 0));
    const lw = Math.min(docW - lx, Math.round(layer.width || 0));
    const lh = Math.min(docH - ly, Math.round(layer.height || 0));
    if (lw <= 0 || lh <= 0) return null;
    const alpha = new Uint8ClampedArray(lw * lh).fill(255);
    return applyAlphaPatchToSelectionWithDelta(
      selSurface,
      { x: lx, y: ly, width: lw, height: lh },
      alpha,
      mode
    );
  }

  const lx = layer.x || 0;
  const ly = layer.y || 0;
  const lw = layer.width ?? sourceSurface.width;
  const lh = layer.height ?? sourceSurface.height;
  const rotDeg = layer.rotation || 0;
  const surfBounds = sourceSurface.computeContentBounds(0);
  if (!surfBounds) {
    if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurface).hasSelection) {
      return clearSelectionWithDelta(selSurface);
    }
    return null;
  }

  const cx = lx + lw * 0.5;
  const cy = ly + lh * 0.5;
  const isRotated = Math.abs(rotDeg) > 0.001;

  let minDocX = lx;
  let minDocY = ly;
  let maxDocX = lx + lw;
  let maxDocY = ly + lh;

  if (isRotated) {
    const fwdRad = (rotDeg * Math.PI) / 180;
    const fCos = Math.cos(fwdRad);
    const fSin = Math.sin(fwdRad);
    const corners = [
      { x: lx, y: ly },
      { x: lx + lw, y: ly },
      { x: lx + lw, y: ly + lh },
      { x: lx, y: ly + lh },
    ];
    minDocX = Infinity;
    minDocY = Infinity;
    maxDocX = -Infinity;
    maxDocY = -Infinity;
    for (const c of corners) {
      const dx = c.x - cx;
      const dy = c.y - cy;
      const wx = cx + dx * fCos - dy * fSin;
      const wy = cy + dx * fSin + dy * fCos;
      if (wx < minDocX) minDocX = wx;
      if (wx > maxDocX) maxDocX = wx;
      if (wy < minDocY) minDocY = wy;
      if (wy > maxDocY) maxDocY = wy;
    }
    // 1px margin for bilinear boundary anti-aliasing
    minDocX -= 1;
    minDocY -= 1;
    maxDocX += 1;
    maxDocY += 1;
  }

  const rx0 = Math.max(0, Math.floor(minDocX));
  const ry0 = Math.max(0, Math.floor(minDocY));
  const rx1 = Math.min(docW, Math.ceil(maxDocX));
  const ry1 = Math.min(docH, Math.ceil(maxDocY));
  const pw = rx1 - rx0;
  const ph = ry1 - ry0;
  if (pw <= 0 || ph <= 0) {
    if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurface).hasSelection) {
      return clearSelectionWithDelta(selSurface);
    }
    return null;
  }

  const patch = new Uint8ClampedArray(pw * ph);
  const invRad = (-rotDeg * Math.PI) / 180;
  const cos = Math.cos(invRad);
  const sin = Math.sin(invRad);
  const scaleX = sourceSurface.width / Math.max(1, lw);
  const scaleY = sourceSurface.height / Math.max(1, lh);
  const isExactOneToOne =
    !isRotated && Math.abs(scaleX - 1) < 1e-4 && Math.abs(scaleY - 1) < 1e-4;

  let anyNonZero = false;

  for (let py = 0; py < ph; py++) {
    const docY = ry0 + py + 0.5;
    for (let px = 0; px < pw; px++) {
      const docX = rx0 + px + 0.5;
      let a = 0;
      if (isExactOneToOne) {
        const sx = Math.floor(docX - lx);
        const sy = Math.floor(docY - ly);
        if (sx >= 0 && sy >= 0 && sx < sourceSurface.width && sy < sourceSurface.height) {
          a = getSelectionAlphaAt(sourceSurface, sx, sy);
        }
      } else {
        let ux = docX;
        let uy = docY;
        if (isRotated) {
          const ddx = docX - cx;
          const ddy = docY - cy;
          ux = cx + ddx * cos - ddy * sin;
          uy = cy + ddx * sin + ddy * cos;
        }
        const fx = (ux - lx) * scaleX;
        const fy = (uy - ly) * scaleY;
        if (fx >= -0.5 && fy >= -0.5 && fx <= sourceSurface.width + 0.5 && fy <= sourceSurface.height + 0.5) {
          a = getBilinearAlphaAt(sourceSurface, fx, fy);
        }
      }
      if (a > 0) {
        patch[py * pw + px] = a;
        anyNonZero = true;
      }
    }
  }

  if (!anyNonZero) {
    if ((mode === 'new' || mode === 'intersect') && evaluateSelectionBounds(selSurface).hasSelection) {
      return clearSelectionWithDelta(selSurface);
    }
    return null;
  }

  return applyAlphaPatchToSelectionWithDelta(
    selSurface,
    { x: rx0, y: ry0, width: pw, height: ph },
    patch,
    mode
  );
}


/**
 * Creates or updates a non-destructive grayscale LayerMask from a 0..255 selection surface.
 * White (255) = selected / revealed, Black (0) = unselected / hidden.
 */
export function buildOrUpdateLayerMaskFromSelection(
  selSurface: TiledSurface,
  docWidth: number,
  docHeight: number,
  action: MaskSelectionConflictAction,
  store: SurfaceStore,
  existingMask?: LayerMask
): { mask: LayerMask; delta?: TileSurfaceDelta } {
  const w = Math.max(1, Math.round(docWidth));
  const h = Math.max(1, Math.round(docHeight));

  if (!existingMask || action === 'replace') {
    const id = existingMask?.id || `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const surfaceId = `surf_${id}_${Math.random().toString(36).slice(2, 5)}`;
    const defA = selSurface.defaultFill[3];
    const maskSurf = store.create(surfaceId, w, h, [defA, defA, defA, 255]);

    for (const [key, selTile] of selSurface.tiles.entries()) {
      const tc = selSurface.getTileCoordsByKey(key);
      const outTile = new Uint8ClampedArray(selTile.length);
      for (let i = 0; i < selTile.length; i += 4) {
        const lum = selTile[i + 3];
        outTile[i] = lum;
        outTile[i + 1] = lum;
        outTile[i + 2] = lum;
        outTile[i + 3] = 255;
      }
      const targetKey = maskSurf.getTileKey(tc.tx, tc.ty);
      if (targetKey < maskSurf.cols * maskSurf.rows) {
        maskSurf.tiles.set(targetKey, outTile);
        maskSurf.markTileDirty(targetKey);
      }
    }
    const thumbnailUrl = store.renderThumbnailDataUrl(surfaceId);
    const mask: LayerMask = {
      id,
      imageDataUrl: '',
      surfaceId,
      surfaceVersion: 0,
      thumbnailUrl,
      enabled: true,
      linked: existingMask?.linked ?? true,
      density: existingMask?.density ?? 100,
      feather: existingMask?.feather ?? 0,
      backgroundValue: defA >= 128 ? 255 : 0,
      x: 0,
      y: 0,
      width: w,
      height: h,
      rotation: 0,
    };
    return { mask };
  }

  // Combine selection with existing mask ('add' or 'subtract') cleanly with a TileSurfaceDelta!
  const maskSurf = existingMask.surfaceId ? store.get(existingMask.surfaceId) : undefined;
  if (!maskSurf) {
    return buildOrUpdateLayerMaskFromSelection(selSurface, w, h, 'replace', store, undefined);
  }

  const delta = maskSurf.beginDelta();
  const prevDef = maskSurf.defaultFill[0];
  const selDef = selSurface.defaultFill[3];
  const nextDef =
    action === 'add'
      ? clampByte(prevDef + selDef * (1 - prevDef / 255))
      : Math.max(0, Math.round(prevDef * (1 - selDef / 255)));

  const touchedKeys = new Set<number>([
    ...maskSurf.tiles.keys(),
    ...selSurface.tiles.keys(),
  ]);

  const recorded = new Set<number>();
  for (const key of touchedKeys) {
    const prev = maskSurf.tiles.get(key);
    if (!recorded.has(key)) {
      delta.beforeTiles.push([key, prev ? new Uint8ClampedArray(prev) : null]);
      recorded.add(key);
    }
    const tc = maskSurf.getTileCoordsByKey(key);
    const tile = maskSurf.getOrCreateTile(key);
    for (let row = 0; row < tc.height; row++) {
      const dy = tc.y + row;
      for (let col = 0; col < tc.width; col++) {
        const dx = tc.x + col;
        // Map document coord into mask surface coord
        const mx = Math.floor(((dx - (existingMask.x || 0)) * maskSurf.width) / Math.max(1, existingMask.width || w));
        const my = Math.floor(((dy - (existingMask.y || 0)) * maskSurf.height) / Math.max(1, existingMask.height || h));
        const selA =
          mx >= 0 && my >= 0 && mx < w && my < h
            ? getSelectionAlphaAt(selSurface, dx, dy)
            : 0;
        const p = (row * tc.width + col) * 4;
        const oldLum = tile[p];
        const nextLum =
          action === 'add'
            ? clampByte(oldLum + selA * (1 - oldLum / 255))
            : Math.max(0, Math.round(oldLum * (1 - selA / 255)));
        tile[p] = nextLum;
        tile[p + 1] = nextLum;
        tile[p + 2] = nextLum;
        tile[p + 3] = 255;
      }
    }
    maskSurf.markTileDirty(key);
  }
  maskSurf.defaultFill = [nextDef, nextDef, nextDef, 255];
  for (const key of touchedKeys) {
    maskSurf.pruneIfUniform(key);
  }
  maskSurf.gpuNeedsFullReset = true;
  const committedDelta = maskSurf.commitDelta(delta);

  return {
    mask: {
      ...existingMask,
      surfaceVersion: (existingMask.surfaceVersion || 0) + 1,
      thumbnailUrl: store.renderThumbnailDataUrl(maskSurf.id),
      backgroundValue: nextDef >= 128 ? 255 : 0,
    },
    delta: committedDelta,
  };
}
