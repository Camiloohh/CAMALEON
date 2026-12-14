import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FOLDER_COLOR,
  FOLDER_COLOR_PRESETS,
  normalizeFolderColor,
} from '../constants/folderColors';
import {
  createInitialHistoryState,
  historyReducer,
} from '../state/historyMachine';
import { exportCamaleonProject, importCamaleonProject } from './projectFile';
import { DocumentSettings, Layer } from '../types/editor';

test('folder color presets and normalizer handle default, uppercase, and invalid colors', () => {
  assert.equal(DEFAULT_FOLDER_COLOR, '#fbbf24');
  assert.ok(FOLDER_COLOR_PRESETS.some(p => p.id === 'red' && p.hex === '#ef4444'));
  assert.equal(normalizeFolderColor('#EF4444'), '#ef4444');
  assert.equal(normalizeFolderColor('  #3B82F6  '), '#3b82f6');
  assert.equal(normalizeFolderColor('javascript:alert(1)'), undefined);
  assert.equal(normalizeFolderColor(undefined), undefined);
});

test('historyReducer pushes, undoes, and redoes folderColor changes and document colorSpace changes', () => {
  const doc: DocumentSettings = {
    id: 'doc_hist',
    name: 'Hist Test',
    mode: 'hybrid',
    width: 800,
    height: 600,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  const baseLayers: Layer[] = [
    {
      id: 'g1',
      name: 'Carpeta Principal',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
  ];

  let state = createInitialHistoryState(doc, baseLayers);

  // Push folderColor change
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Cambiar color de carpeta',
    doc,
    layers: [{ ...baseLayers[0], folderColor: '#ef4444' }],
  });
  assert.equal(state.index, 1);
  assert.equal(state.stack[state.index].layers[0].folderColor, '#ef4444');

  // Push document colorSpace change
  state = historyReducer(state, {
    type: 'PUSH',
    actionName: 'Perfil de color',
    doc: { ...doc, colorSpace: 'display-p3' },
    layers: [{ ...baseLayers[0], folderColor: '#ef4444' }],
  });
  assert.equal(state.index, 2);
  assert.equal(state.stack[state.index].doc.colorSpace, 'display-p3');

  // Undo back to folderColor step
  state = historyReducer(state, { type: 'UNDO' });
  assert.equal(state.index, 1);
  assert.equal(state.stack[state.index].doc.colorSpace, 'srgb');
  assert.equal(state.stack[state.index].layers[0].folderColor, '#ef4444');

  // Undo back to initial folder (no custom color)
  state = historyReducer(state, { type: 'UNDO' });
  assert.equal(state.index, 0);
  assert.equal(state.stack[state.index].layers[0].folderColor, undefined);

  // Redo restores custom folder color
  state = historyReducer(state, { type: 'REDO' });
  assert.equal(state.index, 1);
  assert.equal(state.stack[state.index].layers[0].folderColor, '#ef4444');
});

test('exportCamaleonProject and importCamaleonProject preserve folderColor, display-p3 colorSpace, and detectedColorProfile', async () => {
  const doc: DocumentSettings = {
    id: 'doc_color_roundtrip',
    name: 'Proyecto Color',
    mode: 'hybrid',
    width: 1000,
    height: 800,
    unit: 'px',
    dpi: 300,
    backgroundColor: '#ffffff',
    colorSpace: 'display-p3',
  };

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const layers: Layer[] = [
    {
      id: 'g_colored',
      name: 'Carpeta Roja',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      folderColor: '#EF4444',
    },
    {
      id: 'so_p3',
      name: 'Foto Display P3',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 10,
      y: 20,
      width: 100,
      height: 100,
      parentId: 'g_colored',
      imageDataUrl: samplePng,
      smartObjectData: {
        originalType: 'raster',
        originalWidth: 100,
        originalHeight: 100,
        originalImageDataUrl: samplePng,
        detectedColorProfile: 'Display P3',
      },
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  const loaded = await importCamaleonProject(blob);

  assert.equal(loaded.document.colorSpace, 'display-p3');
  assert.equal(loaded.layers[0].folderColor, '#ef4444');
  assert.equal(loaded.layers[1].smartObjectData?.detectedColorProfile, 'Display P3');
});
