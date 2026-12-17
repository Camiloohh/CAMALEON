/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ContentRect, TILE_SIZE, TiledSurface } from '../TiledSurface';

export const TILE_APRON_PX = 1;
export const TILE_SLICE_DIM = TILE_SIZE + TILE_APRON_PX * 2; // 258

/**
 * Builds a `(w + 2) x (h + 2)` tile upload buffer containing the tile's interior pixels
 * at `(1..w, 1..h)` and a 1-pixel border apron copied from neighboring `TiledSurface` tiles
 * (using `defaultFill` for sparse empty neighbors and clamping outside document/surface bounds).
 * Eliminates internal bilinear filtering seams across `256x256` tiles at high zoom levels.
 */
export function buildPaddedTileUploadBuffer(
  surface: TiledSurface,
  key: number,
  scratch: Uint8Array,
  premultiply = true,
  // In padded coordinates, (1, 1) is the top-left interior pixel.
  region?: ContentRect
): { view: Uint8Array; uploadW: number; uploadH: number; tileW: number; tileH: number } {
  const tc = surface.getTileCoordsByKey(key);
  const w = tc.width;
  const h = tc.height;
  const x0 = region?.x ?? 0;
  const y0 = region?.y ?? 0;
  const uploadW = region?.width ?? w + TILE_APRON_PX * 2;
  const uploadH = region?.height ?? h + TILE_APRON_PX * 2;
  const ch = surface.channels;
  const neededBytes = uploadW * uploadH * ch;

  const [dfR, dfG, dfB, dfA] = surface.defaultFill;
  const dfPremulR = premultiply
    ? dfA === 255
      ? dfR
      : dfA === 0
      ? 0
      : ((dfR * dfA + 127) / 255) | 0
    : dfR;
  const dfPremulG = premultiply
    ? dfA === 255
      ? dfG
      : dfA === 0
      ? 0
      : ((dfG * dfA + 127) / 255) | 0
    : dfG;
  const dfPremulB = premultiply
    ? dfA === 255
      ? dfB
      : dfA === 0
      ? 0
      : ((dfB * dfA + 127) / 255) | 0
    : dfB;

  const centerTile = surface.getTile(key);
  const maxSx = surface.width - 1;
  const maxSy = surface.height - 1;

  const writeRgba = (dstOff: number, r: number, g: number, b: number, a: number) => {
    if (!premultiply) {
      scratch[dstOff] = r;
      scratch[dstOff + 1] = g;
      scratch[dstOff + 2] = b;
      scratch[dstOff + 3] = a;
    } else if (a === 255) {
      scratch[dstOff] = r;
      scratch[dstOff + 1] = g;
      scratch[dstOff + 2] = b;
      scratch[dstOff + 3] = 255;
    } else if (a === 0) {
      scratch[dstOff] = 0;
      scratch[dstOff + 1] = 0;
      scratch[dstOff + 2] = 0;
      scratch[dstOff + 3] = 0;
    } else {
      scratch[dstOff] = ((r * a + 127) / 255) | 0;
      scratch[dstOff + 1] = ((g * a + 127) / 255) | 0;
      scratch[dstOff + 2] = ((b * a + 127) / 255) | 0;
      scratch[dstOff + 3] = a;
    }
  };

  const sampleClampedPixel = (
    rawSx: number,
    rawSy: number,
    dstOff: number
  ) => {
    const sx = rawSx < 0 ? 0 : rawSx > maxSx ? maxSx : rawSx;
    const sy = rawSy < 0 ? 0 : rawSy > maxSy ? maxSy : rawSy;
    const ntx = (sx / TILE_SIZE) | 0;
    const nty = (sy / TILE_SIZE) | 0;
    const nTile =
      ntx === tc.tx && nty === tc.ty
        ? centerTile
        : surface.getTile(surface.getTileKey(ntx, nty));
    if (!nTile) {
      if (ch === 1) {
        scratch[dstOff] = dfR;
      } else {
        scratch[dstOff] = dfPremulR;
        scratch[dstOff + 1] = dfPremulG;
        scratch[dstOff + 2] = dfPremulB;
        scratch[dstOff + 3] = dfA;
      }
      return;
    }
    const ntw = Math.min(TILE_SIZE, surface.width - ntx * TILE_SIZE);
    const lx = sx - ntx * TILE_SIZE;
    const ly = sy - nty * TILE_SIZE;
    if (ch === 1) {
      scratch[dstOff] = nTile[ly * ntw + lx];
    } else {
      const p = (ly * ntw + lx) * 4;
      writeRgba(dstOff, nTile[p], nTile[p + 1], nTile[p + 2], nTile[p + 3]);
    }
  };

  const x1 = x0 + uploadW;
  const interiorStart = Math.max(1, x0);
  const interiorEnd = Math.min(w + 1, x1);
  for (let row = 0; row < uploadH; row++) {
    const y = row + y0;
    const dst = row * uploadW * ch;
    if (y === 0 || y === h + 1) {
      for (let x = x0; x < x1; x++) {
        sampleClampedPixel(tc.x + x - 1, tc.y + y - 1, dst + (x - x0) * ch);
      }
      continue;
    }
    if (x0 === 0) sampleClampedPixel(tc.x - 1, tc.y + y - 1, dst);
    if (x1 === w + 2) sampleClampedPixel(tc.x + w, tc.y + y - 1, dst + (uploadW - 1) * ch);
    const count = interiorEnd - interiorStart;
    if (count <= 0) continue;
    let srcOff = ((y - 1) * w + interiorStart - 1) * ch;
    let dstOff = dst + (interiorStart - x0) * ch;
    if (ch === 1) {
      if (centerTile) scratch.set(centerTile.subarray(srcOff, srcOff + count), dstOff);
      else scratch.fill(dfR, dstOff, dstOff + count);
    } else if (centerTile) {
      for (let i = 0; i < count; i++, srcOff += 4, dstOff += 4) {
        writeRgba(dstOff, centerTile[srcOff], centerTile[srcOff + 1], centerTile[srcOff + 2], centerTile[srcOff + 3]);
      }
    } else {
      for (let i = 0; i < count; i++, dstOff += 4) {
        scratch[dstOff] = dfPremulR;
        scratch[dstOff + 1] = dfPremulG;
        scratch[dstOff + 2] = dfPremulB;
        scratch[dstOff + 3] = dfA;
      }
    }
  }

  return {
    view: scratch.subarray(0, neededBytes),
    uploadW,
    uploadH,
    tileW: w,
    tileH: h,
  };
}
