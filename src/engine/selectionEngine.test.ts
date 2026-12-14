import test from 'node:test';
import assert from 'node:assert/strict';
import { SurfaceStore } from './SurfaceStore';
import { TiledSurface } from './TiledSurface';
import {
  applyAlphaPatchToSelectionWithDelta,
  buildOrUpdateLayerMaskFromSelection,
  clearSelectionWithDelta,
  evaluateSelectionBounds,
  getSelectionAlphaAt,
  invertSelectionWithDelta,
  modifySelectionWithDelta,
  rasterizePolygonSelection,
  selectAllWithDelta,
  selectFromAlphaBufferWithDelta,
  selectFromLayerTransparencyWithDelta,
  translateSelectionMaskWithDelta,
} from './selectionEngine';

test('Selection sparse O(1) SelectAll / Clear / Invert with Undo/Redo deltas', () => {
  const sel = new TiledSurface('sel_test', 4000, 3000, [255, 255, 255, 0]);
  assert.equal(evaluateSelectionBounds(sel).hasSelection, false);

  // O(1) Select All uses 0 allocated tiles
  const dAll = selectAllWithDelta(sel);
  assert.equal(sel.tiles.size, 0);
  assert.equal(getSelectionAlphaAt(sel, 2500, 1500), 255);
  assert.deepEqual(evaluateSelectionBounds(sel).bounds, { x: 0, y: 0, width: 4000, height: 3000 });

  // Clear back via Undo delta
  sel.applyDeltaBackward(dAll);
  assert.equal(evaluateSelectionBounds(sel).hasSelection, false);
  assert.equal(getSelectionAlphaAt(sel, 100, 100), 0);

  // Redo Select All, then apply local polygon and invert
  sel.applyDeltaForward(dAll);
  const clearD = clearSelectionWithDelta(sel);
  assert.equal(evaluateSelectionBounds(sel).hasSelection, false);
  sel.applyDeltaBackward(clearD);
  assert.equal(evaluateSelectionBounds(sel).hasSelection, true);

  // Replace with small polygon
  const poly = [
    { x: 100, y: 100 },
    { x: 140, y: 100 },
    { x: 140, y: 140 },
    { x: 100, y: 140 },
  ];
  const patch = rasterizePolygonSelection(4000, 3000, poly, false, 0)!;
  const dPoly = applyAlphaPatchToSelectionWithDelta(sel, patch.rect, patch.alpha, 'new');
  assert.equal(getSelectionAlphaAt(sel, 120, 120), 255);
  assert.equal(getSelectionAlphaAt(sel, 10, 10), 0);

  // Invert swaps inside <-> outside cleanly
  const dInv = invertSelectionWithDelta(sel);
  assert.equal(getSelectionAlphaAt(sel, 120, 120), 0);
  assert.equal(getSelectionAlphaAt(sel, 10, 10), 255);

  sel.applyDeltaBackward(dInv);
  assert.equal(getSelectionAlphaAt(sel, 120, 120), 255);
  assert.equal(getSelectionAlphaAt(sel, 10, 10), 0);

  sel.applyDeltaBackward(dPoly);
  assert.equal(getSelectionAlphaAt(sel, 10, 10), 255);
});

