import test from 'node:test';
import assert from 'node:assert/strict';
import { materializeLayersForProjectSaveBinary } from '../engine/DocumentExporter';
import { SurfaceStore } from '../engine/SurfaceStore';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import { applyHydratedPatchesToLayerList, createInitialHistoryState, historyReducer } from '../state/historyMachine';
import { assetsForCami, isolateCamiOpening, layersForCami } from '../state/workspaceIsolation';
import { TiledSurface } from '../engine/TiledSurface';
import type { DocumentSettings, Layer } from '../types/editor';
import { buildIncrementalRecoveryPlan, decodeRecoverySnapshot, prepareRestoredRecoveryProject } from './projectRecovery';
import { encodeTiledSurfaceBinarySync } from './camiTilesFormat';
import { createDefaultFilterData } from '../filters/registry';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { decodePng16Async, encodePng16Async } from './png16';
import { encodePbrU16Binary, exportCamaleonProject, prepareOpenCamaleonProject } from './projectFile';

test('opening and resaving two .cami versions with identical IDs preserves both rasters', async () => {
  const doc: DocumentSettings = {
    id: 'same_doc', name: 'Two revisions', mode: 'hybrid', width: 1, height: 1,
    unit: 'px', dpi: 72, backgroundColor: 'transparent', colorSpace: 'srgb',
  };
  const layer: Layer = {
    id: 'same_layer', name: 'Pixel', type: 'raster', visible: true, locked: false,
    opacity: 1, blendMode: 'normal', x: 0, y: 0, width: 1, height: 1,
    surfaceWidth: 1, surfaceHeight: 1,
  };
  const open = (file: Blob) => prepareOpenCamaleonProject(file, async () => {
    throw new Error('Expected a binary CTIL surface');
  }, '__selection__');

  // Build independent inputs without warming the incremental save cache.
  for (const rgba of [[255, 0, 0, 255], [0, 0, 255, 255]]) {
    const input = new TiledSurface('original', 1, 1);
    input.writeRect(0, 0, 1, 1, Uint8ClampedArray.from(rgba));
    const original = await exportCamaleonProject(doc, [layer], undefined, undefined, undefined, {
      layerRaster: new Map([[layer.id, encodeTiledSurfaceBinarySync(input)]]),
    });
    const opened = await open(original);
    const saved = await materializeLayersForProjectSaveBinary(opened.layers, opened.stagedStore);
    const file = await exportCamaleonProject(
      opened.document, saved.layers, undefined, undefined, undefined, saved.binaryAssets
    );
    const reopened = await open(file);
    const id = reopened.layers[0].surfaceId;
    assert.ok(id);
    const result = reopened.stagedStore.get(id);
    assert.ok(result);
    assert.deepEqual(Array.from(result.readFullRgba()), rgba);
  }
});

