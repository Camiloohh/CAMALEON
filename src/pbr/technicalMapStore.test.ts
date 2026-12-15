import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DOC as doc } from '../constants/initialProject';
import { SurfaceStore } from '../engine/SurfaceStore';
import { compressDeltaInPlace } from '../engine/tileDeltaCompression';
import type { TiledSurface } from '../engine/TiledSurface';
import { applyHistoryTileTransition, computeSnapshotDeltaMemoryBytes } from '../state/historyMachine';
import { decodePng16Async, encodePng16Async } from '../utils/png16';
import { technicalMapStore as maps } from './technicalMapStore';

const gray = (v: number) => Uint8ClampedArray.of(v, v, v, 255);
const scalar = { channels: 1, bitDepth: 16 } as const;
const samples = (id: string) => [...maps.get(id)!.u16];

function paint(surf: TiledSurface, x: number, rgba: Uint8ClampedArray) {
  const delta = surf.beginDelta();
  surf.writeRect(x, 0, 1, 1, rgba, delta);
  return surf.commitDelta(delta);
}

test('a height stroke preserves neighboring samples through compressed undo, redo and PNG16', async () => {
  const store = new SurfaceStore();
  const surface = store.create('preview', 2, 1);
  surface.writeRect(0, 0, 2, 1, Uint8ClampedArray.of(...gray(4), ...gray(48)));
  maps.set('height', 2, 1, 1, 16, Uint16Array.of(1001, 12345));
  maps.set('derived', 1, 1, 1, 16, Uint16Array.of(22222));
  try {
    const delta = paint(surface, 0, gray(255));
    maps.commitStroke('height', surface, delta, scalar);
    assert.deepEqual(samples('height'), [65535, 12345]);
    const stack = [{ doc, layers: [] }, { doc, layers: [], deltas: [delta] }];
    assert.equal(computeSnapshotDeltaMemoryBytes(stack), 2 * 8 + 8);
    maps.trackRecomputed(delta, () => maps.set('derived', 1, 1, 1, 16, Uint16Array.of(33333)));
    compressDeltaInPlace(delta);
    applyHistoryTileTransition(1, 0, stack, store);
    assert.deepEqual(samples('height'), [1001, 12345]);
    assert.deepEqual(samples('derived'), [22222]);
    applyHistoryTileTransition(0, 1, stack, store);
    assert.deepEqual(samples('height'), [65535, 12345]);
    assert.deepEqual(samples('derived'), [33333]);
    const png = await encodePng16Async(maps.get('height')!.u16, 2, 1, 1);
    assert.deepEqual([...(await decodePng16Async(png)).data], [65535, 12345]);
  } finally {
    maps.clear();
  }
});

test('packed maps update only the painted channel on the short edge tile', () => {
  const store = new SurfaceStore();
  const surf = store.create('packed', 257, 1, [1, 2, 3, 255]);
  const data = new Uint16Array(257 * 4).fill(101);
  data.set([259, 511, 777, 65533], 256 * 4);
  maps.set('map', 257, 1, 4, 16, data);
  try {
    const delta = paint(surf, 256, Uint8ClampedArray.of(1, 14, 3, 255));
    maps.commitStroke('map', surf, delta, { channels: 4, bitDepth: 16 });
    assert.deepEqual(samples('map').slice(-5), [101, 259, 14 * 257, 777, 65533]);
    const stack = [{ doc, layers: [] }, { doc, layers: [], deltas: [delta] }];
    applyHistoryTileTransition(1, 0, stack, store);
    assert.deepEqual(samples('map').slice(-4), [259, 511, 777, 65533]);
  } finally {
    maps.clear();
  }
});

test('expanding a map preserves native samples, including after jumping across multiple strokes', () => {
  const store = new SurfaceStore();
  const src = store.create('source', 2, 1);
  src.writeRect(0, 0, 2, 1, Uint8ClampedArray.of(...gray(4), ...gray(48)));
  const expanded = src.cloneExpanded('wide', 1, 0, 258, 1);
  store.set(expanded);
  maps.set('map', 2, 1, 1, 16, Uint16Array.of(1001, 12345));
  try {
    const a = paint(expanded, 255, gray(50));
    maps.commitStroke('map', expanded, a, scalar);
    const b = paint(expanded, 256, gray(200));
    maps.commitStroke('map', expanded, b, scalar);
    const stack = [{ doc, layers: [] }, ...[a, b].map(d => ({ doc, layers: [], deltas: [d] }))];
    assert.deepEqual(samples('map').slice(-3), [50 * 257, 200 * 257, 12345]);
    applyHistoryTileTransition(2, 0, stack, store);
    assert.deepEqual(samples('map'), [1001, 12345]);
    applyHistoryTileTransition(0, 1, stack, store);
    assert.deepEqual(samples('map').slice(-3), [50 * 257, 1001, 12345]);
    applyHistoryTileTransition(1, 2, stack, store);
    assert.deepEqual(samples('map').slice(-3), [50 * 257, 200 * 257, 12345]);
  } finally {
    maps.clear();
  }
});

test('a whole-surface fill keeps precise samples that already matched the fill preview', () => {
  const store = new SurfaceStore();
  const surf = store.create('surface', 2, 1, [48, 48, 48, 255]);
  surf.writeRect(0, 0, 1, 1, gray(4));
  maps.set('map', 2, 1, 1, 16, Uint16Array.of(1001, 12345));
  try {
    const delta = surf.fillSolidWithDelta([48, 48, 48, 255]);
    maps.commitStroke('map', surf, delta, scalar);
    assert.deepEqual(samples('map'), [48 * 257, 12345]);
    maps.syncFromRgbaEdit('map', Uint8ClampedArray.of(...gray(255), ...gray(48)), 2, 1);
    assert.deepEqual(samples('map'), [65535, 12345]);
  } finally {
    maps.clear();
  }
});
