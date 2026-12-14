import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMagneticEdgeMap,
  computeAutoAnchorIntervalPx,
  computeMagneticEdgeMapSignature,
  computeMagneticLiveWirePath,
  snapPointToStrongestEdge,
} from './magneticLasso';
import type { DocumentSettings, Layer } from '../types/editor';

function makeHighContrastScene(w: number, h: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      // Bright curved circle/square subject inside dark background:
      // Object occupies x in [40..120], y in [40..120]
      const inside = x >= 40 && x <= 120 && y >= 40 && y <= 120;
      const v = inside ? 245 : 20;
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
  }
  return rgba;
}

test('Magnetic Lasso snaps points and routes live-wire path along real high-contrast edge instead of straight diagonal', () => {
  const w = 160;
  const h = 160;
  const rgba = makeHighContrastScene(w, h);
  const edgeMap = buildMagneticEdgeMap(rgba, w, h);

  // Snap near corner edge (36, 40) -> should pull tightly toward x=40 border
  const snapped = snapPointToStrongestEdge(edgeMap, { x: 37, y: 55 }, 10, 25);
  assert.ok(Math.abs(snapped.x - 40) <= 1, `Expected snapped x near 40, got ${snapped.x}`);

  // Route from top-left corner (40, 40) to bottom-right corner (120, 120)
  // Notice a naive straight line goes diagonally through the interior (80, 80).
  // Genuine edge-following live-wire MUST hug the perimeter edges (either top+right at y=40/x=120 or left+bottom at x=40/y=120),
  // staying strictly near the edge instead of cutting through (80, 80)!
  const path = computeMagneticLiveWirePath(
    edgeMap,
    { x: 40, y: 40 },
    { x: 120, y: 120 },
    { detectionWidth: 95, contrastPct: 70 }
  );

  assert.ok(path.length >= 3);
  const touchesInteriorCenter = path.some(pt => Math.abs(pt.x - 80) < 10 && Math.abs(pt.y - 80) < 10);
  assert.equal(touchesInteriorCenter, false, 'Live-wire path should hug high-contrast perimeter edges rather than cutting diagonally through flat interior');

  const hugsEdge = path.every(
    pt =>
      Math.abs(pt.x - 40) <= 2 ||
      Math.abs(pt.x - 120) <= 2 ||
      Math.abs(pt.y - 40) <= 2 ||
      Math.abs(pt.y - 120) <= 2
  );
  assert.equal(hugsEdge, true, 'All live-wire points should stay within 2px of real contrast boundary');
});

test('computeAutoAnchorIntervalPx scales inversely with frequencyPct', () => {
  assert.equal(computeAutoAnchorIntervalPx(0), Infinity);
  assert.ok(computeAutoAnchorIntervalPx(90) < computeAutoAnchorIntervalPx(20));
});

test('computeMagneticEdgeMapSignature tracks visible layer/mask edits and ignores hidden layers', () => {
  const doc: Pick<DocumentSettings, 'width' | 'height' | 'backgroundColor' | 'colorSpace'> = {
    width: 1920,
    height: 1080,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };
  const makeLayer = (overrides: Partial<Layer> = {}): Layer => ({
    id: 'l1',
    name: 'Layer 1',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 100,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    surfaceId: 'surf_1',
    surfaceVersion: 1,
    ...overrides,
  });

  const baseLayers = [makeLayer(), makeLayer({ id: 'hidden', visible: false, surfaceVersion: 1 })];
  const baseSig = computeMagneticEdgeMapSignature(doc, baseLayers);

  // Hidden layer changes must NOT invalidate edge map signature
  const hiddenChangedSig = computeMagneticEdgeMapSignature(doc, [
    makeLayer(),
    makeLayer({ id: 'hidden', visible: false, surfaceVersion: 99, opacity: 12 }),
  ]);
  assert.equal(hiddenChangedSig, baseSig);

  // Visible layer surfaceVersion, opacity, or mask mutations MUST change signature
  assert.notEqual(
    computeMagneticEdgeMapSignature(doc, [makeLayer({ surfaceVersion: 2 })]),
    baseSig
  );
  assert.notEqual(
    computeMagneticEdgeMapSignature(doc, [makeLayer({ opacity: 60 })]),
    baseSig
  );
  assert.notEqual(
    computeMagneticEdgeMapSignature(doc, [
      makeLayer({
        mask: {
          id: 'm1',
          imageDataUrl: '',
          surfaceId: 'mask_1',
          surfaceVersion: 1,
          enabled: true,
          linked: true,
          density: 100,
          feather: 0,
          x: 0,
          y: 0,
          width: 1920,
          height: 1080,
        },
      }),
    ]),
    baseSig
  );
});
