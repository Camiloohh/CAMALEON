import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTurnCosine,
  getLassoCaptureMinStep,
  smoothClosedLassoPolygon,
  smoothLiveLassoPreview,
} from './lassoSmoothing';

test('smoothClosedLassoPolygon dampens hand-jitter wobble while staying within expected circle band', () => {
  // Circle of radius 80 centered at (150, 150) with +-2.5px zigzag jitter
  const raw = [];
  const n = 72;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const jitter = (i % 2 === 0 ? 1 : -1) * 2.5;
    raw.push({
      x: 150 + Math.cos(a) * (80 + jitter),
      y: 150 + Math.sin(a) * (80 + jitter),
    });
  }

  const smoothed = smoothClosedLassoPolygon(raw, 1, { width: 400, height: 400 });
  assert.ok(smoothed.length >= n, 'Subdivision should emit a dense smooth contour');

  // Compute average signed turning jitter / radial variance vs raw jittery polygon
  let maxRadialDevRaw = 0;
  for (const p of raw) {
    maxRadialDevRaw = Math.max(maxRadialDevRaw, Math.abs(Math.hypot(p.x - 150, p.y - 150) - 80));
  }
  let maxRadialDevSmooth = 0;
  for (const p of smoothed) {
    maxRadialDevSmooth = Math.max(maxRadialDevSmooth, Math.abs(Math.hypot(p.x - 150, p.y - 150) - 80));
  }

  assert.ok(
    maxRadialDevSmooth < maxRadialDevRaw * 0.65,
    `Expected smoothed radial deviation (${maxRadialDevSmooth.toFixed(2)}) < raw (${maxRadialDevRaw.toFixed(2)})`
  );
});

test('smoothClosedLassoPolygon preserves intentional sharp corners while smoothing curved sides', () => {
  // Sharp triangle with subtle curved noise along edges
  const triangle = [
    { x: 50, y: 200 },
    { x: 100, y: 120 },
    { x: 150, y: 40 },
    { x: 200, y: 120 },
    { x: 250, y: 200 },
    { x: 150, y: 200 },
  ];
  const smoothed = smoothClosedLassoPolygon(triangle, 1);

  // Sharp apex near (150, 40) must remain close to its crisp corner rather than collapsing downward
  const apexClosest = smoothed.reduce((best, p) =>
    Math.hypot(p.x - 150, p.y - 40) < Math.hypot(best.x - 150, best.y - 40) ? p : best
  );
  assert.ok(
    Math.hypot(apexClosest.x - 150, apexClosest.y - 40) < 3.5,
    `Sharp triangle apex shifted too far: (${apexClosest.x}, ${apexClosest.y})`
  );
});

test('smoothLiveLassoPreview keeps endpoints pinned, smooths interior wobble, and handles <3 points safely', () => {
  assert.equal(smoothLiveLassoPreview([]).length, 0);
  assert.equal(smoothLiveLassoPreview([{ x: 10, y: 20 }]).length, 1);

  const raw = [
    { x: 10, y: 50 },
    { x: 20, y: 47 },
    { x: 30, y: 53 },
    { x: 40, y: 47 },
    { x: 50, y: 53 },
    { x: 60, y: 50 },
  ];
  const preview = smoothLiveLassoPreview(raw, 1);
  assert.deepEqual(preview[0], raw[0]);
  assert.deepEqual(preview[preview.length - 1], raw[raw.length - 1]);

  let maxYDev = 0;
  for (const p of preview) {
    maxYDev = Math.max(maxYDev, Math.abs(p.y - 50));
  }
  assert.ok(maxYDev < 2.2, `Expected live wobble dampened below 2.2px, got ${maxYDev}`);
});

test('getLassoCaptureMinStep and computeTurnCosine behave monotonically', () => {
  assert.ok(getLassoCaptureMinStep(4) < getLassoCaptureMinStep(0.5));
  assert.equal(Math.round(computeTurnCosine({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }) * 100), 100);
  assert.equal(Math.round(computeTurnCosine({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }) * 100), 0);
});
