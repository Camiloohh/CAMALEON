import test from 'node:test';
import assert from 'node:assert/strict';
import { SurfaceStore } from '../engine/SurfaceStore';
import {
  buildRecoverySnapshot,
  hydrateSurfaceFromRecovery,
  prepareRestoredRecoveryProject,
  serializeSurfaceForRecovery,
  shouldPromptRecovery,
} from './projectRecovery';
import { DocumentSettings, Layer, SavedSelectionEntry } from '../types/editor';

const sampleDoc: DocumentSettings = {
  id: 'doc_rec',
  name: 'Recuperacion Test',
  mode: 'hybrid',
  width: 640,
  height: 480,
  unit: 'px',
  dpi: 150,
  backgroundColor: 'transparent',
  colorSpace: 'srgb',
};

test('serializeSurfaceForRecovery and hydrateSurfaceFromRecovery preserve sparse tiles and pixel bytes losslessly', () => {
  const store = new SurfaceStore();
  const surf = store.create('surf_1', 640, 480, [0, 0, 0, 0]);
  surf.fillSolidWithDelta([144, 222, 77, 255], { x: 20, y: 30, width: 12, height: 8 });

  const serialized = serializeSurfaceForRecovery(surf);
  assert.equal(serialized.id, 'surf_1');
  assert.equal(serialized.width, 640);
  assert.equal(serialized.height, 480);
  assert.equal(serialized.tiles.length > 0, true);

  const hydrated = hydrateSurfaceFromRecovery(serialized);
  assert.deepEqual(Array.from(hydrated.readRect(25, 34, 1, 1)), [144, 222, 77, 255]);
  assert.deepEqual(Array.from(hydrated.readRect(0, 0, 1, 1)), [0, 0, 0, 0]);
  assert.equal(hydrated.version, surf.version);
});

test('buildRecoverySnapshot, shouldPromptRecovery, and prepareRestoredRecoveryProject restore full project without loss', () => {
  const store = new SurfaceStore();
  const layerSurf = store.create('surf_layer', 640, 480, [0, 0, 0, 0]);
  layerSurf.fillSolidWithDelta([255, 64, 32, 255], { x: 100, y: 120, width: 40, height: 30 });

  const maskSurf = store.create('surf_mask', 640, 480, [255, 255, 255, 255]);
  maskSurf.fillSolidWithDelta([0, 0, 0, 255], { x: 10, y: 10, width: 20, height: 20 });

  const selSurf = store.create('surf_selection_active', 640, 480, [255, 255, 255, 0]);
  selSurf.fillSolidWithDelta([255, 255, 255, 255], { x: 5, y: 5, width: 10, height: 10 });

  const savedSelSurf = store.create('surf_saved_sel_1', 640, 480, [255, 255, 255, 0]);
  savedSelSurf.fillSolidWithDelta([255, 255, 255, 255], { x: 50, y: 50, width: 15, height: 15 });

  const layer: Layer = {
    id: 'l_paint',
    name: 'Pintura',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 640,
    height: 480,
    surfaceId: 'surf_layer',
    surfaceWidth: 640,
    surfaceHeight: 480,
    mask: {
      id: 'm_1',
      imageDataUrl: '',
      surfaceId: 'surf_mask',
      enabled: true,
      linked: true,
      density: 100,
      feather: 0,
      backgroundValue: 255,
      x: 0,
      y: 0,
      width: 640,
      height: 480,
    },
  };

  const savedSelections: SavedSelectionEntry[] = [
    {
      id: 'sel_1',
      name: 'Selección Guardada',
      surfaceId: 'surf_saved_sel_1',
      width: 640,
      height: 480,
      createdAt: 1700000000000,
    },
  ];

  const cleanSnap = buildRecoverySnapshot({
    document: sampleDoc,
    layers: [layer],
    activeLayerId: 'l_paint',
    savedSelections,
    surfaceStore: store,
    hasUnsavedChanges: false,
    selectionSurfaceId: 'surf_selection_active',
  });
  assert.equal(shouldPromptRecovery(cleanSnap), false);
  assert.equal(shouldPromptRecovery(null), false);

  const dirtySnap = buildRecoverySnapshot({
    document: sampleDoc,
    layers: [layer],
    activeLayerId: 'l_paint',
    savedSelections,
    surfaceStore: store,
    hasUnsavedChanges: true,
    selectionSurfaceId: 'surf_selection_active',
    updatedAt: 1700000100000,
  });
  assert.equal(shouldPromptRecovery(dirtySnap), true);
  assert.equal(dirtySnap.surfaces.length, 4);

  const restored = prepareRestoredRecoveryProject(dirtySnap, 'surf_selection_active');
  assert.equal(restored.document.name, 'Recuperacion Test');
  assert.equal(restored.activeLayerId, 'l_paint');
  assert.equal(restored.layers[0].contentBounds?.x, 100);
  assert.equal(restored.layers[0].contentBounds?.width, 40);
  assert.deepEqual(
    Array.from(restored.stagedStore.get('surf_layer')!.readRect(110, 125, 1, 1)),
    [255, 64, 32, 255]
  );
  assert.deepEqual(
    Array.from(restored.stagedStore.get('surf_mask')!.readRect(15, 15, 1, 1)),
    [0, 0, 0, 255]
  );
  assert.deepEqual(
    Array.from(restored.selectionSurface.readRect(8, 8, 1, 1)),
    [255, 255, 255, 255]
  );
});

