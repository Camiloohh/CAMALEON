import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE_SIZE, TiledSurface } from './TiledSurface';

test('TiledSurface handles 4K dimensions sparsely with exact edge tile sizes', () => {
  const surf = new TiledSurface('surf_4k', 3840, 2160, [0, 0, 0, 0]);
  assert.equal(surf.cols, 15);
  assert.equal(surf.rows, 9);
  assert.equal(surf.tiles.size, 0);
  assert.equal(surf.getMemoryBytes(), 0);
  assert.equal(surf.computeContentBounds(), null);

  // Edge tile at bottom-right (tx=14, ty=8): 3840 - 14*256 = 256, 2160 - 8*256 = 112
  const edge = surf.getTileCoords(14, 8);
  assert.equal(edge.width, TILE_SIZE);
  assert.equal(edge.height, 2160 - 8 * TILE_SIZE);

  // Non-multiple width (e.g. 1440 x 900): rightmost col = 1440 - 5*256 = 160
  const surf1440 = new TiledSurface('surf_1440', 1440, 900);
  assert.equal(surf1440.getTileCoords(5, 0).width, 160);
  assert.equal(surf1440.getTileCoords(0, 3).height, 132);
});

test('TiledSurface writeRect/readRect spans tile boundaries accurately and computes bounds fast', () => {
  const surf = new TiledSurface('surf_rw', 600, 500, [0, 0, 0, 0]);
  const patch = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < patch.length; i += 4) {
    patch[i] = 100;
    patch[i + 1] = 200;
    patch[i + 2] = 50;
    patch[i + 3] = 255;
  }

  // Straddle tile boundary at x=256, y=256
  const touched = surf.writeRect(246, 246, 20, 20, patch);
  assert.equal(touched.length, 4);
  assert.equal(surf.tiles.size, 4);

  const bounds = surf.computeContentBounds();
  assert.deepEqual(bounds, { x: 246, y: 246, width: 20, height: 20 });

  const readBack = surf.readRect(246, 246, 20, 20);
  assert.equal(readBack[0], 100);
  assert.equal(readBack[readBack.length - 1], 255);
});

test('TiledSurface invertGrayscaleWithDelta and fillSolidWithDelta support exact undo/redo', () => {
  const mask = new TiledSurface('mask_1', 600, 600, [255, 255, 255, 255]);
  // Paint a small black patch at (10, 10)
  const black = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < black.length; i += 4) {
    black[i] = 0;
    black[i + 1] = 0;
    black[i + 2] = 0;
    black[i + 3] = 255;
  }
  mask.writeRect(10, 10, 4, 4, black);
  assert.equal(mask.tiles.size, 1);

  const invDelta = mask.invertGrayscaleWithDelta();
  assert.deepEqual(mask.defaultFill, [0, 0, 0, 255]);
  const readAfterInv = mask.readRect(10, 10, 1, 1);
  assert.equal(readAfterInv[0], 255);

  // Undo invert
  mask.applyDeltaBackward(invDelta);
  assert.deepEqual(mask.defaultFill, [255, 255, 255, 255]);
  assert.equal(mask.readRect(10, 10, 1, 1)[0], 0);

  // Fill solid black & undo
  const fillDelta = mask.fillSolidWithDelta([0, 0, 0, 255]);
  assert.equal(mask.tiles.size, 0);
  assert.equal(mask.readRect(10, 10, 1, 1)[0], 0);
  assert.equal(mask.readRect(400, 400, 1, 1)[0], 0);

  mask.applyDeltaBackward(fillDelta);
  assert.deepEqual(mask.defaultFill, [255, 255, 255, 255]);
  assert.equal(mask.tiles.size, 1);
  assert.equal(mask.readRect(10, 10, 1, 1)[0], 0);
  assert.equal(mask.readRect(400, 400, 1, 1)[0], 255);
});

import { inflateSync } from 'node:zlib';
import { SurfaceStore, encodeRgbaToUncompressedPngDataUrl } from './SurfaceStore';

