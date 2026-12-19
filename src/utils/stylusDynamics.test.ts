import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTiltPolar, evaluateStylusDab, mixSmudgePigment } from './stylusDynamics';

test('computeTiltPolar calculates normalized magnitude and azimuth degrees', () => {
  const flat = computeTiltPolar(0, 0);
  assert.equal(flat.magnitude01, 0);
  const right = computeTiltPolar(45, 0);
  assert.ok(Math.abs(right.magnitude01 - 0.5) < 1e-6);
  assert.ok(Math.abs(right.azimuthDeg - 0) < 1e-6);
  const down = computeTiltPolar(0, 90);
  assert.ok(Math.abs(down.magnitude01 - 1) < 1e-6);
  assert.ok(Math.abs(down.azimuthDeg - 90) < 1e-6);
});

test('evaluateStylusDab applies tilt, twist, pressure, scatter, and grain cleanly for pen input', () => {
  const base = { size: 20, opacityPct: 100, flowPct: 100, angleDeg: 10, roundness: 1 };
  const mouseDab = evaluateStylusDab(
    base,
    { pointerType: 'mouse', pressure: 0.2, tiltX: 45, tiltY: 45, twist: 90, velocityPxPerMs: 0.5 },
    { sizeFromTilt: true, opacityFromTilt: true, angleFromTwist: true, roundnessFromTilt: true }
  );
  // Mouse keeps base size/opacity/roundness intact
  assert.equal(mouseDab.size, 20);
  assert.equal(mouseDab.opacityPct, 100);
  assert.equal(mouseDab.roundness, 1);

  const penDab = evaluateStylusDab(
    base,
    { pointerType: 'pen', pressure: 1, tiltX: 45, tiltY: 0, twist: 60, velocityPxPerMs: 0.2 },
    {
      sizeFromTilt: true,
      opacityFromTilt: true,
      angleFromTwist: true,
      roundnessFromTilt: true,
      scatterAmount: 0.5,
      grainAmount: 0.6,
    },
    7
  );
  assert.ok(penDab.size > 20, 'Tilt widens brush tip');
  assert.ok(penDab.opacityPct < 100, 'Tilt softens opacity');
  assert.ok(penDab.roundness < 1, 'Tilt flattens roundness');
  assert.equal(penDab.angleDeg, 70);
  assert.ok(penDab.scatterOffsetX !== 0 || penDab.scatterOffsetY !== 0);
  assert.ok(penDab.grainMultiplier >= 0.25 && penDab.grainMultiplier <= 1);
});

test('mixSmudgePigment drags pickup color across canvas pixel and absorbs underlying pigment', () => {
  const { outPixel, nextPickup } = mixSmudgePigment([0, 0, 255, 255], [255, 0, 0, 255], 0.5, 1);
  assert.ok(outPixel[0] > 100 && outPixel[2] > 100);
  assert.equal(outPixel[3], 255);
  assert.ok(nextPickup[2] > 100 && nextPickup[0] > 50);
  assert.equal(nextPickup[3], 255);
});