import {
  buildIncrementalRecoveryPlan,
  hydrateSurfacesFromTileRecords,
  isRecoverySessionForBrowser,
  makeRecoveryTilePk,
  makeWorkspaceTabRecoverySessionId,
} from './projectRecovery';

test('buildIncrementalRecoveryPlan only serializes changed tiles and tracks deletions/resets', () => {
  const store = new SurfaceStore();
  const surf = store.create('surf_4k_sim', 1024, 1024, [0, 0, 0, 0]);
  // Dirty tile (0,0) and tile (2,2)
  surf.fillSolidWithDelta([200, 10, 20, 255], { x: 16, y: 16, width: 32, height: 32 });
  surf.fillSolidWithDelta([10, 200, 30, 255], { x: 520, y: 520, width: 32, height: 32 });

  const layer: Layer = {
    id: 'l_1',
    name: 'Capa',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 1024,
    height: 1024,
    surfaceId: 'surf_4k_sim',
    surfaceWidth: 1024,
    surfaceHeight: 1024,
  };

  // Initial sync emits all populated tiles (2 tiles)
  const plan1 = buildIncrementalRecoveryPlan(
    {
      document: sampleDoc,
      layers: [layer],
      activeLayerId: 'l_1',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      updatedAt: 1000,
    },
    new Map()
  );
  assert.equal(plan1.upsertTiles.length, 2);
  assert.equal(plan1.deletePks.length, 0);
  assert.equal(plan1.deleteSurfaceIds.length, 0);

  // Modify ONLY tile (0,0); tile (2,2) stays untouched -> only 1 tile serialized
  surf.fillSolidWithDelta([50, 60, 70, 255], { x: 20, y: 20, width: 8, height: 8 });
  const plan2 = buildIncrementalRecoveryPlan(
    {
      document: sampleDoc,
      layers: [layer],
      activeLayerId: 'l_1',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      updatedAt: 2000,
    },
    plan1.nextTracker
  );
  assert.equal(plan2.upsertTiles.length, 1);
  assert.equal(plan2.upsertTiles[0].key, 0);
  assert.equal(plan2.deletePks.length, 0);

  // Clear tile (2,2) back to transparent -> prunes from tiles and emits deletePk
  surf.fillSolidWithDelta([0, 0, 0, 0], { x: 520, y: 520, width: 32, height: 32 });
  const key22 = surf.getTileKey(2, 2);
  const plan3 = buildIncrementalRecoveryPlan(
    {
      document: sampleDoc,
      layers: [layer],
      activeLayerId: 'l_1',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      updatedAt: 3000,
    },
    plan2.nextTracker
  );
  assert.equal(plan3.upsertTiles.length, 0);
  assert.deepEqual(plan3.deletePks, [makeRecoveryTilePk('surf_4k_sim', key22)]);

  // Hydrate back from accumulated tile records and verify pixels
  const recordMap = new Map<string, { pk: string; surfaceId: string; key: number; bytes: Uint8Array }>();
  for (const t of plan1.upsertTiles) recordMap.set(t.pk, t);
  for (const t of plan2.upsertTiles) recordMap.set(t.pk, t);
  for (const pk of plan3.deletePks) recordMap.delete(pk);

  const hydratedSurfaces = hydrateSurfacesFromTileRecords(
    plan3.meta.surfaces,
    Array.from(recordMap.values())
  );
  assert.equal(hydratedSurfaces.length, 1);
  const restoredSurf = hydrateSurfaceFromRecovery(hydratedSurfaces[0]);
  assert.deepEqual(Array.from(restoredSurf.readRect(22, 22, 1, 1)), [50, 60, 70, 255]);
  assert.deepEqual(Array.from(restoredSurf.readRect(525, 525, 1, 1)), [0, 0, 0, 0]);

  // Removing layer deletes surface tiles cleanly
  const plan4 = buildIncrementalRecoveryPlan(
    {
      document: sampleDoc,
      layers: [],
      activeLayerId: '',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      updatedAt: 4000,
    },
    plan3.nextTracker
  );
  assert.deepEqual(plan4.deleteSurfaceIds, ['surf_4k_sim']);
});

