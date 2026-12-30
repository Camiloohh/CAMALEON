import { createDefaultFilterData } from '../filters/registry';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialHistoryState,
  historyReducer,
  selectCanRedo,
  selectCanUndo,
  selectCurrentHistorySnapshot,
} from './historyMachine';
import {
  canLayerHaveMask,
  INITIAL_MODAL_STATE,
  isModalOpen,
  modalReducer,
  resolveDeleteShortcutAction,
  resolveEffectiveEditTarget,
  sanitizeFreeTransformForLayers,
  shouldFreeTransformCancelOnToolChange,
  shouldHandleCanvasShortcut,
  shouldHandleUndoRedoShortcut,
} from './editorMachines';
import {
  CanvasInteractionFlags,
  computeHandleInverseScale,
  getEscapeCancellationTarget,
  needsWindowMouseUpCapture,
  resolveBrushCursorMode,
  resolveCanvasInteraction,
  resolveEyedropperCursorMode,
  resolveToolSwitchCleanup,
} from './canvasInteractionMachine';
import { clampSampleCoords, samplePixelHexFromRgba } from '../utils/color';
import {
  computeSoloVisibilityTransition,
  hoverBlendModeOption,
  INITIAL_LAYERS_OVERLAY,
  layersOverlayReducer,
  leaveBlendModeMenu,
  reorderLayersBatch,
  reorderLayersList,
  resolveBlendModeCommit,
  resolveRootDropTarget,
  startBlendModePreviewSession,
} from './layersPanelMachine';
import { DEFAULT_PALETTES, normalizeHexColor, sanitizePalettes } from '../constants/palettes';
import { DocumentSettings, FreeTransformState, Layer } from '../types/editor';

const sampleDoc: DocumentSettings = {
  id: 'doc_1',
  name: 'Test',
  mode: 'hybrid',
  width: 800,
  height: 600,
  unit: 'px',
  dpi: 150,
  backgroundColor: 'transparent',
  colorSpace: 'srgb',
};

const sampleLayer: Layer = {
  id: 'l_1',
  name: 'Capa 1',
  type: 'shape',
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: 'normal',
  x: 0,
  y: 0,
  objects: [
    {
      id: 'obj_1',
      type: 'shape',
      shapeType: 'rect',
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      rotation: 0,
      fill: '#fff',
      stroke: 'none',
      strokeWidth: 0,
      opacity: 1,
    },
  ],
};

test('historyReducer keeps stack, entries, index and transparent doc consistent across push/undo/redo/jump', () => {
  let state = createInitialHistoryState(sampleDoc, [sampleLayer], 10);
  assert.equal(selectCanUndo(state), false);
  assert.equal(selectCanRedo(state), false);
  assert.equal(state.hasUnsavedChanges, false);

  const l2: Layer = { ...sampleLayer, id: 'l_2', name: 'Capa 2' };
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Agregar Capa 2',
    doc: sampleDoc,
    layers: [sampleLayer, l2],
  });

  assert.equal(state.stack.length, 2);
  assert.equal(state.entries.length, 2);
  assert.equal(state.index, 1);
  assert.equal(selectCanUndo(state), true);
  assert.equal(selectCanRedo(state), false);
  assert.equal(state.hasUnsavedChanges, true);

  // Rapid consecutive push (no stale closure risk)
  const l3: Layer = { ...sampleLayer, id: 'l_3', name: 'Capa 3' };
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Agregar Capa 3',
    doc: sampleDoc,
    layers: [sampleLayer, l2, l3],
  });
  assert.equal(state.index, 2);
  assert.equal(selectCurrentHistorySnapshot(state).layers.length, 3);

  // Undo back to step 0 preserves transparent backgroundColor
  state = historyReducer(state, { type: 'UNDO' });
  state = historyReducer(state, { type: 'UNDO' });
  assert.equal(state.index, 0);
  assert.equal(selectCurrentHistorySnapshot(state).doc.backgroundColor, 'transparent');
  assert.equal(selectCanUndo(state), false);
  assert.equal(selectCanRedo(state), true);

  // Pushing a distinct branch from middle truncates future redo branch
  const branchLayer: Layer = { ...sampleLayer, name: 'Rama Nueva Capa' };
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Rama Nueva',
    doc: sampleDoc,
    layers: [branchLayer],
  });
  assert.equal(state.stack.length, 2);
  assert.equal(selectCanRedo(state), false);

  // Duplicate consecutive snapshot push is ignored cleanly (no redundant undo steps)
  const preDupLen = state.stack.length;
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Duplicado No-Op',
    doc: sampleDoc,
    layers: [branchLayer],
  });
  assert.equal(state.stack.length, preDupLen);

  // SET_MAX_STEPS clamps and trims cleanly without invalidating index
  for (let i = 0; i < 12; i++) {
    state = historyReducer(state, {
      type: 'PUSH',
      actionName: `Paso ${i}`,
      doc: sampleDoc,
      layers: [{ ...sampleLayer, name: `Capa Paso ${i}` }],
    });
  }
  assert.equal(state.stack.length, 10);
  state = historyReducer(state, { type: 'SET_MAX_STEPS', maxSteps: 5 });
  assert.equal(state.maxSteps, 10); // clamped minimum is 10
  state = historyReducer(state, { type: 'MARK_SAVED' });
  assert.equal(state.hasUnsavedChanges, false);
});

test('modalReducer enforces strict exclusivity and shortcut guard blocks canvas hotkeys behind modals', () => {
  let modal = INITIAL_MODAL_STATE;
  assert.equal(isModalOpen(modal), false);
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'DIV' } as unknown as EventTarget), true);

  modal = modalReducer(modal, { type: 'OPEN_MODAL', modal: { type: 'settings' } });
  assert.equal(modal.type, 'settings');
  assert.equal(isModalOpen(modal), true);
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'DIV' } as unknown as EventTarget), false);

  // Opening another modal cleanly replaces the previous one (never two simultaneously)
  modal = modalReducer(modal, { type: 'OPEN_MODAL', modal: { type: 'curves' } });
  assert.equal(modal.type, 'curves');

  modal = modalReducer(modal, { type: 'CLOSE_MODAL' });
  assert.equal(modal.type, 'none');
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'INPUT' } as unknown as EventTarget), false);
});

