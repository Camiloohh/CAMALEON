import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoundedPolygonSvgPath,
  buildRoundedRectSvgPath,
  buildShapeSvgPath,
  canConvertVectorObjectToEditablePath,
  computeCircularFilletSegments,
  computeCornerRadiusFromPointerDrag,
  generateTrianglePoints,
  getMaxShapeCornerRadius,
  getShapeCornerHandles,
  getStarCornerMaxRadii,
  resolveRectCornerRadii,
  resolveShapeVertexRadii,
  supportsCornerRounding,
} from './shapeGeometry';
import type { VectorObject } from '../types/editor';

test('supportsCornerRounding matches shape semantics', () => {
  assert.equal(supportsCornerRounding('rect'), true);
  assert.equal(supportsCornerRounding('triangle'), true);
  assert.equal(supportsCornerRounding('polygon'), true);
  assert.equal(supportsCornerRounding('star'), true);
  assert.equal(supportsCornerRounding('ellipse'), false);
  assert.equal(supportsCornerRounding('line'), false);
});

test('generateTrianglePoints fits the full bounding box', () => {
  const pts = generateTrianglePoints(10, 20, 100, 80);
  assert.deepEqual(pts, [
    { x: 60, y: 20 },
    { x: 110, y: 100 },
    { x: 10, y: 100 },
  ]);
});

test('rect corner radii clamp safely and emit circular SVG arcs when rounded', () => {
  const radii = resolveRectCornerRadii({
    width: 100,
    height: 60,
    cornerRadius: 80, // clamped to 30
  });
  assert.deepEqual(radii, { nw: 30, ne: 30, se: 30, sw: 30 });

  const path = buildRoundedRectSvgPath(0, 0, 100, 60, radii);
  assert.match(path, /A /);
  assert.equal(path.includes('Q '), false);

  const sharpPath = buildRoundedRectSvgPath(0, 0, 100, 60, { nw: 0, ne: 0, se: 0, sw: 0 });
  assert.equal(sharpPath.includes('A '), false);
  assert.equal(sharpPath.includes('Q '), false);
});

test('independent rect corner radii respect cornerRadiiLinked=false', () => {
  const radii = resolveRectCornerRadii({
    width: 120,
    height: 80,
    cornerRadius: 10,
    cornerRadiiLinked: false,
    cornerRadii: { nw: 24, ne: 0, se: 12, sw: 99 },
  });
  assert.deepEqual(radii, { nw: 24, ne: 0, se: 12, sw: 40 });
});

test('rounded polygon, triangle, and star paths emit true circular arcs without NaN', () => {
  const triPts = generateTrianglePoints(0, 0, 120, 100);
  const maxR = getMaxShapeCornerRadius('triangle', 120, 100);
  assert.ok(maxR > 10);
  const triPath = buildRoundedPolygonSvgPath(triPts, 12);
  assert.match(triPath, /A /);
  assert.equal(triPath.includes('Q '), false);
  assert.equal(triPath.includes('NaN'), false);

  const starPath = buildShapeSvgPath({
    shapeType: 'star',
    x: 10,
    y: 10,
    width: 140,
    height: 140,
    sides: 5,
    cornerRadius: 6,
    innerCornerRadius: 8,
  });
  assert.match(starPath, /A /);
  assert.equal(starPath.includes('Q '), false);
  assert.equal(starPath.includes('NaN'), false);
});

test('resolveShapeVertexRadii handles star innerCornerRadius and single-vertex Alt overrides', () => {
  const starMax = getStarCornerMaxRadii(160, 160, 5);
  assert.ok(starMax.outerMaxR > 8);
  assert.ok(starMax.innerMaxR > 8);

  const starRadii = resolveShapeVertexRadii({
    shapeType: 'star',
    width: 160,
    height: 160,
    sides: 5,
    cornerRadius: 4,
    innerCornerRadius: 10,
    vertexRadii: [9],
  });
  assert.equal(starRadii.length, 10);
  assert.equal(starRadii[0], 9); // vertex 0 overridden
  assert.equal(starRadii[2], 4); // other outer tips keep outer cornerRadius
  assert.equal(starRadii[1], 10); // inner vertices use innerCornerRadius
  assert.equal(starRadii[3], 10);

  // Oversized per-vertex radius clamps cleanly to outerMaxR
  const clampedRadii = resolveShapeVertexRadii({
    shapeType: 'star',
    width: 160,
    height: 160,
    sides: 5,
    cornerRadius: 4,
    innerCornerRadius: 10,
    vertexRadii: [99],
  });
  assert.equal(clampedRadii[0], starMax.outerMaxR);
});

