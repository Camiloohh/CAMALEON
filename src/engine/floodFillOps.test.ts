import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { floodFillFlatRgbaInPlace, tiledFloodFillZeroAlloc } from './floodFillOps';

test('tiledFloodFillZeroAlloc crosses tile boundaries cleanly and leaves outside tiles untouched', () => {
  const surf = new TiledSurface('ff_test', 600, 300, [255, 255, 255, 255]);
  // Draw an enclosed 20x20 black border spanning tile (0,0) and tile (1,0) at x=250..269
  const black = [0, 0, 0, 255];
  const border = new Uint8ClampedArray(20 * 20 * 4);
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const i = (y * 20 + x) * 4;
      const isEdge = x === 0 || x === 19 || y === 0 || y === 19;
      if (isEdge) {
        border[i] = black[0];
        border[i + 1] = black[1];
        border[i + 2] = black[2];
        border[i + 3] = black[3];
      } else {
        border[i] = 255;
        border[i + 1] = 255;
        border[i + 2] = 255;
        border[i + 3] = 255;
      }
    }
  }
  surf.writeRect(246, 50, 20, 20, border);

  const delta = tiledFloodFillZeroAlloc(
    surf,
    255,
    60,
    { r: 20, g: 180, b: 90, a: 255 },
    8
  );
  assert.ok(delta);
  assert.deepEqual(Array.from(surf.readRect(255, 60, 1, 1)), [20, 180, 90, 255]);
  assert.deepEqual(Array.from(surf.readRect(257, 60, 1, 1)), [20, 180, 90, 255]);
  // Outside box remains white
  assert.deepEqual(Array.from(surf.readRect(240, 60, 1, 1)), [255, 255, 255, 255]);
  assert.deepEqual(Array.from(surf.readRect(275, 60, 1, 1)), [255, 255, 255, 255]);
});

test('floodFillFlatRgbaInPlace fills contiguous region and returns dirty bounding box', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 250;
    buf[i + 1] = 250;
    buf[i + 2] = 250;
    buf[i + 3] = 255;
  }
  // Vertical divider at x = 8
  for (let y = 0; y < h; y++) {
    const p = (y * w + 8) * 4;
    buf[p] = 0;
    buf[p + 1] = 0;
    buf[p + 2] = 0;
  }

  const bounds = floodFillFlatRgbaInPlace(buf, w, h, 3, 4, 255, 0, 0, 255, 5);
  assert.deepEqual(bounds, { minX: 0, minY: 0, maxX: 7, maxY: 15 });
  assert.equal(buf[(4 * w + 2) * 4], 255);
  assert.equal(buf[(4 * w + 2) * 4 + 1], 0);
  // Right side of barrier unchanged
  assert.equal(buf[(4 * w + 10) * 4], 250);
  assert.equal(buf[(4 * w + 10) * 4 + 1], 250);
});
