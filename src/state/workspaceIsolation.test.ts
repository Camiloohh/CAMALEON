import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DOC, SELECTION_SURFACE_ID as selection } from '../constants/initialProject';
import { SurfaceStore } from '../engine/SurfaceStore';
import type { Layer, LayerMask } from '../types/editor';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { buildIncrementalRecoveryPlan, decodeRecoverySnapshot, buildRecoverySnapshot, prepareRestoredRecoveryProject } from '../utils/projectRecovery';
import { createInitialHistoryState, historyReducer, applyHistoryTileTransition } from './historyMachine';
import { captureSelectionSurfaceSnapshot, restoreSelectionSurfaceSnapshot } from './workspaceDocuments';
import { assetsForCami, isolateCamiOpening, isolateRecoveryOpening, layersForCami } from './workspaceIsolation';

function openCopy(value: number) {
  const store = new SurfaceStore();
  const mask = (id: string): LayerMask => {
    store.create(id, 1, 1, [value, value, value, 255], 1);
    return {
      id, surfaceId: id, imageDataUrl: '', enabled: true, linked: true,
      density: 100, feather: 0, x: 0, y: 0, width: 1, height: 1,
    };
  };
  const base: Layer = {
    id: 'parent', name: 'Group', type: 'group', visible: true,
    locked: false, opacity: 1, blendMode: 'normal', x: 0, y: 0,
  };
  const route = {
    kind: 'layer', layerId: 'L1', sourceChannel: 'r', constantValue: 0,
    invert: false, minOut: 0, maxOut: 1,
  } as const;
  store.create('surf_L1', 1, 1).writeRect(0, 0, 1, 1, Uint8ClampedArray.of(value, 0, 0, 255));
  store.create('saved', 1, 1, [255, 255, 255, value]);
  return isolateCamiOpening({
    document: { ...INITIAL_DOC, width: 1, height: 1 },
    layers: [
      base,
      { ...base, id: 'L1', parentId: base.id, type: 'raster', surfaceId: 'surf_L1',
        mask: mask('mask'), smartFiltersMask: mask('filters') },
      { ...base, id: 'packed', type: 'raster', technicalMapMeta: {
        role: 'packed', bitDepth: 16, isNonColorData: true, autoUpdate: true, sourceLayerId: 'L1',
        filterData: {
          type: 'channel-packing', preset: 'custom', r: route, g: route, b: route, a: route,
          resampleMode: 'nearest', bitDepth: 16, previewChannel: 'rgba',
        },
      } },
    ],
    stagedStore: store,
    selectionSurface: store.create(selection, 1, 1, [255, 255, 255, value]),
    savedSelections: [{ id: 's', name: 'S', surfaceId: 'saved', width: 1, height: 1, createdAt: 1 }],
    customFonts: [],
    pbr16BitBuffers: new Map([['packed', {
      width: 1, height: 1, channels: 1, bitDepth: 16, u16: Uint16Array.of(value * 257),
    }]]),
  });
}

test('undo in A leaves B intact after opening an identical project or its recovery snapshot', () => {
  for (const recover of [false, true]) {
    const a = openCopy(255);
    const other = openCopy(0);
    const snapshot = buildRecoverySnapshot({
      ...other, surfaceStore: other.stagedStore, selectionSurfaceId: selection,
      activeLayerId: other.layers[1].id, hasUnsavedChanges: true,
    });
    const b = recover
      ? isolateRecoveryOpening(prepareRestoredRecoveryProject(snapshot, selection))
      : other;
    if ('activeLayerId' in b) assert.equal(b.activeLayerId, b.layers[1].id);
    const store = new SurfaceStore();
    store.mergeFrom(a.stagedStore);
    const first = store.get(a.layers[1].surfaceId!)!;
    const delta = first.beginDelta();
    first.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(90, 0, 0, 255), delta);
    const history = historyReducer(createInitialHistoryState(a.document, a.layers), {
      type: 'PUSH', doc: a.document, layers: a.layers, actionName: 'Paint A',
      deltas: [first.commitDelta(delta)],
    });
    const prev = captureSelectionSurfaceSnapshot(store, selection);
    store.mergeFrom(b.stagedStore);
    assert.equal(store.get(selection)!.readFullRgba()[3], 0);
    const second = store.get(b.layers[1].surfaceId!)!;
    second.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(0, 0, 255, 255));
    restoreSelectionSurfaceSnapshot(store, selection, 1, 1, prev);
    assert.equal(store.get(selection)!.readFullRgba()[3], 255);
    assert.equal(first.readFullRgba()[0], 90);
    applyHistoryTileTransition(history.index, 0, history.stack, store);
    assert.deepEqual([...first.readFullRgba()], [255, 0, 0, 255]);
    assert.deepEqual([...second.readFullRgba()], [0, 0, 255, 255]);
    for (const key of ['mask', 'smartFiltersMask'] as const) {
      assert.notEqual(a.layers[1][key]?.surfaceId, b.layers[1][key]?.surfaceId);
      assert.ok(store.has(b.layers[1][key]!.surfaceId!));
    }
    assert.equal(store.get(a.savedSelections[0].surfaceId)!.readFullRgba()[3], 255);
    assert.equal(store.get(b.savedSelections[0].surfaceId)!.readFullRgba()[3], 0);
    assert.deepEqual(layersForCami(b.layers).map(l => l.id), ['parent', 'L1', 'packed']);
  }
});