test('computeCircularFilletSegments prevents adjacent overlap when mixed vertex radii collide', () => {
  const triPts = generateTrianglePoints(0, 0, 100, 100);
  const segs = computeCircularFilletSegments(triPts, [40, 40, 0]);
  assert.equal(segs.length, 3);
  // Arcs must never cross past the shared edge between vertex 0 and 1
  const edgeLen = Math.hypot(triPts[1].x - triPts[0].x, triPts[1].y - triPts[0].y);
  const d0 = Math.hypot(segs[0].exit.x - triPts[0].x, segs[0].exit.y - triPts[0].y);
  const d1 = Math.hypot(segs[1].enter.x - triPts[1].x, segs[1].enter.y - triPts[1].y);
  assert.ok(d0 + d1 <= edgeLen + 1e-3);
  assert.equal(segs[2].radius, 0);
});

test('getShapeCornerHandles generates inside-corner handles including star inner angles', () => {
  const rectObj: VectorObject = {
    id: 'rect_1',
    type: 'shape',
    shapeType: 'rect',
    x: 100,
    y: 100,
    width: 200,
    height: 120,
    rotation: 0,
    fill: '#90de4d',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
    cornerRadius: 0,
  };
  const handles = getShapeCornerHandles(rectObj, 0, 0, 1);
  assert.equal(handles.length, 4);
  const nw = handles[0];
  assert.equal(nw.cornerKey, 'nw');
  assert.equal(nw.vertexIndex, 0);
  assert.ok(nw.x > rectObj.x && nw.x < rectObj.x + rectObj.width);
  assert.ok(nw.y > rectObj.y && nw.y < rectObj.y + rectObj.height);

  // Dragging directly to maxTravel reaches maxRadius (60 for 200x120)
  const atMax = computeCornerRadiusFromPointerDrag(
    nw,
    nw.vertexX + nw.bisectorX * nw.maxTravel,
    nw.vertexY + nw.bisectorY * nw.maxTravel
  );
  assert.equal(atMax, 60);

  // Dragging back to vertex clamps at 0
  const atZero = computeCornerRadiusFromPointerDrag(nw, nw.vertexX, nw.vertexY);
  assert.equal(atZero, 0);

  // Triangle produces 3 inside-corner handles
  const triHandles = getShapeCornerHandles({ ...rectObj, shapeType: 'triangle' }, 0, 0, 1);
  assert.equal(triHandles.length, 3);

  // Star produces 10 handles (5 outer tips + 5 inner angles)
  const starHandles = getShapeCornerHandles(
    { ...rectObj, width: 200, height: 200, shapeType: 'star', sides: 5 },
    0,
    0,
    1
  );
  assert.equal(starHandles.length, 10);
  assert.equal(starHandles.filter((h) => !h.isInner).length, 5);
  assert.equal(starHandles.filter((h) => h.isInner).length, 5);

  // Ellipse & line have 0 handles
  assert.equal(getShapeCornerHandles({ ...rectObj, shapeType: 'ellipse' }).length, 0);
  assert.equal(getShapeCornerHandles({ ...rectObj, shapeType: 'line' }).length, 0);
});

test('canConvertVectorObjectToEditablePath blocks text objects from becoming rectangle paths', () => {
  assert.equal(canConvertVectorObjectToEditablePath({ type: 'text' }), false);
  assert.equal(canConvertVectorObjectToEditablePath({ type: 'shape' }), true);
  assert.equal(canConvertVectorObjectToEditablePath({ type: 'path' }), true);
  assert.equal(canConvertVectorObjectToEditablePath(null), false);
});
