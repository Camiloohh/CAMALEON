import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAlphaPatchToSelectionWithDelta,
  evaluateSelectionBounds,
  getSelectionAlphaAt,
  magicWandSelectRgba,
  rasterizeEllipseSelection,
  rasterizeRectSelection,
} from './selectionEngine';
import { TiledSurface } from './TiledSurface';

test('rasterizeRectSelection creates crisp pixel-aligned rect and supports feathering', () => {
  const crisp = rasterizeRectSelection(100, 100, { x: 10, y: 20, width: 30, height: 15 }, false, 0);
  assert.ok(crisp);
  assert.deepEqual(crisp.rect, { x: 10, y: 20, width: 30, height: 15 });
  assert.equal(crisp.alpha[0], 255);
  assert.equal(crisp.alpha[crisp.alpha.length - 1], 255);

  const feathered = rasterizeRectSelection(100, 100, { x: 20, y: 20, width: 20, height: 20 }, true, 4);
  assert.ok(feathered);
  assert.ok(feathered.rect.x < 20);
  assert.ok(feathered.rect.width > 20);
  // Center remains opaque while outer padded rim softens
  const cx = Math.floor(feathered.rect.width / 2);
  const cy = Math.floor(feathered.rect.height / 2);
  assert.ok(feathered.alpha[cy * feathered.rect.width + cx] > 230);
  assert.ok(feathered.alpha[0] < 128);
});

test('rasterizeRectSelection handles boolean add/subtract/intersect on TiledSurface', () => {
  const surf = new TiledSurface('sel', 100, 100, [255, 255, 255, 0]);
  const a = rasterizeRectSelection(100, 100, { x: 10, y: 10, width: 20, height: 20 }, false, 0)!;
  applyAlphaPatchToSelectionWithDelta(surf, a.rect, a.alpha, 'new');
  assert.equal(getSelectionAlphaAt(surf, 15, 15), 255);
  assert.equal(getSelectionAlphaAt(surf, 40, 15), 0);

  const b = rasterizeRectSelection(100, 100, { x: 25, y: 10, width: 20, height: 20 }, false, 0)!;
  applyAlphaPatchToSelectionWithDelta(surf, b.rect, b.alpha, 'add');
  assert.equal(getSelectionAlphaAt(surf, 15, 15), 255);
  assert.equal(getSelectionAlphaAt(surf, 40, 15), 255);

  const c = rasterizeRectSelection(100, 100, { x: 20, y: 10, width: 10, height: 20 }, false, 0)!;
  applyAlphaPatchToSelectionWithDelta(surf, c.rect, c.alpha, 'subtract');
  assert.equal(getSelectionAlphaAt(surf, 15, 15), 255);
  assert.equal(getSelectionAlphaAt(surf, 24, 15), 0);
  assert.equal(getSelectionAlphaAt(surf, 40, 15), 255);

  const d = rasterizeRectSelection(100, 100, { x: 0, y: 0, width: 20, height: 40 }, false, 0)!;
  applyAlphaPatchToSelectionWithDelta(surf, d.rect, d.alpha, 'intersect');
  assert.equal(getSelectionAlphaAt(surf, 15, 15), 255);
  assert.equal(getSelectionAlphaAt(surf, 40, 15), 0);
  assert.deepEqual(evaluateSelectionBounds(surf).bounds, { x: 10, y: 10, width: 10, height: 20 });
});

test('rasterizeEllipseSelection produces circular SDF with antialiased border and empty corners', () => {
  const ell = rasterizeEllipseSelection(80, 80, { x: 10, y: 10, width: 40, height: 40 }, true, 0);
  assert.ok(ell);
  const w = ell.rect.width;
  const localCenter = (30 - ell.rect.y) * w + (30 - ell.rect.x);
  assert.equal(ell.alpha[localCenter], 255);
  // Corner at (10,10) is well outside circle of radius 20 centered at (30,30)
  const localCorner = (10 - ell.rect.y) * w + (10 - ell.rect.x);
  assert.equal(ell.alpha[localCorner], 0);
});

test('magicWandSelectRgba distinguishes contiguous vs global islands and respects tolerance', () => {
  const w = 12;
  const h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const setPx = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    const i = (y * w + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  };
  // Fill background white
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) setPx(x, y, 255, 255, 255, 255);
  }
  // Left red island [1..3, 1..4]
  for (let y = 1; y <= 4; y++) {
    for (let x = 1; x <= 3; x++) setPx(x, y, 200, 20, 20, 255);
  }
  // Right red island [8..10, 2..5] with slight variation
  for (let y = 2; y <= 5; y++) {
    for (let x = 8; x <= 10; x++) setPx(x, y, 212, 24, 24, 255);
  }

  const contiguous = magicWandSelectRgba(rgba, w, h, 2, 2, {
    tolerance: 20,
    contiguous: true,
    antialias: false,
  });
  assert.ok(contiguous);
  assert.deepEqual(contiguous.rect, { x: 1, y: 1, width: 3, height: 4 });

  const global = magicWandSelectRgba(rgba, w, h, 2, 2, {
    tolerance: 20,
    contiguous: false,
    antialias: false,
  });
  assert.ok(global);
  assert.deepEqual(global.rect, { x: 1, y: 1, width: 10, height: 5 });

  // Strict tolerance 5 excludes right island (diff = 12)
  const strictGlobal = magicWandSelectRgba(rgba, w, h, 2, 2, {
    tolerance: 5,
    contiguous: false,
    antialias: false,
  });
  assert.ok(strictGlobal);
  assert.deepEqual(strictGlobal.rect, { x: 1, y: 1, width: 3, height: 4 });
});
