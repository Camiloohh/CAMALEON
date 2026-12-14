import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFittedLayerPlacement,
  computeRasterElementOrientedBox,
  computeRasterLayerUpdateForBoxScale,
  computeRasterLayerUpdateForRotation,
  isRasterBackedLayer,
} from './rasterBounds';
import {
  calculateJointBoundingBox,
  getElementRotatedCorners,
  rotatePoint,
} from './jointBoundingBox';

test('computeRasterElementOrientedBox returns null for empty transparent raster layers', () => {
  const res = computeRasterElementOrientedBox({
    layerX: 0,
    layerY: 0,
    layerW: 1440,
    layerH: 900,
    rotation: 0,
    surfW: 1440,
    surfH: 900,
    contentBounds: null,
  });
  assert.equal(res, null);
});

test('computeRasterElementOrientedBox matches WebGL2 full-layer-center rotation in world space', () => {
  // 1440x900 layer at (0,0) rotated 90 deg around (720,450), containing a stroke at (100,100,200,100)
  // Unrotated tight center is (200, 150). Offset from (720, 450) is (-520, -300).
  // After +90 deg rotation around (720, 450): worldCx = 720 - (-300) = 1020, worldCy = 450 + (-520) = -70.
  const oriented = computeRasterElementOrientedBox({
    layerX: 0,
    layerY: 0,
    layerW: 1440,
    layerH: 900,
    rotation: 90,
    surfW: 1440,
    surfH: 900,
    contentBounds: { x: 100, y: 100, width: 200, height: 100 },
  });
  assert.ok(oriented);
  assert.equal(oriented.width, 200);
  assert.equal(oriented.height, 100);
  assert.equal(oriented.rotation, 90);
  assert.ok(Math.abs((oriented.x + oriented.width / 2) - 1020) < 1e-6);
  assert.ok(Math.abs((oriented.y + oriented.height / 2) - -70) < 1e-6);

  // Verify rotated world corners enclose exact WebGL2 pixel corners
  const corners = getElementRotatedCorners(oriented);
  const minX = Math.min(...corners.map(c => c.x));
  const maxX = Math.max(...corners.map(c => c.x));
  const minY = Math.min(...corners.map(c => c.y));
  const maxY = Math.max(...corners.map(c => c.y));
  // 200x100 rotated 90 deg becomes 100w x 200h centered at (1020, -70)
  assert.ok(Math.abs(minX - 970) < 1e-6);
  assert.ok(Math.abs(maxX - 1070) < 1e-6);
  assert.ok(Math.abs(minY - -170) < 1e-6);
  assert.ok(Math.abs(maxY - 30) < 1e-6);
});

test('multi-layer joint bounding box tightly wraps rotated + scaled raster layers', () => {
  const layerA = computeRasterElementOrientedBox({
    layerX: 0,
    layerY: 0,
    layerW: 1440,
    layerH: 900,
    rotation: 90,
    surfW: 1440,
    surfH: 900,
    contentBounds: { x: 620, y: 350, width: 200, height: 100 },
  })!;
  // Centered at (720, 400), rotated 90 deg around (720, 450) -> worldCenter = (770, 450), size 100w x 200h -> [720..820, 350..550]
  const layerB = computeRasterElementOrientedBox({
    layerX: 100,
    layerY: 100,
    layerW: 500,
    layerH: 500,
    rotation: 0,
    surfW: 1000,
    surfH: 1000, // 0.5x scale
    contentBounds: { x: 200, y: 200, width: 200, height: 200 },
  })!;
  // layerB visible tight rect: (100 + 100, 100 + 100) = (200, 200) to (300, 300)

  const joint = calculateJointBoundingBox([
    { id: 'la', layerId: 'la', type: 'raster', x: layerA.x, y: layerA.y, width: layerA.width, height: layerA.height, rotation: layerA.rotation },
    { id: 'lb', layerId: 'lb', type: 'raster', x: layerB.x, y: layerB.y, width: layerB.width, height: layerB.height, rotation: layerB.rotation },
  ]);
  assert.ok(joint);
  assert.equal(joint.isMulti, true);
  assert.ok(Math.abs(joint.x - 200) < 1e-6);
  assert.ok(Math.abs(joint.y - 200) < 1e-6);
  assert.ok(Math.abs(joint.width - (820 - 200)) < 1e-6);
  assert.ok(Math.abs(joint.height - (550 - 200)) < 1e-6);
});

