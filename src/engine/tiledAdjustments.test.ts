import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { applyAdjustmentLayerTiled, applyImageAdjustmentsTiled } from './tiledAdjustments';
import { ImageAdjustments } from '../types/editor';

const NEUTRAL_ADJ: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  exposure: 0,
  invert: false,
  grayscale: false,
  sepia: false,
  threshold: 0,
  posterize: 0,
  blur: 0,
  sharpen: 0,
};

test('applyImageAdjustmentsTiled processes only populated tiles and produces minimal sparse delta', async () => {
  // 4K surface (3840x2160) with only 1 painted pixel inside tile (1, 1) -> zero 33MB delta!
  const surf = new TiledSurface('surf_4k', 3840, 2160, [0, 0, 0, 0]);
  surf.writeRect(300, 300, 2, 2, new Uint8ClampedArray([
    10, 20, 30, 255,
    10, 20, 30, 255,
    10, 20, 30, 255,
    10, 20, 30, 255,
  ]));
  assert.equal(surf.tiles.size, 1);

  const delta = await applyImageAdjustmentsTiled(surf, {
    ...NEUTRAL_ADJ,
    invert: true,
  });

  assert.ok(delta);
  assert.equal(delta.beforeTiles.length, 1);
  assert.equal(delta.afterTiles.length, 1);
  assert.equal(surf.tiles.size, 1);

  const out = surf.readRect(300, 300, 1, 1);
  assert.deepEqual(Array.from(out), [245, 235, 225, 255]);

  // Undo restores exact original pixel
  surf.applyDeltaBackward(delta);
  assert.deepEqual(Array.from(surf.readRect(300, 300, 1, 1)), [10, 20, 30, 255]);
});

test('applyImageAdjustmentsTiled respects spatial blur across tile boundary via halo', async () => {
  const surf = new TiledSurface('surf_blur', 512, 256, [0, 0, 0, 0]);
  // Paint right against x=255 (tile 0 edge)
  const block = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < block.length; i += 4) {
    block[i] = 200;
    block[i + 1] = 200;
    block[i + 2] = 200;
    block[i + 3] = 255;
  }
  surf.writeRect(250, 100, 8, 8, block);

  const delta = await applyImageAdjustmentsTiled(surf, {
    ...NEUTRAL_ADJ,
    blur: 4,
  });
  assert.ok(delta);
  // Neighbor tile (1, 0) at x=258 should still receive seamless blurred alpha from tile (0, 0)
  const edgePx = surf.readRect(255, 104, 1, 1);
  const nextTilePx = surf.readRect(256, 104, 1, 1);
  assert.ok(edgePx[3] > 0);
  assert.ok(nextTilePx[3] > 0);
  assert.ok(Math.abs(edgePx[0] - nextTilePx[0]) < 40);
});

test('applyAdjustmentLayerTiled supports brightness-contrast and selection clip', async () => {
  const surf = new TiledSurface('surf_adj', 300, 300, [100, 100, 100, 255]);
  const sel = new TiledSurface('sel', 300, 300, [255, 255, 255, 0]);
  const maskRect = new Uint8ClampedArray(10 * 10 * 4);
  for (let i = 0; i < maskRect.length; i += 4) {
    maskRect[i] = 255;
    maskRect[i + 1] = 255;
    maskRect[i + 2] = 255;
    maskRect[i + 3] = 255;
  }
  sel.writeRect(20, 20, 10, 10, maskRect);

  const delta = await applyAdjustmentLayerTiled(
    surf,
    {
      type: 'brightness-contrast',
      brightness: 50,
      contrast: 0,
    },
    {
      selectionClip: {
        selSurface: sel,
        layerRect: { x: 0, y: 0, width: 300, height: 300, rotation: 0 },
        surfWidth: 300,
        surfHeight: 300,
      },
    }
  );
  assert.ok(delta);
  assert.ok(surf.readRect(25, 25, 1, 1)[0] > 140);
  assert.equal(surf.readRect(5, 5, 1, 1)[0], 100);
});
