import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGradientToSurfaceWithDelta,
  applyMidpointBias,
  buildGradientLutRgba,
  createDefaultGradientData,
  evaluateGradientAtNormalizedT,
  evaluateGradientShapeAtPoint,
  interleavedGradientNoise,
  offsetGradientData,
  quantizeBandedT,
  renderGradientBandToRgba,
  scaleGradientData,
  transformGradientDataForBox,
  transformGradientDataForDocumentOp,
} from './gradientEngine';
import {
  addCustomGradientPreset,
  BUILTIN_GRADIENT_PRESETS,
  deleteCustomGradientPreset,
  duplicateGradientPreset,
  loadCustomGradientPresets,
  renameCustomGradientPreset,
  saveCustomGradientPresets,
} from './gradientPresets';
import { TiledSurface } from '../engine/TiledSurface';
import type { GradientLayerData } from '../types/gradient';

test('OKLab interpolation avoids muddy gray between red and green compared to linear sRGB', () => {
  const base = {
    colorStops: [
      { id: 'c1', color: '#ff0000', position: 0, midpoint: 50 },
      { id: 'c2', color: '#00ff00', position: 100, midpoint: 50 },
    ],
    opacityStops: [
      { id: 'o1', opacity: 100, position: 0 },
      { id: 'o2', opacity: 100, position: 100 },
    ],
    reverse: false,
  };

  const [rRgb, gRgb] = evaluateGradientAtNormalizedT({ ...base, interpolation: 'rgb' }, 0.5);
  const [rLab, gLab] = evaluateGradientAtNormalizedT({ ...base, interpolation: 'oklab' }, 0.5);

  // sRGB mid between #ff0000 and #00ff00 is strictly (0.5, 0.5, 0)
  assert.ok(Math.abs(rRgb - 0.5) < 0.02);
  assert.ok(Math.abs(gRgb - 0.5) < 0.02);
  // OKLab stays perceptually brighter/yellowish-amber in the middle (> 0.65 red & green)
  assert.ok(rLab > 0.65 && gLab > 0.65, `Expected brighter OKLab midpoint, got (${rLab}, ${gLab})`);
});

test('applyMidpointBias shifts 50% transition to specified midpoint percentage', () => {
  assert.ok(Math.abs(applyMidpointBias(0.5, 50) - 0.5) < 1e-4);
  assert.ok(Math.abs(applyMidpointBias(0.25, 25) - 0.5) < 1e-4);
  assert.ok(Math.abs(applyMidpointBias(0.8, 80) - 0.5) < 1e-4);
});

test('independent opacity stops interpolate 0%..100% independently of color stops', () => {
  const lut = buildGradientLutRgba({
    colorStops: [
      { id: 'c1', color: '#ffffff', position: 0, midpoint: 50 },
      { id: 'c2', color: '#000000', position: 100, midpoint: 50 },
    ],
    opacityStops: [
      { id: 'o1', opacity: 0, position: 0 },
      { id: 'o2', opacity: 100, position: 50 },
      { id: 'o3', opacity: 20, position: 100 },
    ],
    interpolation: 'rgb',
    reverse: false,
  });

  assert.equal(lut[3], 0); // 0%
  assert.ok(lut[128 * 4 + 3] >= 250); // ~50% -> 100% alpha
  assert.ok(Math.abs(lut[255 * 4 + 3] - Math.round(0.2 * 255)) <= 2); // 100% -> 20% alpha
});

test('quantizeBandedT preserves endpoints and hard vs soft transitions', () => {
  assert.equal(quantizeBandedT(0.01, 5, 100), 0);
  assert.equal(quantizeBandedT(0.99, 5, 100), 1);
  // In middle of band 2 (t = 0.5 -> scaled = 2.5, idx = 2 of 0..4 => 2/4 = 0.5)
  assert.ok(Math.abs(quantizeBandedT(0.5, 5, 100) - 0.5) < 1e-4);
  // Soft hardness produces intermediate value near boundary (t = 0.2 -> band 0->1 border)
  const hardBoundary = quantizeBandedT(0.195, 5, 100);
  const softBoundary = quantizeBandedT(0.195, 5, 20);
  assert.equal(hardBoundary, 0);
  assert.ok(softBoundary > 0.01 && softBoundary < 0.25);
});

