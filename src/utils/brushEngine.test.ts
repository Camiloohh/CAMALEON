import test from 'node:test';
import assert from 'node:assert/strict';
import {
  smoothPointerPoint,
  computeDabSpacingPx,
  sampleQuadraticDabs,
  sampleQuadraticPolyline,
  mapDocToLayerCoords,
  evaluateHardnessAlpha,
  generateProceduralTipMask,
  resampleImageTipMask,
  stampAnalyticRoundDabIntoFloatBuffer,
  stampCapsulePolylineIntoFloatBuffer,
  stampDabIntoAlphaBuffer,
  compositeDirtyRect,
} from './brushEngine';
import { decodePackBits, parseAbrBuffer } from './abrParser';

test('smoothPointerPoint returns raw coordinates at 0% and dampens jumps at 100%', () => {
  const prev = { x: 10, y: 10 };
  const raw = { x: 110, y: 60 };

  const s0 = smoothPointerPoint(prev, raw, 0);
  assert.deepEqual(s0, raw);

  const s50 = smoothPointerPoint(prev, raw, 50);
  const s100 = smoothPointerPoint(prev, raw, 100);
  assert.ok(s50.x > prev.x && s50.x < raw.x);
  assert.ok(s100.x > prev.x && s100.x < s50.x);
});

test('sampleQuadraticDabs produces evenly spaced points along a curved path without gaps', () => {
  const p0 = { x: 0, y: 0 };
  const ctrl = { x: 50, y: 0 };
  const p2 = { x: 100, y: 100 };

  const step = computeDabSpacingPx(24, 0.08);
  const res = sampleQuadraticDabs(p0, ctrl, p2, step, 0);
  assert.ok(res.dabs.length > 20, `Expected smooth dense curve samples, got ${res.dabs.length}`);

  for (let i = 1; i < res.dabs.length; i++) {
    const dist = Math.hypot(res.dabs[i].x - res.dabs[i - 1].x, res.dabs[i].y - res.dabs[i - 1].y);
    assert.ok(dist <= step * 1.35, `Spacing gap too large: ${dist} > ${step * 1.35}`);
  }
});

test('evaluateHardnessAlpha produces extra-soft faded gradient at 0% hardness and sharp edge at 100%', () => {
  const softCenter = evaluateHardnessAlpha(0, 0, 20);
  const softMid = evaluateHardnessAlpha(0.5, 0, 20);
  const softOuter = evaluateHardnessAlpha(0.75, 0, 20);
  const softEdge = evaluateHardnessAlpha(0.95, 0, 20);

  assert.equal(softCenter, 1);
  assert.ok(softMid > 0.15 && softMid < 0.3, `Expected extra-soft mid falloff at 0%, got ${softMid}`);
  assert.ok(softOuter < 0.03, `Expected gently faded outer rim, got ${softOuter}`);
  assert.ok(softEdge >= 0 && softEdge < 0.005, `Expected near-zero soft edge, got ${softEdge}`);

  const hardMid = evaluateHardnessAlpha(0.7, 100, 20);
  const hardBoundary = evaluateHardnessAlpha(1.0, 100, 20);
  const hardOut = evaluateHardnessAlpha(1.06, 100, 20);
  assert.equal(hardMid, 1);
  assert.ok(Math.abs(hardBoundary - 0.5) < 0.02, `Expected 0.5 centered AA at rNorm=1.0, got ${hardBoundary}`);
  assert.equal(hardOut, 0);
});

test('generateProceduralTipMask creates valid non-empty masks for all built-in tip types', () => {
  const types = ['round', 'chalk', 'watercolor', 'bristle', 'calligraphy', 'splatter', 'stipple'] as const;
  for (const tipType of types) {
    const tip = generateProceduralTipMask(32, 60, tipType, 15, tipType === 'calligraphy' ? 0.3 : 1, 0.5);
    assert.ok(tip.width >= 31 && tip.height >= 31);
    let nonZero = 0;
    for (let i = 0; i < tip.alpha.length; i++) {
      if (tip.alpha[i] > 0) nonZero++;
    }
    assert.ok(nonZero > 10, `Expected non-empty alpha mask for ${tipType}`);
  }
});

