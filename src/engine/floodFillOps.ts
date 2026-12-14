/**
 * Zero-allocation scanline Flood Fill operating both on sparse TiledSurfaces
 * and flat Uint8ClampedArray buffers (inside Web Workers).
 */
import { TILE_SIZE, TileSurfaceDelta, TiledSurface, markTileBufferShared } from './TiledSurface';
import {
  SelectionClipContext,
  sampleSelectionAlphaAtLayerSurfacePixel,
  writePremultSelectionBlend,
} from './selectionOps';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Pure zero-allocation scanline flood fill over a flat RGBA buffer (used by Web Worker).
 * Returns bounding box of modified pixels or null if no pixels changed.
 */
export function floodFillFlatRgbaInPlace(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  startX: number,
  startY: number,
  fillR: number,
  fillG: number,
  fillB: number,
  fillA: number,
  tolerance: number
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= w || sy < 0 || sy >= h) return null;

  const seedIdx = (sy * w + sx) * 4;
  const tr = rgba[seedIdx];
  const tg = rgba[seedIdx + 1];
  const tb = rgba[seedIdx + 2];
  const ta = rgba[seedIdx + 3];

  const fr = clampByte(fillR);
  const fg = clampByte(fillG);
  const fb = clampByte(fillB);
  const fa = clampByte(fillA);

  if (
    Math.abs(tr - fr) <= 1 &&
    Math.abs(tg - fg) <= 1 &&
    Math.abs(tb - fb) <= 1 &&
    Math.abs(ta - fa) <= 1
  ) {
    return null;
  }

  const visited = new Uint8Array(w * h);
  let stackCap = 1024;
  let stackX = new Int32Array(stackCap);
  let stackY = new Int32Array(stackCap);
  let sp = 0;

  const push = (x: number, y: number) => {
    if (sp >= stackCap) {
      stackCap *= 2;
      const nx = new Int32Array(stackCap);
      const ny = new Int32Array(stackCap);
      nx.set(stackX);
      ny.set(stackY);
      stackX = nx;
      stackY = ny;
    }
    stackX[sp] = x;
    stackY[sp] = y;
    sp++;
  };

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  push(sx, sy);

  while (sp > 0) {
    sp--;
    const x = stackX[sp];
    const y = stackY[sp];
    const rowPix = y * w;

    let lx = x;
    while (lx >= 0 && visited[rowPix + lx] === 0) {
      const p = (rowPix + lx) * 4;
      const dr = rgba[p] - tr;
      const dg = rgba[p + 1] - tg;
      const db = rgba[p + 2] - tb;
      const da = rgba[p + 3] - ta;
      if (
        (dr < 0 ? -dr : dr) <= tolerance &&
        (dg < 0 ? -dg : dg) <= tolerance &&
        (db < 0 ? -db : db) <= tolerance &&
        (da < 0 ? -da : da) <= tolerance
      ) {
        lx--;
      } else {
        break;
      }
    }
    lx++;

    let spanAbove = false;
    let spanBelow = false;
    const upRow = (y - 1) * w;
    const dnRow = (y + 1) * w;

    while (lx < w && visited[rowPix + lx] === 0) {
      const p = (rowPix + lx) * 4;
      const dr = rgba[p] - tr;
      const dg = rgba[p + 1] - tg;
      const db = rgba[p + 2] - tb;
      const da = rgba[p + 3] - ta;
      if (
        (dr < 0 ? -dr : dr) > tolerance ||
        (dg < 0 ? -dg : dg) > tolerance ||
        (db < 0 ? -db : db) > tolerance ||
        (da < 0 ? -da : da) > tolerance
      ) {
        break;
      }

      visited[rowPix + lx] = 1;
      rgba[p] = fr;
      rgba[p + 1] = fg;
      rgba[p + 2] = fb;
      rgba[p + 3] = fa;

      if (lx < minX) minX = lx;
      if (lx > maxX) maxX = lx;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (y > 0) {
        let upMatch = false;
        if (visited[upRow + lx] === 0) {
          const upP = (upRow + lx) * 4;
          const udr = rgba[upP] - tr;
          const udg = rgba[upP + 1] - tg;
          const udb = rgba[upP + 2] - tb;
          const uda = rgba[upP + 3] - ta;
          upMatch =
            (udr < 0 ? -udr : udr) <= tolerance &&
            (udg < 0 ? -udg : udg) <= tolerance &&
            (udb < 0 ? -udb : udb) <= tolerance &&
            (uda < 0 ? -uda : uda) <= tolerance;
        }
        if (!spanAbove && upMatch) {
          push(lx, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }

      if (y < h - 1) {
        let dnMatch = false;
        if (visited[dnRow + lx] === 0) {
          const dnP = (dnRow + lx) * 4;
          const ddr = rgba[dnP] - tr;
          const ddg = rgba[dnP + 1] - tg;
          const ddb = rgba[dnP + 2] - tb;
          const dda = rgba[dnP + 3] - ta;
          dnMatch =
            (ddr < 0 ? -ddr : ddr) <= tolerance &&
            (ddg < 0 ? -ddg : ddg) <= tolerance &&
            (ddb < 0 ? -ddb : ddb) <= tolerance &&
            (dda < 0 ? -dda : dda) <= tolerance;
        }
        if (!spanBelow && dnMatch) {
          push(lx, y + 1);
          spanBelow = true;
        } else if (spanBelow && !dnMatch) {
          spanBelow = false;
        }
      }

      lx++;
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Zero-allocation tile-native scanline Flood Fill operating directly on a TiledSurface.
 * Caches active tile buffers per scanline span so consecutive pixels incur zero heap allocations
 * and zero Map lookups inside the same 256x256 tile.
 */
export function tiledFloodFillZeroAlloc(
  surface: TiledSurface,
  startX: number,
  startY: number,
  fillColor: { r: number; g: number; b: number; a: number },
  tolerance = 32,
  selectionClip?: SelectionClipContext
): TileSurfaceDelta | null {
  const w = surface.width;
  const h = surface.height;
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= w || sy < 0 || sy >= h) return null;
  if (selectionClip && sampleSelectionAlphaAtLayerSurfacePixel(selectionClip, sx, sy) <= 0) {
    return null;
  }

  const df = surface.defaultFill;
  const dfR = df[0];
  const dfG = df[1];
  const dfB = df[2];
  const dfA = df[3];
  const cols = surface.cols;

  let cachedReadKey = -1;
  let cachedReadTile: Uint8ClampedArray | undefined = undefined;
  let cachedReadTw = TILE_SIZE;
  let cachedReadTy = -1;

  const ensureReadTile = (tx: number, ty: number) => {
    const key = ty * cols + tx;
    if (key !== cachedReadKey) {
      cachedReadKey = key;
      cachedReadTile = surface.getTile(key);
      cachedReadTw = Math.min(TILE_SIZE, w - tx * TILE_SIZE);
      cachedReadTy = ty;
    }
  };

  const isSingleCh = surface.channels === 1;
  // Sample seed pixel inline without array allocation
  const seedTx = sx >> 8;
  const seedTy = sy >> 8;
  ensureReadTile(seedTx, seedTy);
  let tr = dfR;
  let tg = dfG;
  let tb = dfB;
  let ta = dfA;
  if (cachedReadTile) {
    if (isSingleCh) {
      const lum = cachedReadTile[(sy - seedTy * TILE_SIZE) * cachedReadTw + (sx - seedTx * TILE_SIZE)];
      tr = lum;
      tg = lum;
      tb = lum;
      ta = 255;
    } else {
      const p = ((sy - seedTy * TILE_SIZE) * cachedReadTw + (sx - seedTx * TILE_SIZE)) * 4;
      tr = cachedReadTile[p];
      tg = cachedReadTile[p + 1];
      tb = cachedReadTile[p + 2];
      ta = cachedReadTile[p + 3];
    }
  }

  const fr = clampByte(fillColor.r);
  const fg = clampByte(fillColor.g);
  const fb = clampByte(fillColor.b);
  const fa = clampByte(fillColor.a);
  const fLum = fr === fg && fg === fb ? fr : clampByte(Math.round(0.299 * fr + 0.587 * fg + 0.114 * fb));

  if (
    isSingleCh
      ? Math.abs(tr - fLum) <= 1
      : Math.abs(tr - fr) <= 1 &&
        Math.abs(tg - fg) <= 1 &&
        Math.abs(tb - fb) <= 1 &&
        Math.abs(ta - fa) <= 1
  ) {
    return null;
  }

  // O(1) fast path when entire surface is uniform and no selection clip
  if (surface.tiles.size === 0 && !selectionClip) {
    return surface.fillSolidWithDelta(isSingleCh ? [fLum, fLum, fLum, 255] : [fr, fg, fb, fa]);
  }

  const visited = new Uint8Array(w * h);
  const beforeTiles = new Map<number, Uint8ClampedArray | null>();
  const touched = new Set<number>();

  let cachedWriteKey = -1;
  let cachedWriteTile: Uint8ClampedArray | null = null;
  let cachedWriteTw = TILE_SIZE;

  const matchesSeed = (x: number, y: number): boolean => {
    if (selectionClip && sampleSelectionAlphaAtLayerSurfacePixel(selectionClip, x, y) <= 0) {
      return false;
    }
    const tx = x >> 8;
    const ty = y >> 8;
    const key = ty * cols + tx;
    if (key !== cachedReadKey) {
      cachedReadKey = key;
      cachedReadTile = surface.getTile(key);
      cachedReadTw = Math.min(TILE_SIZE, w - tx * TILE_SIZE);
      cachedReadTy = ty;
    }
    if (isSingleCh) {
      const lum = cachedReadTile
        ? cachedReadTile[(y - (cachedReadTy << 8)) * cachedReadTw + (x - (tx << 8))]
        : dfR;
      const dl = lum - tr;
      return (dl < 0 ? -dl : dl) <= tolerance;
    }
    let r = dfR;
    let g = dfG;
    let b = dfB;
    let a = dfA;
    if (cachedReadTile) {
      const ly = y - (cachedReadTy << 8);
      const lx = x - (tx << 8);
      const p = (ly * cachedReadTw + lx) * 4;
      r = cachedReadTile[p];
      g = cachedReadTile[p + 1];
      b = cachedReadTile[p + 2];
      a = cachedReadTile[p + 3];
    }
    const dr = r - tr;
    const dg = g - tg;
    const db = b - tb;
    const da = a - ta;
    return (
      (dr < 0 ? -dr : dr) <= tolerance &&
      (dg < 0 ? -dg : dg) <= tolerance &&
      (db < 0 ? -db : db) <= tolerance &&
      (da < 0 ? -da : da) <= tolerance
    );
  };

  const setPixel = (x: number, y: number) => {
    const tx = x >> 8;
    const ty = y >> 8;
    const key = ty * cols + tx;
    if (key !== cachedWriteKey || !cachedWriteTile) {
      if (!beforeTiles.has(key)) {
        const existing = surface.getTile(key) ?? null;
        if (existing) markTileBufferShared(existing);
        beforeTiles.set(key, existing);
      }
      cachedWriteKey = key;
      cachedWriteTile = surface.getOrCreateTile(key);
      cachedWriteTw = Math.min(TILE_SIZE, w - tx * TILE_SIZE);
      touched.add(key);
      if (cachedReadKey === key) {
        cachedReadTile = cachedWriteTile;
      }
    }
    const lx = x - (tx << 8);
    const ly = y - (ty << 8);
    if (isSingleCh) {
      const p = ly * cachedWriteTw + lx;
      if (selectionClip) {
        const selA = sampleSelectionAlphaAtLayerSurfacePixel(selectionClip, x, y);
        if (selA < 255) {
          const t = selA / 255;
          cachedWriteTile[p] = Math.round(cachedWriteTile[p] * (1 - t) + fLum * t);
          return;
        }
      }
      cachedWriteTile[p] = fLum;
      return;
    }
    const p = (ly * cachedWriteTw + lx) * 4;
    if (selectionClip) {
      const selA = sampleSelectionAlphaAtLayerSurfacePixel(selectionClip, x, y);
      if (selA < 255) {
        writePremultSelectionBlend(
          cachedWriteTile,
          p,
          cachedWriteTile[p],
          cachedWriteTile[p + 1],
          cachedWriteTile[p + 2],
          cachedWriteTile[p + 3],
          fr,
          fg,
          fb,
          fa,
          selA / 255
        );
        return;
      }
    }
    cachedWriteTile[p] = fr;
    cachedWriteTile[p + 1] = fg;
    cachedWriteTile[p + 2] = fb;
    cachedWriteTile[p + 3] = fa;
  };

  let stackCap = 1024;
  let stackX = new Int32Array(stackCap);
  let stackY = new Int32Array(stackCap);
  let sp = 0;

  const push = (x: number, y: number) => {
    if (sp >= stackCap) {
      stackCap *= 2;
      const nx = new Int32Array(stackCap);
      const ny = new Int32Array(stackCap);
      nx.set(stackX);
      ny.set(stackY);
      stackX = nx;
      stackY = ny;
    }
    stackX[sp] = x;
    stackY[sp] = y;
    sp++;
  };

  push(sx, sy);

  while (sp > 0) {
    sp--;
    const x = stackX[sp];
    const y = stackY[sp];
    const rowOff = y * w;

    let lx = x;
    while (lx >= 0 && visited[rowOff + lx] === 0 && matchesSeed(lx, y)) {
      lx--;
    }
    lx++;

    let spanAbove = false;
    let spanBelow = false;
    const upOff = (y - 1) * w;
    const dnOff = (y + 1) * w;

    while (lx < w && visited[rowOff + lx] === 0 && matchesSeed(lx, y)) {
      visited[rowOff + lx] = 1;
      setPixel(lx, y);

      if (y > 0) {
        const upMatch = visited[upOff + lx] === 0 && matchesSeed(lx, y - 1);
        if (!spanAbove && upMatch) {
          push(lx, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }
      if (y < h - 1) {
        const dnMatch = visited[dnOff + lx] === 0 && matchesSeed(lx, y + 1);
        if (!spanBelow && dnMatch) {
          push(lx, y + 1);
          spanBelow = true;
        } else if (spanBelow && !dnMatch) {
          spanBelow = false;
        }
      }
      lx++;
    }
  }

  if (touched.size === 0) return null;

  const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];
  for (const key of touched) {
    surface.pruneIfUniform(key);
    surface.markTileDirty(key);
    const after = surface.getTile(key) ?? null;
    if (after) markTileBufferShared(after);
    afterTiles.push([key, after]);
  }

  return {
    surfaceId: surface.id,
    prevDefaultFill: [...surface.defaultFill],
    nextDefaultFill: [...surface.defaultFill],
    beforeTiles: Array.from(beforeTiles.entries()),
    afterTiles,
  };
}