test('all 8 gradient shapes evaluate true geometric contours and clipToShape transparency', () => {
  const makeShape = (shape: GradientLayerData['shape'], clipToShape = true): GradientLayerData => ({
    ...createDefaultGradientData(400, 400),
    shape,
    clipToShape,
    centerX: 200,
    centerY: 200,
    endX: 300,
    endY: 200,
    angle: 0,
    scale: 100,
    aspectRatio: 1,
    starPoints: 5,
    starInnerRatio: 0.45,
    rectCornerRadius: 20,
  });

  // 1. Linear: t=0 at centerX=200, t=1 at endX=300, clipped outside
  const lin = makeShape('linear', true);
  assert.ok(Math.abs(evaluateGradientShapeAtPoint(200, 200, lin).t - 0) < 1e-4);
  assert.ok(Math.abs(evaluateGradientShapeAtPoint(300, 200, lin).t - 1) < 1e-4);
  assert.equal(evaluateGradientShapeAtPoint(350, 200, lin).shapeMaskAlpha, 0);

  // 2. Reflected: symmetric across x=200
  const ref = makeShape('reflected', false);
  assert.ok(
    Math.abs(
      evaluateGradientShapeAtPoint(150, 200, ref).t -
        evaluateGradientShapeAtPoint(250, 200, ref).t
    ) < 1e-4
  );

  // 3. Radial: center=0, edge=1
  const rad = makeShape('radial', true);
  assert.equal(evaluateGradientShapeAtPoint(200, 200, rad).t, 0);
  assert.ok(Math.abs(evaluateGradientShapeAtPoint(300, 200, rad).t - 1) < 1e-4);
  assert.equal(evaluateGradientShapeAtPoint(320, 200, rad).shapeMaskAlpha, 0);

  // 4. Angular: sweeps 0 -> 1 around center
  const ang = makeShape('angular', true);
  const a0 = evaluateGradientShapeAtPoint(250, 200, ang).t;
  const a90 = evaluateGradientShapeAtPoint(200, 250, ang).t;
  const a180 = evaluateGradientShapeAtPoint(150, 200, ang).t;
  assert.ok(a0 < a90 && a90 < a180);

  // 5. Diamond: L1 metric |px|+|py| => at (250, 250) t = 0.5 + 0.5 = 1.0 (not 0.707 as circle)
  const dia = makeShape('diamond', true);
  assert.ok(Math.abs(evaluateGradientShapeAtPoint(250, 250, dia).t - 1.0) < 1e-4);

  // 6. Star: outer tip vs valley (valley at radius 0.45 is closer to boundary than outer tip at radius 1.0)
  const star = makeShape('star', true);
  const tipSample = evaluateGradientShapeAtPoint(200, 100, star); // top star tip (dx=0, dy=-100 -> r=1.0)
  assert.ok(Math.abs(tipSample.t - 1.0) < 0.05, `Expected star tip t~1, got ${tipSample.t}`);
  // At diagonal point (255, 200) between rays (not a tip), star indents inward -> t > 0.55
  const valleySample = evaluateGradientShapeAtPoint(255, 200, star);
  assert.ok(valleySample.t > 0.65, `Expected star valley to reach boundary sooner than circle, got ${valleySample.t}`);

  // 7. Heart: center is 0, outside corner is clipped transparent
  const heart = makeShape('heart', true);
  assert.ok(evaluateGradientShapeAtPoint(200, 200, heart).t < 0.05);
  assert.equal(evaluateGradientShapeAtPoint(200, 200, heart).shapeMaskAlpha, 1);
  assert.equal(evaluateGradientShapeAtPoint(50, 50, heart).shapeMaskAlpha, 0);

  // 8. Rectangular: edge points hit t=1 while corners inside rounded box clip properly
  const rect = makeShape('rectangular', true);
  assert.equal(evaluateGradientShapeAtPoint(200, 200, rect).t, 0);
  assert.ok(Math.abs(evaluateGradientShapeAtPoint(300, 200, rect).t - 1.0) < 1e-4);
  // Corner at (300, 300) is rounded away when rectCornerRadius = 20
  assert.equal(evaluateGradientShapeAtPoint(300, 300, rect).shapeMaskAlpha, 0);
});

test('renderGradientBandToRgba and interleavedGradientNoise produce deterministic valid output', () => {
  const n1 = interleavedGradientNoise(12, 34);
  const n2 = interleavedGradientNoise(12, 34);
  assert.equal(n1, n2);
  assert.ok(n1 >= -0.5 && n1 <= 0.5);

  const data = createDefaultGradientData(100, 100);
  const buf = new Uint8ClampedArray(100 * 20 * 4);
  renderGradientBandToRgba(buf, 100, 40, 20, data);
  assert.ok(buf[3] > 0);
});