test('brush and eraser obey strict stroke opacity ceiling without overlap buildup at Flow=100%', () => {
  const w = 60;
  const h = 60;
  const baseData = new Uint8ClampedArray(w * h * 4);
  // Fill base canvas with opaque white
  for (let i = 0; i < w * h; i++) {
    baseData[i * 4] = 255;
    baseData[i * 4 + 1] = 255;
    baseData[i * 4 + 2] = 255;
    baseData[i * 4 + 3] = 255;
  }

  const tip = generateProceduralTipMask(20, 100, 'round');
  const strokeAlpha = new Uint8ClampedArray(w * h);

  // Stamp overlapping dabs densely across center (20..40) at Flow = 100%
  for (let x = 20; x <= 40; x += 2) {
    stampDabIntoAlphaBuffer(strokeAlpha, w, h, x, 30, tip, 100, 0.1);
  }

  // Test 1: Brush at Opacity = 50% painting black onto white -> uniform ~128 gray, NEVER 0 black
  const brushOut = new Uint8ClampedArray(baseData);
  compositeDirtyRect(
    baseData,
    strokeAlpha,
    brushOut,
    { x: 0, y: 0, width: w, height: h },
    w,
    'brush',
    [0, 0, 0],
    50
  );

  const c1 = brushOut[(30 * w + 25) * 4]; // red channel at overlap 1
  const c2 = brushOut[(30 * w + 32) * 4]; // red channel at overlap 2
  assert.ok(Math.abs(c1 - 128) <= 2, `Expected uniform ~128 gray at 50% opacity, got ${c1}`);
  assert.equal(c1, c2, 'Overlapping dabs must have identical opacity without seam artifacts');

  // Test 2: Eraser at Opacity = 40% erasing opaque white -> uniform alpha ~153 (255 * 0.6)
  const eraserOut = new Uint8ClampedArray(baseData);
  compositeDirtyRect(
    baseData,
    strokeAlpha,
    eraserOut,
    { x: 0, y: 0, width: w, height: h },
    w,
    'eraser',
    [0, 0, 0],
    40
  );
  const a1 = eraserOut[(30 * w + 25) * 4 + 3];
  const a2 = eraserOut[(30 * w + 32) * 4 + 3];
  assert.ok(Math.abs(a1 - 153) <= 2, `Expected erased alpha ~153 at 40% opacity, got ${a1}`);
  assert.equal(a1, a2, 'Overlapping eraser dabs must not double-erase within one stroke');
});

test('low Flow builds up density gradually across overlapping passes while remaining capped by Opacity', () => {
  const w = 40;
  const h = 40;
  const tip = generateProceduralTipMask(16, 100, 'round');
  const strokeAlpha = new Uint8ClampedArray(w * h);

  stampDabIntoAlphaBuffer(strokeAlpha, w, h, 20, 20, tip, 25, 0.12);
  const after1 = strokeAlpha[20 * w + 20];
  stampDabIntoAlphaBuffer(strokeAlpha, w, h, 20, 20, tip, 25, 0.12);
  const after2 = strokeAlpha[20 * w + 20];

  assert.ok(after1 > 40 && after1 < 90, `Expected partial flow alpha after 1 dab, got ${after1}`);
  assert.ok(after2 > after1 && after2 < 160, `Expected buildup after 2nd pass, got ${after2}`);
});

test('mapDocToLayerCoords accounts for layer offset and rotation accurately', () => {
  // Layer 100x100 at (50, 50) rotated 90 degrees clockwise -> center is (100, 100)
  // Document point (120, 100) is +20 right of center in screen space, which is -20 up (local y=30, x=50)
  const pt = mapDocToLayerCoords({ x: 120, y: 100 }, 50, 50, 100, 100, 90);
  assert.ok(Math.abs(pt.x - 50) < 0.01);
  assert.ok(Math.abs(pt.y - 30) < 0.01);
});

test('resampleImageTipMask scales custom image alpha cleanly', () => {
  const srcAlpha = new Uint8ClampedArray(4 * 4).fill(200);
  const resampled = resampleImageTipMask({ width: 4, height: 4, alpha: srcAlpha }, 16, 100, 0, 1);
  assert.equal(resampled.width, 16);
  assert.ok(resampled.alpha[8 * 16 + 8] >= 195);
});