test('Free Transform cancels on incompatible tool change or deleted/hidden target layer', () => {
  const ft: FreeTransformState = {
    active: true,
    targetType: 'vector',
    targetId: 'obj_1',
    origX: 10,
    origY: 10,
    origW: 100,
    origH: 100,
    origRotation: 0,
    x: 10,
    y: 10,
    width: 100,
    height: 100,
    rotation: 0,
    lockAspectRatio: false,
  };

  assert.equal(shouldFreeTransformCancelOnToolChange(ft, 'select'), false);
  assert.equal(shouldFreeTransformCancelOnToolChange(ft, 'brush'), true);
  assert.ok(sanitizeFreeTransformForLayers(ft, [sampleLayer], 'l_1'));
  assert.equal(sanitizeFreeTransformForLayers(ft, [{ ...sampleLayer, visible: false }], 'l_1'), null);
  assert.equal(sanitizeFreeTransformForLayers(ft, [{ ...sampleLayer, objects: [] }], 'l_1'), null);
});

test('Canvas interaction machine resolves single state, window mouseup capture, Escape cancel & tool cleanup', () => {
  const idle: CanvasInteractionFlags = {
    isPanning: false,
    isDrawing: false,
    hasShapeDrag: false,
    penPointsCount: 0,
    isPenDraggingHandle: false,
    hasDraggingNode: false,
    hasTransformDrag: false,
    hasRotateDrag: false,
    hasCropDrag: false,
    isDraggingMirrorAxis: false,
    isEditingText: false,
  };

  assert.equal(resolveCanvasInteraction(idle), 'idle');
  assert.equal(needsWindowMouseUpCapture(idle), false);
  assert.equal(getEscapeCancellationTarget(idle), 'none');

  const shaping: CanvasInteractionFlags = { ...idle, hasShapeDrag: true };
  assert.equal(resolveCanvasInteraction(shaping), 'shaping');
  assert.equal(needsWindowMouseUpCapture(shaping), true);
  assert.equal(getEscapeCancellationTarget(shaping), 'shaping');

  // Panning overrides brushing/transform if Space/MiddleMouse initiated
  const panningWhileText: CanvasInteractionFlags = { ...idle, isPanning: true, isEditingText: true };
  assert.equal(resolveCanvasInteraction(panningWhileText), 'panning');

  const cleanup = resolveToolSwitchCleanup('pen', 'brush');
  assert.equal(cleanup.clearPenPath, true);
  assert.equal(cleanup.clearShapeDrag, true);

  // Switching between Pen drafting subtools preserves live draft path; switching to add/delete/convert preserves node selection
  const penSubSwitch = resolveToolSwitchCleanup('pen', 'pen-curvature');
  assert.equal(penSubSwitch.clearPenPath, false);
  const directToAddPt = resolveToolSwitchCleanup('direct-select', 'pen-add-point');
  assert.equal(directToAddPt.clearNodeSelection, false);
  assert.equal(directToAddPt.clearNodeDrag, false);
  const directToConvertPt = resolveToolSwitchCleanup('direct-select', 'pen-convert-point');
  assert.equal(directToConvertPt.clearNodeSelection, false);

  assert.equal(
    resolveBrushCursorMode({ activeTool: 'brush', capsLockActive: false, isPanning: false, isSpacePressed: false }),
    'circle'
  );
  assert.equal(
    resolveBrushCursorMode({ activeTool: 'eraser', capsLockActive: true, isPanning: false, isSpacePressed: false }),
    'crosshair'
  );
  assert.equal(
    resolveBrushCursorMode({ activeTool: 'brush', capsLockActive: false, isPanning: true, isSpacePressed: false }),
    'default'
  );
  // Holding Alt on Brush switches cursor away from brush circle to temporary eyedropper
  assert.equal(
    resolveBrushCursorMode({
      activeTool: 'brush',
      capsLockActive: false,
      isPanning: false,
      isSpacePressed: false,
      isAltPressed: true,
      isDrawing: false,
    }),
    'default'
  );
  // Locked layers suppress the brush circle cursor for paint tools so not-allowed CSS cursor shows
  for (const lockedTool of ['brush', 'eraser', 'clone-stamp', 'healing-brush'] as const) {
    assert.equal(
      resolveBrushCursorMode({
        activeTool: lockedTool,
        capsLockActive: false,
        isPanning: false,
        isSpacePressed: false,
        isLayerLocked: true,
      }),
      'default'
    );
  }

  // Eyedropper cursor state machine: pipette default, target on CapsLock, Alt+Brush temporary
  assert.equal(
    resolveEyedropperCursorMode({
      activeTool: 'eyedropper',
      isAltPressed: false,
      isDrawing: false,
      capsLockActive: false,
      isPanning: false,
      isSpacePressed: false,
    }),
    'pipette'
  );
  assert.equal(
    resolveEyedropperCursorMode({
      activeTool: 'eyedropper',
      isAltPressed: false,
      isDrawing: false,
      capsLockActive: true,
      isPanning: false,
      isSpacePressed: false,
    }),
    'target'
  );
  assert.equal(
    resolveEyedropperCursorMode({
      activeTool: 'brush',
      isAltPressed: true,
      isDrawing: false,
      capsLockActive: false,
      isPanning: false,
      isSpacePressed: false,
    }),
    'pipette'
  );
  assert.equal(
    resolveEyedropperCursorMode({
      activeTool: 'brush',
      isAltPressed: true,
      isDrawing: false,
      capsLockActive: true,
      isPanning: false,
      isSpacePressed: false,
    }),
    'target'
  );
  // Mid-stroke Alt must NOT hijack active brush stroke
  assert.equal(
    resolveEyedropperCursorMode({
      activeTool: 'brush',
      isAltPressed: true,
      isDrawing: true,
      capsLockActive: false,
      isPanning: false,
      isSpacePressed: false,
    }),
    'none'
  );

  // Dragging eyedropper resolves 'eyedropper' interaction and attaches window mouseup capture
  const eyedropSampling: CanvasInteractionFlags = { ...idle, isEyedropperSampling: true };
  assert.equal(resolveCanvasInteraction(eyedropSampling), 'eyedropper');
  assert.equal(needsWindowMouseUpCapture(eyedropSampling), true);
});