test('computeRasterLayerUpdateForRotation keeps visible blob anchored to crosshair pivot', () => {
  // Blob painted at (100..200, 100..200) on a 1440x900 layer at (0,0)
  const oriented = computeRasterElementOrientedBox({
    layerX: 0,
    layerY: 0,
    layerW: 1440,
    layerH: 900,
    rotation: 0,
    surfW: 1440,
    surfH: 900,
    contentBounds: { x: 100, y: 100, width: 100, height: 100 },
  })!;
  const pivotX = oriented.x + oriented.width / 2; // 150
  const pivotY = oriented.y + oriented.height / 2; // 150

  const updated = computeRasterLayerUpdateForRotation({
    origLayerX: 0,
    origLayerY: 0,
    fullW: 1440,
    fullH: 900,
    origRot: 0,
    pivotX,
    pivotY,
    angleDiff: 90,
  });

  // Check where visible content center ends up after rotation using the updated layer rect!
  const after = computeRasterElementOrientedBox({
    layerX: updated.x,
    layerY: updated.y,
    layerW: 1440,
    layerH: 900,
    rotation: updated.rotation,
    surfW: 1440,
    surfH: 900,
    contentBounds: { x: 100, y: 100, width: 100, height: 100 },
  })!;

  assert.equal(updated.rotation, 90);
  assert.ok(Math.abs((after.x + after.width / 2) - pivotX) < 1, 'Visible content center must stay on crosshair X');
  assert.ok(Math.abs((after.y + after.height / 2) - pivotY) < 1, 'Visible content center must stay on crosshair Y');
});

test('computeRasterLayerUpdateForBoxScale scales multi-layer raster artwork proportionally without drift', () => {
  const origJoint = { x: 100, y: 100, width: 400, height: 200 };
  const nextJoint = { x: 100, y: 100, width: 200, height: 100 }; // 0.5x around top-left (100, 100)

  const scaled = computeRasterLayerUpdateForBoxScale({
    origLayerX: 0,
    origLayerY: 0,
    origFullW: 1000,
    origFullH: 800,
    origJointBox: origJoint,
    nextJointBox: nextJoint,
  });

  assert.equal(scaled.width, 500);
  assert.equal(scaled.height, 400);
  assert.equal(scaled.x, 50);
  assert.equal(scaled.y, 50);

  // Verify a painted pixel originally at contentBounds (200, 200) -> (200 * 0.5 + 50, 200 * 0.5 + 50) = (150, 150)
  // Expects mapping relative to (100,100): (100 + (200-100)*0.5) = 150!
  const mappedPxX = scaled.x + 200 * (scaled.width / 1000);
  const mappedPxY = scaled.y + 200 * (scaled.height / 800);
  assert.equal(mappedPxX, 150);
  assert.equal(mappedPxY, 150);
  const p = rotatePoint(150, 150, 150, 150, 0);
  assert.equal(p.x, 150);
});

test('isRasterBackedLayer recognizes raster layers and raster-backed smart objects while excluding vector/SVG smart objects', () => {
  assert.equal(isRasterBackedLayer({ type: 'raster' }), true);
  assert.equal(
    isRasterBackedLayer({
      type: 'smart_object',
      surfaceId: 'surf_1',
      smartObjectData: { originalType: 'raster', originalObjects: [] },
    }),
    true
  );
  assert.equal(
    isRasterBackedLayer({
      type: 'smart_object',
      imageDataUrl: 'data:image/png;base64,abc',
      smartObjectData: { originalType: 'raster' },
    }),
    true
  );
  assert.equal(
    isRasterBackedLayer({
      type: 'smart_object',
      objects: [{ id: 'v1', type: 'shape', x: 0, y: 0, width: 10, height: 10, rotation: 0, fill: '#fff', stroke: 'none', strokeWidth: 0, opacity: 1 }],
      smartObjectData: { originalType: 'shape' },
    }),
    false
  );
  assert.equal(
    isRasterBackedLayer({
      type: 'smart_object',
      svgDataUrl: 'data:image/svg+xml;utf8,<svg/>',
      smartObjectData: { originalType: 'vector' },
    }),
    false
  );
  assert.equal(isRasterBackedLayer({ type: 'vector' }), false);
});

