/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from '../TiledSurface';
import { buildPaddedTileUploadBuffer, TILE_APRON_PX, TILE_SLICE_DIM } from './tileApron';

test('buildPaddedTileUploadBuffer builds 1px neighbor aprons, corners, and outer clamps for 4ch premultiplied surfaces', () => {
  assert.equal(TILE_APRON_PX, 1);
  assert.equal(TILE_SLICE_DIM, 258);

  // 300x300 yields 2x2 tiles:
  // (0,0)=256x256, (1,0)=44x256, (0,1)=256x44, (1,1)=44x44
  const surf = new TiledSurface('apron_rgba', 300, 300, [0, 0, 0, 0], 4);

  // Write distinct pixel on top-left corner of (0,0), right-bottom seam pixels around (255,255)
  const writePx = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    surf.writeRect(x, y, 1, 1, new Uint8ClampedArray([r, g, b, a]));
  };

  writePx(0, 0, 200, 100, 50, 255);
  writePx(255, 255, 10, 20, 30, 255);
  // Neighbor in tile (1, 0) just across right edge of (0,0)
  writePx(256, 255, 100, 150, 200, 128);
  // Neighbor in tile (0, 1) just across bottom edge of (0,0)
  writePx(255, 256, 40, 80, 120, 255);
  // Diagonal corner neighbor in tile (1, 1)
  writePx(256, 256, 255, 200, 100, 255);

  const scratch = new Uint8Array(TILE_SLICE_DIM * TILE_SLICE_DIM * 4);
  const key00 = surf.getTileKey(0, 0);
  const res00 = buildPaddedTileUploadBuffer(surf, key00, scratch, true);

  assert.equal(res00.tileW, 256);
  assert.equal(res00.tileH, 256);
  assert.equal(res00.uploadW, 258);
  assert.equal(res00.uploadH, 258);
  assert.equal(res00.view.length, 258 * 258 * 4);

  const pxAt = (dx: number, dy: number) => {
    const off = (dy * res00.uploadW + dx) * 4;
    return [res00.view[off], res00.view[off + 1], res00.view[off + 2], res00.view[off + 3]];
  };

  // Interior top-left pixel (1,1) == surface (0,0)
  assert.deepEqual(pxAt(1, 1), [200, 100, 50, 255]);
  // Clamped outer corners/edges around (0,0)
  assert.deepEqual(pxAt(0, 0), [200, 100, 50, 255]);
  assert.deepEqual(pxAt(0, 1), [200, 100, 50, 255]);
  assert.deepEqual(pxAt(1, 0), [200, 100, 50, 255]);

  // Interior bottom-right pixel (256, 256) == surface (255, 255)
  assert.deepEqual(pxAt(256, 256), [10, 20, 30, 255]);
  // Right apron at (257, 256) == surface (256, 255) premultiplied by 128/255
  const expR = ((100 * 128 + 127) / 255) | 0;
  const expG = ((150 * 128 + 127) / 255) | 0;
  const expB = ((200 * 128 + 127) / 255) | 0;
  assert.deepEqual(pxAt(257, 256), [expR, expG, expB, 128]);
  // Bottom apron at (256, 257) == surface (255, 256)
  assert.deepEqual(pxAt(256, 257), [40, 80, 120, 255]);
  // Diagonal bottom-right apron at (257, 257) == surface (256, 256)
  assert.deepEqual(pxAt(257, 257), [255, 200, 100, 255]);

  // Unpremultiplied mode check on partial right-edge tile (1, 1)
  const key11 = surf.getTileKey(1, 1);
  const res11 = buildPaddedTileUploadBuffer(surf, key11, scratch, false);
  assert.equal(res11.tileW, 44);
  assert.equal(res11.tileH, 44);
  assert.equal(res11.uploadW, 46);
  assert.equal(res11.uploadH, 46);
  const px11 = (dx: number, dy: number) => {
    const off = (dy * res11.uploadW + dx) * 4;
    return [res11.view[off], res11.view[off + 1], res11.view[off + 2], res11.view[off + 3]];
  };
  // Left apron of (1,1) at (0, 1) == surface (255, 256)
  assert.deepEqual(px11(0, 1), [40, 80, 120, 255]);
  // Top apron of (1,1) at (1, 0) == unpremultiplied surface (256, 255)
  assert.deepEqual(px11(1, 0), [100, 150, 200, 128]);
  // Top-left diagonal of (1,1) at (0, 0) == surface (255, 255)
  assert.deepEqual(px11(0, 0), [10, 20, 30, 255]);
});

test('buildPaddedTileUploadBuffer handles 1ch surfaces and sparse absent neighbors with defaultFill', () => {
  const mask = new TiledSurface('apron_mask', 300, 300, [255, 255, 255, 255], 1);
  // Only allocate tile (0,0) by writing inside it; tile (1,0) remains sparse/absent
  mask.writeRect(255, 10, 1, 1, new Uint8ClampedArray([12]));

  const scratch = new Uint8Array(TILE_SLICE_DIM * TILE_SLICE_DIM);
  const res = buildPaddedTileUploadBuffer(mask, mask.getTileKey(0, 0), scratch, false);
  assert.equal(res.uploadW, 258);
  assert.equal(res.view.length, 258 * 258);

  // Interior pixel (255, 10) sits at (256, 11)
  assert.equal(res.view[11 * 258 + 256], 12);
  // Sparse right neighbor (256, 10) uses defaultFill (255)
  assert.equal(res.view[11 * 258 + 257], 255);
  // Clamped top edge of empty pixel (0, 0) uses defaultFill (255)
  assert.equal(res.view[0], 255);
});