test('Eyedropper pixel sampling clamps boundary coords and ignores 100% transparent pixels', () => {
  assert.deepEqual(clampSampleCoords(0, 0, 1440, 900), { x: 0, y: 0 });
  assert.deepEqual(clampSampleCoords(1440, 900, 1440, 900), { x: 1439, y: 899 });
  assert.equal(clampSampleCoords(-1, 10, 1440, 900), null);
  assert.equal(clampSampleCoords(1441, 10, 1440, 900), null);

  assert.equal(samplePixelHexFromRgba(0, 0, 0, 0), null);
  assert.equal(samplePixelHexFromRgba(144, 222, 77, 255), '#90de4d');

  // Constant-size handles on 4K/zoomed-out canvases
  assert.equal(computeHandleInverseScale(0.25), 4);
  assert.equal(computeHandleInverseScale(1), 1);
  assert.equal(computeHandleInverseScale(4), 0.65);
});

test('LayersPanel overlay reducer enforces mutually exclusive popovers/context menus', () => {
  let overlay = INITIAL_LAYERS_OVERLAY;
  overlay = layersOverlayReducer(overlay, { type: 'TOGGLE_OPACITY_SLIDER' });
  assert.equal(overlay.kind, 'opacity-slider');

  overlay = layersOverlayReducer(overlay, {
    type: 'OPEN_CONTEXT_MENU',
    x: 100,
    y: 200,
    layer: sampleLayer,
  });
  assert.equal(overlay.kind, 'context-menu');

  overlay = layersOverlayReducer(overlay, {
    type: 'TOGGLE_ADJUSTMENT_MENU',
    bottom: 50,
    right: 20,
  });
  assert.equal(overlay.kind, 'adjustment-menu');

  // Toggling same menu closes it cleanly
  overlay = layersOverlayReducer(overlay, {
    type: 'TOGGLE_ADJUSTMENT_MENU',
    bottom: 50,
    right: 20,
  });
  assert.equal(overlay.kind, 'none');
});

test('shouldHandleUndoRedoShortcut allows Ctrl+Z on sliders/color/selects while blocking text inputs and modals', () => {
  const closed = INITIAL_MODAL_STATE;
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'INPUT', type: 'range' } as unknown as EventTarget), true);
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'INPUT', type: 'color' } as unknown as EventTarget), true);
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'INPUT', type: 'number' } as unknown as EventTarget), true);
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'SELECT' } as unknown as EventTarget), true);
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'INPUT', type: 'text' } as unknown as EventTarget), false);
  assert.equal(shouldHandleUndoRedoShortcut(closed, { tagName: 'TEXTAREA' } as unknown as EventTarget), false);

  const customizerOpen = modalReducer(closed, { type: 'OPEN_MODAL', modal: { type: 'palette-customizer' } });
  assert.equal(shouldHandleUndoRedoShortcut(customizerOpen, { tagName: 'DIV' } as unknown as EventTarget), false);
});

test('resolveRootDropTarget & reorderLayersList allow fluid drag to top even above a folder', () => {
  const bg: Layer = { ...sampleLayer, id: 'bg', name: 'Fondo' };
  const grp: Layer = { ...sampleLayer, id: 'grp', name: 'Grupo', type: 'group', objects: undefined };
  const child: Layer = { ...sampleLayer, id: 'child', name: 'Hija', parentId: 'grp' };
  const layers = [bg, grp, child];

  // Visual top-to-bottom root order: [grp (top=100, h=28), bg (top=160, h=28)]
  const rootCards = [
    { id: 'grp', isGroup: true, top: 100, height: 28 },
    { id: 'bg', isGroup: false, top: 160, height: 28 },
  ];

  // Dragging bg above top edge (e.g. clientY=60 in header/padding) cleanly snaps 'above' grp
  const topTarget = resolveRootDropTarget({
    clientY: 60,
    draggedLayerId: 'bg',
    rootCards,
    layers,
  });
  assert.deepEqual(topTarget, { targetId: 'grp', position: 'above' });

  // Reordering bg above grp places bg at the very top (end of array) with null parentId
  const reordered = reorderLayersList(layers, 'bg', 'grp', 'above');
  assert.deepEqual(reordered.map(l => l.id), ['grp', 'child', 'bg']);
  assert.equal(reordered[2].parentId, null);

  // Extracting child out above grp also succeeds cleanly
  const extracted = reorderLayersList(layers, 'child', 'grp', 'above');
  assert.deepEqual(extracted.map(l => l.id), ['bg', 'grp', 'child']);
  assert.equal(extracted[2].parentId, null);
});

test('sanitizePalettes and normalizeHexColor preserve custom names and valid swatches', () => {
  assert.equal(normalizeHexColor('abc'), '#aabbcc');
  assert.equal(normalizeHexColor('#90DE4D'), '#90de4d');
  assert.equal(normalizeHexColor('not-hex'), null);

  const sanitized = sanitizePalettes([
    { id: 'camaleon', name: '  Mi Paleta  ', colors: ['#123', '#abcdef', 'not-hex'] },
    { id: 'grayscale', name: '', colors: [] },
  ]);

  assert.equal(sanitized[0].name, 'Mi Paleta');
  assert.deepEqual(sanitized[0].colors, ['#112233', '#abcdef']);
  assert.equal(sanitized[1].name, DEFAULT_PALETTES[1].name);
  assert.deepEqual(sanitized[1].colors, DEFAULT_PALETTES[1].colors);
  assert.equal(sanitized[2].name, DEFAULT_PALETTES[2].name);
});

