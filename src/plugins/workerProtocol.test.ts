/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPluginWorkerSource,
  sanitizePluginCommandMutations,
  sanitizePluginPanelUiBlocks,
} from './pluginWorkerHost';
import {
  clearPluginStore,
  listInstalledPlugins,
  removeInstalledPlugin,
  saveInstalledPlugin,
  setPluginEnabled,
} from './pluginStore';
import {
  STARTER_DUOTONE_MANIFEST,
  STARTER_DUOTONE_SOURCE,
  STARTER_STUDIO_PACK_SOURCE,
} from './starterTemplates';
import type { InstalledPluginRecord } from './types';

test('buildPluginWorkerSource isolates network and exposes v2 panel/exporter/log hooks', () => {
  const lockedSource = buildPluginWorkerSource(STARTER_STUDIO_PACK_SOURCE, [
    'pixels:read',
    'layers:read',
  ]);
  assert.match(lockedSource, /const ALLOW_NETWORK = false;/);
  assert.match(lockedSource, /Object\.defineProperty\(self, 'indexedDB'/);
  assert.match(lockedSource, /registerPanel/);
  assert.match(lockedSource, /registerExporter/);
  assert.match(lockedSource, /type: 'plugin-log'/);

  const netSource = buildPluginWorkerSource(STARTER_DUOTONE_SOURCE, [
    'pixels:read',
    'network',
  ]);
  assert.match(netSource, /const ALLOW_NETWORK = true;/);
});

test('sanitizePluginCommandMutations enforces permissions for shape, pixel update, and delete mutations', () => {
  const buf = new Uint8ClampedArray(10 * 10 * 4);

  assert.throws(() => {
    sanitizePluginCommandMutations(
      [{ type: 'create-raster-layer', name: 'Test', width: 10, height: 10, buffer: buf.buffer }],
      100,
      100,
      ['layers:read']
    );
  });

  // update-layer-pixels requires pixels:write in addition to layers:write
  assert.throws(() => {
    sanitizePluginCommandMutations(
      [{ type: 'update-layer-pixels', layerId: 'layer_1', width: 10, height: 10, buffer: buf.buffer }],
      100,
      100,
      ['layers:read', 'layers:write']
    );
  });

  const safeOnlyNotify = sanitizePluginCommandMutations(
    [{ type: 'notify', message: '  Hola mundo  ' }],
    100,
    100,
    ['layers:read']
  );
  assert.deepEqual(safeOnlyNotify, [{ type: 'notify', message: 'Hola mundo' }]);

  const validated = sanitizePluginCommandMutations(
    [
      {
        type: 'create-shape-layer',
        name: 'Muestra',
        shapeType: 'circle',
        x: 10,
        y: 20,
        width: 64,
        height: 64,
        fill: '#90DE4D',
        stroke: '#FFFFFF',
        strokeWidth: 2,
      },
      {
        type: 'update-layer-pixels',
        layerId: 'layer_1',
        width: 10,
        height: 10,
        buffer: buf.buffer,
      },
      {
        type: 'delete-layer',
        layerId: 'layer_old',
      },
    ],
    800,
    600,
    ['layers:read', 'layers:write', 'pixels:write']
  );

  assert.equal(validated.length, 3);
  assert.equal(validated[0].type, 'create-shape-layer');
  if (validated[0].type === 'create-shape-layer') {
    assert.equal(validated[0].shapeType, 'circle');
    assert.equal(validated[0].fill, '#90de4d');
  }
  assert.equal(validated[1].type, 'update-layer-pixels');
  assert.equal(validated[2].type, 'delete-layer');
});

test('sanitizePluginPanelUiBlocks filters unsafe colors and preserves valid metrics, swatches, text, and code', () => {
  const blocks = sanitizePluginPanelUiBlocks([
    { type: 'metric', label: 'Cobertura', value: '82.5%' },
    { type: 'text', title: 'Resumen', body: 'Análisis completado' },
    {
      type: 'swatches',
      colors: [
        { hex: '#90DE4D', label: '45%' },
        { hex: 'javascript:bad', label: 'bad' },
      ],
    },
    { type: 'code', title: 'CSS', language: 'css', content: '--c: #90de4d;' },
  ]);

  assert.equal(blocks.length, 4);
  if (blocks[2].type === 'swatches') {
    assert.equal(blocks[2].colors.length, 1);
    assert.equal(blocks[2].colors[0].hex, '#90de4d');
  }
});

test('pluginStore persists, toggles, and removes plugin records cleanly', async () => {
  await clearPluginStore();
  const rec: InstalledPluginRecord = {
    id: STARTER_DUOTONE_MANIFEST.id,
    manifest: STARTER_DUOTONE_MANIFEST,
    sourceCode: STARTER_DUOTONE_SOURCE,
    approvedPermissions: [...STARTER_DUOTONE_MANIFEST.permissions],
    enabled: true,
    installedAt: 1000,
    updatedAt: 1000,
    sourceKind: 'starter-sdk',
  };

  await saveInstalledPlugin(rec);
  let all = await listInstalledPlugins();
  assert.equal(all.length, 1);
  assert.equal(all[0].enabled, true);

  await setPluginEnabled(rec.id, false);
  all = await listInstalledPlugins();
  assert.equal(all[0].enabled, false);

  await removeInstalledPlugin(rec.id);
  all = await listInstalledPlugins();
  assert.equal(all.length, 0);
});
