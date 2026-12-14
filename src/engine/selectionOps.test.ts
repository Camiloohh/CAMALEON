import test from 'node:test';
import assert from 'node:assert/strict';
import { SurfaceStore } from './SurfaceStore';
import { TiledSurface } from './TiledSurface';
import { TiledBrushSession, tiledFloodFill } from './tiledBrushRunner';
import { applyAlphaPatchToSelectionWithDelta, rasterizePolygonSelection } from './selectionEngine';
import {
  applySelectionMaskToAdjustedBuffer,
  commitSelectionFreeTransform,
  copySelectedPixelsFromRgba,
  copySelectedPixelsToSurface,
  deleteSelectedPixelsWithDelta,
  prepareSelectionFreeTransform,
} from './selectionOps';

test('Brush, Eraser, and FloodFill clip strictly to active selection mask (including soft edges)', () => {
  const layerSurf = new TiledSurface('layer_clip', 120, 120, [0, 0, 0, 0]);
  const selSurf = new TiledSurface('sel_clip', 120, 120, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    120,
    120,
    [
      { x: 40, y: 40 },
      { x: 80, y: 40 },
      { x: 80, y: 80 },
      { x: 40, y: 80 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, 'new');

  const clip = {
    selSurface: selSurf,
    layerRect: { x: 0, y: 0, width: 120, height: 120, rotation: 0 },
    surfWidth: 120,
    surfHeight: 120,
  };

  // Paint giant red dab covering x=10..110; outside x=40..80 MUST remain transparent!
  const session = new TiledBrushSession(layerSurf, 'brush', [255, 0, 0], 255, 100, clip);
  session.stampAnalyticDab(60, 60, 100, 100, 0, 1, 100, 0.15, 'max');
  session.commit();

  assert.equal(layerSurf.readRect(60, 60, 1, 1)[3], 255);
  assert.equal(layerSurf.readRect(60, 60, 1, 1)[0], 255);
  assert.equal(layerSurf.readRect(20, 60, 1, 1)[3], 0);
  assert.equal(layerSurf.readRect(95, 60, 1, 1)[3], 0);

  // Flood Fill inside selection with green fills ONLY inside selection
  tiledFloodFill(layerSurf, 60, 60, { r: 0, g: 255, b: 0, a: 255 }, 10, clip);
  assert.equal(layerSurf.readRect(60, 60, 1, 1)[1], 255);
  assert.equal(layerSurf.readRect(20, 60, 1, 1)[3], 0);

  // Erase huge stroke covering everywhere -> only inside selection erased, if we first paint outside without selection
  const fullSess = new TiledBrushSession(layerSurf, 'brush', [0, 0, 255], 255, 100);
  fullSess.stampAnalyticDab(20, 60, 20, 100, 0, 1, 100, 0.15, 'max');
  fullSess.commit();
  assert.equal(layerSurf.readRect(20, 60, 1, 1)[2], 255);

  const eraseSess = new TiledBrushSession(layerSurf, 'eraser', [0, 0, 0], 0, 100, clip);
  eraseSess.stampAnalyticDab(50, 60, 100, 100, 0, 1, 100, 0.15, 'max');
  eraseSess.commit();
  assert.equal(layerSurf.readRect(60, 60, 1, 1)[3], 0); // erased inside selection
  assert.equal(layerSurf.readRect(20, 60, 1, 1)[3], 255); // untouched outside selection!
});

test('Selection Free Transform moves/scales cutout without leaving base pixels or dark fringes, and undoes atomically', () => {
  const store = new SurfaceStore();
  const layerSurf = store.create('layer_ft', 120, 120, [0, 0, 0, 0]);
  // Paint pure bright cyan square at [20..50, 20..50] and bright yellow square at [70..100, 70..100]
  layerSurf.fillSolidWithDelta([0, 255, 255, 255], { x: 20, y: 20, width: 30, height: 30 });
  layerSurf.fillSolidWithDelta([255, 255, 0, 255], { x: 70, y: 70, width: 30, height: 30 });

  const selSurf = store.create('sel_ft', 120, 120, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    120,
    120,
    [
      { x: 20, y: 20 },
      { x: 50, y: 20 },
      { x: 50, y: 50 },
      { x: 20, y: 50 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, 'new');

  const layerRect = { x: 0, y: 0, width: 120, height: 120, rotation: 0 };
  const copyRes = copySelectedPixelsToSurface(layerSurf, selSurf, layerRect, 120, 120, 'copy_ft', store)!;
  assert.deepEqual(copyRes.bounds, { x: 20, y: 20, width: 30, height: 30 });

  const prep = prepareSelectionFreeTransform(layerSurf, selSurf, layerRect, 120, 120, store)!;
  assert.deepEqual(prep.bounds, { x: 20, y: 20, width: 30, height: 30 });
  // Base hole should have cyan removed while keeping yellow intact
  assert.equal(prep.baseHoleSurface.readRect(30, 30, 1, 1)[3], 0);
  assert.equal(prep.baseHoleSurface.readRect(80, 80, 1, 1)[3], 255);

  // Move cutout +40x, +10y and verify zero dark fringes on edges
  const { deltaLayer, deltaSelection } = commitSelectionFreeTransform({
    layerSurface: layerSurf,
    baseHoleSurface: prep.baseHoleSurface,
    cutoutSurface: prep.cutoutSurface,
    selSurface: selSurf,
    layerRect,
    origCutoutBox: prep.bounds,
    nextCutoutBox: { x: 60, y: 30, width: 30, height: 30, rotation: 0 },
    docW: 120,
    docH: 120,
  });

  // Old cyan spot [30, 30] is now empty; new spot [75, 45] is pure bright cyan (R=0, G=255, B=255); edge pixel is NOT dark!
  assert.equal(layerSurf.readRect(30, 30, 1, 1)[3], 0);
  const movedCenter = layerSurf.readRect(75, 45, 1, 1);
  assert.deepEqual(Array.from(movedCenter), [0, 255, 255, 255]);
  // Check semi-transparent/boundary pixel has ZERO red darkness and pure G/B ratios
  const movedEdge = layerSurf.readRect(60, 45, 1, 1);
  if (movedEdge[3] > 0) {
    assert.equal(movedEdge[0], 0);
    assert.ok(movedEdge[1] >= 250 && movedEdge[2] >= 250, `Expected bright cyan edge, got ${Array.from(movedEdge)}`);
  }
  // Unselected yellow square untouched
  assert.deepEqual(Array.from(layerSurf.readRect(80, 80, 1, 1)), [255, 255, 0, 255]);

  // Undo restores original cyan position & original selection!
  layerSurf.applyDeltaBackward(deltaLayer);
  if (deltaSelection) selSurf.applyDeltaBackward(deltaSelection);
  assert.deepEqual(Array.from(layerSurf.readRect(30, 30, 1, 1)), [0, 255, 255, 255]);
  assert.equal(layerSurf.readRect(75, 45, 1, 1)[3], 0);

  // Delete selected pixels removes cyan cleanly
  const delDelta = deleteSelectedPixelsWithDelta(layerSurf, selSurf, layerRect)!;
  assert.equal(layerSurf.readRect(30, 30, 1, 1)[3], 0);
  assert.equal(layerSurf.readRect(80, 80, 1, 1)[3], 255);
  layerSurf.applyDeltaBackward(delDelta);
  assert.equal(layerSurf.readRect(30, 30, 1, 1)[3], 255);
});

test('copySelectedPixelsFromRgba extracts only selected region of non-raster renders and returns null if empty', () => {
  const store = new SurfaceStore();
  const docW = 100;
  const docH = 100;
  const rgba = new Uint8ClampedArray(docW * docH * 4);

  // Fill a 40x40 orange rectangle at [20..60, 20..60] representing rendered vector/smart object layer
  for (let y = 20; y < 60; y++) {
    for (let x = 20; x < 60; x++) {
      const off = (y * docW + x) * 4;
      rgba[off] = 255;
      rgba[off + 1] = 128;
      rgba[off + 2] = 0;
      rgba[off + 3] = 255;
    }
  }

  // Selection covering only bottom-right corner [40..80, 40..80] -> intersection [40..60, 40..60]
  const selSurf = store.create('sel_partial', docW, docH, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    docW,
    docH,
    [
      { x: 40, y: 40 },
      { x: 80, y: 40 },
      { x: 80, y: 80 },
      { x: 40, y: 80 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, 'new');

  const extracted = copySelectedPixelsFromRgba(rgba, docW, docH, selSurf, 'cutout_vec', store);
  assert.ok(extracted);
  assert.deepEqual(extracted.bounds, { x: 40, y: 40, width: 20, height: 20 });
  assert.equal(extracted.surface.width, 20);
  assert.equal(extracted.surface.height, 20);
  assert.deepEqual(Array.from(extracted.surface.readRect(10, 10, 1, 1)), [255, 128, 0, 255]);
  assert.deepEqual(Array.from(extracted.surface.readRect(0, 0, 1, 1)), [255, 128, 0, 255]);

  // Selection outside all opaque pixels MUST return null (never duplicate whole layer)
  const emptySel = store.create('sel_empty', docW, docH, [255, 255, 255, 0]);
  const emptyPatch = rasterizePolygonSelection(
    docW,
    docH,
    [
      { x: 75, y: 75 },
      { x: 95, y: 75 },
      { x: 95, y: 95 },
      { x: 75, y: 95 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(emptySel, emptyPatch.rect, emptyPatch.alpha, 'new');
  const emptyRes = copySelectedPixelsFromRgba(rgba, docW, docH, emptySel, 'cutout_empty', store);
  assert.equal(emptyRes, null);
});

test('tiledFloodFill and applySelectionMaskToAdjustedBuffer produce zero dark fringe on partial-alpha selection boundaries', () => {
  const docW = 100;
  const docH = 100;
  const selSurf = new TiledSurface('sel_aa_fill', docW, docH, [255, 255, 255, 0]);
  const patch = rasterizePolygonSelection(
    docW,
    docH,
    [
      { x: 20, y: 20 },
      { x: 80, y: 50 },
      { x: 20, y: 80 },
    ],
    true,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, 'new');

  const clip = {
    selSurface: selSurf,
    layerRect: { x: 0, y: 0, width: docW, height: docH, rotation: 0 },
    surfWidth: docW,
    surfHeight: docH,
  };

  const layerSurf = new TiledSurface('fill_aa_target', docW, docH, [0, 0, 0, 0]);
  tiledFloodFill(layerSurf, 40, 50, { r: 255, g: 255, b: 255, a: 255 }, 10, clip);
  const filledRgba = layerSurf.readRect(15, 15, 70, 70);
  let sawPartialFill = false;
  for (let i = 0; i < filledRgba.length; i += 4) {
    const a = filledRgba[i + 3];
    if (a > 0 && a < 255) {
      sawPartialFill = true;
      assert.equal(filledRgba[i], 255);
      assert.equal(filledRgba[i + 1], 255);
      assert.equal(filledRgba[i + 2], 255);
    }
  }
  assert.equal(sawPartialFill, true);

  const beforeBuf = new Uint8ClampedArray(docW * docH * 4);
  const afterBuf = new Uint8ClampedArray(docW * docH * 4);
  for (let i = 0; i < afterBuf.length; i += 4) {
    afterBuf[i] = 255;
    afterBuf[i + 1] = 255;
    afterBuf[i + 2] = 255;
    afterBuf[i + 3] = 255;
  }
  const clipped = applySelectionMaskToAdjustedBuffer(beforeBuf, afterBuf, clip);
  for (let i = 0; i < clipped.length; i += 4) {
    const a = clipped[i + 3];
    if (a > 0 && a < 255) {
      assert.equal(clipped[i], 255);
      assert.equal(clipped[i + 1], 255);
      assert.equal(clipped[i + 2], 255);
    }
  }
});


