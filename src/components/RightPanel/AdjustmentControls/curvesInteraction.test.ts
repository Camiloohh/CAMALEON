import test from 'node:test';
import assert from 'node:assert/strict';
import {
  svgSpaceToCurvePoint,
  findHitCurvePointIndex,
  clampDraggedCurvePoint,
  insertOrSelectCurvePoint,
  mapPointerToCurvePoint,
} from './curvesInteraction';

test('svgSpaceToCurvePoint maps 200x200 SVG coordinates accurately into 0..255 curve domain', () => {
  assert.deepEqual(svgSpaceToCurvePoint(0, 200, 200), { x: 0, y: 0 });
  assert.deepEqual(svgSpaceToCurvePoint(200, 0, 200), { x: 255, y: 255 });
  assert.deepEqual(svgSpaceToCurvePoint(100, 100, 200), { x: 128, y: 128 });
  // Out-of-bounds pointer coords clamp cleanly
  assert.deepEqual(svgSpaceToCurvePoint(-25, 250, 200), { x: 0, y: 0 });
  assert.deepEqual(svgSpaceToCurvePoint(240, -10, 200), { x: 255, y: 255 });
});

test('mapPointerToCurvePoint uses getScreenCTM inverse when available so aspect-ratio offsets do not displace points', () => {
  // Simulate an SVG rendered 200x200 at top-left (100, 50) scaled 1:1
  const fakeSvg = {
    getScreenCTM: () => ({
      inverse: () => ({ inverseValue: true }),
    }),
    createSVGPoint: () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        // Suppose client (200, 150) maps to SVG (100, 100)
        return { x: this.x - 100, y: this.y - 50 };
      },
    }),
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 250, width: 400, height: 250 }),
  } as unknown as SVGSVGElement;

  const pt = mapPointerToCurvePoint(200, 150, fakeSvg, 200);
  assert.deepEqual(pt, { x: 128, y: 128 });
});

test('clampDraggedCurvePoint locks endpoints horizontally and clamps interior points strictly between neighbors', () => {
  const base = [
    { x: 0, y: 0 },
    { x: 80, y: 90 },
    { x: 180, y: 190 },
    { x: 255, y: 255 },
  ];

  // Endpoint 0 locks x=0 while adjusting y
  const dragLeft = clampDraggedCurvePoint(base, 0, 50, 42);
  assert.deepEqual(dragLeft[0], { x: 0, y: 42 });

  // Endpoint last locks x=255 while adjusting y
  const dragRight = clampDraggedCurvePoint(base, 3, 190, 210);
  assert.deepEqual(dragRight[3], { x: 255, y: 210 });

  // Interior point cannot cross neighbors (prev.x+1 .. next.x-1)
  const dragInteriorPastLeft = clampDraggedCurvePoint(base, 2, 40, 150);
  assert.deepEqual(dragInteriorPastLeft[2], { x: 81, y: 150 });

  const dragInteriorPastRight = clampDraggedCurvePoint(base, 1, 220, 110);
  assert.deepEqual(dragInteriorPastRight[1], { x: 179, y: 110 });
});

test('insertOrSelectCurvePoint selects nearby control points without duplicating and inserts sorted new points', () => {
  const base = [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ];

  const added = insertOrSelectCurvePoint(base, { x: 128, y: 160 }, 14);
  assert.equal(added.added, true);
  assert.equal(added.selectedIndex, 1);
  assert.deepEqual(added.points, [
    { x: 0, y: 0 },
    { x: 128, y: 160 },
    { x: 255, y: 255 },
  ]);

  // Clicking near (128, 160) selects it instead of adding a duplicate
  const hitIdx = findHitCurvePointIndex(added.points, { x: 132, y: 154 }, 14);
  assert.equal(hitIdx, 1);

  const reselect = insertOrSelectCurvePoint(added.points, { x: 132, y: 154 }, 14);
  assert.equal(reselect.added, false);
  assert.equal(reselect.selectedIndex, 1);
  assert.equal(reselect.points.length, 3);
});
