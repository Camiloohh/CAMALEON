import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { TiledBrushSession, tiledFloodFill } from './tiledBrushRunner';

test('TiledBrushSession on 4K surface allocates only touched tiles and supports exact delta undo/redo', () => {
  const surf = new TiledSurface('raster_4k', 3840, 2160, [0, 0, 0, 0]);
  const session = new TiledBrushSession(surf, 'brush', [255, 64, 32], 0, 100);

  // Stamp straddling tile (0,0) and (1,0) around x=256, y=128
  session.stampAnalyticDab(256, 128, 40, 100, 0, 1, 100, 0.08, 'max');
  assert.equal(session.getTouchedTileCount(), 2);
  // Only 2 tiles allocated (not 135 tiles for 4K)
  assert.equal(surf.tiles.size, 2);
  assert.ok(session.getWorkingMemoryBytes() < 2 * 1024 * 1024, 'Stroke buffer must stay tiny (<2MB vs 132MB)');

  const centerPx = surf.readRect(256, 128, 1, 1);
  assert.equal(centerPx[0], 255);
  assert.equal(centerPx[1], 64);
  assert.equal(centerPx[2], 32);
  assert.equal(centerPx[3], 255);

  const commit = session.commit();
  assert.equal(commit.touchedTileKeys.length, 2);

  // Undo restores empty 0-tile state
  surf.applyDeltaBackward(commit.delta);
  assert.equal(surf.tiles.size, 0);
  assert.equal(surf.readRect(256, 128, 1, 1)[3], 0);

  // Redo restores painted pixels cleanly
  surf.applyDeltaForward(commit.delta);
  assert.equal(surf.tiles.size, 2);
  assert.equal(surf.readRect(256, 128, 1, 1)[0], 255);
});

test('TiledBrushSession in mask mode paints opaque grayscale values across tile borders', () => {
  const maskSurf = new TiledSurface('mask_4k', 3840, 2160, [255, 255, 255, 255]);
  const session = new TiledBrushSession(maskSurf, 'mask', [0, 0, 0], 0, 100);

  session.stampCapsulePolyline(
    [
      { x: 240, y: 240 },
      { x: 270, y: 270 },
    ],
    24,
    0,
    0,
    1
  );

  assert.equal(maskSurf.tiles.size, 4);
  const px = maskSurf.readRect(255, 255, 1, 1);
  assert.equal(px[0], 0);
  assert.equal(px[1], 0);
  assert.equal(px[2], 0);
  assert.equal(px[3], 255);

  const commit = session.commit();
  maskSurf.applyDeltaBackward(commit.delta);
  assert.equal(maskSurf.readRect(255, 255, 1, 1)[0], 255);
});

test('tiledFloodFill handles empty uniform 4K surface in O(1) and bounded sub-regions cleanly', () => {
  const surf = new TiledSurface('fill_4k', 3840, 2160, [0, 0, 0, 0]);
  const delta = tiledFloodFill(surf, 100, 100, { r: 10, g: 20, b: 30, a: 255 }, 32);
  assert.ok(delta);
  assert.equal(surf.tiles.size, 0);
  assert.deepEqual(Array.from(surf.readRect(3000, 1500, 1, 1)), [10, 20, 30, 255]);

  surf.applyDeltaBackward(delta);
  assert.deepEqual(Array.from(surf.readRect(3000, 1500, 1, 1)), [0, 0, 0, 0]);
});

test('TiledBrushSession beginFrameBatch defers tile compositing until flushFrameComposites with identical pixels', () => {
  const surfUnbatched = new TiledSurface('unbatched', 512, 512, [0, 0, 0, 0]);
  const s1 = new TiledBrushSession(surfUnbatched, 'brush', [120, 40, 220], 0, 80);
  s1.stampAnalyticDab(120, 120, 160, 0, 0, 1, 100, 0.08, 'source-over');
  s1.stampAnalyticDab(150, 130, 160, 0, 0, 1, 100, 0.08, 'source-over');
  s1.commit();

  const surfBatched = new TiledSurface('batched', 512, 512, [0, 0, 0, 0]);
  const s2 = new TiledBrushSession(surfBatched, 'brush', [120, 40, 220], 0, 80);
  s2.beginFrameBatch();
  s2.stampAnalyticDab(120, 120, 160, 0, 0, 1, 100, 0.08, 'source-over');
  s2.stampAnalyticDab(150, 130, 160, 0, 0, 1, 100, 0.08, 'source-over');
  assert.equal(surfBatched.dirtyGpuTiles.size, 0, 'Compositing must stay deferred inside frame batch');
  s2.flushFrameComposites();
  assert.ok(surfBatched.dirtyGpuTiles.size > 0, 'flushFrameComposites must mark touched tiles dirty');
  s2.commit();

  const pxA = surfUnbatched.readRect(0, 0, 300, 300);
  const pxB = surfBatched.readRect(0, 0, 300, 300);
  assert.deepEqual(pxA, pxB);
});

test('TiledBrushSession affine selection clipping matches exact rotated selection mask', () => {
  const layerSurf = new TiledSurface('layer', 300, 300, [0, 0, 0, 0]);
  const selSurf = new TiledSurface('sel', 300, 300, [255, 255, 255, 0]);
  selSurf.fillSolidWithDelta([255, 255, 255, 255], { x: 100, y: 100, width: 60, height: 60 });

  const session = new TiledBrushSession(layerSurf, 'brush', [255, 0, 0], 0, 100, {
    selSurface: selSurf,
    layerRect: { x: 10, y: 20, width: 300, height: 300, rotation: 30 },
    surfWidth: 300,
    surfHeight: 300,
  });

  session.stampAnalyticDab(130, 130, 180, 100, 0, 1, 100, 0.08, 'max');
  session.commit();

  // Far outside selection must remain untouched
  assert.equal(layerSurf.readRect(40, 40, 1, 1)[3], 0);
  // Selected pixels inside rotated mapping receive full paint
  const painted = layerSurf.readRect(120, 110, 1, 1);
  assert.equal(painted[0], 255);
  assert.equal(painted[3], 255);
});

