import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeDistortCorners,
  computePerspectiveCorners,
  computeSkewCorners,
  getDefaultQuadCorners,
  invertMat3,
  isNonRectangularQuad,
  solveHomography,
  warpRgbaByHomography,
} from './perspectiveTransform';

test('getDefaultQuadCorners computes upright and rotated corners', () => {
  const upright = getDefaultQuadCorners(10, 20, 100, 50, 0);
  assert.deepEqual(upright, [
    { x: 10, y: 20 },
    { x: 110, y: 20 },
    { x: 110, y: 70 },
    { x: 10, y: 70 },
  ]);
  assert.equal(isNonRectangularQuad(upright), false);

  const rotated = getDefaultQuadCorners(0, 0, 100, 100, 90);
  assert.ok(Math.abs(rotated[0].x - 100) < 1e-6);
  assert.ok(Math.abs(rotated[0].y - 0) < 1e-6);
  assert.equal(isNonRectangularQuad(rotated), false);
});

test('solveHomography and invertMat3 map corners accurately', () => {
  const src = getDefaultQuadCorners(0, 0, 200, 100, 0);
  const dst = [
    { x: 30, y: 10 },
    { x: 180, y: 25 },
    { x: 210, y: 130 },
    { x: 5, y: 110 },
  ] as [any, any, any, any];

  const H = solveHomography(src, dst);
  assert.ok(H);
  const invH = invertMat3(H);
  assert.ok(invH);

  for (let i = 0; i < 4; i++) {
    const mapped = applyHomography(H, src[i].x, src[i].y);
    assert.ok(Math.abs(mapped.x - dst[i].x) < 1e-4);
    assert.ok(Math.abs(mapped.y - dst[i].y) < 1e-4);

    const back = applyHomography(invH, dst[i].x, dst[i].y);
    assert.ok(Math.abs(back.x - src[i].x) < 1e-4);
    assert.ok(Math.abs(back.y - src[i].y) < 1e-4);
  }
});

test('computeDistortCorners, computePerspectiveCorners, and computeSkewCorners behave cleanly', () => {
  const base = getDefaultQuadCorners(0, 0, 100, 100, 0);

  const distorted = computeDistortCorners(base, 'nw', { x: 20, y: 15 });
  assert.deepEqual(distorted[0], { x: 20, y: 15 });
  assert.deepEqual(distorted[1], { x: 100, y: 0 });
  assert.equal(isNonRectangularQuad(distorted), true);

  const perspective = computePerspectiveCorners(base, 'nw', { x: 18, y: 3 });
  assert.ok(Math.abs(perspective[0].x - 18) < 1e-6);
  assert.ok(Math.abs(perspective[1].x - 82) < 1e-6); // symmetrical taper!
  assert.equal(isNonRectangularQuad(perspective), true);

  const skewed = computeSkewCorners(base, 'n', { x: 25, y: 12 });
  assert.deepEqual(skewed[0], { x: 25, y: 0 });
  assert.deepEqual(skewed[1], { x: 125, y: 0 });
  assert.deepEqual(skewed[2], { x: 100, y: 100 });
  assert.equal(isNonRectangularQuad(skewed), true);
});

test('warpRgbaByHomography warps solid pixel patch cleanly within new bounding box', () => {
  const w = 16;
  const h = 16;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = 240;
    src[i * 4 + 1] = 80;
    src[i * 4 + 2] = 40;
    src[i * 4 + 3] = 255;
  }

  const dst = [
    { x: 10, y: 10 },
    { x: 30, y: 12 },
    { x: 34, y: 30 },
    { x: 6, y: 28 },
  ] as [any, any, any, any];

  const warped = warpRgbaByHomography(src, w, h, dst);
  assert.equal(warped.x, 6);
  assert.equal(warped.y, 10);
  assert.equal(warped.width, 28);
  assert.equal(warped.height, 20);

  // Sample center pixel (x=20, y=20 -> local col=14, row=10)
  const centerIdx = (10 * warped.width + 14) * 4;
  assert.equal(warped.rgba[centerIdx], 240);
  assert.equal(warped.rgba[centerIdx + 1], 80);
  assert.equal(warped.rgba[centerIdx + 2], 40);
  assert.equal(warped.rgba[centerIdx + 3], 255);
});
