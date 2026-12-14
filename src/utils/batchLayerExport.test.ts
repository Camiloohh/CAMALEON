import test from 'node:test';
import assert from 'node:assert/strict';
import type { Layer } from '../types/editor';
import {
  buildBatchExportEntries,
  collectSingleLayerForIsolatedExport,
  flattenLayersTopToBottom,
  formatVersionSuffix,
  getFolderHierarchyOptions,
  isExportableLeafLayer,
  resolveLayersForBatchExport,
  sanitizeExportFilenamePart,
} from './batchLayerExport';

function makeLayer(
  id: string,
  name: string,
  type: Layer['type'],
  extras: Partial<Layer> = {}
): Layer {
  return {
    id,
    name,
    type,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    ...extras,
  };
}

test('isExportableLeafLayer excludes groups, empty, and pixel adjustments while keeping fill adjustments', () => {
  assert.equal(isExportableLeafLayer(makeLayer('g', 'Carpeta', 'group')), false);
  assert.equal(isExportableLeafLayer(makeLayer('e', 'Vacía', 'empty')), false);
  assert.equal(
    isExportableLeafLayer(
      makeLayer('adj_bc', 'Brillo', 'adjustment', {
        adjustmentData: {
          type: 'brightness-contrast',
          brightness: 10,
          contrast: 0,
        },
      })
    ),
    false
  );
  assert.equal(
    isExportableLeafLayer(
      makeLayer('adj_fill', 'Fondo Color', 'adjustment', {
        adjustmentData: { type: 'color-fill', color: '#ffffff' },
      })
    ),
    true
  );
  assert.equal(isExportableLeafLayer(makeLayer('r1', 'Personaje', 'raster')), true);
  assert.equal(isExportableLeafLayer(makeLayer('t1', 'Título', 'text')), true);
});

test('flattenLayersTopToBottom orders layers visually top-to-bottom matching the Layers panel', () => {
  const layers: Layer[] = [
    makeLayer('bg', 'Fondo', 'raster'),
    makeLayer('sub_a', 'Sombra', 'raster', { parentId: 'grp1' }),
    makeLayer('sub_b', 'Color', 'raster', { parentId: 'grp1' }),
    makeLayer('grp1', 'Personaje', 'group'),
    makeLayer('top', 'Logo', 'vector'),
  ];

  const flat = flattenLayersTopToBottom(layers);
  assert.deepEqual(
    flat.map(n => [n.layer.id, n.depth]),
    [
      ['top', 0],
      ['grp1', 0],
      ['sub_b', 1],
      ['sub_a', 1],
      ['bg', 0],
    ]
  );
});

test('getFolderHierarchyOptions computes direct and recursive exportable layer counts', () => {
  const layers: Layer[] = [
    makeLayer('c1', 'Trazado', 'vector', { parentId: 'sub' }),
    makeLayer('c2', 'Brillo', 'adjustment', {
      parentId: 'sub',
      adjustmentData: {
        type: 'brightness-contrast',
        brightness: 10,
        contrast: 0,
      },
    }),
    makeLayer('sub', 'Detalles', 'group', { parentId: 'root_grp' }),
    makeLayer('base', 'Base', 'raster', { parentId: 'root_grp' }),
    makeLayer('root_grp', 'Ilustración', 'group'),
  ];

  const folders = getFolderHierarchyOptions(layers);
  assert.equal(folders.length, 2);
  assert.deepEqual(folders[0], {
    id: 'root_grp',
    name: 'Ilustración',
    depth: 0,
    folderColor: undefined,
    directExportableCount: 1,
    recursiveExportableCount: 2,
  });
  assert.deepEqual(folders[1], {
    id: 'sub',
    name: 'Detalles',
    depth: 1,
    folderColor: undefined,
    directExportableCount: 1,
    recursiveExportableCount: 1,
  });
});

