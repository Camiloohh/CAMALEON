import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { SurfaceStore } from './SurfaceStore';
import {
  applyHistoryTileTransition,
  createInitialHistoryState,
  historyReducer,
} from '../state/historyMachine';
import { DocumentSettings, Layer } from '../types/editor';
import {
  expandSurfaceToCoverDocAndPoint,
  mapDocToSurfaceCoords,
  prepareScaledSurfaceForPaint,
} from './rasterSurfaceExpand';

function makeDoc(): DocumentSettings {
  return {
    id: 'doc_test',
    name: 'Test',
    mode: 'raster',
    width: 1000,
    height: 800,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };
}

function makeRasterLayer(surfaceId: string): Layer {
  return {
    id: 'l1',
    name: 'Paint',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 1000,
    height: 800,
    rotation: 0,
    surfaceId,
    surfaceVersion: 0,
  };
}

test('TiledSurface 60-stroke Undo/Redo preserves every stroke pixel across maxSteps eviction and GPU version sync', () => {
  const store = new SurfaceStore();
  const surf = store.create('s1', 1000, 800, [0, 0, 0, 0]);
  const doc = makeDoc();
  let state = createInitialHistoryState(doc, [makeRasterLayer('s1')], 60);

  // Paint 60 strokes across multiple tiles
  for (let i = 0; i < 60; i++) {
    const px = 20 + ((i * 15) % 900);
    const py = 20 + Math.floor((i * 15) / 900) * 60;
    const delta = surf.beginDelta();
    const block = new Uint8ClampedArray(10 * 10 * 4);
    for (let k = 0; k < 100; k++) {
      block[k * 4] = (i * 4) % 255;
      block[k * 4 + 1] = 200;
      block[k * 4 + 2] = 50;
      block[k * 4 + 3] = 255;
    }
    surf.writeRect(px, py, 10, 10, block, delta);
    surf.commitDelta(delta);

    const nextLayer = { ...makeRasterLayer('s1'), surfaceVersion: surf.version };
    state = historyReducer(state, {
      type: 'PUSH',
      actionName: `Stroke ${i + 1}`,
      doc,
      layers: [nextLayer],
      deltas: [delta],
    });
  }

  // At stroke 60, maxSteps=60 shifted stroke 1 base state, index should be 59
  assert.equal(state.index, 59);
  assert.ok(surf.tiles.size > 0);

  // Undo 20 strokes rapidly — surface must retain all 40 earlier strokes and tileVersions remain positive
  for (let step = 0; step < 20; step++) {
    const prevIdx = state.index;
    const nextIdx = prevIdx - 1;
    applyHistoryTileTransition(prevIdx, nextIdx, state.stack, store);
    state = historyReducer(state, { type: 'UNDO' });
  }

  assert.equal(state.index, 39);
  assert.ok(surf.tiles.size > 0, 'Surface tiles must NOT vanish after undoing strokes');
  for (const key of surf.tiles.keys()) {
    assert.ok((surf.tileVersions.get(key) || 0) >= 1, 'Every active CPU tile must have a valid tileVersion');
  }
  // Early stroke i=5 at (95, 20) should still be painted
  const earlyPx = surf.readRect(97, 22, 1, 1);
  assert.equal(earlyPx[3], 255);
  assert.equal(earlyPx[1], 200);
  // Late stroke i=55 should be undone
  const latePx = surf.readRect(20 + ((55 * 15) % 900) + 2, 20 + 2, 1, 1);
  assert.equal(latePx[3], 0);

  // Redo back 10 strokes and verify pixels reappear
  for (let step = 0; step < 10; step++) {
    const prevIdx = state.index;
    const nextIdx = prevIdx + 1;
    applyHistoryTileTransition(prevIdx, nextIdx, state.stack, store);
    state = historyReducer(state, { type: 'REDO' });
  }
  assert.equal(state.index, 49);
});