test('TiledBrushSession brush & eraser inside antialiased selection preserve pure color RGB with zero gray border', async () => {
  const { rasterizePolygonSelection, applyAlphaPatchToSelectionWithDelta } = await import('./selectionEngine');
  const docW = 160;
  const docH = 160;
  const selSurf = new TiledSurface('sel_aa', docW, docH, [255, 255, 255, 0]);
  const circle = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    circle.push({ x: 80 + Math.cos(a) * 40, y: 80 + Math.sin(a) * 40 });
  }
  const patch = rasterizePolygonSelection(docW, docH, circle, true, 0)!;
  applyAlphaPatchToSelectionWithDelta(selSurf, patch.rect, patch.alpha, 'new');

  const clip = {
    selSurface: selSurf,
    layerRect: { x: 0, y: 0, width: docW, height: docH, rotation: 0 },
    surfWidth: docW,
    surfHeight: docH,
  };

  // 1. Paint pure WHITE onto transparent layer inside antialiased circle selection
  const whiteSurf = new TiledSurface('white_aa', docW, docH, [0, 0, 0, 0]);
  const whiteSess = new TiledBrushSession(whiteSurf, 'brush', [255, 255, 255], 255, 100, clip);
  whiteSess.stampAnalyticDab(80, 80, 120, 100, 0, 1, 100, 0.1, 'max');
  whiteSess.commit();

  const whiteRgba = whiteSurf.readRect(30, 30, 100, 100);
  let sawPartialWhite = false;
  for (let i = 0; i < whiteRgba.length; i += 4) {
    const a = whiteRgba[i + 3];
    if (a > 0 && a < 255) {
      sawPartialWhite = true;
      assert.equal(whiteRgba[i], 255, `White edge pixel dipped to R=${whiteRgba[i]} at a=${a}`);
      assert.equal(whiteRgba[i + 1], 255, `White edge pixel dipped to G=${whiteRgba[i + 1]} at a=${a}`);
      assert.equal(whiteRgba[i + 2], 255, `White edge pixel dipped to B=${whiteRgba[i + 2]} at a=${a}`);
      // Composited premultiplied over white background (#ffffff) must stay pure white (>=254)
      const premul = (whiteRgba[i] * a) / 255;
      const overWhite = Math.round(premul + 255 * (1 - a / 255));
      assert.ok(overWhite >= 254, `White-on-white boundary darkened to ${overWhite}`);
    }
  }
  assert.equal(sawPartialWhite, true, 'Expected anti-aliased boundary pixels');

  // 2. Paint pure RED onto transparent layer inside antialiased circle selection
  const redSurf = new TiledSurface('red_aa', docW, docH, [0, 0, 0, 0]);
  const redSess = new TiledBrushSession(redSurf, 'brush', [255, 0, 0], 255, 100, clip);
  redSess.stampAnalyticDab(80, 80, 120, 100, 0, 1, 100, 0.1, 'max');
  redSess.commit();

  const redRgba = redSurf.readRect(30, 30, 100, 100);
  for (let i = 0; i < redRgba.length; i += 4) {
    const a = redRgba[i + 3];
    if (a > 0 && a < 255) {
      assert.equal(redRgba[i], 255, `Red edge pixel darkened to R=${redRgba[i]} at a=${a}`);
      assert.equal(redRgba[i + 1], 0);
      assert.equal(redRgba[i + 2], 0);
    }
  }

  // 3. Erase inside antialiased circle on solid white layer preserves pure [255,255,255] straight RGB
  const eraseSurf = new TiledSurface('erase_aa', docW, docH, [255, 255, 255, 255]);
  const eraseSess = new TiledBrushSession(eraseSurf, 'eraser', [0, 0, 0], 0, 100, clip);
  eraseSess.stampAnalyticDab(80, 80, 120, 100, 0, 1, 100, 0.1, 'max');
  eraseSess.commit();

  const eraseRgba = eraseSurf.readRect(30, 30, 100, 100);
  let sawPartialErase = false;
  for (let i = 0; i < eraseRgba.length; i += 4) {
    const a = eraseRgba[i + 3];
    if (a > 0 && a < 255) {
      sawPartialErase = true;
      assert.equal(eraseRgba[i], 255, `Erased white edge darkened to R=${eraseRgba[i]} at a=${a}`);
      assert.equal(eraseRgba[i + 1], 255);
      assert.equal(eraseRgba[i + 2], 255);
    }
  }
  assert.equal(sawPartialErase, true);
});



test('a long diagonal on a 4096² layer only allocates tiles along the stroke', () => {
  const surface = new TiledSurface('diagonal', 4096, 4096);
  const session = new TiledBrushSession(surface, 'brush', [80, 90, 100], 0, 100);
  const points = Array.from({ length: 257 }, (_, i) => ({ x: i * 16, y: i * 16 }));
  session.stampCapsulePolyline(points, 24, 100, 0, 1);
  assert.ok(surface.tiles.size <= 46);
  assert.equal(surface.tiles.size, session.getTouchedTileCount());
  assert.equal(surface.readRect(2048, 2048, 1, 1)[3], 255);
  assert.equal(surface.readRect(12, 4000, 1, 1)[3], 0);
  const { delta } = session.commit();
  surface.applyDeltaBackward(delta);
  assert.equal(surface.tiles.size, 0);
  surface.applyDeltaForward(delta);
  assert.equal(surface.readRect(4095, 4095, 1, 1)[3], 255);
});