test('decodePackBits and parseAbrBuffer v1 decode sampled brush masks cleanly', () => {
  // Test PackBits: repeat 0xAA 4 times (-3 -> 4 bytes), literal 2 bytes (1 -> 0x11, 0x22)
  const rle = new Uint8Array([256 - 3, 0xaa, 1, 0x11, 0x22]);
  const decoded = decodePackBits(new DataView(rle.buffer), 0, rle.length, 6);
  assert.deepEqual(Array.from(decoded), [0xaa, 0xaa, 0xaa, 0xaa, 0x11, 0x22]);

  // Construct minimal ABR v1 buffer with 1 uncompressed 2x2 sampled brush
  const buf = new ArrayBuffer(4 + 6 + 34 + 4);
  const v = new DataView(buf);
  v.setUint16(0, 1, false); // version 1
  v.setUint16(2, 1, false); // count 1
  v.setUint16(4, 2, false); // brushType = 2 (sampled)
  v.setUint32(6, 34 + 4, false); // brushSize
  let p = 10;
  v.setUint32(p, 0, false); p += 4; // misc
  v.setUint16(p, 15, false); p += 2; // spacing 15%
  v.setUint8(p, 1); p += 1; // antialiasing
  // bounds16
  v.setInt16(p, 0, false); v.setInt16(p + 2, 0, false);
  v.setInt16(p + 4, 2, false); v.setInt16(p + 6, 2, false);
  p += 8;
  // bounds32
  v.setInt32(p, 0, false); v.setInt32(p + 4, 0, false);
  v.setInt32(p + 8, 2, false); v.setInt32(p + 12, 2, false);
  p += 16;
  v.setUint16(p, 8, false); p += 2; // depth 8
  v.setUint8(p, 0); p += 1; // compression 0 (raw)
  v.setUint8(p, 255); v.setUint8(p + 1, 128);
  v.setUint8(p + 2, 64); v.setUint8(p + 3, 0);

  const parsed = parseAbrBuffer(buf, 'TestABR');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].width, 2);
  assert.equal(parsed[0].height, 2);
  assert.deepEqual(Array.from(parsed[0].alphaMask), [255, 128, 64, 0]);
});

test('0% hardness soft stroke has negligible edge ripple (< 0.003) and zero scalloping', () => {
  const w = 220;
  const h = 100;
  const buf = new Float32Array(w * h);
  const size = 60;
  const step = computeDabSpacingPx(size, 0.08, 0);
  const { dabs } = sampleQuadraticDabs({ x: 30, y: 50 }, { x: 110, y: 50 }, { x: 190, y: 50 }, step, 0);

  for (const pt of dabs) {
    stampAnalyticRoundDabIntoFloatBuffer(buf, w, h, pt.x, pt.y, size, 0, 0, 1, 100, 0.08, 'source-over');
  }

  // Measure alpha ripple along horizontal edge rows (dy = 15, 22, 26) across x = 80..140
  for (const dy of [15, 22, 26]) {
    let minA = 1;
    let maxA = 0;
    for (let x = 80; x <= 140; x++) {
      const a = buf[(50 + dy) * w + x];
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
    }
    assert.ok(maxA - minA < 0.003, `Expected ultra-smooth soft edge at dy=${dy}, got ripple=${maxA - minA}`);
  }
});

test('100% hardness dot & capsule sweep match exact brush diameter and stay smooth on curves', () => {
  const w = 160;
  const h = 160;
  const dotBuf = new Float32Array(w * h);
  const size = 60; // radius = 30
  stampAnalyticRoundDabIntoFloatBuffer(dotBuf, w, h, 80.5, 80.5, size, 100, 0, 1, 100, 0.08, 'max');

  // Pixel (80+30=110, 80) has center (110.5, 80.5), dist = 30.0 === radius -> 0.5 coverage
  const edgeAlpha = dotBuf[80 * w + 110];
  const innerAlpha = dotBuf[80 * w + 109]; // dist = 29.0 -> 1.0
  const outerAlpha = dotBuf[80 * w + 112]; // dist = 32.0 -> 0.0
  assert.ok(Math.abs(edgeAlpha - 0.5) < 0.02, `Expected 0.5 AA at exact cursor radius, got ${edgeAlpha}`);
  assert.equal(innerAlpha, 1);
  assert.equal(outerAlpha, 0);

  // Curved capsule sweep at 100% hardness maintains exact constant thickness with zero scalloping
  const curveBuf = new Float32Array(w * h);
  const poly = sampleQuadraticPolyline({ x: 30, y: 110 }, { x: 80, y: 30 }, { x: 130, y: 110 }, 2.0);
  stampCapsulePolylineIntoFloatBuffer(curveBuf, w, h, poly, 30, 100, 0, 1);
  // Apex near (80, 70) must be solidly filled without gaps
  assert.equal(curveBuf[70 * w + 80], 1);
});

