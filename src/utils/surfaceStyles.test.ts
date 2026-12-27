import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultLayerStyles, hexToRgbNormalized, normalizeLayerStyles } from './layerStyles';
import { shadeSurface } from './surfaceStyles';
import { applyAdjustmentLayer } from './adjustmentEngine';

test('gradient map uses luminance, preserves alpha and reverses the color ramp', () => {
  const stops = [{ id: 'dark', color: '#220000', position: 0 }, { id: 'light', color: '#00ff00', position: 100 }];
  const data = new Uint8ClampedArray([0, 0, 0, 100, 255, 0, 0, 185, 255, 255, 255, 255]);
  const reverse = data.slice();
  applyAdjustmentLayer({ data } as ImageData, { type: 'gradient-map', stops, reverse: false });
  assert.deepEqual([...data], [34, 0, 0, 100, 24, 76, 0, 185, 0, 255, 0, 255]);
  applyAdjustmentLayer({ data: reverse } as ImageData, { type: 'gradient-map', stops, reverse: true });
  assert.deepEqual([...reverse.slice(0, 4)], [0, 255, 0, 100]);
});

test('surface effects preserve the silhouette and repeat across export band boundaries', () => {
  const s = createDefaultLayerStyles();
  for (const k of ['gradientOverlay', 'satin', 'innerShadow', 'bevel'] as const) {
    Object.assign(s[k], { enabled: true, size: k === 'gradientOverlay' ? 48 : 7, distance: 2 });
  }
  const pixels = new Uint8ClampedArray(32 * 96 * 4);
  for (let y = 0; y < 96; y++) pixels.fill(255, 4 * (32 * y + 4), 4 * (32 * y + 28));
  const full = pixels.slice();
  shadeSurface(full, 32, 96, normalizeLayerStyles(s), 1, 0, 0, hexToRgbNormalized);
  assert.notDeepEqual(full, pixels);
  assert.deepEqual(full.filter((_, i) => i % 4 === 3), pixels.filter((_, i) => i % 4 === 3));
  const band = pixels.slice(32 * 4 * 32);
  shadeSurface(band, 32, 64, s, 1, 0, 32, hexToRgbNormalized);
  assert.deepEqual(band, full.slice(32 * 4 * 32));
});

test('inner shadow follows the shifted edge continuously across the medial axis', () => {
  const s = createDefaultLayerStyles();
  Object.assign(s.innerShadow, { enabled: true, angle: 0, distance: 6, size: 24, opacity: 100,
    blendMode: 'normal', color: '#000000', choke: 0 });
  const pixels = new Uint8ClampedArray(41 * 4);
  pixels.fill(255, 4, 40 * 4);
  shadeSurface(pixels, 41, 1, s, 1, 0, 0, hexToRgbNormalized);
  for (let x = 2; x < 40; x++) {
    assert.ok(Math.abs(pixels[4*x] - pixels[4*x-4]) <= 11);
  }
});