test('resolveEffectiveEditTarget and apply-mask-confirm modal maintain consistent mask editing state', () => {
  assert.equal(canLayerHaveMask(sampleLayer), true);
  assert.equal(canLayerHaveMask({ ...sampleLayer, type: 'group', objects: undefined }), true);
  assert.equal(resolveEffectiveEditTarget('mask', sampleLayer), 'layer');

  const maskedLayer: Layer = {
    ...sampleLayer,
    mask: {
      id: 'm1',
      imageDataUrl: '',
      enabled: true,
      linked: true,
      density: 100,
      feather: 0,
      backgroundValue: 255,
      x: 0,
      y: 0,
      width: 800,
      height: 600,
    },
  };
  assert.equal(resolveEffectiveEditTarget('mask', maskedLayer), 'mask');
  assert.equal(resolveEffectiveEditTarget('layer', maskedLayer), 'layer');

  let modal = INITIAL_MODAL_STATE;
  modal = modalReducer(modal, {
    type: 'OPEN_MODAL',
    modal: { type: 'apply-mask-confirm', layerId: 'l_1', layerName: 'Capa 1' },
  });
  assert.equal(modal.type, 'apply-mask-confirm');
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'DIV' } as unknown as EventTarget), false);
});

import { SurfaceStore } from '../engine/SurfaceStore';
import {
  applyHistoryTileTransition,
  collectReachableSurfaceIds,
  getHistoryDeltaMemoryBytes,
} from './historyMachine';

test('applyHistoryTileTransition replays tile deltas cleanly across undo, redo, and jumps on 4K surfaces', () => {
  const store = new SurfaceStore();
  const surf = store.create('surf_4k', 3840, 2160, [0, 0, 0, 0]);
  const l0: Layer = {
    id: 'l_raster',
    name: 'Fondo 4K',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 3840,
    height: 2160,
    surfaceId: 'surf_4k',
    surfaceVersion: 0,
  };

  let h = createInitialHistoryState(sampleDoc, [l0], 20);
  const delta1 = surf.fillSolidWithDelta([255, 0, 0, 255], { x: 100, y: 100, width: 10, height: 10 });
  const l1: Layer = { ...l0, surfaceVersion: surf.version };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Pintar Rojo',
    doc: sampleDoc,
    layers: [l1],
    deltas: [delta1],
  });

  const delta2 = surf.fillSolidWithDelta([0, 255, 0, 255], { x: 100, y: 100, width: 10, height: 10 });
  const l2: Layer = { ...l0, surfaceVersion: surf.version };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Pintar Verde',
    doc: sampleDoc,
    layers: [l2],
    deltas: [delta2],
  });

  // Jump directly from step 2 -> step 0 (before any paint)
  applyHistoryTileTransition(2, 0, h.stack, store);
  assert.deepEqual(Array.from(surf.readRect(102, 102, 1, 1)), [0, 0, 0, 0]);

  // Redo 0 -> 1 (red)
  applyHistoryTileTransition(0, 1, h.stack, store);
  assert.deepEqual(Array.from(surf.readRect(102, 102, 1, 1)), [255, 0, 0, 255]);

  // Redo 1 -> 2 (green)
  applyHistoryTileTransition(1, 2, h.stack, store);
  assert.deepEqual(Array.from(surf.readRect(102, 102, 1, 1)), [0, 255, 0, 255]);

  const reachable = collectReachableSurfaceIds(h, [l2]);
  assert.equal(reachable.has('surf_4k'), true);
  assert.ok(getHistoryDeltaMemoryBytes(h) > 0 && getHistoryDeltaMemoryBytes(h) < 1024 * 1024);
});

test('reorderLayersBatch extracts all selected layers inside a folder together in a single drop', () => {
  const bg: Layer = { ...sampleLayer, id: 'bg', name: 'Fondo' };
  const grp: Layer = { ...sampleLayer, id: 'grp', name: 'Carpeta', type: 'group', objects: undefined };
  const c1: Layer = { ...sampleLayer, id: 'c1', name: 'Hija 1', parentId: 'grp' };
  const c2: Layer = { ...sampleLayer, id: 'c2', name: 'Hija 2', parentId: 'grp' };
  const c3: Layer = { ...sampleLayer, id: 'c3', name: 'Hija 3', parentId: 'grp' };
  const c4: Layer = { ...sampleLayer, id: 'c4', name: 'Hija 4', parentId: 'grp' };
  const layers = [bg, grp, c1, c2, c3, c4];

  // Dragging c1, c2, c3 out above grp extracts all 3 together while keeping c4 inside grp
  const extracted = reorderLayersBatch(layers, ['c1', 'c2', 'c3'], 'grp', 'above');
  assert.deepEqual(
    extracted.map(l => l.id),
    ['bg', 'grp', 'c4', 'c1', 'c2', 'c3']
  );
  assert.equal(extracted.find(l => l.id === 'c1')?.parentId, null);
  assert.equal(extracted.find(l => l.id === 'c2')?.parentId, null);
  assert.equal(extracted.find(l => l.id === 'c3')?.parentId, null);
  assert.equal(extracted.find(l => l.id === 'c4')?.parentId, 'grp');

  // Batch moving root layers into folder moves them all inside
  const movedIn = reorderLayersBatch([bg, c1, grp], ['bg', 'c1'], 'grp', 'inside-folder');
  assert.equal(movedIn.find(l => l.id === 'bg')?.parentId, 'grp');
  assert.equal(movedIn.find(l => l.id === 'c1')?.parentId, 'grp');
});