test('groups, PBR routes and 16-bit assets follow their opening and round-trip to file IDs', () => {
  const a = openCopy(123);
  const b = openCopy(222);
  const buffers = new Map([...a.pbr16BitBuffers, ...b.pbr16BitBuffers]);
  assert.equal(buffers.size, 2);
  const [parent, source, packed] = a.layers;
  assert.equal(buffers.get(packed.id)?.u16[0], 123 * 257);
  assert.equal(source.parentId, parent.id);
  const checkSource = (layer: Layer, id: string) => {
    const meta = layer.technicalMapMeta!;
    assert.equal(meta.sourceLayerId, id);
    assert.ok(meta.filterData.type === 'channel-packing');
    assert.equal(meta.filterData.r.layerId, id);
  };
  checkSource(packed, source.id);
  const saved = layersForCami([...a.layers, { ...source, id: 'copy' }]);
  assert.equal(saved[1].parentId, 'parent');
  assert.equal(saved[1].mask?.surfaceId, undefined);
  assert.equal(saved[3].id, 'copy');
  assert.ok(saved.every(layer => !layer.workspaceOrigin));
  checkSource(saved[2], 'L1');
  const bytes = Uint8Array.of(1, 2);
  const assets = assetsForCami(a.layers, { pbr16Bit: new Map([[packed.id, bytes]]) });
  assert.equal(assets.pbr16Bit?.get('packed'), bytes);
});

test('hidden pixels, masks and native maps survive two recovery cycles with fresh layer IDs', () => {
  const original = openCopy(97);
  original.layers[1].visible = false;
  let layers = original.layers;
  let surfaceStore = original.stagedStore;
  let native = Uint16Array.of(12345);
  for (let cycle = 0; cycle < 2; cycle++) {
    const id = layers[2].id;
    technicalMapStore.set(id, 1, 1, 1, 16, native);
    try {
      const input = {
        sessionId: 'draft', document: original.document, layers, activeLayerId: layers[0].id,
        surfaceStore, hasUnsavedChanges: true, savedSelections: [], selectionSurfaceId: selection,
      };
      const plan = buildIncrementalRecoveryPlan(input, new Map());
      const next = buildIncrementalRecoveryPlan(input, plan.nextTracker);
      assert.equal(next.upsertTiles.length, 0);
      const snapshot = decodeRecoverySnapshot(next.meta, plan.upsertTiles);
      const restored = isolateRecoveryOpening(prepareRestoredRecoveryProject(snapshot, selection));
      assert.notEqual(restored.layers[2].id, id);
      native = restored.pbr16BitBuffers.get(restored.layers[2].id)!.u16.slice();
      assert.equal(native[0], 12345);
      assert.throws(() => decodeRecoverySnapshot(next.meta,
        plan.upsertTiles.filter(tile => !tile.surfaceId.startsWith('pbr16:'))), /16 bits/);
      layers = restored.layers;
      surfaceStore = restored.stagedStore;
      assert.equal(layers[1].visible, false);
      assert.equal(surfaceStore.get(layers[1].surfaceId!)!.readFullRgba()[0], 97);
      assert.equal(surfaceStore.get(layers[1].mask!.surfaceId!)!.readGrayRect(0, 0, 1, 1)[0], 97);
    } finally {
      technicalMapStore.delete(id);
    }
  }
});