test('Polygon rasterizer supports soft antialias, feather 0..255 alpha, and Add/Subtract/Intersect modes', () => {
  const sel = new TiledSurface('sel_modes', 200, 200, [255, 255, 255, 0]);
  const sq1 = rasterizePolygonSelection(
    200,
    200,
    [
      { x: 20, y: 20 },
      { x: 80, y: 20 },
      { x: 80, y: 80 },
      { x: 20, y: 80 },
    ],
    true,
    8
  )!;
  // Soft feathered edge should produce intermediate partial opacity values (1..254)
  let hasSoft = false;
  for (let i = 0; i < sq1.alpha.length; i++) {
    if (sq1.alpha[i] > 0 && sq1.alpha[i] < 255) {
      hasSoft = true;
      break;
    }
  }
  assert.equal(hasSoft, true);

  applyAlphaPatchToSelectionWithDelta(sel, sq1.rect, sq1.alpha, 'new');
  assert.equal(getSelectionAlphaAt(sel, 50, 50), 255);

  // Subtract middle square
  const sub = rasterizePolygonSelection(
    200,
    200,
    [
      { x: 40, y: 40 },
      { x: 60, y: 40 },
      { x: 60, y: 60 },
      { x: 40, y: 60 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, sub.rect, sub.alpha, 'subtract');
  assert.equal(getSelectionAlphaAt(sel, 50, 50), 0);
  // (35, 35) sits deep inside [20..80] far from both outer feathered edge (20) and inner cut (40)
  // Wait: at (25, 25) feather=8 reaches smoothly: value should stay > 150
  assert.ok(getSelectionAlphaAt(sel, 25, 25) > 150);

  // Add second square on right
  const addSq = rasterizePolygonSelection(
    200,
    200,
    [
      { x: 100, y: 20 },
      { x: 140, y: 20 },
      { x: 140, y: 60 },
      { x: 100, y: 60 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, addSq.rect, addSq.alpha, 'add');
  assert.equal(getSelectionAlphaAt(sel, 120, 40), 255);
  assert.ok(getSelectionAlphaAt(sel, 25, 25) > 150);

  // Intersect keeps only overlap with right square
  const inter = rasterizePolygonSelection(
    200,
    200,
    [
      { x: 110, y: 30 },
      { x: 160, y: 30 },
      { x: 160, y: 80 },
      { x: 110, y: 80 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, inter.rect, inter.alpha, 'intersect');
  assert.equal(getSelectionAlphaAt(sel, 25, 25), 0);
  assert.equal(getSelectionAlphaAt(sel, 120, 40), 255);
  assert.equal(getSelectionAlphaAt(sel, 150, 70), 0);
});

test('Selection translation and Expand/Contract/Smooth/Feather work cleanly', () => {
  const sel = new TiledSurface('sel_mod', 300, 300, [255, 255, 255, 0]);
  const sq = rasterizePolygonSelection(
    300,
    300,
    [
      { x: 50, y: 50 },
      { x: 90, y: 50 },
      { x: 90, y: 90 },
      { x: 50, y: 90 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, sq.rect, sq.alpha, 'new');

  // Translate +30, +20
  translateSelectionMaskWithDelta(sel, 30, 20);
  assert.equal(getSelectionAlphaAt(sel, 60, 60), 0);
  assert.equal(getSelectionAlphaAt(sel, 95, 85), 255);

  // Expand by 10px
  modifySelectionWithDelta(sel, 'expand', 10);
  const expBounds = evaluateSelectionBounds(sel).bounds!;
  assert.ok(expBounds.width >= 58, `Expected expanded width >= 58, got ${expBounds.width}`);

  // Contract by 15px
  modifySelectionWithDelta(sel, 'contract', 15);
  const conBounds = evaluateSelectionBounds(sel).bounds!;
  assert.ok(conBounds.width <= 34, `Expected contracted width <= 34, got ${conBounds.width}`);

  // Feather produces soft alpha ramp
  modifySelectionWithDelta(sel, 'feather', 6);
  assert.ok(getSelectionAlphaAt(sel, conBounds.x, conBounds.y) < 255);
});

test('buildOrUpdateLayerMaskFromSelection creates mask with soft borders and combines with existing mask', () => {
  const store = new SurfaceStore();
  const sel = new TiledSurface('sel_mask', 120, 120, [255, 255, 255, 0]);
  const sq = rasterizePolygonSelection(
    120,
    120,
    [
      { x: 30, y: 30 },
      { x: 70, y: 30 },
      { x: 70, y: 70 },
      { x: 30, y: 70 },
    ],
    true,
    4
  )!;
  applyAlphaPatchToSelectionWithDelta(sel, sq.rect, sq.alpha, 'new');

  const { mask } = buildOrUpdateLayerMaskFromSelection(sel, 120, 120, 'replace', store);
  const mSurf = store.get(mask.surfaceId!)!;
  // Center is white (revealed), outside is black (hidden)
  assert.equal(mSurf.readRect(50, 50, 1, 1)[0], 255);
  assert.equal(mSurf.readRect(5, 5, 1, 1)[0], 0);
  assert.equal(mask.backgroundValue, 0);

  // Subtract right side using conflict action 'subtract'
  const sel2 = new TiledSurface('sel_mask2', 120, 120, [255, 255, 255, 0]);
  const sq2 = rasterizePolygonSelection(
    120,
    120,
    [
      { x: 45, y: 30 },
      { x: 80, y: 30 },
      { x: 80, y: 80 },
      { x: 45, y: 80 },
    ],
    false,
    0
  )!;
  applyAlphaPatchToSelectionWithDelta(sel2, sq2.rect, sq2.alpha, 'new');

  const resSub = buildOrUpdateLayerMaskFromSelection(sel2, 120, 120, 'subtract', store, mask);
  assert.ok(resSub.delta);
  assert.ok(mSurf.readRect(38, 50, 1, 1)[0] >= 254);
  assert.equal(mSurf.readRect(55, 50, 1, 1)[0], 0);
});

test('selectFromAlphaBufferWithDelta preserves feathered mask alpha and supports add/subtract/intersect', () => {
  const sel = new TiledSurface('sel_alpha_buf', 100, 100, [255, 255, 255, 0]);
  const buf = new Uint8ClampedArray(100 * 100);
  // Radial soft feathered circle centered at (40, 40)
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const dist = Math.hypot(x - 40, y - 40);
      if (dist <= 10) buf[y * 100 + x] = 255;
      else if (dist < 22) buf[y * 100 + x] = Math.round(((22 - dist) / 12) * 255);
    }
  }

  const d1 = selectFromAlphaBufferWithDelta(sel, buf, 100, 100, 'new');
  assert.ok(d1);
  assert.equal(getSelectionAlphaAt(sel, 40, 40), 255);
  const softVal = getSelectionAlphaAt(sel, 56, 40); // dist = 16 -> ~128
  assert.ok(softVal > 100 && softVal < 160, `Expected soft alpha near 128, got ${softVal}`);
  assert.equal(getSelectionAlphaAt(sel, 80, 80), 0);

  // Add second soft patch on right
  const buf2 = new Uint8ClampedArray(100 * 100);
  for (let y = 70; y < 85; y++) {
    for (let x = 70; x < 85; x++) {
      buf2[y * 100 + x] = 200;
    }
  }
  const d2 = selectFromAlphaBufferWithDelta(sel, buf2, 100, 100, 'add');
  assert.ok(d2);
  assert.equal(getSelectionAlphaAt(sel, 40, 40), 255);
  assert.equal(getSelectionAlphaAt(sel, 75, 75), 200);

  // Subtract center
  const subBuf = new Uint8ClampedArray(100 * 100);
  for (let y = 36; y <= 44; y++) {
    for (let x = 36; x <= 44; x++) {
      subBuf[y * 100 + x] = 255;
    }
  }
  selectFromAlphaBufferWithDelta(sel, subBuf, 100, 100, 'subtract');
  assert.equal(getSelectionAlphaAt(sel, 40, 40), 0);
  assert.equal(getSelectionAlphaAt(sel, 75, 75), 200);

  // Empty buffer in 'new' mode clears active selection
  const emptyBuf = new Uint8ClampedArray(100 * 100);
  const dClear = selectFromAlphaBufferWithDelta(sel, emptyBuf, 100, 100, 'new');
  assert.ok(dClear);
  assert.equal(evaluateSelectionBounds(sel).hasSelection, false);
});

test('selectFromLayerTransparencyWithDelta bilinearly samples rotated raster surface with soft edges', () => {
  const sel = new TiledSurface('sel_rot_layer', 160, 160, [255, 255, 255, 0]);
  const src = new TiledSurface('src_rot', 60, 60, [0, 0, 0, 0]);
  const rgba = new Uint8ClampedArray(60 * 60 * 4);
  for (let y = 10; y < 50; y++) {
    for (let x = 10; x < 50; x++) {
      const p = (y * 60 + x) * 4;
      rgba[p] = 144;
      rgba[p + 1] = 222;
      rgba[p + 2] = 77;
      rgba[p + 3] = 255;
    }
  }
  src.loadFromFullRgba(rgba);

  const delta = selectFromLayerTransparencyWithDelta(
    sel,
    {
      id: 'layer_r',
      name: 'Rotated',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 50,
      y: 50,
      width: 60,
      height: 60,
      rotation: 45,
    },
    src,
    160,
    160,
    'new'
  );
  assert.ok(delta);
  // Center (80, 80) is fully selected
  assert.equal(getSelectionAlphaAt(sel, 80, 80), 255);
  // Rotated diamond extends further vertically along X=80 than unrotated [50..110]
  // Half-diagonal of inner 40x40 square is 20*sqrt(2) = 28.28 -> reaches Y=53
  assert.ok(getSelectionAlphaAt(sel, 80, 54) >= 128);
  // Unrotated corner (55, 55) lies outside 45-degree rotated square
  assert.equal(getSelectionAlphaAt(sel, 55, 55), 0);
});
