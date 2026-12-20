import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemorySwapBackingStore, OpfsTileSwapManager } from './opfsTileSwap';
import {
  DEFAULT_PERFORMANCE_CONFIG,
  normalizePerformanceConfig,
} from './opfsSwapConfig';

test('normalizePerformanceConfig clamps invalid RAM/OPFS budgets and preserves valid flags', () => {
  const res = normalizePerformanceConfig({
    maxRamTilesMB: 10,
    maxOpfsSwapMB: 99999,
    opfsSwapEnabled: false,
    gpuPrecision: 'force-8u',
    computeBackend: 'webgl2',
  });
  assert.equal(res.maxRamTilesMB, 64);
  assert.equal(res.maxOpfsSwapMB, 8192);
  assert.equal(res.opfsSwapEnabled, false);
  assert.equal(res.gpuPrecision, 'force-8u');
  assert.equal(res.computeBackend, 'webgl2');

  const fallback = normalizePerformanceConfig(undefined);
  assert.deepEqual(fallback, DEFAULT_PERFORMANCE_CONFIG);
});

test('OpfsTileSwapManager evicts coldest unpinned tiles to OPFS and hydrates them transparently', async () => {
  const backing = new InMemorySwapBackingStore();
  // 1 MB RAM budget test via direct byte override using a 64 MB budget with large synthetic sizes
  const mgr = new OpfsTileSwapManager({
    backingStore: backing,
    config: { opfsSwapEnabled: true, maxRamTilesMB: 64, maxOpfsSwapMB: 256, swapHistorySnapshots: true },
  });

  const tileA = new Uint8Array([1, 2, 3, 4]);
  const tileB = new Uint8Array([5, 6, 7, 8]);
  const tileC = new Uint8Array([9, 10, 11, 12]);

  await mgr.put('layer1:0:0', tileA, 'tile', false);
  await mgr.put('layer1:1:0', tileB, 'tile', false);
  await mgr.put('layer2:0:0', tileC, 'tile', true); // pinned

  assert.equal(mgr.getLocation('layer1:0:0'), 'ram');
  assert.equal(mgr.getLocation('layer2:0:0'), 'ram');

  // Force cold offload to OPFS; pinned tile stays in RAM
  const evicted = await mgr.flushColdToOpfs();
  assert.equal(evicted, 2);
  assert.equal(mgr.getLocation('layer1:0:0'), 'opfs');
  assert.equal(mgr.getLocation('layer1:1:0'), 'opfs');
  assert.equal(mgr.getLocation('layer2:0:0'), 'ram');
  assert.equal(backing.size(), 2);
  assert.equal(mgr.getHotSync('layer1:0:0'), null);

  // Hydrate transparently from OPFS
  const restored = await mgr.get('layer1:0:0');
  assert.deepEqual(restored, tileA);
  assert.equal(mgr.getLocation('layer1:0:0'), 'ram');
  assert.equal(backing.size(), 1);

  const stats = mgr.getStats();
  assert.equal(stats.evictedToOpfsTotal, 2);
  assert.equal(stats.hydratedFromOpfsTotal, 1);
  assert.equal(stats.swappedCount, 1);
  assert.equal(stats.hotTileCount, 2);
});

test('OpfsTileSwapManager offloads history snapshots directly and respects clearAll', async () => {
  const backing = new InMemorySwapBackingStore();
  const mgr = new OpfsTileSwapManager({
    backingStore: backing,
    config: { opfsSwapEnabled: true, swapHistorySnapshots: true },
  });

  const snap = new Uint8Array(1024);
  snap.fill(42);
  const offloaded = await mgr.offloadDirect('hist:step-1', snap, 'history');
  assert.equal(offloaded, true);
  assert.equal(mgr.getLocation('hist:step-1'), 'opfs');

  const restored = await mgr.get('hist:step-1');
  assert.equal(restored?.length, 1024);
  assert.equal(restored?.[0], 42);

  await mgr.clearAll();
  assert.equal(mgr.has('hist:step-1'), false);
  assert.equal(backing.size(), 0);
});
