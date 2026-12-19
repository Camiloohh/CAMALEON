import assert from 'node:assert/strict';
import test from 'node:test';
import type { VectorObject } from '../types/editor';
import {
  applyVectorBoolean,
  computePolygonBoolean,
  polygonAbsArea,
} from './vectorBoolean';

function makeRect(id: string, x: number, y: number, w: number, h: number): VectorObject {
  return {
    id,
    type: 'shape',
    shapeType: 'rect',
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    fill: '#90de4d',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
  };
}

function sumArea(rings: Array<Array<{ x: number; y: number }>>): number {
  return rings.reduce((acc, r) => acc + polygonAbsArea(r), 0);
}

test('boolean operations on overlapping squares yield exact analytical areas', () => {
  // Square A: [0..100] x [0..100] (area = 10000)
  // Square B: [50..150] x [0..100] (area = 10000)
  // Overlap:  [50..100] x [0..100] (area = 5000)
  const sqA = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const sqB = [
    { x: 50, y: 0 },
    { x: 150, y: 0 },
    { x: 150, y: 100 },
    { x: 50, y: 100 },
  ];

  const union = computePolygonBoolean(sqA, sqB, 'union');
  assert.equal(union.length, 1);
  assert.ok(Math.abs(sumArea(union) - 15000) < 1e-2, `union area ${sumArea(union)}`);

  const intersect = computePolygonBoolean(sqA, sqB, 'intersect');
  assert.equal(intersect.length, 1);
  assert.ok(Math.abs(sumArea(intersect) - 5000) < 1e-2, `intersect area ${sumArea(intersect)}`);

  const subtract = computePolygonBoolean(sqA, sqB, 'subtract');
  assert.equal(subtract.length, 1);
  assert.ok(Math.abs(sumArea(subtract) - 5000) < 1e-2, `subtract area ${sumArea(subtract)}`);

  const exclude = computePolygonBoolean(sqA, sqB, 'exclude');
  assert.equal(exclude.length, 2);
  assert.ok(Math.abs(sumArea(exclude) - 10000) < 1e-2, `exclude area ${sumArea(exclude)}`);
});

test('applyVectorBoolean creates clean editable closed path VectorObject', () => {
  const a = makeRect('a', 10, 10, 100, 100);
  const b = makeRect('b', 60, 10, 100, 100);
  const res = applyVectorBoolean(a, b, 'union', 'merged_1');
  assert.ok(res);
  assert.equal(res.id, 'merged_1');
  assert.equal(res.type, 'path');
  assert.equal(res.closed, true);
  assert.equal(res.x, 10);
  assert.equal(res.y, 10);
  assert.equal(res.width, 150);
  assert.equal(res.height, 100);
  assert.equal(res.points?.length, 4);
  assert.equal(res.fill, '#90de4d');
});

test('exclude on overlapping diagonal squares emits 2 loops and compound SVG d', () => {
  const a = makeRect('a', 0, 0, 100, 100);
  const b = makeRect('b', 50, 50, 100, 100);
  const res = applyVectorBoolean(a, b, 'exclude', 'xor_1');
  assert.ok(res);
  assert.ok(res.d && res.d.includes('M ') && res.d.split('Z').length - 1 === 2);
});