test('computeFittedLayerPlacement auto-fits matching aspect-ratio images to full canvas and fits mismatched large photos inside 85%', async () => {
  const { hasSameAspectRatio } = await import('./rasterBounds');
  assert.equal(hasSameAspectRatio(3840, 2160, 1920, 1080), true);
  assert.equal(hasSameAspectRatio(1280, 720, 1920, 1080), true);
  assert.equal(hasSameAspectRatio(960, 600, 1440, 900), true);
  assert.equal(hasSameAspectRatio(4000, 3000, 1920, 1080), false);

  // Same 16:9 aspect ratio (4K into 1080p) -> auto-fits edge-to-edge while preserving 4K native dims
  const sameRatioLarge = computeFittedLayerPlacement(3840, 2160, 1920, 1080);
  assert.deepEqual(sameRatioLarge, {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    nativeWidth: 3840,
    nativeHeight: 2160,
  });

  // Same 16:9 aspect ratio (smaller 720p into 1080p) -> auto-fits edge-to-edge
  const sameRatioSmall = computeFittedLayerPlacement(1280, 720, 1920, 1080);
  assert.deepEqual(sameRatioSmall, {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    nativeWidth: 1280,
    nativeHeight: 720,
  });

  // Different aspect ratio (4:3 large photo into 16:9 doc) -> fits proportionally inside 85%
  const mismatchFit = computeFittedLayerPlacement(4000, 3000, 1920, 1080);
  assert.equal(mismatchFit.nativeWidth, 4000);
  assert.equal(mismatchFit.nativeHeight, 3000);
  assert.equal(mismatchFit.height, 918); // 1080 * 0.85
  assert.equal(mismatchFit.width, 1224); // 918 * (4/3)
  assert.equal(mismatchFit.x, 348);
  assert.equal(mismatchFit.y, 81);

  const smallFit = computeFittedLayerPlacement(400, 300, 1920, 1080);
  assert.equal(smallFit.nativeWidth, 400);
  assert.equal(smallFit.nativeHeight, 300);
  assert.equal(smallFit.width, 400);
  assert.equal(smallFit.height, 300);
});

test('computeRasterLayerUpdateForBoxScale scales rotated off-center raster content while pinning opposite world corner', async () => {
  const { computeRotatedScaledBox } = await import('./jointBoundingBox');
  const origFull = { layerX: 0, layerY: 0, layerW: 1000, layerH: 800, rotation: 45 };
  const contentBounds = { x: 100, y: 100, width: 200, height: 100 };

  const origOriented = computeRasterElementOrientedBox({
    ...origFull,
    surfW: 1000,
    surfH: 800,
    contentBounds,
  })!;
  const origNW = getElementRotatedCorners(origOriented)[0];

  const nextBox = computeRotatedScaledBox({
    origX: origOriented.x,
    origY: origOriented.y,
    origW: origOriented.width,
    origH: origOriented.height,
    rotation: 45,
    handle: 'se',
    dx: 40,
    dy: 40,
    isShift: false,
    isAlt: false,
  });

  const updatedLayer = computeRasterLayerUpdateForBoxScale({
    origLayerX: origFull.layerX,
    origLayerY: origFull.layerY,
    origFullW: origFull.layerW,
    origFullH: origFull.layerH,
    origJointBox: origOriented,
    nextJointBox: nextBox,
    rotation: 45,
  });

  const recomputedOriented = computeRasterElementOrientedBox({
    layerX: updatedLayer.x,
    layerY: updatedLayer.y,
    layerW: updatedLayer.width,
    layerH: updatedLayer.height,
    rotation: 45,
    surfW: 1000,
    surfH: 800,
    contentBounds,
  })!;
  const newNW = getElementRotatedCorners(recomputedOriented)[0];
  assert.ok(
    Math.hypot(newNW.x - origNW.x, newNW.y - origNW.y) <= 1.5,
    `Tight rotated raster NW anchor drifted: (${newNW.x},${newNW.y}) vs (${origNW.x},${origNW.y})`
  );
});