test('computeSoloVisibilityTransition isolates a layer and restores exact prior hidden/visible states', () => {
  const grp: Layer = { ...sampleLayer, id: 'grp', name: 'Carpeta', type: 'group', visible: true, objects: undefined };
  const a: Layer = { ...sampleLayer, id: 'a', name: 'A (Visible)', visible: true, parentId: 'grp' };
  const b: Layer = { ...sampleLayer, id: 'b', name: 'B (Oculta)', visible: false, parentId: 'grp' };
  const c: Layer = { ...sampleLayer, id: 'c', name: 'C (Visible)', visible: true };
  const d: Layer = { ...sampleLayer, id: 'd', name: 'D (Oculta)', visible: false };
  const initial = [grp, a, b, c, d];

  // Alt+Click 'a' inside folder 'grp': keeps 'a' and ancestor 'grp' visible, hides c (and keeps b, d hidden)
  const enter = computeSoloVisibilityTransition(initial, 'a', null);
  assert.ok(enter.nextSoloState);
  assert.deepEqual(
    enter.nextLayers.map(l => ({ id: l.id, visible: l.visible })),
    [
      { id: 'grp', visible: true },
      { id: 'a', visible: true },
      { id: 'b', visible: false },
      { id: 'c', visible: false },
      { id: 'd', visible: false },
    ]
  );

  // Switch solo target via Alt+Click on 'd' (which was previously hidden): preserves original snapshot!
  const switched = computeSoloVisibilityTransition(enter.nextLayers, 'd', enter.nextSoloState);
  assert.deepEqual(
    switched.nextLayers.map(l => ({ id: l.id, visible: l.visible })),
    [
      { id: 'grp', visible: false },
      { id: 'a', visible: false },
      { id: 'b', visible: false },
      { id: 'c', visible: false },
      { id: 'd', visible: true },
    ]
  );

  // Alt+Click 'd' again restores exact initial visibility: b & d remain FALSE, grp/a/c return TRUE
  const restored = computeSoloVisibilityTransition(switched.nextLayers, 'd', switched.nextSoloState);
  assert.equal(restored.nextSoloState, null);
  assert.deepEqual(
    restored.nextLayers.map(l => ({ id: l.id, visible: l.visible })),
    [
      { id: 'grp', visible: true },
      { id: 'a', visible: true },
      { id: 'b', visible: false },
      { id: 'c', visible: true },
      { id: 'd', visible: false },
    ]
  );
});

test('historyReducer detects smartObjectData and surface dimension edits and clones nested adjustment data', () => {
  const smartLayer: Layer = {
    id: 'l_smart',
    name: 'Objeto Inteligente',
    type: 'smart_object',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    surfaceId: 'surf_smart',
    surfaceWidth: 400,
    surfaceHeight: 300,
    smartObjectData: {
      originalType: 'adjustment',
      originalWidth: 400,
      originalHeight: 300,
      originalAdjustmentData: {
        type: 'brightness-contrast',
        brightness: 10,
        contrast: 5,
      },
      originalSvgDataUrl: 'data:image/svg+xml;utf8,%3Csvg/%3E',
    },
  };

  let h = createInitialHistoryState(sampleDoc, [smartLayer], 20);

  // Modifying only smartObjectData (e.g. originalWidth / originalSvgDataUrl) MUST push a new history step
  const modifiedMeta: Layer = {
    ...smartLayer,
    smartObjectData: {
      ...smartLayer.smartObjectData!,
      originalWidth: 640,
      originalSvgDataUrl: 'data:image/svg+xml;utf8,%3Csvg%20id=%22v2%22/%3E',
    },
  };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Actualizar Metadatos de Objeto Inteligente',
    doc: sampleDoc,
    layers: [modifiedMeta],
  });
  assert.equal(h.stack.length, 2);
  assert.equal(h.index, 1);

  // Modifying only originalAdjustmentData inside smartObjectData MUST also create a step
  const liveAdjustmentRef = {
    type: 'brightness-contrast' as const,
    brightness: 35,
    contrast: 5,
  };
  const modifiedAdj: Layer = {
    ...modifiedMeta,
    smartObjectData: {
      ...modifiedMeta.smartObjectData!,
      originalAdjustmentData: liveAdjustmentRef,
    },
  };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Editar Ajuste de Objeto Inteligente',
    doc: sampleDoc,
    layers: [modifiedAdj],
  });
  assert.equal(h.stack.length, 3);

  // Mutating the live object after PUSH must NOT corrupt stored history snapshot
  liveAdjustmentRef.brightness = -99;
  const storedAdj = selectCurrentHistorySnapshot(h).layers[0].smartObjectData?.originalAdjustmentData;
  assert.equal(storedAdj?.type === 'brightness-contrast' ? storedAdj.brightness : null, 35);

  // Restore fresh brightness 35 and verify changing surfaceWidth/surfaceHeight alone is detected
  const resizedSurface: Layer = {
    ...modifiedAdj,
    surfaceWidth: 800,
    smartObjectData: {
      ...modifiedAdj.smartObjectData!,
      originalAdjustmentData: { type: 'brightness-contrast', brightness: 35, contrast: 5 },
    },
  };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Cambiar Dimensión de Superficie',
    doc: sampleDoc,
    layers: [resizedSurface],
  });
  assert.equal(h.stack.length, 4);

  // Semantically identical smartObjectData with different key insertion order is deduplicated
  const reorderedKeys: Layer = {
    ...resizedSurface,
    smartObjectData: {
      originalSvgDataUrl: 'data:image/svg+xml;utf8,%3Csvg%20id=%22v2%22/%3E',
      originalAdjustmentData: {
        contrast: 5,
        brightness: 35,
        type: 'brightness-contrast',
      },
      originalHeight: 300,
      originalWidth: 640,
      originalType: 'adjustment',
    },
  };
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Misma Metadata Reordenada',
    doc: sampleDoc,
    layers: [reorderedKeys],
  });
  assert.equal(h.stack.length, 4);
});