test('workspace tab recovery session scoping isolates background tab selectionSnapshotOverride from active surfaceStore', () => {
  const browserSid = 'tab_browser_1';
  const scoped1 = makeWorkspaceTabRecoverySessionId(browserSid, 'doctab_a');
  const scoped2 = makeWorkspaceTabRecoverySessionId(browserSid, 'doctab_b');

  assert.equal(isRecoverySessionForBrowser(browserSid, browserSid), true);
  assert.equal(isRecoverySessionForBrowser(scoped1, browserSid), true);
  assert.equal(isRecoverySessionForBrowser(scoped2, browserSid), true);
  assert.equal(isRecoverySessionForBrowser('tab_browser_other::tab::doctab_a', browserSid), false);

  const store = new SurfaceStore();
  // Active tab selection surface has one pixel pattern
  const activeSel = store.create('selection_surface', 64, 64, [255, 255, 255, 0]);
  activeSel.fillSolidWithDelta([11, 22, 33, 255], { x: 0, y: 0, width: 4, height: 4 });

  // Background tab has its own isolated selectionSnapshot
  const bgSnapTile = new Uint8Array(64 * 64 * 4);
  bgSnapTile[0] = 240;
  bgSnapTile[1] = 241;
  bgSnapTile[2] = 242;
  bgSnapTile[3] = 255;

  const bgPlan = buildIncrementalRecoveryPlan(
    {
      sessionId: scoped2,
      document: { ...sampleDoc, width: 64, height: 64 },
      layers: [],
      activeLayerId: '',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      selectionSurfaceId: 'selection_surface',
      selectionSnapshotOverride: {
        width: 64,
        height: 64,
        version: 7,
        tiles: [[0, bgSnapTile]],
      },
      updatedAt: 5000,
    },
    new Map()
  );

  assert.equal(bgPlan.meta.sessionId, scoped2);
  assert.equal(bgPlan.upsertTiles.length, 1);
  assert.equal(bgPlan.upsertTiles[0].bytes[0], 240);
  assert.equal(bgPlan.upsertTiles[0].bytes[1], 241);
  assert.equal(bgPlan.upsertTiles[0].pk, makeRecoveryTilePk('selection_surface', 0, scoped2));

  // Second run with same version should emit 0 upserts
  const bgPlan2 = buildIncrementalRecoveryPlan(
    {
      sessionId: scoped2,
      document: { ...sampleDoc, width: 64, height: 64 },
      layers: [],
      activeLayerId: '',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
      selectionSurfaceId: 'selection_surface',
      selectionSnapshotOverride: {
        width: 64,
        height: 64,
        version: 7,
        tiles: [[0, bgSnapTile]],
      },
      updatedAt: 6000,
    },
    bgPlan.nextTracker
  );
  assert.equal(bgPlan2.upsertTiles.length, 0);
});


test('only committed keys are restored, even after the tracker resets and a session reuses IDs', () => {
  const session = makeWorkspaceTabRecoverySessionId('browser', 'tab');
  const store = new SurfaceStore();
  const surface = store.create('raster', 257, 1);
  const input = {
    sessionId: session, document: sampleDoc, layers: [], activeLayerId: '',
    selectionSurfaceId: 'raster', surfaceStore: store, hasUnsavedChanges: true, savedSelections: [],
  };
  surface.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(255, 0, 0, 255));
  surface.writeRect(256, 0, 1, 1, Uint8ClampedArray.of(0, 0, 255, 255));
  const first = buildIncrementalRecoveryPlan(input, new Map());
  const rows = first.upsertTiles.map(rec => ({ ...rec, sessionId: undefined }));
  surface.fillSolidWithDelta([0, 0, 0, 0], { x: 0, y: 0, width: 256, height: 1 });
  const second = buildIncrementalRecoveryPlan(input, new Map());
  assert.equal(second.reconcile, true);
  const [restored] = hydrateSurfacesFromTileRecords(second.meta.surfaces, rows, session);
  assert.deepEqual(restored.tiles.map(([key]) => key), [1]);
  assert.throws(() => hydrateSurfacesFromTileRecords(second.meta.surfaces, [], session), /Bloque/);
  assert.throws(() => hydrateSurfacesFromTileRecords(second.meta.surfaces, [
    { ...rows[1], bytes: new Uint8Array(0) },
  ], session), /Bloque/);
  assert.throws(() => hydrateSurfacesFromTileRecords(second.meta.surfaces, rows, 'browser'), /Bloque/);
  surface.fillSolidWithDelta([0, 0, 0, 0]);
  const empty = buildIncrementalRecoveryPlan(input, new Map());
  assert.deepEqual(hydrateSurfacesFromTileRecords(empty.meta.surfaces, rows, session)[0].tiles, []);
});

test('replacing a tile with the same version still writes the replacement', () => {
  const surfaceStore = new SurfaceStore();
  const input = {
    document: sampleDoc, layers: [], activeLayerId: '', selectionSurfaceId: 'shared',
    surfaceStore, hasUnsavedChanges: true, savedSelections: [],
  };
  const paint = (value: number) => surfaceStore.create('shared', 1, 1)
    .writeRect(0, 0, 1, 1, Uint8ClampedArray.of(value, 0, 0, 255));
  paint(42);
  const old = buildIncrementalRecoveryPlan(input, new Map());
  paint(77);
  const fresh = buildIncrementalRecoveryPlan(input, old.nextTracker);
  assert.equal(fresh.upsertTiles[0].bytes[0], 77);
  assert.equal(buildIncrementalRecoveryPlan(input, fresh.nextTracker).upsertTiles.length, 0);
});