test('0% hardness single-pass cross & parallel lines have zero X-artifact or repelling gap while obeying Opacity cap', () => {
  const w = 180;
  const h = 180;
  const size = 60;
  const step = computeDabSpacingPx(size, 0.08, 0);

  const stampSeg = (target: Float32Array, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const { dabs } = sampleQuadraticDabs(a, mid, b, step, 0);
    for (const pt of [a, ...dabs, b]) {
      stampAnalyticRoundDabIntoFloatBuffer(target, w, h, pt.x, pt.y, size, 0, 0, 1, 100, 0.08, 'source-over');
    }
  };

  // Single-pass '+' cross
  const singlePass = new Float32Array(w * h);
  stampSeg(singlePass, { x: 30, y: 90 }, { x: 150, y: 90 });
  stampSeg(singlePass, { x: 90, y: 30 }, { x: 90, y: 150 });

  // Two separate passes composited
  const passA = new Float32Array(w * h);
  const passB = new Float32Array(w * h);
  stampSeg(passA, { x: 30, y: 90 }, { x: 150, y: 90 });
  stampSeg(passB, { x: 90, y: 30 }, { x: 90, y: 150 });

  let maxCrossDiff = 0;
  for (let i = 0; i < w * h; i++) {
    const twoPass = passA[i] + (1 - passA[i]) * passB[i];
    const diff = Math.abs(singlePass[i] - twoPass);
    if (diff > maxCrossDiff) maxCrossDiff = diff;
  }
  assert.ok(maxCrossDiff < 0.005, `Single-pass cross must match two-pass without X-artifact, diff=${maxCrossDiff}`);

  // Parallel back-and-forth lines 28px apart with 60px brush (no repelling gap; matches two-pass union)
  const parallel = new Float32Array(w * h);
  stampSeg(parallel, { x: 30, y: 60 }, { x: 150, y: 60 });
  stampSeg(parallel, { x: 150, y: 88 }, { x: 30, y: 88 });
  stampSeg(parallel, { x: 30, y: 116 }, { x: 150, y: 116 });
  const pLine1 = new Float32Array(w * h);
  const pLine2 = new Float32Array(w * h);
  stampSeg(pLine1, { x: 30, y: 60 }, { x: 150, y: 60 });
  stampSeg(pLine2, { x: 150, y: 88 }, { x: 30, y: 88 });
  const midIdx = 74 * w + 90;
  const expectedUnion = pLine1[midIdx] + (1 - pLine1[midIdx]) * pLine2[midIdx];
  assert.ok(Math.abs(parallel[midIdx] - expectedUnion) < 0.005, `Parallel strokes must match two-pass union (${expectedUnion}), got ${parallel[midIdx]}`);
  assert.ok(parallel[midIdx] > 0.85, `Expected strong additive overlap between 28px-spaced parallel strokes, got ${parallel[midIdx]}`);

  // Opacity=50% ceiling strictly preserved even on overlapping Float32 strokes
  const baseData = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    baseData[i * 4] = 255;
    baseData[i * 4 + 1] = 255;
    baseData[i * 4 + 2] = 255;
    baseData[i * 4 + 3] = 255;
  }
  const outData = new Uint8ClampedArray(baseData);
  compositeDirtyRect(baseData, singlePass, outData, { x: 0, y: 0, width: w, height: h }, w, 'brush', [0, 0, 0], 50);
  const centerR = outData[(90 * w + 90) * 4];
  assert.ok(Math.abs(centerR - 128) <= 2, `Expected ~128 gray at 50% opacity on cross center, got ${centerR}`);
});

test('large circular capsule core preserves fractional edges, offsets and repeated passes', () => {
  const w = 256, h = 137;
  for (const hardness of [95, 100]) {
    const actual = new Float32Array(w * h);
    const expected = new Float32Array(w * h);
    // For a horizontal segment, projection at each pixel lands on one
    // endpoint or exactly at the pixel's x coordinate.
    const a = { x: 281.375, y: 63.25 }, b = { x: 475.625, y: 63.25 };
    const offset = -256;
    for (const x of [a.x + offset, b.x + offset]) {
      stampAnalyticRoundDabIntoFloatBuffer(expected, w, h, x, a.y, 120, hardness, 0, 1, 100, 0.08, 'max');
    }
    const center = new Float32Array(h);
    stampAnalyticRoundDabIntoFloatBuffer(center, 1, h, 0.5, a.y, 120, hardness, 0, 1, 100, 0.08, 'max');
    for (let y = 0; y < h; y++) {
      expected.fill(center[y], y * w + Math.ceil(a.x + offset - 0.5), y * w + Math.floor(b.x + offset - 0.5) + 1);
    }
    stampCapsulePolylineIntoFloatBuffer(actual, w, h, [a, b, b, a], 120, hardness, 0, 1, offset, 0);
    assert.deepEqual(actual, expected);
  }
});