test('modalReducer handles save-as, recovery, and unsaved-changes-confirm modals exclusively', () => {
  let modal = INITIAL_MODAL_STATE;

  modal = modalReducer(modal, { type: 'OPEN_MODAL', modal: { type: 'save-as' } });
  assert.equal(modal.type, 'save-as');
  assert.equal(isModalOpen(modal), true);
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'DIV' } as unknown as EventTarget), false);

  modal = modalReducer(modal, {
    type: 'OPEN_MODAL',
    modal: { type: 'unsaved-changes-confirm', pendingAction: 'new-doc' },
  });
  assert.equal(modal.type, 'unsaved-changes-confirm');
  assert.equal(shouldHandleCanvasShortcut(modal, { tagName: 'DIV' } as unknown as EventTarget), false);

  modal = modalReducer(modal, {
    type: 'OPEN_MODAL',
    modal: {
      type: 'recovery',
      snapshot: {
        id: 'active_session',
        version: 1,
        updatedAt: Date.now(),
        hasUnsavedChanges: true,
        document: sampleDoc,
        layers: [sampleLayer],
        activeLayerId: 'l_1',
        savedSelections: [],
        surfaces: [],
      },
    },
  });
  assert.equal(modal.type, 'recovery');
  modal = modalReducer(modal, { type: 'CLOSE_MODAL' });
  assert.equal(isModalOpen(modal), false);
});

import { compressOldHistoryDeltas } from '../engine/tileDeltaCompression';

test('historyReducer enforces maxMemoryBytes budget and compressOldHistoryDeltas shrinks RAM cleanly', () => {
  const mkDelta = (surfaceId: string, byteVal: number) => {
    const before = new Uint8ClampedArray(256 * 256 * 4);
    const after = new Uint8ClampedArray(256 * 256 * 4).fill(byteVal);
    return {
      surfaceId,
      prevDefaultFill: [0, 0, 0, 0] as [number, number, number, number],
      nextDefaultFill: [0, 0, 0, 0] as [number, number, number, number],
      beforeTiles: [[0, before] as [number, Uint8ClampedArray | null]],
      afterTiles: [[0, after] as [number, Uint8ClampedArray | null]],
    };
  };

  // Budget = 2 MB -> each step has ~512 KB of unique before/after tiles -> pushing 8 steps must evict older steps
  let h = createInitialHistoryState(sampleDoc, [sampleLayer], 100, 'Init', 2 * 1024 * 1024);
  for (let i = 1; i <= 8; i++) {
    h = historyReducer(h, {
      type: 'PUSH',
      actionName: `Step ${i}`,
      doc: sampleDoc,
      layers: [{ ...sampleLayer, name: `Step ${i}` }],
      deltas: [mkDelta('surf_budget', i)],
    });
  }

  const memAfterPush = getHistoryDeltaMemoryBytes(h);
  assert.ok(memAfterPush <= 2 * 1024 * 1024, `Expected history memory <= 2MB, got ${memAfterPush}`);
  assert.ok(h.stack.length < 9, 'Oldest steps must be evicted under memory budget');

  // Compressing steps >1 away from active index drastically lowers memory footprint
  const res = compressOldHistoryDeltas(h.stack, h.index, 1, 50);
  assert.ok(res.compressedCount > 0);
  const memAfterCompress = getHistoryDeltaMemoryBytes(h);
  assert.ok(memAfterCompress < memAfterPush, `Expected compressed memory ${memAfterCompress} < ${memAfterPush}`);
});

test('computeAdaptiveHistoryMemoryBudgetBytes adapts RAM cap to deviceMemory and canvas megapixels', async () => {
  const { computeAdaptiveHistoryMemoryBudgetBytes } = await import('./historyMachine');
  const lowMemBudget = computeAdaptiveHistoryMemoryBudgetBytes(1920, 1080, 2);
  const midMemBudget = computeAdaptiveHistoryMemoryBudgetBytes(1920, 1080, 4);
  const highMemStdBudget = computeAdaptiveHistoryMemoryBudgetBytes(1920, 1080, 16);
  const highMem8kBudget = computeAdaptiveHistoryMemoryBudgetBytes(7680, 4320, 16);

  assert.equal(lowMemBudget, 160 * 1024 * 1024);
  assert.equal(midMemBudget, 256 * 1024 * 1024);
  assert.equal(highMemStdBudget, 512 * 1024 * 1024);
  assert.equal(highMem8kBudget, 320 * 1024 * 1024);
});

test('historyReducer tracks mutationVersion and preserves unsaved status when concurrent edits happen mid-save', () => {
  let h = createInitialHistoryState(sampleDoc, [sampleLayer], 20);
  assert.equal(h.mutationVersion, 0);

  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Mover capa',
    doc: sampleDoc,
    layers: [{ ...sampleLayer, x: 25 }],
  });
  assert.equal(h.mutationVersion, 1);
  assert.equal(h.hasUnsavedChanges, true);

  const saveStartVersion = h.mutationVersion;

  // Simulate user editing canvas while .cami save is still running in background
  h = historyReducer(h, {
    type: 'PUSH',
    actionName: 'Editar durante guardado',
    doc: sampleDoc,
    layers: [{ ...sampleLayer, x: 60 }],
  });
  assert.equal(h.mutationVersion, 2);

  // Stale MARK_SAVED from saveStartVersion MUST NOT clear hasUnsavedChanges
  h = historyReducer(h, { type: 'MARK_SAVED', ifMutationVersion: saveStartVersion });
  assert.equal(h.hasUnsavedChanges, true);

  // Matching MARK_SAVED clears hasUnsavedChanges cleanly
  h = historyReducer(h, { type: 'MARK_SAVED', ifMutationVersion: h.mutationVersion });
  assert.equal(h.hasUnsavedChanges, false);
  h = historyReducer(h, { type: 'UNDO' });
  assert.equal(h.hasUnsavedChanges, true);
  h = historyReducer(h, { type: 'REDO' });
  assert.equal(h.hasUnsavedChanges, false);
  h = historyReducer(h, { type: 'JUMP', index: 1 });
  assert.equal(h.hasUnsavedChanges, true);
  h = historyReducer(h, {
    type: 'PUSH', actionName: 'Otra rama', doc: sampleDoc, layers: [{ ...sampleLayer, x: 80 }],
  });
  assert.equal(h.hasUnsavedChanges, true);
});