test('resolveLayersForBatchExport resolves single folder direct vs subfolder and visibility filtering', () => {
  const layers: Layer[] = [
    makeLayer('outside', 'Fuera', 'raster'),
    makeLayer('leaf_sub_vis', 'Brillo', 'raster', { parentId: 'sub', visible: true }),
    makeLayer('sub', 'Subcarpeta', 'group', { parentId: 'grp', visible: false }),
    makeLayer('leaf_vis', 'Ojos', 'raster', { parentId: 'grp', visible: true }),
    makeLayer('leaf_hid', 'Boceto', 'raster', { parentId: 'grp', visible: false }),
    makeLayer('grp', 'Cabeza', 'group', { visible: true }),
  ];

  const directVisible = resolveLayersForBatchExport(layers, {
    source: 'folder',
    selectedLayerIds: [],
    folderId: 'grp',
    includeSubfolders: false,
    onlyVisibleInFolder: true,
  });
  assert.deepEqual(directVisible.map(l => l.id), ['leaf_vis']);

  const allDirect = resolveLayersForBatchExport(layers, {
    source: 'folder',
    selectedLayerIds: [],
    folderId: 'grp',
    includeSubfolders: false,
    onlyVisibleInFolder: false,
  });
  assert.deepEqual(allDirect.map(l => l.id), ['leaf_hid', 'leaf_vis']);

  // Hidden intermediate subfolder hides its visible child when onlyVisibleInFolder is true
  const recursiveVisible = resolveLayersForBatchExport(layers, {
    source: 'folder',
    selectedLayerIds: [],
    folderId: 'grp',
    includeSubfolders: true,
    onlyVisibleInFolder: true,
  });
  assert.deepEqual(recursiveVisible.map(l => l.id), ['leaf_vis']);

  const recursiveAll = resolveLayersForBatchExport(layers, {
    source: 'folder',
    selectedLayerIds: [],
    folderId: 'grp',
    includeSubfolders: true,
    onlyVisibleInFolder: false,
  });
  assert.deepEqual(recursiveAll.map(l => l.id), ['leaf_hid', 'leaf_vis', 'leaf_sub_vis']);
});

test('buildBatchExportEntries supports layer-name deduplication and custom versioned naming', () => {
  const layers: Layer[] = [
    makeLayer('a', 'Capa/1?', 'raster'),
    makeLayer('b', 'Capa/1?', 'raster'),
    makeLayer('c', 'capa/1?', 'vector'),
  ];

  const byLayerName = buildBatchExportEntries(layers, {
    format: 'png',
    exportScale: 2,
    namingMode: 'layer-name',
    customBaseName: 'sprite',
    versionStyle: 'numeric-2',
    versionStartNumber: 1,
  });
  assert.deepEqual(
    byLayerName.map(e => e.filename),
    ['Capa_1_@2x.png', 'Capa_1__2@2x.png', 'capa_1__3@2x.png']
  );

  const versioned = buildBatchExportEntries(layers, {
    format: 'jpeg',
    exportScale: 1,
    namingMode: 'custom-versioned',
    customBaseName: 'pieza:final',
    versionStyle: 'v-01',
    versionStartNumber: 5,
  });
  assert.deepEqual(
    versioned.map(e => e.filename),
    ['pieza_final_v05.jpg', 'pieza_final_v06.jpg', 'pieza_final_v07.jpg']
  );
});

test('formatVersionSuffix expands padding automatically for large counts and respects styles', () => {
  assert.equal(formatVersionSuffix(0, 1, 'numeric-2', 12), '_01');
  assert.equal(formatVersionSuffix(9, 1, 'numeric-2', 12), '_10');
  assert.equal(formatVersionSuffix(0, 1, 'numeric-2', 105), '_001');
  assert.equal(formatVersionSuffix(2, 1, 'numeric-3', 5), '_003');
  assert.equal(formatVersionSuffix(1, 10, 'v-1', 5), '_v11');
});

test('sanitizeExportFilenamePart and collectSingleLayerForIsolatedExport behave cleanly', () => {
  assert.equal(sanitizeExportFilenamePart('  mi*archivo:test.  ', 'fallback'), 'mi_archivo_test');
  assert.equal(sanitizeExportFilenamePart('   ', 'fallback'), 'fallback');

  const child = makeLayer('x', 'Hija', 'raster', {
    parentId: 'folder1',
    clippingMask: true,
    visible: false,
  });
  const isolated = collectSingleLayerForIsolatedExport(child);
  assert.equal(isolated.length, 1);
  assert.equal(isolated[0].parentId, null);
  assert.equal(isolated[0].clippingMask, false);
  assert.equal(isolated[0].visible, true);
});
