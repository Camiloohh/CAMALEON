import test from 'node:test';
import assert from 'node:assert/strict';
import { dissolveAlpha } from './dissolve';

test('dissolve applies opacity once, with identical coverage across band boundaries', () => {
  const data = new Uint8ClampedArray(32 * 32 * 4).fill(255);
  const lower = data.slice(data.length / 2);
  dissolveAlpha(data, 32, 0.5, 0);
  dissolveAlpha(lower, 32, 0.5, 16);
  assert.deepEqual(lower, data.slice(data.length / 2));
  const alpha = data.filter((_, i) => i % 4 === 3);
  assert.ok(alpha.every(v => v === 0 || v === 255));
  assert.ok(Math.abs(alpha.filter(Boolean).length - 512) < 64);
});
