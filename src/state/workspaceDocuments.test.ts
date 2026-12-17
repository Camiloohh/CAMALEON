import test from 'node:test';
import assert from 'node:assert/strict';
import { SurfaceStore } from '../engine/SurfaceStore';
import { createInitialHistoryState, historyReducer } from './historyMachine';
import {
  captureSelectionSurfaceSnapshot,
  collectAllOpenTabsReachableSurfaceIds,
  collectDirtyWorkspaceTabsForRecovery,
  computeNextActiveTabAfterClose,
  hasAnyUnsavedWorkspaceTab,
  restoreSelectionSurfaceSnapshot,
  WorkspaceDocumentTab,
} from './workspaceDocuments';
import { DocumentSettings, Layer } from '../types/editor';

function makeDoc(id: string, name: string): DocumentSettings {
  return {
    id,
    name,
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };
}

function makeRasterLayer(id: string, surfaceId: string): Layer {
  return {
    id,
    name: id,
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    surfaceId,
    surfaceWidth: 400,
    surfaceHeight: 300,
  };
}

function makeTab(tabId: string, docName: string, surfaceId: string): WorkspaceDocumentTab {
  const doc = makeDoc(`doc_${tabId}`, docName);
  const layers = [makeRasterLayer(`layer_${tabId}`, surfaceId)];
  return {
    tabId,
    doc,
    layers,
    activeLayerId: layers[0].id,
    selectedLayerIds: [layers[0].id],
    selectedVectorObjectId: null,
    activeEditTarget: 'layer',
    maskViewMode: 'normal',
    savedSelections: [],
    selectionClipboard: null,
    selectionSnapshot: null,
    historyState: createInitialHistoryState(doc, layers, 50, 'Init'),
    linkedFileHandle: null,
    linkedFileName: null,
    zoom: 1,
    viewRotation: 0,
    viewFlipH: false,
    viewFlipV: false,
    mirror: { enabled: false, orientation: 'vertical', axisX: 200 },
  };
}

test('collectAllOpenTabsReachableSurfaceIds protects inactive background tab surfaces from pruning', () => {
  const tabA = makeTab('t1', 'Doc A', 'surf_tab_a');
  let histB = createInitialHistoryState(makeDoc('d2', 'Doc B'), [makeRasterLayer('l2', 'surf_tab_b')]);
  histB = historyReducer(histB, {
    type: 'PUSH',
    actionName: 'Add Undo Branch Surface',
    doc: makeDoc('d2', 'Doc B'),
    layers: [makeRasterLayer('l2', 'surf_tab_b_v2')],
  });
  const tabB: WorkspaceDocumentTab = {
    ...makeTab('t2', 'Doc B', 'surf_tab_b_v2'),
    historyState: histB,
  };

  const keep = collectAllOpenTabsReachableSurfaceIds(
    [tabA, tabB],
    't1',
    tabA.historyState,
    tabA.layers,
    ['selection_surface']
  );

  assert.equal(keep.has('surf_tab_a'), true);
  assert.equal(keep.has('surf_tab_b'), true);
  assert.equal(keep.has('surf_tab_b_v2'), true);
  assert.equal(keep.has('selection_surface'), true);
});

test('captureSelectionSurfaceSnapshot and restoreSelectionSurfaceSnapshot isolate tab selection masks', () => {
  const store = new SurfaceStore();
  const selSurf = store.create('selection_surface', 200, 200, [255, 255, 255, 0]);
  selSurf.fillSolidWithDelta([255, 255, 255, 255], { x: 10, y: 12, width: 20, height: 20 });

  const snapA = captureSelectionSurfaceSnapshot(store, 'selection_surface');
  assert.ok(snapA);

  // Switch to Tab B (no selection)
  const cleanB = restoreSelectionSurfaceSnapshot(store, 'selection_surface', 400, 300, null);
  assert.equal(cleanB.width, 400);
  assert.deepEqual(Array.from(cleanB.readRect(15, 15, 1, 1)), [255, 255, 255, 0]);

  // Switch back to Tab A -> original selection restored
  const restoredA = restoreSelectionSurfaceSnapshot(store, 'selection_surface', 200, 200, snapA);
  assert.equal(restoredA.width, 200);
  assert.deepEqual(Array.from(restoredA.readRect(15, 15, 1, 1)), [255, 255, 255, 255]);
});

test('computeNextActiveTabAfterClose selects neighbor tab cleanly', () => {
  const t1 = makeTab('t1', 'Uno', 's1');
  const t2 = makeTab('t2', 'Dos', 's2');
  const t3 = makeTab('t3', 'Tres', 's3');

  const closeActive = computeNextActiveTabAfterClose([t1, t2, t3], 't2', 't2');
  assert.equal(closeActive.remainingTabs.length, 2);
  assert.equal(closeActive.nextActiveTab?.tabId, 't3');

  const closeBackground = computeNextActiveTabAfterClose([t1, t2, t3], 't1', 't3');
  assert.equal(closeBackground.remainingTabs.length, 2);
  assert.equal(closeBackground.nextActiveTab?.tabId, 't3');
});

test('hasAnyUnsavedWorkspaceTab and collectDirtyWorkspaceTabsForRecovery detect dirty background tabs when active tab is clean', () => {
  const cleanActive = makeTab('t_active', 'Clean Active', 's_active');
  let dirtyBgHist = createInitialHistoryState(makeDoc('d_bg', 'Dirty BG'), [makeRasterLayer('l_bg', 's_bg')]);
  dirtyBgHist = historyReducer(dirtyBgHist, {
    type: 'PUSH',
    actionName: 'Brush Stroke',
    doc: makeDoc('d_bg', 'Dirty BG'),
    layers: [{ ...makeRasterLayer('l_bg', 's_bg'), opacity: 0.75 }],
  });
  const dirtyBgTab: WorkspaceDocumentTab = {
    ...makeTab('t_bg', 'Dirty BG', 's_bg'),
    historyState: dirtyBgHist,
    selectionSnapshot: {
      width: 400,
      height: 300,
      version: 3,
      tiles: [[0, new Uint8Array([255, 255, 255, 255])]],
    },
  };
  const cleanBgTab = makeTab('t_bg_clean', 'Clean BG', 's_bg_clean');

  // Even when active tab is clean (false), dirty background tab triggers true
  assert.equal(
    hasAnyUnsavedWorkspaceTab([cleanActive, dirtyBgTab, cleanBgTab], 't_active', false),
    true
  );
  // All clean -> false
  assert.equal(
    hasAnyUnsavedWorkspaceTab([cleanActive, cleanBgTab], 't_active', false),
    false
  );

  // Collect dirty tabs skips clean active & clean bg, keeps dirty bg with its selectionSnapshot
  const dirtyList = collectDirtyWorkspaceTabsForRecovery({
    tabs: [cleanActive, dirtyBgTab, cleanBgTab],
    activeTabId: 't_active',
    activeHasUnsavedChanges: false,
    activeDoc: cleanActive.doc,
    activeLayers: cleanActive.layers,
    activeLayerId: cleanActive.activeLayerId,
    activeSavedSelections: [],
  });
  assert.equal(dirtyList.length, 1);
  assert.equal(dirtyList[0].tabId, 't_bg');
  assert.equal(dirtyList[0].isActive, false);
  assert.equal(dirtyList[0].selectionSnapshot?.version, 3);
});