test('buildImportedImageSmartObjectLayer always builds a Smart Object preserving full native pixel metadata', async () => {
  const { buildImportedImageSmartObjectLayer } = await import('./rasterBounds');
  const layer = buildImportedImageSmartObjectLayer({
    id: 'layer_img_1',
    fileName: 'paisaje-4k.png',
    dataUrl: 'data:image/png;base64,iVBOR',
    surfaceId: 'surf_1',
    thumbnailUrl: 'data:image/png;base64,thumb',
    nativeWidth: 4000,
    nativeHeight: 3000,
    docWidth: 1920,
    docHeight: 1080,
    contentBounds: { x: 0, y: 0, width: 4000, height: 3000 },
  });

  assert.equal(layer.type, 'smart_object');
  assert.equal(layer.name, 'paisaje-4k');
  assert.equal(layer.surfaceWidth, 4000);
  assert.equal(layer.surfaceHeight, 3000);
  assert.equal(layer.width, 1224);
  assert.equal(layer.height, 918);
  assert.equal(isRasterBackedLayer(layer), true);
  assert.deepEqual(layer.smartObjectData, {
    originalType: 'raster',
    originalImageDataUrl: 'data:image/png;base64,iVBOR',
    originalWidth: 4000,
    originalHeight: 3000,
  });
});

test('computeFittedLayerPlacement and buildImportedImageSmartObjectLayer place same-size and matching-aspect-ratio images at (0,0) covering full canvas', async () => {
  const { buildImportedImageSmartObjectLayer } = await import('./rasterBounds');
  const fit = computeFittedLayerPlacement(1920, 1080, 1920, 1080);
  assert.deepEqual(fit, {
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    nativeWidth: 1920,
    nativeHeight: 1080,
  });

  const layerExact = buildImportedImageSmartObjectLayer({
    id: 'layer_exact_1080p',
    fileName: 'fondo-exacto.png',
    dataUrl: 'data:image/png;base64,iVBOR',
    surfaceId: 'surf_exact',
    thumbnailUrl: 'data:image/png;base64,thumb',
    nativeWidth: 1920,
    nativeHeight: 1080,
    docWidth: 1920,
    docHeight: 1080,
    contentBounds: { x: 0, y: 0, width: 1920, height: 1080 },
  });

  assert.equal(layerExact.x, 0);
  assert.equal(layerExact.y, 0);
  assert.equal(layerExact.width, 1920);
  assert.equal(layerExact.height, 1080);

  const layerSameRatio4k = buildImportedImageSmartObjectLayer({
    id: 'layer_4k_ratio',
    fileName: 'fondo-4k.png',
    dataUrl: 'data:image/png;base64,iVBOR',
    surfaceId: 'surf_4k',
    thumbnailUrl: 'data:image/png;base64,thumb',
    nativeWidth: 3840,
    nativeHeight: 2160,
    docWidth: 1920,
    docHeight: 1080,
    contentBounds: { x: 0, y: 0, width: 3840, height: 2160 },
  });

  assert.equal(layerSameRatio4k.x, 0);
  assert.equal(layerSameRatio4k.y, 0);
  assert.equal(layerSameRatio4k.width, 1920);
  assert.equal(layerSameRatio4k.height, 1080);
  assert.equal(layerSameRatio4k.surfaceWidth, 3840);
  assert.equal(layerSameRatio4k.surfaceHeight, 2160);
});

test('trimRgbaToTightBounds crops transparent padding around rasterized pixels tightly', async () => {
  const { trimRgbaToTightBounds } = await import('./rasterBounds');
  const w = 100;
  const h = 80;
  const buf = new Uint8ClampedArray(w * h * 4);

  // Paint non-transparent pixels inside [30..49, 20..34] (20x15 box)
  for (let y = 20; y < 35; y++) {
    for (let x = 30; x < 50; x++) {
      const i = (y * w + x) * 4;
      buf[i] = 255;
      buf[i + 1] = 120;
      buf[i + 2] = 40;
      buf[i + 3] = 200;
    }
  }
  // Include a faint anti-aliased edge pixel at (29, 20) with alpha = 1
  const edge = (20 * w + 29) * 4;
  buf[edge] = 255;
  buf[edge + 3] = 1;

  const trimmed = trimRgbaToTightBounds(buf, w, h, 0);
  assert.ok(trimmed);
  assert.deepEqual(trimmed.bounds, { x: 29, y: 20, width: 21, height: 15 });
  assert.equal(trimmed.croppedRgba.length, 21 * 15 * 4);
  assert.equal(trimmed.croppedRgba[3], 1); // top-left pixel is the faint AA pixel at (29, 20)
  assert.equal(trimmed.croppedRgba[4], 255); // next pixel right is (30, 20)

  // Completely transparent buffer returns null
  const empty = trimRgbaToTightBounds(new Uint8ClampedArray(w * h * 4), w, h, 0);
  assert.equal(empty, null);
});



