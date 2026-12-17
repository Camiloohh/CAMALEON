import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import {
  buildMarchingAntsTransformKey,
  extractAdaptiveMarchingAntsPolylines,
  extractMarchingAntsPolylines,
  MARCHING_ANTS_FRAME_INTERVAL_MS,
  shouldRedrawMarchingAntsFrame,
  traceMarchingAntsToPath,
} from './marchingAnts';
import {
  applyAlphaPatchToSelectionWithDelta,
  invertSelectionWithDelta,
  rasterizePolygonSelection,
  selectAllWithDelta,
} from './selectionEngine';

test('extractMarchingAntsPolylines returns closed outer frame for Select All', () => {
  const sel = new TiledSurface('ants_all', 640, 480, [255, 255, 255, 0]);
  assert.equal(extractMarchingAntsPolylines(sel).length, 0);

  selectAllWithDelta(sel);
  const polys = extractMarchingAntsPolylines(sel);
  assert.equal(polys.length, 1);
  assert.deepEqual(polys[0], [
    { x: 0, y: 0 },
    { x: 640, y: 0 },
    { x: 640, y: 480 },
    { x: 0, y: 480 },
    { x: 0, y: 0 },
  ]);
});

test('extractMarchingAntsPolylines chains rectangular selection into a clean closed loop', () => {
  const sel = new TiledSurface('ants_rect', 300, 300, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    300,
    300,
    [
      { x: 40, y: 50 },
      { x: 100, y: 50 },
      { x: 100, y: 90 },
      { x: 40, y: 90 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, patch.rect, patch.alpha, 'new');

  const polys = extractMarchingAntsPolylines(sel);
  assert.equal(polys.length, 1);
  const loop = polys[0];
  assert.equal(loop[0].x, loop[loop.length - 1].x);
  assert.equal(loop[0].y, loop[loop.length - 1].y);

  // Colinear merging collapses rectangle to 5 vertices (start == end)
  assert.equal(loop.length, 5);
});

test('extractMarchingAntsPolylines emits both outer doc perimeter and inner hole loop when inverted', () => {
  const sel = new TiledSurface('ants_inv', 200, 200, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    200,
    200,
    [
      { x: 60, y: 60 },
      { x: 90, y: 60 },
      { x: 90, y: 90 },
      { x: 60, y: 90 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, patch.rect, patch.alpha, 'new');
  invertSelectionWithDelta(sel);

  const polys = extractMarchingAntsPolylines(sel);
  assert.equal(polys.length, 2, `Expected outer + hole loops, got ${polys.length}`);
});

test('extractAdaptiveMarchingAntsPolylines outlines soft diffused pixels even when peak alpha < 128', () => {
  const sel = new TiledSurface('ants_soft_low', 120, 120, [255, 255, 255, 0]);
  const patchAlpha = new Uint8ClampedArray(40 * 40);
  // Soft radial cloud peaking at alpha = 70 (< 128)
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const dist = Math.hypot(x - 20, y - 20);
      if (dist < 18) {
        patchAlpha[y * 40 + x] = Math.round(((18 - dist) / 18) * 70);
      }
    }
  }
  applyAlphaPatchToSelectionWithDelta(sel, { x: 40, y: 40, width: 40, height: 40 }, patchAlpha, 'new');

  assert.equal(extractMarchingAntsPolylines(sel, 128).length, 0);
  const adaptive = extractAdaptiveMarchingAntsPolylines(sel, 128);
  assert.equal(adaptive.thresholdUsed, 35);
  assert.ok(adaptive.polylines.length >= 1);
  const loop = adaptive.polylines[0];
  assert.equal(loop[0].x, loop[loop.length - 1].x);
  assert.equal(loop[0].y, loop[loop.length - 1].y);
});

test('shouldRedrawMarchingAntsFrame throttles animation loop to ~18fps (55ms interval)', () => {
  assert.equal(MARCHING_ANTS_FRAME_INTERVAL_MS, 55);
  assert.equal(shouldRedrawMarchingAntsFrame(100, -1), true);
  assert.equal(shouldRedrawMarchingAntsFrame(116, 100), false);
  assert.equal(shouldRedrawMarchingAntsFrame(154, 100), false);
  assert.equal(shouldRedrawMarchingAntsFrame(155, 100), true);
  assert.equal(shouldRedrawMarchingAntsFrame(200, 100), true);
});

test('buildMarchingAntsTransformKey invalidates cache on pan, zoom, rotation, flip, or drag offset change', () => {
  const base = {
    docW: 1920,
    docH: 1080,
    panX: 10,
    panY: 20,
    zoom: 1,
    rot: 0,
    flip: false,
    dragOffX: 0,
    dragOffY: 0,
  };
  const baseKey = buildMarchingAntsTransformKey(base);
  assert.equal(baseKey, buildMarchingAntsTransformKey({ ...base }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, panX: 11 }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, zoom: 1.5 }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, rot: 15 }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, flip: true }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, flipV: true }));
  assert.notEqual(baseKey, buildMarchingAntsTransformKey({ ...base, dragOffX: 5 }));
});

test('traceMarchingAntsToPath emits exact screen-transformed moveTo/lineTo vertices into path sink', () => {
  const ops: Array<{ op: 'M' | 'L'; x: number; y: number }> = [];
  const sink = {
    moveTo: (x: number, y: number) => ops.push({ op: 'M', x, y }),
    lineTo: (x: number, y: number) => ops.push({ op: 'L', x, y }),
  };

  traceMarchingAntsToPath(
    sink,
    [
      [
        { x: 10, y: 20 },
        { x: 50, y: 20 },
        { x: 50, y: 60 },
        { x: 10, y: 20 },
      ],
      [{ x: 5, y: 5 }], // degenerate 1-point polyline ignored
    ],
    100,
    100,
    { x: 100, y: 50 },
    2,
    0,
    false,
    3,
    -4,
    (pt, _w, _h, pan, zoom) => ({ x: pt.x * zoom + pan.x, y: pt.y * zoom + pan.y })
  );

  assert.deepEqual(ops, [
    { op: 'M', x: (10 + 3) * 2 + 100, y: (20 - 4) * 2 + 50 },
    { op: 'L', x: (50 + 3) * 2 + 100, y: (20 - 4) * 2 + 50 },
    { op: 'L', x: (50 + 3) * 2 + 100, y: (60 - 4) * 2 + 50 },
    { op: 'L', x: (10 + 3) * 2 + 100, y: (20 - 4) * 2 + 50 },
  ]);
});

test('extractMarchingAntsPolylines smooths diagonal/curved staircases without shrinking radius or breaking closure', () => {
  const sel = new TiledSurface('ants_circle', 120, 120, [255, 255, 255, 0]);
  const poly = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    poly.push({ x: 60 + Math.cos(a) * 30, y: 60 + Math.sin(a) * 30 });
  }
  const patch = rasterizePolygonSelection(120, 120, poly, true, 0)!;
  applyAlphaPatchToSelectionWithDelta(sel, patch.rect, patch.alpha, 'new');

  const polys = extractMarchingAntsPolylines(sel);
  assert.equal(polys.length, 1);
  const loop = polys[0];
  assert.equal(loop[0].x, loop[loop.length - 1].x);
  assert.equal(loop[0].y, loop[loop.length - 1].y);

  // Diagonal staircase vertices should include non-integer smoothed coordinates
  const hasFractional = loop.some(
    p => Math.abs(p.x - Math.round(p.x)) > 0.05 || Math.abs(p.y - Math.round(p.y)) > 0.05
  );
  assert.equal(hasFractional, true, 'Curved marching-ants contour should smooth integer 1px stairs');
});

