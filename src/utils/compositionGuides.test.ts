import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCompositionGuideGeometry,
  getNextCompositionGuide,
} from './compositionGuides';

test('rule of thirds adapts to arbitrary canvas dimensions and creates 4 power points', () => {
  const g = computeCompositionGuideGeometry('thirds', 1920, 1080);
  assert.equal(g.segments.length, 4);
  assert.equal(g.points.length, 4);
  assert.deepEqual(g.segments[0], { x1: 640, y1: 0, x2: 640, y2: 1080, variant: 'primary' });
  assert.deepEqual(g.segments[2], { x1: 0, y1: 360, x2: 1920, y2: 360, variant: 'primary' });
  assert.deepEqual(g.points[3], { x: 1280, y: 720 });
});

test('center-lines bisects width and height accurately', () => {
  const g = computeCompositionGuideGeometry('center-lines', 1440, 900);
  assert.equal(g.segments.length, 2);
  assert.deepEqual(g.segments[0], { x1: 720, y1: 0, x2: 720, y2: 900, variant: 'primary' });
  assert.deepEqual(g.segments[1], { x1: 0, y1: 450, x2: 1440, y2: 450, variant: 'primary' });
  assert.deepEqual(g.points, [{ x: 720, y: 450 }]);
});

test('diagonals connects all four canvas corners cleanly', () => {
  const g = computeCompositionGuideGeometry('diagonals', 800, 600);
  assert.equal(g.segments.length, 2);
  assert.deepEqual(g.segments[0], { x1: 0, y1: 0, x2: 800, y2: 600, variant: 'primary' });
  assert.deepEqual(g.segments[1], { x1: 800, y1: 0, x2: 0, y2: 600, variant: 'primary' });
});

test('golden-harmony-triangles drops exact 90-degree perpendiculars onto diagonals for any aspect ratio', () => {
  const w = 1600;
  const h = 900;
  const g = computeCompositionGuideGeometry('golden-harmony-triangles', w, h);
  assert.equal(g.segments.length, 6);
  const diag = g.segments[0]; // (0, h) -> (w, 0)
  const perp1 = g.segments[1]; // (0, 0) -> q1
  const perp2 = g.segments[2]; // (w, h) -> q2

  const dvx = diag.x2 - diag.x1;
  const dvy = diag.y2 - diag.y1;
  const dot1 = (perp1.x2 - perp1.x1) * dvx + (perp1.y2 - perp1.y1) * dvy;
  const dot2 = (perp2.x2 - perp2.x1) * dvx + (perp2.y2 - perp2.y1) * dvy;
  assert.ok(Math.abs(dot1) < 1e-6, `Expected perpendicular 1 dot=0, got ${dot1}`);
  assert.ok(Math.abs(dot2) < 1e-6, `Expected perpendicular 2 dot=0, got ${dot2}`);

  // Opposite harmony diagonal (0,0) -> (w,h)
  const diag2 = g.segments[3];
  const perp3 = g.segments[4];
  const dv2x = diag2.x2 - diag2.x1;
  const dv2y = diag2.y2 - diag2.y1;
  const dot3 = (perp3.x2 - perp3.x1) * dv2x + (perp3.y2 - perp3.y1) * dv2y;
  assert.ok(Math.abs(dot3) < 1e-6, `Expected harmony perpendicular dot=0, got ${dot3}`);
});

test('fibonacci guide stays inside canvas bounds for both landscape and portrait sizes', () => {
  for (const [w, h] of [
    [1920, 1080],
    [1080, 1920],
    [1000, 1000],
  ]) {
    const g = computeCompositionGuideGeometry('fibonacci', w, h);
    assert.equal(g.rects.length, 8);
    assert.ok(g.pathD && g.pathD.startsWith('M ') && g.pathD.includes(' A '));
    for (const r of g.rects) {
      assert.ok(r.x >= -1e-6 && r.y >= -1e-6);
      assert.ok(r.x + r.width <= w + 1e-6);
      assert.ok(r.y + r.height <= h + 1e-6);
    }
    assert.ok(g.points[0].x >= 0 && g.points[0].x <= w);
    assert.ok(g.points[0].y >= 0 && g.points[0].y <= h);
  }
});

test('getNextCompositionGuide cycles cleanly through all options', () => {
  assert.equal(getNextCompositionGuide('none'), 'thirds');
  assert.equal(getNextCompositionGuide('thirds'), 'fibonacci');
  assert.equal(getNextCompositionGuide('golden-harmony-triangles'), 'none');
});
