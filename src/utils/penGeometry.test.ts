import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCurvatureBezierPoints,
  evaluateBezierSegment,
  findNearestSegmentPoint,
  sampleBezierPathToPolygon,
  simplifyAndFitFreeformPath,
  snapPointTo45Degrees,
  splitSegmentAtT,
} from './penGeometry';
import { bezierPointsToPathString } from './vector';

test('computeCurvatureBezierPoints fits smooth tangents for curve points and preserves corners', () => {
  const pts = computeCurvatureBezierPoints(
    [
      { x: 0, y: 100 },
      { x: 100, y: 0 },
      { x: 200, y: 100, isCorner: true },
      { x: 300, y: 0 },
    ],
    false
  );

  assert.equal(pts.length, 4);
  // Smooth interior point 1 gets symmetric collinear handles
  assert.ok(pts[1].handleIn);
  assert.ok(pts[1].handleOut);
  assert.equal(pts[1].handleIn!.x < pts[1].x, true);
  assert.equal(pts[1].handleOut!.x > pts[1].x, true);

  // Corner point 2 has no handles
  assert.equal(pts[2].handleIn, undefined);
  assert.equal(pts[2].handleOut, undefined);
});

test('simplifyAndFitFreeformPath simplifies dense stroke and auto-closes when returning to origin', () => {
  const circleSamples = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 39) * Math.PI * 2;
    return { x: 200 + Math.cos(a) * 80, y: 200 + Math.sin(a) * 80 };
  });

  const fitted = simplifyAndFitFreeformPath(circleSamples, { curveFitTolerance: 4 });
  assert.equal(fitted.closed, true);
  assert.ok(fitted.points.length >= 4 && fitted.points.length < 30);
  assert.ok(fitted.points.every(pt => pt.handleIn && pt.handleOut));
});

test('splitSegmentAtT preserves exact cubic Bezier curve geometry via De Casteljau', () => {
  const orig = [
    { x: 0, y: 0, handleOut: { x: 40, y: -60 } },
    { x: 120, y: 0, handleIn: { x: 80, y: 60 } },
  ];

  // Sample original curve at t = 0.25 and t = 0.75
  const q1 = evaluateBezierSegment(orig[0], orig[1], 0.25);
  const qMid = evaluateBezierSegment(orig[0], orig[1], 0.5);
  const q3 = evaluateBezierSegment(orig[0], orig[1], 0.75);

  const { points: splitPts, insertedIndex } = splitSegmentAtT(orig, false, 0, 0.5);
  assert.equal(insertedIndex, 1);
  assert.equal(splitPts.length, 3);
  assert.ok(Math.abs(splitPts[1].x - qMid.x) < 0.2);
  assert.ok(Math.abs(splitPts[1].y - qMid.y) < 0.2);

  // First half at t=0.5 matches original at t=0.25
  const half1Mid = evaluateBezierSegment(splitPts[0], splitPts[1], 0.5);
  assert.ok(Math.abs(half1Mid.x - q1.x) < 0.3);
  assert.ok(Math.abs(half1Mid.y - q1.y) < 0.3);

  // Second half at t=0.5 matches original at t=0.75
  const half2Mid = evaluateBezierSegment(splitPts[1], splitPts[2], 0.5);
  assert.ok(Math.abs(half2Mid.x - q3.x) < 0.3);
  assert.ok(Math.abs(half2Mid.y - q3.y) < 0.3);
});

test('findNearestSegmentPoint detects closest point on linear & curved segments', () => {
  const path = [
    { x: 10, y: 10 },
    { x: 110, y: 10 },
    { x: 110, y: 110 },
  ];
  const hit = findNearestSegmentPoint(path, false, { x: 60, y: 14 }, 10);
  assert.ok(hit);
  assert.equal(hit.segmentIndex, 0);
  assert.ok(Math.abs(hit.point.x - 60) < 0.5);
  assert.ok(Math.abs(hit.point.y - 10) < 0.5);

  const miss = findNearestSegmentPoint(path, false, { x: 60, y: 60 }, 10);
  assert.equal(miss, null);
});

test('bezierPointsToPathString handles asymmetric incoming handleIn accurately', () => {
  const d = bezierPointsToPathString(
    [
      { x: 0, y: 0 },
      { x: 100, y: 50, handleIn: { x: 60, y: 10 } },
    ],
    false
  );
  assert.match(d, /C 0 0, 60 10, 100 50/);
});

test('snapPointTo45Degrees & sampleBezierPathToPolygon produce expected results', () => {
  const snapped = snapPointTo45Degrees({ x: 100, y: 100 }, { x: 198, y: 104 });
  assert.ok(Math.abs(snapped.y - 100) < 0.2);
  assert.ok(snapped.x > 190);

  const poly = sampleBezierPathToPolygon(
    [
      { x: 0, y: 0, handleOut: { x: 50, y: 0 } },
      { x: 100, y: 100, handleIn: { x: 100, y: 50 } },
      { x: 0, y: 100 },
    ],
    true,
    8
  );
  assert.ok(poly.length >= 10);
});
