import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface, TILE_SIZE } from './TiledSurface';
import { expandSurfaceToCoverDocAndPoint, mapDocToSurfaceCoords } from './rasterSurfaceExpand';

test('mapDocToSurfaceCoords maps identity, offset, scale, and 90deg rotation cleanly', () => {
  const idPt = mapDocToSurfaceCoords({ x: 100, y: 200 }, 0, 0, 500, 400, 500, 400, 0);
  assert.deepEqual(idPt, { x: 100, y: 200 });

  const movedPt = mapDocToSurfaceCoords({ x: 100, y: 500 }, 0, -300, 1280, 720, 1280, 720, 0);
  assert.deepEqual(movedPt, { x: 100, y: 800 });

  // Scaled layer (2x display size vs surface size)
  const scaledPt = mapDocToSurfaceCoords({ x: 200, y: 400 }, 100, 200, 200, 400, 100, 200, 0);
  assert.equal(Math.round(scaledPt.x), 50);
  assert.equal(Math.round(scaledPt.y), 100);

  // Rotated 90 deg clockwise around layer center (100, 100): (120, 100) -> local (50, 30)
  const rotPt = mapDocToSurfaceCoords({ x: 120, y: 100 }, 50, 50, 100, 100, 100, 100, 90);
  assert.ok(Math.abs(rotPt.x - 50) < 1e-6);
  assert.ok(Math.abs(rotPt.y - 30) < 1e-6);
});

test('expandSurfaceToCoverDocAndPoint returns null when document and point are already inside surface', () => {
  const surf = new TiledSurface('s1', 1280, 720);
  const res = expandSurfaceToCoverDocAndPoint({
    surface: surf,
    newSurfaceId: 's2',
    docWidth: 1280,
    docHeight: 720,
    pointerDocPt: { x: 640, y: 360 },
    layerRect: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
  });
  assert.equal(res, null);
});

test('expandSurfaceToCoverDocAndPoint expands downward when layer was moved upward (y < 0) and preserves pixels', () => {
  const surf = new TiledSurface('s1', 1280, 720);
  // Paint a pixel at surface (300, 500) -> when moved up by 300px, this sits at doc (300, 200)
  surf.writeRect(300, 500, 1, 1, new Uint8ClampedArray([255, 10, 20, 255]));

  const res = expandSurfaceToCoverDocAndPoint({
    surface: surf,
    newSurfaceId: 's1_exp',
    docWidth: 1280,
    docHeight: 720,
    pointerDocPt: { x: 400, y: 650 },
    pointerMarginPx: 64,
    layerRect: { x: 0, y: -300, width: 1280, height: 720, rotation: 0 },
  });

  assert.ok(res !== null);
  assert.equal(res.padLeftPx, 0);
  assert.equal(res.padTopPx, 0);
  assert.equal(res.nextRect.x, 0);
  assert.equal(res.nextRect.y, -300);
  assert.ok(res.surface.height >= 720 + 300); // covers down to docY = 720 (localY = 1020)

  // Now pointerDocPt (400, 650) maps inside valid writable bounds of res.surface
  const mappedBottom = mapDocToSurfaceCoords(
    { x: 400, y: 650 },
    res.nextRect.x,
    res.nextRect.y,
    res.nextRect.width,
    res.nextRect.height,
    res.surface.width,
    res.surface.height,
    0
  );
  assert.equal(mappedBottom.x, 400);
  assert.equal(mappedBottom.y, 950);
  assert.ok(mappedBottom.y < res.surface.height);

  // Original pixel still renders at doc (300, 200)
  const px = Array.from(res.surface.readRect(300, 500, 1, 1));
  assert.deepEqual(px, [255, 10, 20, 255]);
});

test('expandSurfaceToCoverDocAndPoint pads left/top in TILE_SIZE multiples when layer was moved down-right and preserves doc position', () => {
  const surf = new TiledSurface('s1', 800, 600);
  // Original pixel at surface (10, 20) sits at doc (310, 320) when layer is at (300, 300)
  surf.writeRect(10, 20, 1, 1, new Uint8ClampedArray([12, 34, 56, 255]));

  const res = expandSurfaceToCoverDocAndPoint({
    surface: surf,
    newSurfaceId: 's1_exp_tl',
    docWidth: 800,
    docHeight: 600,
    pointerDocPt: { x: 50, y: 40 },
    pointerMarginPx: 64,
    layerRect: { x: 300, y: 300, width: 800, height: 600, rotation: 0 },
  });

  assert.ok(res !== null);
  assert.equal(res.padLeftPx % TILE_SIZE, 0);
  assert.equal(res.padTopPx % TILE_SIZE, 0);
  assert.ok(res.padLeftPx >= 300 + 14);
  assert.ok(res.padTopPx >= 300 + 24);
  assert.equal(res.nextRect.x, 300 - res.padLeftPx);
  assert.equal(res.nextRect.y, 300 - res.padTopPx);

  // Pixel shifted by padLeftPx, padTopPx inside surface -> same doc coordinate (310, 320)!
  const movedSurfX = 10 + res.padLeftPx;
  const movedSurfY = 20 + res.padTopPx;
  assert.deepEqual(Array.from(res.surface.readRect(movedSurfX, movedSurfY, 1, 1)), [12, 34, 56, 255]);
  assert.equal(res.nextRect.x + movedSurfX, 310);
  assert.equal(res.nextRect.y + movedSurfY, 320);

  // Pointer near top-left (50, 40) is inside writable surface coords
  const mappedTL = mapDocToSurfaceCoords(
    { x: 50, y: 40 },
    res.nextRect.x,
    res.nextRect.y,
    res.nextRect.width,
    res.nextRect.height,
    res.surface.width,
    res.surface.height,
    0
  );
  assert.ok(mappedTL.x >= 0 && mappedTL.y >= 0);
  assert.ok(mappedTL.x < res.surface.width && mappedTL.y < res.surface.height);
});

test('expandSurfaceToCoverDocAndPoint preserves rotated & scaled pixel doc coordinates', () => {
  const surf = new TiledSurface('rot_s', 400, 400);
  surf.writeRect(100, 150, 1, 1, new Uint8ClampedArray([90, 222, 77, 255]));

  const res = expandSurfaceToCoverDocAndPoint({
    surface: surf,
    newSurfaceId: 'rot_s_exp',
    docWidth: 1000,
    docHeight: 800,
    pointerDocPt: { x: 900, y: 700 },
    pointerMarginPx: 64,
    layerRect: { x: -120, y: -80, width: 800, height: 800, rotation: 35 },
  });

  assert.ok(res !== null);
  const rad = (35 * Math.PI) / 180;
  const sx = 800 / 400;
  const sy = 800 / 400;
  const lx = 100 * sx - 400;
  const ly = 150 * sy - 400;
  const docX = -120 + 400 + lx * Math.cos(rad) - ly * Math.sin(rad);
  const docY = -80 + 400 + lx * Math.sin(rad) + ly * Math.cos(rad);

  const remapped = mapDocToSurfaceCoords(
    { x: docX, y: docY },
    res.nextRect.x,
    res.nextRect.y,
    res.nextRect.width,
    res.nextRect.height,
    res.surface.width,
    res.surface.height,
    35
  );
  assert.ok(Math.abs(remapped.x - (100 + res.padLeftPx)) < 1e-4);
  assert.ok(Math.abs(remapped.y - (150 + res.padTopPx)) < 1e-4);
});