test('applyGradientToSurfaceWithDelta supports grayscale masks, active selections, and Undo/Redo', () => {
  const maskSurf = new TiledSurface('mask_test', 64, 64, [255, 255, 255, 255]);
  const selSurf = new TiledSurface('sel_test', 64, 64, [0, 0, 0, 0]);
  // Select only right half (x >= 32)
  selSurf.fillSolidWithDelta([255, 255, 255, 255], { x: 32, y: 0, width: 32, height: 64 });

  const data: GradientLayerData = {
    ...createDefaultGradientData(64, 64),
    centerX: 0,
    centerY: 32,
    endX: 64,
    endY: 32,
    dithering: false,
    colorStops: [
      { id: 'c1', color: '#ff0000', position: 0, midpoint: 50 }, // vivid red
      { id: 'c2', color: '#0000ff', position: 100, midpoint: 50 },
    ],
  };

  const delta = applyGradientToSurfaceWithDelta(maskSurf, data, {
    targetRect: { x: 0, y: 0, width: 64, height: 64 },
    globalOpacity: 1,
    blendMode: 'normal',
    isMask: true,
    selectionSurface: selSurf,
    docWidth: 64,
    docHeight: 64,
  });

  // Left half (unselected) stayed pure white (255,255,255)
  const leftPx = maskSurf.readRect(10, 32, 1, 1);
  assert.deepEqual(Array.from(leftPx), [255, 255, 255, 255]);

  // Right half (selected) became strictly grayscale (R === G === B) and darker than 255
  const rightPx = maskSurf.readRect(60, 32, 1, 1);
  assert.equal(rightPx[0], rightPx[1]);
  assert.equal(rightPx[1], rightPx[2]);
  assert.equal(rightPx[3], 255);
  assert.ok(rightPx[0] < 100);

  // Undo restores white, Redo reapplies gradient
  maskSurf.applyDeltaBackward(delta);
  assert.deepEqual(Array.from(maskSurf.readRect(60, 32, 1, 1)), [255, 255, 255, 255]);
  maskSurf.applyDeltaForward(delta);
  assert.deepEqual(Array.from(maskSurf.readRect(60, 32, 1, 1)), Array.from(rightPx));
});

test('custom gradient preset CRUD (save, rename, duplicate, delete) works and persists', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const baseData = createDefaultGradientData(800, 600);
  const { presets: p1, created } = addCustomGradientPreset([], 'Mi Dorado', baseData);
  assert.equal(p1.length, 1);
  assert.equal(p1[0].name, 'Mi Dorado');

  const p2 = renameCustomGradientPreset(p1, created.id, 'Dorado Pro');
  assert.equal(p2[0].name, 'Dorado Pro');

  const { presets: p3, created: dup } = duplicateGradientPreset(p2, p2[0]);
  assert.equal(p3.length, 2);
  assert.equal(dup.name, 'Dorado Pro (Copia)');

  saveCustomGradientPresets(p3, mockStorage);
  const loaded = loadCustomGradientPresets(mockStorage);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].name, 'Dorado Pro');

  // Cannot delete built-in preset
  const afterBuiltinDel = deleteCustomGradientPreset(BUILTIN_GRADIENT_PRESETS, BUILTIN_GRADIENT_PRESETS[0].id);
  assert.equal(afterBuiltinDel.length, BUILTIN_GRADIENT_PRESETS.length);

  // Can delete custom preset
  const afterCustomDel = deleteCustomGradientPreset(loaded, created.id);
  assert.equal(afterCustomDel.length, 1);
});

test('gradient geometry transform helpers scale, offset, rotate, and flip accurately', () => {
  const base: GradientLayerData = {
    ...createDefaultGradientData(200, 100),
    centerX: 40,
    centerY: 20,
    endX: 140,
    endY: 20,
    angle: 0,
  };

  const scaled = scaleGradientData(base, 2, 0.5);
  assert.equal(scaled.centerX, 80);
  assert.equal(scaled.centerY, 10);
  assert.equal(scaled.endX, 280);
  assert.equal(scaled.endY, 10);

  const offset = offsetGradientData(base, 15, -5);
  assert.equal(offset.centerX, 55);
  assert.equal(offset.centerY, 15);
  assert.equal(offset.endX, 155);

  const flippedH = transformGradientDataForDocumentOp(base, 200, 100, 'flip-h');
  assert.equal(flippedH.centerX, 160);
  assert.equal(flippedH.endX, 60);
  assert.equal(Math.abs(flippedH.angle), 180);

  const rotCw = transformGradientDataForDocumentOp(base, 200, 100, 'cw90');
  assert.equal(rotCw.centerX, 80);
  assert.equal(rotCw.centerY, 40);
  assert.equal(rotCw.endX, 80);
  assert.equal(rotCw.endY, 140);
  assert.equal(rotCw.angle, 90);

  const boxed = transformGradientDataForBox(
    base,
    { x: 0, y: 0, width: 200, height: 100, rotation: 0 },
    { x: 100, y: 50, width: 400, height: 200, rotation: 0 }
  );
  assert.equal(boxed.centerX, 180);
  assert.equal(boxed.centerY, 90);
  assert.equal(boxed.endX, 380);
});
