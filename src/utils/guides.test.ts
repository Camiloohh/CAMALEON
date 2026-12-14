import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuide, isGuideInsideRange, moveGuide, removeGuide } from './guides';
import { computeMoveSnap, computeScaleSnap, DEFAULT_SNAP_CONFIG } from './snapping';

test('guide CRUD helpers create, move, remove, and range-check guides', () => {
  const g1 = createGuide('horizontal', 120.44, undefined, 'g1');
  const g2 = createGuide('vertical', 340, '#22d3ee', 'g2');
  assert.equal(g1.position, 120.4);
  assert.equal(isGuideInsideRange('vertical', g2.position, 800, 600), true);
  assert.equal(isGuideInsideRange('vertical', -25, 800, 600), false);

  const moved = moveGuide([g1, g2], 'g1', 250.25);
  assert.equal(moved[0].position, 250.3);

  const removed = removeGuide(moved, 'g2');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].id, 'g1');
});

test('computeMoveSnap and computeScaleSnap snap to user ruler guides', () => {
  const guides = [
    createGuide('vertical', 300, undefined, 'gv1'),
    createGuide('horizontal', 200, undefined, 'gh1'),
  ];
  const cfg = { ...DEFAULT_SNAP_CONFIG, snapToCanvas: false, snapToObjects: false, snapToGuides: true };

  const moveRes = computeMoveSnap(
    { x: 295, y: 196, width: 80, height: 60 },
    [],
    1000,
    800,
    cfg,
    guides
  );
  assert.equal(moveRes.x, 300);
  assert.equal(moveRes.y, 200);
  assert.equal(moveRes.snappedX, true);
  assert.equal(moveRes.snappedY, true);
  assert.equal(moveRes.guides.some((g) => g.type === 'guide'), true);

  const scaleRes = computeScaleSnap(
    { x: 100, y: 100, width: 196, height: 97 },
    'se',
    [],
    1000,
    800,
    cfg,
    false,
    false,
    guides
  );
  assert.equal(scaleRes.width, 200); // 100 + 200 = 300 vertical guide!
  assert.equal(scaleRes.height, 100); // 100 + 100 = 200 horizontal guide!
});