test('resolveRootDropTarget rejects self-drop by default but permits self-target copy when allowSelfTarget is true', () => {
  const layers: Layer[] = [
    { ...sampleLayer, id: 'l_bot', name: 'Bottom' },
    { ...sampleLayer, id: 'l_mid', name: 'Mid' },
    { ...sampleLayer, id: 'l_top', name: 'Top' },
  ];
  const rootCards = [
    { id: 'l_top', top: 0, height: 40, isGroup: false },
    { id: 'l_mid', top: 44, height: 40, isGroup: false },
    { id: 'l_bot', top: 88, height: 40, isGroup: false },
  ];

  const normalSelfAbove = resolveRootDropTarget({
    clientY: 50,
    draggedLayerId: 'l_mid',
    rootCards,
    layers,
  });
  assert.notEqual(normalSelfAbove?.targetId, 'l_mid');

  const altCopySelfAbove = resolveRootDropTarget({
    clientY: 50,
    draggedLayerId: 'l_mid',
    rootCards,
    layers,
    allowSelfTarget: true,
  });
  assert.deepEqual(altCopySelfAbove, { targetId: 'l_mid', position: 'above' });

  const altCopySelfBelow = resolveRootDropTarget({
    clientY: 75,
    draggedLayerId: 'l_mid',
    rootCards,
    layers,
    allowSelfTarget: true,
  });
  assert.deepEqual(altCopySelfBelow, { targetId: 'l_mid', position: 'below' });
});

test('blend mode hover preview tracks baseline, reverts on leave or disabled option, and commits cleanly', () => {
  const session0 = startBlendModePreviewSession('l_1', 'normal');
  assert.equal(session0.baselineMode, 'normal');
  assert.equal(session0.hoveredMode, null);

  // Hovering an allowed mode previews it without changing baseline
  const h1 = hoverBlendModeOption(session0, 'multiply', true);
  assert.equal(h1.applyMode, 'multiply');
  assert.equal(h1.session.hoveredMode, 'multiply');
  assert.equal(h1.session.baselineMode, 'normal');

  // Hovering a disallowed mode (e.g. WebGL2-only mode when unavailable) reverts live preview to baseline
  const hDisabled = hoverBlendModeOption(h1.session, 'color-dodge', false);
  assert.equal(hDisabled.applyMode, 'normal');
  assert.equal(hDisabled.session.hoveredMode, null);

  // Moving cursor out of menu reverts live preview to baseline
  const h2 = hoverBlendModeOption(hDisabled.session, 'difference', true);
  assert.equal(h2.applyMode, 'difference');
  const left = leaveBlendModeMenu(h2.session);
  assert.equal(left.revertMode, 'normal');
  assert.equal(left.session.hoveredMode, null);

  // Clicking unchanged baseline avoids pushing redundant undo step
  const commitSame = resolveBlendModeCommit(h2.session, 'l_1', 'normal');
  assert.deepEqual(commitSame, { shouldPushHistory: false, applyMode: 'normal' });

  // Clicking a different mode commits with history push
  const commitChanged = resolveBlendModeCommit(h2.session, 'l_1', 'difference');
  assert.deepEqual(commitChanged, { shouldPushHistory: true, applyMode: 'difference' });
});

test('collectEyeButtonIdsInSweepSegment hits every intermediate eye button without skipping fast drags', async () => {
  const { collectEyeButtonIdsInSweepSegment } = await import('./layersPanelMachine');
  const eyes = [
    { layerId: 'l_top', left: 20, right: 36, top: 100, bottom: 116 },
    { layerId: 'l_mid1', left: 20, right: 36, top: 130, bottom: 146 },
    { layerId: 'l_mid2', left: 32, right: 48, top: 160, bottom: 176 }, // child inside folder (indented slightly)
    { layerId: 'l_bot', left: 20, right: 36, top: 190, bottom: 206 },
  ];

  // Fast downward drag from top eye (28, 108) directly to bottom eye (28, 198)
  const downHits = collectEyeButtonIdsInSweepSegment(eyes, 28, 108, 28, 198);
  assert.deepEqual(downHits, ['l_top', 'l_mid1', 'l_mid2', 'l_bot']);

  // Fast upward drag from bottom eye (28, 198) back up to mid1 (28, 138)
  const upHits = collectEyeButtonIdsInSweepSegment(eyes, 28, 198, 28, 138);
  assert.deepEqual(upHits, ['l_bot', 'l_mid2', 'l_mid1']);

  // Dragging far away from the eye column (e.g. X=150..180) hits nothing
  const outsideHits = collectEyeButtonIdsInSweepSegment(eyes, 150, 108, 180, 198);
  assert.deepEqual(outsideHits, []);
});

test('computeLayerDeletion deletes multiple selected layers, expands folders, and creates empty fallback when all layers are deleted', async () => {
  const { computeLayerDeletion } = await import('./layersPanelMachine');
  const makeLayer = (id: string, extra: Partial<Layer> = {}): Layer => ({
    id,
    name: id,
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    ...extra,
  });

  const layers: Layer[] = [
    makeLayer('bg'),
    makeLayer('group_1', { type: 'group' }),
    makeLayer('child_1', { parentId: 'group_1' }),
    makeLayer('child_2', { parentId: 'group_1', clippingMask: true }),
    makeLayer('top'),
  ];

  // 1. Delete two layers while leaving others intact
  const partial = computeLayerDeletion({
    layers,
    targetIds: ['child_1', 'top'],
    activeLayerId: 'top',
  });
  assert.ok(partial);
  assert.equal(partial.replacedWithFallback, false);
  assert.deepEqual(
    partial.nextLayers.map(l => l.id),
    ['bg', 'group_1', 'child_2']
  );
  // child_2 lost its clipping base child_1 so clippingMask is released cleanly
  assert.equal(partial.nextLayers.find(l => l.id === 'child_2')?.clippingMask, false);
  assert.equal(partial.nextSelectedLayerIds.length, 1);

  // 2. Selecting folder + remaining root layers (deletes every layer in doc) replaces with 1 clean empty fallback layer
  const deleteAllViaGroup = computeLayerDeletion({
    layers,
    targetIds: ['group_1', 'bg', 'top'],
    activeLayerId: 'group_1',
    createFallbackLayer: () =>
      makeLayer('fallback_1', { name: 'Capa 1', type: 'empty', objects: [] }),
  });
  assert.ok(deleteAllViaGroup);
  assert.equal(deleteAllViaGroup.replacedWithFallback, true);
  assert.deepEqual(
    deleteAllViaGroup.nextLayers.map(l => l.id),
    ['fallback_1']
  );
  assert.equal(deleteAllViaGroup.nextLayers[0].type, 'empty');
  assert.equal(deleteAllViaGroup.nextActiveLayerId, 'fallback_1');
  assert.deepEqual(deleteAllViaGroup.nextSelectedLayerIds, ['fallback_1']);
  assert.ok(deleteAllViaGroup.deletedIds.has('child_1'));
  assert.ok(deleteAllViaGroup.deletedIds.has('child_2'));

  // 3. Single-layer document refuses deletion
  const sole = computeLayerDeletion({
    layers: [makeLayer('only')],
    targetIds: ['only'],
    activeLayerId: 'only',
  });
  assert.equal(sole, null);
});