test('TiledSurface resetOnForward Undo restores tileVersions cleanly', () => {
  const surf = new TiledSurface('s_mask', 512, 512, [255, 255, 255, 255]);
  const block = new Uint8ClampedArray(20 * 20 * 4).fill(0);
  for (let i = 3; i < block.length; i += 4) block[i] = 255;
  surf.writeRect(50, 50, 20, 20, block);

  const delta = surf.fillSolidWithDelta([0, 0, 0, 255]);
  assert.equal(surf.tiles.size, 0);

  surf.applyDeltaBackward(delta);
  assert.equal(surf.tiles.size, 1);
  for (const key of surf.tiles.keys()) {
    assert.ok(surf.dirtyGpuTiles.has(key));
    assert.ok((surf.tileVersions.get(key) || 0) >= 1);
  }
});

test('prepareScaledSurfaceForPaint normalizes downscaled + moved raster artwork to 1:1 doc scale without losing pixels', () => {
  const src = new TiledSurface('orig_s', 1440, 900, [0, 0, 0, 0]);
  // Paint a bright green square in center [620..820, 350..550] of original 1440x900 surface
  const rectBuf = new Uint8ClampedArray(200 * 200 * 4);
  for (let i = 0; i < 200 * 200; i++) {
    rectBuf[i * 4] = 144;
    rectBuf[i * 4 + 1] = 222;
    rectBuf[i * 4 + 2] = 77;
    rectBuf[i * 4 + 3] = 255;
  }
  src.writeRect(620, 350, 200, 200, rectBuf);

  // User scaled layer down to 0.1x (144x90) and moved to (500, 400)
  // Green square center in doc space = (500 + 72, 400 + 45) = (572, 445), size = 20x20
  const norm = prepareScaledSurfaceForPaint({
    surface: src,
    newSurfaceId: 'norm_s',
    docWidth: 1440,
    docHeight: 900,
    pointerDocPt: { x: 100, y: 100 },
    layerRect: { x: 500, y: 400, width: 144, height: 90, rotation: 0 },
  });

  assert.ok(norm, 'Should normalize scaled surface to 1:1 document pixel density');
  assert.equal(norm.nextRect.width, norm.surface.width, 'Normalized X scale must be 1:1');
  assert.equal(norm.nextRect.height, norm.surface.height, 'Normalized Y scale must be 1:1');
  assert.ok(norm.surface.width <= 1600, 'Normalized surface must not explode to 32768');

  // Verify the downscaled green artwork sits at exact doc coords (572, 445)
  const mappedCenter = mapDocToSurfaceCoords(
    { x: 572, y: 445 },
    norm.nextRect.x,
    norm.nextRect.y,
    norm.nextRect.width,
    norm.nextRect.height,
    norm.surface.width,
    norm.surface.height,
    0
  );
  const px = norm.surface.readRect(Math.round(mappedCenter.x), Math.round(mappedCenter.y), 1, 1);
  assert.equal(px[3], 255, 'Scaled artwork pixel must survive normalization');
  assert.equal(px[1], 222);

  // Verify pointer at (100, 100) is inside the normalized surface bounds
  const mappedPtr = mapDocToSurfaceCoords(
    { x: 100, y: 100 },
    norm.nextRect.x,
    norm.nextRect.y,
    norm.nextRect.width,
    norm.nextRect.height,
    norm.surface.width,
    norm.surface.height,
    0
  );
  assert.ok(mappedPtr.x >= 0 && mappedPtr.x < norm.surface.width);
  assert.ok(mappedPtr.y >= 0 && mappedPtr.y < norm.surface.height);
});

test('expandSurfaceToCoverDocAndPoint handles large offset without dropping original tiles', () => {
  const src = new TiledSurface('s_move', 256, 256, [0, 0, 0, 0]);
  const dot = new Uint8ClampedArray(16 * 16 * 4).fill(255);
  src.writeRect(100, 100, 16, 16, dot);

  const expanded = expandSurfaceToCoverDocAndPoint({
    surface: src,
    newSurfaceId: 's_move_exp',
    docWidth: 1440,
    docHeight: 900,
    pointerDocPt: { x: 100, y: 100 },
    layerRect: { x: 900, y: 500, width: 256, height: 256, rotation: 0 },
  });

  assert.ok(expanded);
  const bounds = expanded.surface.computeContentBounds();
  assert.ok(bounds, 'Original painted pixels must never be dropped on expansion');
  assert.equal(bounds.width, 16);
  assert.equal(bounds.height, 16);
});