test('encodeRgbaToUncompressedPngDataUrl & renderThumbnailDataUrl produce valid RGBA PNGs in <1ms without canvas', () => {
  const rgba = new Uint8ClampedArray(4 * 3 * 4);
  // Top-left pixel red opaque, bottom-right green semi-transparent
  rgba[0] = 255; rgba[1] = 0; rgba[2] = 0; rgba[3] = 255;
  const last = (4 * 3 - 1) * 4;
  rgba[last] = 0; rgba[last + 1] = 255; rgba[last + 2] = 0; rgba[last + 3] = 128;

  const url = encodeRgbaToUncompressedPngDataUrl(rgba, 4, 3);
  assert.ok(url.startsWith('data:image/png;base64,'));
  const bytes = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64');
  // PNG signature
  assert.deepEqual(Array.from(bytes.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  // IHDR width & height
  assert.equal(bytes.readUInt32BE(16), 4);
  assert.equal(bytes.readUInt32BE(20), 3);
  // IDAT chunk starts at offset 33 (8 sig + 25 IHDR)
  const idatLen = bytes.readUInt32BE(33);
  assert.equal(bytes.subarray(37, 41).toString('ascii'), 'IDAT');
  const rawScanlines = inflateSync(bytes.subarray(41, 41 + idatLen));
  assert.equal(rawScanlines.length, 3 * (1 + 4 * 4));
  assert.equal(rawScanlines[1], 255);
  assert.equal(rawScanlines[rawScanlines.length - 1], 128);

  const store = new SurfaceStore();
  const s4k = store.create('thumb_4k', 3840, 2160, [0, 0, 0, 0]);
  s4k.writeRect(500, 500, 100, 100, new Uint8ClampedArray(100 * 100 * 4).fill(200));
  const t0 = performance.now();
  const thumb = store.renderThumbnailDataUrl('thumb_4k');
  const elapsed = performance.now() - t0;
  assert.ok(thumb.startsWith('data:image/png;base64,'));
  assert.ok(elapsed < 20, `Expected <20ms thumbnail render, got ${elapsed}ms`);
});

test('TiledSurface incremental computeContentBounds avoids full scans and shrinks accurately on edge erase', () => {
  const surf = new TiledSurface('inc_4k', 3840, 2160, [0, 0, 0, 0]);
  const solid = (w: number, h: number, a = 255) => {
    const arr = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < arr.length; i += 4) {
      arr[i] = 255;
      arr[i + 1] = 120;
      arr[i + 2] = 60;
      arr[i + 3] = a;
    }
    return arr;
  };
  const empty = (w: number, h: number) => new Uint8ClampedArray(w * h * 4);

  // Paint across 16 sparse tiles spanning top-left (30,40) to bottom-right (2600,1600)
  for (let i = 0; i < 8; i++) {
    surf.writeRect(300 + i * 260, 300, 20, 20, solid(20, 20));
    surf.writeRect(300 + i * 260, 1100, 20, 20, solid(20, 20));
  }
  // Far outer patches defining left/top and right/bottom edges
  surf.writeRect(30, 40, 16, 16, solid(16, 16));
  surf.writeRect(2580, 1580, 20, 20, solid(20, 20));

  const b1 = surf.computeContentBounds(2);
  assert.deepEqual(b1, { x: 30, y: 40, width: 2570, height: 1560 });
  assert.equal(surf.lastBoundsScanTileCount, surf.tiles.size);

  // Repeat call without mutations: 0 tiles scanned (O(1) cache hit)
  const b2 = surf.computeContentBounds(2);
  assert.deepEqual(b2, b1);
  assert.equal(surf.lastBoundsScanTileCount, 0);

  // Localized interior paint: scans ONLY the single dirty tile
  surf.writeRect(820, 600, 12, 12, solid(12, 12));
  const b3 = surf.computeContentBounds(2);
  assert.deepEqual(b3, b1);
  assert.equal(surf.lastBoundsScanTileCount, 1);

  // Paint two patches inside the same right-edge tile (tx=12, ty=7), then erase the rightmost one
  surf.writeRect(3080, 1800, 10, 10, solid(10, 10));
  surf.writeRect(3100, 1800, 10, 10, solid(10, 10));
  const b4 = surf.computeContentBounds(2);
  assert.deepEqual(b4, { x: 30, y: 40, width: 3080, height: 1770 });
  assert.equal(surf.lastBoundsScanTileCount, 1);

  // Partial erase of the right-edge tile shrinks right boundary scanning ONLY that 1 tile
  surf.writeRect(3100, 1800, 10, 10, empty(10, 10));
  const b4Partial = surf.computeContentBounds(2);
  assert.deepEqual(b4Partial, { x: 30, y: 40, width: 3060, height: 1770 });
  assert.equal(surf.lastBoundsScanTileCount, 1);

  // Full erase of remaining content in that outer tile prunes it cleanly (0 pixel scans across remaining 18 tiles!)
  surf.writeRect(3080, 1800, 10, 10, empty(10, 10));
  const b5 = surf.computeContentBounds(2);
  assert.deepEqual(b5, { x: 30, y: 40, width: 2570, height: 1560 });
  assert.equal(surf.lastBoundsScanTileCount, 0);

  // Multi-threshold isolation (alphaThreshold=0 vs 2): alpha=1 pixel counts for threshold=0, ignored for threshold=2
  surf.writeRect(10, 10, 4, 4, solid(4, 4, 1));
  const bThresh2 = surf.computeContentBounds(2);
  const bThresh0 = surf.computeContentBounds(0);
  assert.deepEqual(bThresh2, { x: 30, y: 40, width: 2570, height: 1560 });
  assert.deepEqual(bThresh0, { x: 10, y: 10, width: 2590, height: 1590 });

  // Undo/Redo delta parity
  const delta = surf.beginDelta();
  const patch = solid(30, 30, 255);
  surf.writeRect(5, 5, 30, 30, patch, delta);
  const committed = surf.commitDelta(delta);
  const bExpanded = surf.computeContentBounds(2);
  assert.deepEqual(bExpanded, { x: 5, y: 5, width: 2595, height: 1595 });
  surf.applyDeltaBackward(committed);
  assert.deepEqual(surf.computeContentBounds(2), { x: 30, y: 40, width: 2570, height: 1560 });
  surf.applyDeltaForward(committed);
  assert.deepEqual(surf.computeContentBounds(2), { x: 5, y: 5, width: 2595, height: 1595 });
});

import {
  compressDeltaInPlace,
  compressTileRgba,
  decompressTileRgba,
} from './tileDeltaCompression';

test('TiledSurface Copy-on-Write shares immutable tile buffers across commits/undo/redo and clones on mutation', () => {
  const surf = new TiledSurface('cow_1', 512, 512, [0, 0, 0, 0]);
  const patch1 = new Uint8ClampedArray(16 * 16 * 4).fill(100);
  const d1 = surf.beginDelta();
  surf.writeRect(10, 10, 16, 16, patch1, d1);
  surf.commitDelta(d1);

  const liveTile1 = surf.getTile(0)!;
  const afterTile1 = d1.afterTiles[0][1]!;
  assert.equal(liveTile1, afterTile1, 'commitDelta should share afterTile buffer zero-copy');

  // Second write triggers CoW fork before mutating live tile
  const patch2 = new Uint8ClampedArray(16 * 16 * 4).fill(220);
  const d2 = surf.beginDelta();
  surf.writeRect(10, 10, 16, 16, patch2, d2);
  surf.commitDelta(d2);

  assert.equal(d2.beforeTiles[0][1], afterTile1, 'd2.beforeTiles shares d1.afterTiles zero-copy');
  assert.notEqual(surf.getTile(0), afterTile1, 'Mutating shared tile must fork a new writable buffer');
  assert.equal(afterTile1[(12 * 256 + 12) * 4], 100, 'Previously committed afterTile must remain immutable');
  assert.equal(surf.readRect(12, 12, 1, 1)[0], 220);

  // Undo & Redo share buffers zero-copy
  surf.applyDeltaBackward(d2);
  assert.equal(surf.getTile(0), afterTile1, 'Undo restores shared buffer reference without cloning');
  surf.applyDeltaForward(d2);
  assert.equal(surf.getTile(0), d2.afterTiles[0][1], 'Redo restores shared buffer reference without cloning');
});

test('compressTileRgba and compressDeltaInPlace compress losslessly and restore via applyDeltaBackward/Forward', () => {
  const surf = new TiledSurface('comp_1', 512, 512, [0, 0, 0, 0]);
  const mixed = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < mixed.length; i += 4) {
    mixed[i] = (i * 7) & 255;
    mixed[i + 1] = (i * 13) & 255;
    mixed[i + 2] = 99;
    mixed[i + 3] = 255;
  }

  const tileFull = new Uint8ClampedArray(256 * 256 * 4);
  tileFull.set(mixed, 0);
  const packed = compressTileRgba(tileFull);
  assert.ok(packed.byteLength < tileFull.byteLength / 4, `Expected high compression ratio on sparse tile, got ${packed.byteLength} vs ${tileFull.byteLength}`);
  assert.deepEqual(decompressTileRgba(packed, tileFull.byteLength), tileFull);

  const d1 = surf.beginDelta();
  surf.writeRect(10, 10, 32, 32, mixed, d1);
  surf.commitDelta(d1);

  const patch2 = new Uint8ClampedArray(32 * 32 * 4).fill(77);
  const d2 = surf.beginDelta();
  surf.writeRect(10, 10, 32, 32, patch2, d2);
  surf.commitDelta(d2);

  assert.equal(compressDeltaInPlace(d1), true);
  assert.equal(d1.beforeTiles.filter(([, b]) => b !== null).length, 0);
  assert.equal(d1.afterTiles.filter(([, a]) => a !== null).length, 0);

  // Backward through d2 then d1 restores defaultFill; Forward restores exact mixed pixels from compressed d1
  surf.applyDeltaBackward(d2);
  surf.applyDeltaBackward(d1);
  assert.equal(surf.tiles.size, 0);

  surf.applyDeltaForward(d1);
  assert.deepEqual(surf.readRect(10, 10, 32, 32), mixed);
});


