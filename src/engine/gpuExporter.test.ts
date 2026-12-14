import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGpuBandRects, unpremultiplyFlipBandRgba } from './gpuExporter';

test('computeGpuBandRects partitions 4K and oversized canvases into GPU-safe bands', () => {
  const rects4k = computeGpuBandRects(3840, 2160, 512, 4096);
  assert.equal(rects4k.length, 5);
  assert.deepEqual(rects4k[0], { x: 0, y: 0, w: 3840, h: 512 });
  assert.deepEqual(rects4k[4], { x: 0, y: 2048, w: 3840, h: 112 });

  const rectsWide = computeGpuBandRects(6000, 1000, 512, 4096);
  assert.equal(rectsWide.length, 4);
  assert.deepEqual(rectsWide[0], { x: 0, y: 0, w: 4096, h: 512 });
  assert.deepEqual(rectsWide[1], { x: 4096, y: 0, w: 1904, h: 512 });
  assert.deepEqual(rectsWide[2], { x: 0, y: 512, w: 4096, h: 488 });
  assert.deepEqual(rectsWide[3], { x: 4096, y: 512, w: 1904, h: 488 });
});

test('unpremultiplyFlipBandRgba flips FBO rows top-down and unpremultiplies alpha accurately', () => {
  // 2x2 band stored bottom-up (row 0 = visual bottom row, row 1 = visual top row)
  const srcBottomUp = new Uint8Array([
    // visual row 1 (bottom): (0,1)=transparent, (1,1)=50% premul blue (0,0,128,128)
    0, 0, 0, 0,
    0, 0, 128, 128,
    // visual row 0 (top): (0,0)=opaque red, (1,0)=50% premul green (0,64,0,128)
    255, 0, 0, 255,
    0, 64, 0, 128,
  ]);

  const dst = new Uint8ClampedArray(4 * 4 * 4);
  unpremultiplyFlipBandRgba(srcBottomUp, 2, 2, dst, 4, 1, 1);

  // Visual top-left of band -> dst (1, 1)
  const p00 = (1 * 4 + 1) * 4;
  assert.deepEqual(Array.from(dst.slice(p00, p00 + 4)), [255, 0, 0, 255]);

  // Visual top-right of band -> dst (2, 1) -> straight ~ (0, 128, 0, 128)
  const p10 = (1 * 4 + 2) * 4;
  assert.equal(dst[p10], 0);
  assert.ok(Math.abs(dst[p10 + 1] - 128) <= 1);
  assert.equal(dst[p10 + 2], 0);
  assert.equal(dst[p10 + 3], 128);

  // Visual bottom-left of band -> dst (1, 2) -> transparent
  const p01 = (2 * 4 + 1) * 4;
  assert.deepEqual(Array.from(dst.slice(p01, p01 + 4)), [0, 0, 0, 0]);

  // Visual bottom-right of band -> dst (2, 2) -> straight (0, 0, 255, 128)
  const p11 = (2 * 4 + 2) * 4;
  assert.deepEqual(Array.from(dst.slice(p11, p11 + 4)), [0, 0, 255, 128]);
});