test('resolveDeleteShortcutAction deletes only the active mask or filter mask before layer/object/pixel deletion', () => {
  const maskData = {
    id: 'm1',
    imageDataUrl: '',
    enabled: true,
    linked: true,
    density: 100,
    feather: 0,
    backgroundValue: 255 as const,
    x: 0,
    y: 0,
    width: 800,
    height: 600,
  };
  const maskedRaster: Layer = {
    id: 'r1',
    name: 'Raster con Máscara',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    mask: maskData,
  };
  const smartWithFilterMask: Layer = {
    id: 's1',
    name: 'Smart Object',
    type: 'smart_object',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    smartFiltersMask: { ...maskData, id: 'fm1' },
  };

  // Layer mask selected: deletes ONLY the layer mask even when selection, vector obj, and selectedLayerIds are set
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: true,
      activeLayer: maskedRaster,
      activeEditTarget: 'mask',
      selectedVectorObjectId: 'obj_1',
      selectedLayerIds: ['r1'],
    }),
    'delete-layer-mask'
  );

  // Filter mask selected on smart object: deletes ONLY the filter mask
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: false,
      activeLayer: smartWithFilterMask,
      activeEditTarget: 'filter-mask',
      selectedVectorObjectId: null,
      selectedLayerIds: ['s1'],
    }),
    'delete-filter-mask'
  );

  // After mask is removed (or when editing 'layer'), Delete resumes normal priority
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: false,
      activeLayer: maskedRaster,
      activeEditTarget: 'layer',
      selectedVectorObjectId: null,
      selectedLayerIds: ['r1'],
    }),
    'delete-layers'
  );
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: true,
      activeLayer: maskedRaster,
      activeEditTarget: 'layer',
      selectedVectorObjectId: null,
      selectedLayerIds: ['r1'],
    }),
    'delete-selection-pixels'
  );
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: false,
      activeLayer: { ...maskedRaster, mask: undefined },
      activeEditTarget: 'mask',
      selectedVectorObjectId: 'obj_1',
      selectedLayerIds: ['r1'],
    }),
    'delete-vector-object'
  );
  assert.equal(
    resolveDeleteShortcutAction({
      hasSelection: false,
      activeLayer: null,
      activeEditTarget: 'layer',
      selectedVectorObjectId: null,
      selectedLayerIds: [],
    }),
    'none'
  );
});



test('las anotaciones invalidan el guardado en curso sin perder pasos ni rehacer',()=>{
  const initial=createInitialHistoryState(sampleDoc,[sampleLayer]);
  const edited=historyReducer(initial,{type:'PUSH',actionName:'Mover',doc:sampleDoc,layers:[{...sampleLayer,x:9}]});
  const before=historyReducer(edited,{type:'UNDO'});
  const annotated=historyReducer(before,{type:'ANNOTATIONS_CHANGED'});
  assert.equal(annotated.stack,before.stack);
  assert.equal(annotated.entries,before.entries);
  assert.equal(annotated.index,before.index);
  assert.equal(annotated.hasUnsavedChanges,true);
  const stale=historyReducer(annotated,{type:'MARK_SAVED',ifMutationVersion:before.mutationVersion});
  assert.equal(stale.hasUnsavedChanges,true);
  const redo=historyReducer(stale,{type:'REDO'});
  assert.equal(redo.index,1);
  assert.equal(historyReducer(redo,{type:'UNDO'}).hasUnsavedChanges,true);
  assert.equal(historyReducer(redo,{type:'MARK_SAVED',ifMutationVersion:redo.mutationVersion}).hasUnsavedChanges,false);
});

test('el historial distingue metadatos técnicos, destellos y perfiles sin duplicar pasos iguales',()=>{
  const layer:Layer={...sampleLayer,technicalMapMeta:{role:'normal',bitDepth:8,isNonColorData:true,
    autoUpdate:true,filterData:createDefaultFilterData('normal-map')}};
  let state=createInitialHistoryState(sampleDoc,[layer],10);
  const push=(next:Layer,doc=sampleDoc)=>{
    state=historyReducer(state,{type:'PUSH',actionName:'Editar',doc,layers:[next]});
  };
  layer.technicalMapMeta!.autoUpdate=false;
  push(layer);
  assert.equal(state.stack[0].layers[0].technicalMapMeta?.autoUpdate,true);
  assert.equal(state.index,1);
  push(layer);
  assert.equal(state.index,1);
  const data=createDefaultFilterData('lens-flare');
  assert.ok(data.type==='lens-flare');
  const flare:Layer={...sampleLayer,specialEffectMeta:{kind:'lens-flare',data}};
  push(flare);
  const intensity=data.intensity;
  data.intensity=42;
  push(flare);
  assert.equal(state.index,3);
  const prior=state.stack[2].layers[0].specialEffectMeta;
  assert.ok(prior?.kind==='lens-flare');
  assert.equal(prior.data.intensity,intensity);
  push(flare,{...sampleDoc,workingProfileName:'Perfil personalizado'});
  assert.equal(state.index,4);
});
