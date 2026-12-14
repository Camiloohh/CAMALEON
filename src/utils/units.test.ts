import test from 'node:test';
import assert from 'node:assert/strict';
import { unitToPixels, pixelsToUnit, formatPhysicalDimensions } from './units';

test('unitToPixels converts inches correctly at 300 DPI', () => {
  assert.equal(unitToPixels(1, 'in', 300), 300);
  assert.equal(unitToPixels(2, 'in', 300), 600);
});

test('unitToPixels converts mm and cm accurately at 300 DPI', () => {
  // 25.4 mm = 1 inch = 300 px
  assert.equal(unitToPixels(25.4, 'mm', 300), 300);
  // 2.54 cm = 1 inch = 300 px
  assert.equal(unitToPixels(2.54, 'cm', 300), 300);
});

test('pixelsToUnit converts pixels back to target unit', () => {
  assert.equal(pixelsToUnit(300, 'in', 300), 1);
  assert.equal(pixelsToUnit(300, 'mm', 300), 25.4);
  assert.equal(pixelsToUnit(300, 'cm', 300), 2.54);
});

test('formatPhysicalDimensions creates human readable string', () => {
  const formatted = formatPhysicalDimensions(300, 300, 'in', 300);
  assert.equal(formatted, '1 × 1 in');
});
