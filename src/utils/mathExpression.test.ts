import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOrientationToDimensions,
  evaluateDimensionInput,
  evaluateMathExpression,
  resolveDocumentOrientation,
} from './mathExpression';

test('evaluateMathExpression supports +, -, *, /, parentheses, unary signs, and shorthand symbols', () => {
  assert.equal(evaluateMathExpression('1080*2'), 2160);
  assert.equal(evaluateMathExpression('(1080*2)'), 2160);
  assert.equal(evaluateMathExpression('3840 / 2'), 1920);
  assert.equal(evaluateMathExpression('1000 + 80 - 20'), 1060);
  assert.equal(evaluateMathExpression('100 + 20 * 3'), 160);
  assert.equal(evaluateMathExpression('(100 + 20) * 3'), 360);
  assert.equal(evaluateMathExpression('1080x2'), 2160);
  assert.equal(evaluateMathExpression('1080 × 2'), 2160);
  assert.equal(evaluateMathExpression('3840 ÷ 2'), 1920);
  assert.equal(evaluateMathExpression('10,5 * 2'), 21);
  assert.equal(evaluateMathExpression('-100 + 500'), 400);

  // Invalid / division by zero cases return null cleanly
  assert.equal(evaluateMathExpression('100 / 0'), null);
  assert.equal(evaluateMathExpression('abc'), null);
  assert.equal(evaluateMathExpression('1080*'), null);
  assert.equal(evaluateMathExpression(''), null);
});

test('evaluateDimensionInput rounds/clamps according to active unit and rejects non-positive inputs', () => {
  assert.equal(evaluateDimensionInput('1080*2', 'px'), 2160);
  assert.equal(evaluateDimensionInput('5000*4', 'px'), 10000);
  assert.equal(evaluateDimensionInput('2+3', 'px'), 10);
  assert.equal(evaluateDimensionInput('210/2', 'mm'), 105);
  assert.equal(evaluateDimensionInput('10/3', 'in'), 3.33);
  assert.equal(evaluateDimensionInput('100 - 200', 'px'), null);
});

test('orientation helpers identify and swap width/height cleanly', () => {
  assert.equal(resolveDocumentOrientation(1920, 1080), 'landscape');
  assert.equal(resolveDocumentOrientation(1080, 1920), 'portrait');
  assert.equal(resolveDocumentOrientation(1080, 1080), 'landscape');

  assert.deepEqual(applyOrientationToDimensions(1920, 1080, 'portrait'), { width: 1080, height: 1920 });
  assert.deepEqual(applyOrientationToDimensions(1080, 1920, 'portrait'), { width: 1080, height: 1920 });
  assert.deepEqual(applyOrientationToDimensions(1080, 1920, 'landscape'), { width: 1920, height: 1080 });
});