test('two open .cami tabs hydrate and save hidden rasters and saved selections independently', async () => {
  const doc: DocumentSettings = {
    id: 'shared', name: 'Shared', mode: 'hybrid', width: 1, height: 1,
    unit: 'px', dpi: 72, backgroundColor: 'transparent', colorSpace: 'srgb',
  };
  const layer: Layer = {
    id: 'L1', name: 'Hidden', type: 'raster', visible: false, locked: false,
    opacity: 1, blendMode: 'normal', x: 0, y: 0, width: 1, height: 1,
    surfaceWidth: 1, surfaceHeight: 1,
  };
  const selection = {
    id: 'S1', name: 'Selection', width: 1, height: 1,
    createdAt: '2026-01-01T00:00:00.000Z', imageDataUrl: '',
  };
  const read = (file: Blob, lazyHiddenLayers = false) => prepareOpenCamaleonProject(
    file, async () => { throw new Error('Expected CTIL'); }, SELECTION_SURFACE_ID, { lazyHiddenLayers }
  );
  const openTab = async (value: number) => {
    const raster = new TiledSurface('original', 1, 1);
    raster.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(value, 0, 0, 255));
    const mask = new TiledSurface('mask', 1, 1, [255, 255, 255, value]);
    const file = await exportCamaleonProject(doc, [layer], undefined, [selection], undefined, {
      layerRaster: new Map([[layer.id, encodeTiledSurfaceBinarySync(raster)]]),
      savedSelections: new Map([[selection.id, encodeTiledSurfaceBinarySync(mask)]]),
    });
    return isolateCamiOpening(await read(file, true));
  };
  const a = await openTab(41);
  const b = await openTab(219);
  const store = new SurfaceStore();
  store.mergeFrom(a.stagedStore);
  store.mergeFrom(b.stagedStore);
  assert.ok(a.deferredHydrator && b.deferredHydrator);
  assert.deepEqual(await a.deferredHydrator.hydrateLayers([b.layers[0].id]), []);
  const historyA = createInitialHistoryState(doc, a.layers);
  for (const tab of [b, a]) {
    const [patch] = await tab.deferredHydrator!.hydrateAll();
    assert.equal(patch.layerId, tab.layers[0].id);
    store.mergeFrom(patch.hydratedStore);
    const patches = new Map([[patch.layerId, patch]]);
    tab.layers = applyHydratedPatchesToLayerList(tab.layers, patches);
    const updated = historyReducer(historyA, { type: 'PATCH_HYDRATED_LAYERS', patches });
    assert.equal(updated.stack[0].layers[0].surfaceId, tab === a ? patch.surfaceId : undefined);
  }
  for (const tab of [a, b]) {
    const saved = await materializeLayersForProjectSaveBinary(tab.layers, store);
    const plan = buildIncrementalRecoveryPlan({
      sessionId: 'draft', document: doc, layers: tab.layers, activeLayerId: '',
      savedSelections: tab.savedSelections, surfaceStore: store, hasUnsavedChanges: true,
    }, new Map());
    const snapshot = decodeRecoverySnapshot(plan.meta, plan.upsertTiles);
    const restored = prepareRestoredRecoveryProject(snapshot, SELECTION_SURFACE_ID);
    assert.equal(restored.layers[0].visible, false);
    assert.equal(restored.stagedStore.get(restored.layers[0].surfaceId!)!.readFullRgba()[0], tab === a ? 41 : 219);
    const mask = store.get(tab.savedSelections[0].surfaceId)!;
    const file = await exportCamaleonProject(
      doc, layersForCami(saved.layers), undefined, [selection], undefined, {
        ...assetsForCami(saved.layers, saved.binaryAssets),
        savedSelections: new Map([[selection.id, encodeTiledSurfaceBinarySync(mask)]]),
      }
    );
    const reopened = await read(file);
    const value = tab === a ? 41 : 219;
    assert.equal(reopened.layers[0].id, layer.id);
    assert.equal(reopened.savedSelections[0].id, selection.id);
    assert.equal(reopened.stagedStore.get(reopened.layers[0].surfaceId!)!.readFullRgba()[0], value);
    assert.equal(reopened.stagedStore.get(reopened.savedSelections[0].surfaceId)!.readFullRgba()[3], value);
  }
});

test('edited native height values round-trip through .cami and PNG16 without quantizing neighbors', async () => {
  const doc: DocumentSettings = {
    id: 'relief', name: 'Relief', mode: 'hybrid', width: 2, height: 1,
    unit: 'px', dpi: 72, backgroundColor: 'transparent', colorSpace: 'srgb',
  };
  const layer: Layer = {
    id: 'native', name: 'Height', type: 'raster', visible: true, locked: false, opacity: 1,
    blendMode: 'normal', x: 0, y: 0, width: 2, height: 1, surfaceId: 'preview',
    surfaceWidth: 2, surfaceHeight: 1, technicalMapMeta: {
      role: 'height', bitDepth: 16, autoUpdate: false, isNonColorData: true, manuallyEdited: true,
      filterData: createDefaultFilterData('height-map'),
    },
  };
  const store = new SurfaceStore();
  const preview = store.create('preview', 2, 1);
  preview.writeRect(0, 0, 2, 1, Uint8ClampedArray.of(4, 4, 4, 255, 48, 48, 48, 255));
  technicalMapStore.set(layer.id, 2, 1, 1, 16, Uint16Array.of(1001, 12345));
  try {
    const delta = preview.beginDelta();
    preview.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(255, 255, 255, 255), delta);
    technicalMapStore.commitStroke(layer.id, preview, preview.commitDelta(delta), { channels: 1, bitDepth: 16 });
    const saved = await materializeLayersForProjectSaveBinary([layer], store);
    const bytes = encodePbrU16Binary(technicalMapStore.get(layer.id)!);
    const file = await exportCamaleonProject(doc, layersForCami(saved.layers), undefined, undefined,
      undefined, assetsForCami(saved.layers, { ...saved.binaryAssets, pbr16Bit: new Map([[layer.id, bytes]]) }));
    const opened = isolateCamiOpening(await prepareOpenCamaleonProject(file, async () => {
      throw new Error('Expected CTIL');
    }, SELECTION_SURFACE_ID));
    const map = opened.pbr16BitBuffers.get(opened.layers[0].id)!;
    assert.deepEqual([...map.u16], [65535, 12345]);
    const png = await encodePng16Async(map.u16, map.width, map.height, map.channels);
    const decoded = await decodePng16Async(png);
    assert.deepEqual([...decoded.data], [65535, 12345]);
  } finally {
    technicalMapStore.delete(layer.id);
  }
});
