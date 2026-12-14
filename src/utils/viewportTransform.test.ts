import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAnchoredPan,
  computeVisibleDocAabb,
  docToScreen,
  normalizeViewAngle,
  screenToDoc,
} from './viewportTransform';

test('docToScreen and screenToDoc round-trip accurately across rotation, flip, zoom, and pan', () => {
  const cases = [
    { pan: { x: 120, y: 80 }, zoom: 1.5, rot: 0, flip: false },
    { pan: { x: 120, y: 80 }, zoom: 1.5, rot: 37.5, flip: false },
    { pan: { x: -40, y: 210 }, zoom: 0.75, rot: 0, flip: true },
    { pan: { x: 250, y: -100 }, zoom: 2.25, rot: -128, flip: true },
  ];

  const pt = { x: 432.7, y: 789.3 };
  for (const c of cases) {
    const s = docToScreen(pt, 1440, 900, c.pan, c.zoom, c.rot, c.flip);
    const back = screenToDoc(s, 1440, 900, c.pan, c.zoom, c.rot, c.flip);
    assert.ok(Math.abs(back.x - pt.x) < 1e-6, `x mismatch: ${back.x} vs ${pt.x}`);
    assert.ok(Math.abs(back.y - pt.y) < 1e-6, `y mismatch: ${back.y} vs ${pt.y}`);
  }
});

test('computeAnchoredPan preserves exact document point under pivot during rotation, zoom, and flip', () => {
  const docW = 1920;
  const docH = 1080;
  const pivot = { x: 640, y: 400 };
  const origPan = { x: -300, y: -120 };
  const origZoom = 2.0;

  const docAnchor = screenToDoc(pivot, docW, docH, origPan, origZoom, 15, false);
  const nextPan = computeAnchoredPan(docAnchor, pivot, docW, docH, 2.5, -53, true);
  const screenAfter = docToScreen(docAnchor, docW, docH, nextPan, 2.5, -53, true);

  assert.ok(Math.abs(screenAfter.x - pivot.x) < 1e-6);
  assert.ok(Math.abs(screenAfter.y - pivot.y) < 1e-6);
});

test('computeVisibleDocAabb encompasses visible rotated document region without returning null', () => {
  const aabb = computeVisibleDocAabb(1440, 900, 1000, 700, { x: 100, y: 50 }, 0.6, 45, true);
  assert.ok(aabb !== null);
  assert.ok(aabb!.w > 0 && aabb!.h > 0);
  assert.ok(aabb!.x >= 0 && aabb!.y >= 0);
  assert.ok(aabb!.x + aabb!.w <= 1440 && aabb!.y + aabb!.h <= 900);
});

test('normalizeViewAngle wraps angles into (-180, 180]', () => {
  assert.equal(normalizeViewAngle(360), 0);
  assert.equal(normalizeViewAngle(270), -90);
  assert.equal(normalizeViewAngle(-270), 90);
  assert.equal(normalizeViewAngle(180), 180);
});

test('computeWheelZoomFactor is smooth, reversible, and scales proportionally with wheel delta', async () => {
  const { computeWheelZoomFactor } = await import('./viewportTransform');
  const zoomIn = computeWheelZoomFactor(-100, 0);
  const zoomOut = computeWheelZoomFactor(100, 0);
  assert.ok(zoomIn > 1.1 && zoomIn < 1.15);
  assert.ok(Math.abs(zoomIn * zoomOut - 1) < 1e-12, 'Equal opposite deltas must invert identically without drift');

  const smallTrackpad = computeWheelZoomFactor(-6, 0);
  assert.ok(smallTrackpad > 1 && smallTrackpad < 1.02, 'Small trackpad delta must produce fluid fine zoom');
});

test('computeTransparencyGridMetrics scales checkerboard proportionally for 4K and 8K artboards', async () => {
  const { computeTransparencyGridMetrics } = await import('./viewportTransform');
  const hd = computeTransparencyGridMetrics(1280, 720);
  const uhd4k = computeTransparencyGridMetrics(3840, 2160);
  const uhd8k = computeTransparencyGridMetrics(7680, 4320);

  assert.equal(hd.tileSize % 2, 0);
  assert.equal(uhd4k.tileSize % 2, 0);
  assert.equal(uhd4k.halfSize * 2, uhd4k.tileSize);
  assert.ok(uhd4k.tileSize >= 72, `4K tileSize should scale up cleanly, got ${uhd4k.tileSize}`);
  assert.ok(uhd8k.tileSize >= uhd4k.tileSize);
  assert.ok(uhd4k.tileSize > hd.tileSize * 2);
});

