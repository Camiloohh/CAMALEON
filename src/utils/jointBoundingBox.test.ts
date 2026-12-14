import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeScaledBox } from './jointBoundingBox';

test('computeScaledBox: standard SE drag scales from top-left anchor', () => {
  const result = computeScaledBox({
    origX: 100,
    origY: 100,
    origW: 200,
    origH: 100,
    handle: 'se',
    dx: 50,
    dy: 30,
    isShift: false,
    isAlt: false,
  });

  assert.equal(result.x, 100);
  assert.equal(result.y, 100);
  assert.equal(result.width, 250);
  assert.equal(result.height, 130);
});

test('computeScaledBox: Shift on SE corner preserves aspect ratio', () => {
  const result = computeScaledBox({
    origX: 100,
    origY: 100,
    origW: 200,
    origH: 100, // 2:1 aspect ratio
    handle: 'se',
    dx: 100,
    dy: 20, // dx is dominant
    isShift: true,
    isAlt: false,
  });

  assert.equal(result.x, 100);
  assert.equal(result.y, 100);
  assert.equal(result.width, 300);
  assert.equal(result.height, 150); // 300 / 2 = 150, exact 2:1 ratio!
});

test('computeScaledBox: Alt on SE scales with stationary center anchor', () => {
  const origX = 100;
  const origY = 100;
  const origW = 200;
  const origH = 100;
  const origCx = origX + origW / 2; // 200
  const origCy = origY + origH / 2; // 150

  const result = computeScaledBox({
    origX,
    origY,
    origW,
    origH,
    handle: 'se',
    dx: 40,
    dy: 20,
    isShift: false,
    isAlt: true,
  });

  const newCx = result.x + result.width / 2;
  const newCy = result.y + result.height / 2;

  // Center must be exactly stationary
  assert.equal(newCx, origCx);
  assert.equal(newCy, origCy);
  // Width and height expanded uniformly around center
  assert.equal(result.width, 280); // 200 + 2 * 40 = 280
  assert.equal(result.height, 140); // 100 + 2 * 20 = 140
});

test('computeScaledBox: Shift + Alt on SE corner scales proportionally from center', () => {
  const origX = 200;
  const origY = 200;
  const origW = 400;
  const origH = 200; // 2:1 aspect ratio
  const origCx = origX + origW / 2; // 400
  const origCy = origY + origH / 2; // 300

  const result = computeScaledBox({
    origX,
    origY,
    origW,
    origH,
    handle: 'se',
    dx: 50,
    dy: 10,
    isShift: true,
    isAlt: true,
  });

  const newCx = result.x + result.width / 2;
  const newCy = result.y + result.height / 2;

  assert.equal(newCx, origCx);
  assert.equal(newCy, origCy);
  assert.equal(result.width / result.height, 2); // Preserves 2:1 aspect ratio!
});

test('computeScaledBox: Alt on edge E expands symmetrically left and right from center', () => {
  const origX = 100;
  const origY = 100;
  const origW = 200;
  const origH = 100;
  const origCx = origX + origW / 2; // 200

  const result = computeScaledBox({
    origX,
    origY,
    origW,
    origH,
    handle: 'e',
    dx: 30,
    dy: 0,
    isShift: false,
    isAlt: true,
  });

  const newCx = result.x + result.width / 2;
  assert.equal(newCx, origCx);
  assert.equal(result.width, 260); // 200 + 2 * 30
  assert.equal(result.height, 100);
});

test('computeRotatedScaledBox: keeps opposite world corner strictly fixed when scaling 45deg rotated rect via SE handle', async () => {
  const { computeRotatedScaledBox, getElementRotatedCorners } = await import('./jointBoundingBox');
  const orig = { x: 200, y: 150, width: 200, height: 100, rotation: 45 };
  const origCorners = getElementRotatedCorners(orig);
  const origNW = origCorners[0]; // Opposite corner to SE!

  for (const [dx, dy] of [
    [40, 40],
    [-30, 50],
    [80, -15],
  ]) {
    const res = computeRotatedScaledBox({
      origX: orig.x,
      origY: orig.y,
      origW: orig.width,
      origH: orig.height,
      rotation: orig.rotation,
      handle: 'se',
      dx,
      dy,
      isShift: false,
      isAlt: false,
    });
    const newCorners = getElementRotatedCorners({ ...res, rotation: orig.rotation });
    const newNW = newCorners[0];
    assert.ok(
      Math.hypot(newNW.x - origNW.x, newNW.y - origNW.y) <= 1.0,
      `NW opposite anchor drifted for dx=${dx}, dy=${dy}: (${newNW.x},${newNW.y}) vs (${origNW.x},${origNW.y})`
    );
  }
});

test('computeRotatedScaledBox: keeps SE corner fixed when scaling 90deg and -60deg rotated box via NW handle', async () => {
  const { computeRotatedScaledBox, getElementRotatedCorners } = await import('./jointBoundingBox');
  for (const rotation of [90, -60, 135, 180]) {
    const orig = { x: 300, y: 200, width: 240, height: 120, rotation };
    const origSE = getElementRotatedCorners(orig)[2];
    const res = computeRotatedScaledBox({
      origX: orig.x,
      origY: orig.y,
      origW: orig.width,
      origH: orig.height,
      rotation,
      handle: 'nw',
      dx: 25,
      dy: 35,
      isShift: true,
      isAlt: false,
    });
    const newSE = getElementRotatedCorners({ ...res, rotation })[2];
    assert.ok(
      Math.hypot(newSE.x - origSE.x, newSE.y - origSE.y) <= 1.0,
      `SE opposite anchor drifted at ${rotation}deg: (${newSE.x},${newSE.y}) vs (${origSE.x},${origSE.y})`
    );
  }
});

test('computeRotatedScaledBox: Alt key keeps rotated box center stationary at 37deg', async () => {
  const { computeRotatedScaledBox } = await import('./jointBoundingBox');
  const orig = { x: 180, y: 220, width: 160, height: 100, rotation: 37 };
  const origCx = orig.x + orig.width / 2;
  const origCy = orig.y + orig.height / 2;

  const res = computeRotatedScaledBox({
    origX: orig.x,
    origY: orig.y,
    origW: orig.width,
    origH: orig.height,
    rotation: orig.rotation,
    handle: 'ne',
    dx: 45,
    dy: -25,
    isShift: false,
    isAlt: true,
  });

  const newCx = res.x + res.width / 2;
  const newCy = res.y + res.height / 2;
  assert.ok(Math.hypot(newCx - origCx, newCy - origCy) <= 0.6);
});
