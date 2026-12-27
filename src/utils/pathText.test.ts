import assert from 'node:assert/strict';
import test from 'node:test';
import type { VectorObject } from '../types/editor';
import { glyphPositions, projectPoint } from './pathText';
import { textGuide } from './vector';

test('fit uses proportional advances and wraps across the seam', () => {
  assert.deepEqual(glyphPositions([10, 30], 100, { textPathFit: true, textPathOffset: 50 }, true), [
    { distance: 62.5, scale: 2.5 }, { distance: 12.5, scale: 2.5 },
  ]);
  assert.deepEqual(glyphPositions([], 100, {}, true), []);
  assert.deepEqual(glyphPositions([10], 0, {}, true), []);
});

test('open paths do not wrap overflow and can run backwards', () => {
  assert.deepEqual(glyphPositions([10, 20], 100, { textPathReverse: true, textPathOffset: 90 }, false)
    .map(p => p.distance), [5, -10]);
  assert.equal(glyphPositions([10], 100, { textAlign: 'center' }, false)[0].distance, 50);
});

test('perspective keeps extrema and enlarges the foreground', () => {
  assert.deepEqual(projectPoint(1, 0, 0), { x: 1, y: 0 });
  assert.equal(projectPoint(0, -1, 45).y, -1);
  assert.equal(projectPoint(0, 1, 45).y, 1);
  assert.ok(projectPoint(0.5, 0.5, 45).x > projectPoint(0.5, -0.5, 45).x);
});

test('ellipse and line guides preserve source position', () => {
  const obj = { type: 'shape', x: 10, y: 20, width: 100, height: 60 } as VectorObject;
  assert.equal(textGuide({ ...obj, shapeType: 'ellipse' }), 'M60 80 A50 30 0 1 0 60 20 A50 30 0 1 0 60 80 Z');
  assert.equal(textGuide({ ...obj, shapeType: 'line', lineFlipped: true }), 'M10 80 L110 20');
});