test('computeAdaptiveSnapTolerance adapts cleanly on zoomed-out 4K canvases', async () => {
  const { computeAdaptiveSnapTolerance } = await import('./viewportTransform');
  assert.equal(computeAdaptiveSnapTolerance(8, 1), 8);
  assert.equal(computeAdaptiveSnapTolerance(8, 2), 8);
  assert.equal(computeAdaptiveSnapTolerance(8, 0.25), 32);
  assert.ok(computeAdaptiveSnapTolerance(8, 0.1) <= 48);
});

test('syncExternalViewportProp ignores self-emitted props and accepts genuine external changes', async () => {
  const { syncExternalViewportProp } = await import('./viewportTransform');
  const prevExternal = { current: 0 };
  const live = { current: 35 };
  const emitted = new Set<number>([35]);

  // Same external prop value as before (parent hasn't re-rendered with 35 yet): do NOT clobber live=35!
  assert.equal(syncExternalViewportProp(0, prevExternal, live, emitted), false);
  assert.equal(live.current, 35);

  // Parent re-renders with the echoed 35 that we emitted: consume from emitted set, keep live=35
  assert.equal(syncExternalViewportProp(35, prevExternal, live, emitted), false);
  assert.equal(live.current, 35);
  assert.equal(emitted.has(35), false);

  // External UI reset to 0 (e.g. "Reset View" button): must overwrite live ref
  assert.equal(syncExternalViewportProp(0, prevExternal, live, emitted), true);
  assert.equal(live.current, 0);
  assert.equal(prevExternal.current, 0);
});

test('computeTwoFingerPinchTransform scales, pans, rotates, and pins document midpoint accurately', async () => {
  const { computeTwoFingerPinchTransform, shouldUnlockPinchRotation } = await import(
    './viewportTransform'
  );
  const startP1 = { x: 300, y: 400 };
  const startP2 = { x: 500, y: 400 }; // span 200, midpoint (400, 400)
  // Double span -> 2x zoom, shift midpoint by (+50, -30), keep horizontal angle (no rotate)
  const curP1 = { x: 250, y: 370 };
  const curP2 = { x: 650, y: 370 }; // span 400, midpoint (450, 370)

  assert.equal(shouldUnlockPinchRotation(startP1, startP2, curP1, curP2), false);

  const docAnchor = screenToDoc({ x: 400, y: 400 }, 1920, 1080, { x: 40, y: 60 }, 1.0, 0, false);
  const res = computeTwoFingerPinchTransform({
    startP1,
    startP2,
    curP1,
    curP2,
    docW: 1920,
    docH: 1080,
    startPan: { x: 40, y: 60 },
    startZoom: 1.0,
    startRotationDeg: 0,
    viewFlipH: false,
    allowRotate: false,
  });

  assert.equal(res.zoom, 2.0);
  assert.equal(res.viewRotation, 0);
  const screenMidAfter = docToScreen(
    docAnchor,
    1920,
    1080,
    res.pan,
    res.zoom,
    res.viewRotation,
    false
  );
  assert.ok(Math.abs(screenMidAfter.x - 450) < 1e-4);
  assert.ok(Math.abs(screenMidAfter.y - 370) < 1e-4);

  // Rotate 90 degrees clockwise around midpoint
  const rotP1 = { x: 450, y: 270 };
  const rotP2 = { x: 450, y: 470 };
  assert.equal(shouldUnlockPinchRotation(startP1, startP2, rotP1, rotP2), true);

  const rotRes = computeTwoFingerPinchTransform({
    startP1,
    startP2,
    curP1: rotP1,
    curP2: rotP2,
    docW: 1920,
    docH: 1080,
    startPan: { x: 40, y: 60 },
    startZoom: 1.0,
    startRotationDeg: 0,
    viewFlipH: false,
    allowRotate: true,
  });
  assert.ok(Math.abs(rotRes.viewRotation - 90) < 1e-4);
  const screenAfterRot = docToScreen(
    docAnchor,
    1920,
    1080,
    rotRes.pan,
    rotRes.zoom,
    rotRes.viewRotation,
    false
  );
  assert.ok(Math.abs(screenAfterRot.x - 450) < 1e-4);
  assert.ok(Math.abs(screenAfterRot.y - 370) < 1e-4);
});


