import assert from 'node:assert/strict';
import test from 'node:test';
import { computeVirtualListRange } from './virtualList';

test('computeVirtualListRange handles empty lists cleanly', () => {
  const res = computeVirtualListRange({
    itemCount: 0,
    itemStridePx: 36,
    scrollTop: 120,
    viewportHeight: 360,
  });
  assert.deepEqual(res, {
    startIndex: 0,
    endIndex: 0,
    offsetTopPx: 0,
    totalHeightPx: 0,
  });
});

test('computeVirtualListRange renders all items for short lists inside viewport', () => {
  const res = computeVirtualListRange({
    itemCount: 5,
    itemStridePx: 36,
    scrollTop: 0,
    viewportHeight: 360,
    overscan: 4,
  });
  assert.equal(res.startIndex, 0);
  assert.equal(res.endIndex, 5);
  assert.equal(res.offsetTopPx, 0);
  assert.equal(res.totalHeightPx, 180);
});

test('computeVirtualListRange windows long scrolled lists with overscan and exact offset', () => {
  const res = computeVirtualListRange({
    itemCount: 300,
    itemStridePx: 36,
    scrollTop: 3600, // item 100 at top
    viewportHeight: 360, // 10 visible items (100..110)
    overscan: 5,
  });
  assert.equal(res.startIndex, 95);
  assert.equal(res.endIndex, 115);
  assert.equal(res.offsetTopPx, 95 * 36);
  assert.equal(res.totalHeightPx, 300 * 36);
});

test('computeVirtualListRange clamps scrollTop near list bottom and handles non-measured viewport', () => {
  const bottom = computeVirtualListRange({
    itemCount: 300,
    itemStridePx: 36,
    scrollTop: 999999,
    viewportHeight: 360,
    overscan: 4,
  });
  assert.equal(bottom.endIndex, 300);
  assert.equal(bottom.startIndex, 286);

  const fallbackViewport = computeVirtualListRange({
    itemCount: 100,
    itemStridePx: 36,
    scrollTop: 0,
    viewportHeight: 0,
    overscan: 2,
  });
  assert.equal(fallbackViewport.startIndex, 0);
  assert.equal(fallbackViewport.endIndex, 14);
});
