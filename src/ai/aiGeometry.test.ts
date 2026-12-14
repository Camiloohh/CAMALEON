import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blendInpaintedCropIntoRgba,
  buildSamPromptsFromBox,
  computeLaMaContextCrop,
  dilateMaskAlpha,
  formatFriendlyAiError,
  lamaOutputToRgba,
  maskToLaMaMaskTensor,
  normalizeDetectedObjects,
  refineSamMaskForPrompt,
  rgbaToLaMaImageTensor,
  selectBestSamCandidateMask,
} from './aiGeometry';

test('computeLaMaContextCrop centers padded square context crop and clamps inside document', () => {
  const crop = computeLaMaContextCrop({ x: 500, y: 300, width: 100, height: 80 }, 1440, 900);
  assert.equal(crop.width, 256);
  assert.equal(crop.height, 256);
  assert.ok(crop.x >= 0 && crop.x + crop.width <= 1440);
  assert.ok(crop.y >= 0 && crop.y + crop.height <= 900);

  // Corner selection clamps cleanly without negative origin
  const edgeCrop = computeLaMaContextCrop({ x: 5, y: 10, width: 60, height: 60 }, 1000, 800);
  assert.equal(edgeCrop.x, 0);
  assert.equal(edgeCrop.y, 0);
  assert.equal(edgeCrop.width, 256);
});

test('dilateMaskAlpha expands binary mask outwards by radius without overflowing edges', () => {
  const w = 7;
  const h = 7;
  const mask = new Uint8ClampedArray(w * h);
  mask[3 * w + 3] = 255;

  const dilated = dilateMaskAlpha(mask, w, h, 1);
  assert.equal(dilated[3 * w + 3], 255);
  assert.equal(dilated[2 * w + 3], 255);
  assert.equal(dilated[4 * w + 3], 255);
  assert.equal(dilated[3 * w + 2], 255);
  assert.equal(dilated[3 * w + 4], 255);
  assert.equal(dilated[0], 0);
});

test('rgbaToLaMaImageTensor and maskToLaMaMaskTensor build NCHW float32 tensors accurately', () => {
  const rgba = new Uint8ClampedArray([
    255, 0, 128, 255,
    0, 255, 0, 128,
  ]);
  const imgT = rgbaToLaMaImageTensor(rgba, 2, 1);
  assert.equal(imgT.length, 6);
  assert.ok(Math.abs(imgT[0] - 1.0) < 1e-5); // R0
  assert.ok(Math.abs(imgT[1] - 0.0) < 1e-5); // R1
  assert.ok(Math.abs(imgT[3] - 1.0) < 1e-5); // G1
  assert.ok(Math.abs(imgT[4] - 128 / 255) < 1e-5); // B0

  const maskT = maskToLaMaMaskTensor(new Uint8ClampedArray([20, 200]), 2, 1, 64);
  assert.deepEqual(Array.from(maskT), [0, 1]);
});

test('lamaOutputToRgba handles both [0..255] and [0..1] model outputs cleanly', () => {
  const out255 = lamaOutputToRgba(new Float32Array([260, -5, 120, 10, 50, 200]), 2, 1);
  assert.deepEqual(Array.from(out255), [255, 120, 50, 255, 0, 10, 200, 255]);

  const out01 = lamaOutputToRgba(new Float32Array([1.0, 0.0, 0.5, 0.0, 0.0, 1.0]), 2, 1);
  assert.deepEqual(Array.from(out01), [255, 128, 0, 255, 0, 0, 255, 255]);
});

test('blendInpaintedCropIntoRgba preserves unmasked pixels bit-for-bit and blends masked ones', () => {
  const orig = new Uint8ClampedArray([
    10, 20, 30, 255,
    40, 50, 60, 255,
    100, 100, 100, 255,
  ]);
  const fill = new Uint8ClampedArray([
    200, 210, 220, 255,
    200, 200, 200, 255,
    0, 0, 0, 255,
  ]);
  const alpha = new Uint8ClampedArray([0, 255, 128]);
  const res = blendInpaintedCropIntoRgba(orig, fill, alpha, 3, 1);

  assert.deepEqual(Array.from(res.slice(0, 4)), [10, 20, 30, 255]);
  assert.deepEqual(Array.from(res.slice(4, 8)), [200, 200, 200, 255]);
  assert.ok(res[8] >= 48 && res[8] <= 52);
});

test('normalizeDetectedObjects filters low scores, translates labels, and clamps boxes', () => {
  const dets = normalizeDetectedObjects(
    [
      { label: 'person', score: 0.91, box: { xmin: 100, ymin: 50, xmax: 300, ymax: 400 } },
      { label: 'dog', score: 0.3, box: { xmin: 10, ymin: 10, xmax: 80, ymax: 80 } },
      { label: 'car', score: 0.8, box: { xmin: 0.1, ymin: 0.2, xmax: 0.5, ymax: 0.6 } },
    ],
    1000,
    800,
    0.45
  );
  assert.equal(dets.length, 2);
  assert.equal(dets[0].label, 'Persona');
  assert.deepEqual(dets[0].box, { x: 100, y: 50, width: 200, height: 350 });
  assert.equal(dets[1].label, 'Auto');
  assert.deepEqual(dets[1].box, { x: 100, y: 160, width: 400, height: 320 });
});

test('buildSamPromptsFromBox finds off-center object foreground and border background points', () => {
  const w = 120;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  rgba.fill(255); // White canvas
  // Off-center red circle around (76, 62) with r=14 inside loose box [20, 20, 80, 70]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - 76) ** 2 + (y - 62) ** 2 <= 14 ** 2) {
        const p = (y * w + x) * 4;
        rgba[p] = 220;
        rgba[p + 1] = 40;
        rgba[p + 2] = 40;
        rgba[p + 3] = 255;
      }
    }
  }

  const analysis = buildSamPromptsFromBox(rgba, w, h, { x: 20, y: 20, width: 80, height: 70 });
  assert.equal(analysis.hasContrast, true);
  const fgPts = analysis.points.filter(p => p.label === 1);
  const bgPts = analysis.points.filter(p => p.label === 0);
  assert.ok(fgPts.length >= 1);
  assert.ok(bgPts.length >= 2);
  // Primary foreground point must land inside the red circle!
  assert.ok((fgPts[0].x - 76) ** 2 + (fgPts[0].y - 62) ** 2 <= 14 ** 2);
});

test('selectBestSamCandidateMask avoids whole-canvas background flood in favor of zone object mask', () => {
  const w = 40;
  const h = 40;
  const plane = w * h;
  const masks = new Uint8Array(2 * plane);
  // Mask 0: floods nearly the whole canvas (0.98 IoU score)
  masks.fill(1, 0, plane);
  // Mask 1: tight 10x10 square inside [10, 10, 20, 20] (0.91 IoU score)
  for (let y = 14; y < 24; y++) {
    for (let x = 14; x < 24; x++) {
      masks[plane + y * w + x] = 1;
    }
  }

  const res = selectBestSamCandidateMask([0.98, 0.91], masks, 2, w, h, {
    box: { x: 10, y: 10, width: 20, height: 20 },
    points: [
      { x: 18, y: 18, label: 1 },
      { x: 10, y: 10, label: 0 },
    ],
  });
  assert.equal(res.bestIdx, 1);
});

test('refineSamMaskForPrompt clips outside noise and recovers silhouette when SAM inverts or returns empty', () => {
  const w = 100;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  rgba.fill(255);
  // Green square object at [30..60, 30..60]
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = 80;
      rgba[p + 1] = 200;
      rgba[p + 2] = 60;
      rgba[p + 3] = 255;
    }
  }

  // Case 1: Empty raw SAM mask inside contrasting zone -> recovers exact object silhouette!
  const emptyRaw = new Uint8ClampedArray(w * h);
  const recovered = refineSamMaskForPrompt(emptyRaw, w, h, rgba, {
    box: { x: 20, y: 20, width: 50, height: 50 },
  });
  assert.equal(recovered[45 * w + 45], 255);
  assert.equal(recovered[22 * w + 22], 0);
  assert.equal(recovered[5 * w + 5], 0);

  // Case 2: Mask has stray island far outside box -> clipped cleanly!
  const noisyRaw = new Uint8ClampedArray(w * h);
  for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) noisyRaw[y * w + x] = 255;
  noisyRaw[2 * w + 2] = 255;
  const clipped = refineSamMaskForPrompt(noisyRaw, w, h, rgba, {
    box: { x: 20, y: 20, width: 50, height: 50 },
  });
  assert.equal(clipped[45 * w + 45], 255);
  assert.equal(clipped[2 * w + 2], 0);
});

test('formatFriendlyAiError maps technical errors to clear Spanish messages', () => {
  assert.ok(formatFriendlyAiError(new Error('Failed to fetch 404')).includes('descargar'));
  assert.ok(formatFriendlyAiError(new Error('WASM out of memory')).includes('ONNX/WASM'));
});

