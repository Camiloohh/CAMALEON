/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DOC, createInitialLayers } from '../constants/initialProject';
import {
  applyFilteredPixelsWithSelectionMask,
  applyPluginCommandMutationsToState,
  buildSafeDocumentSnapshot,
} from './pluginHostBridge';

test('buildSafeDocumentSnapshot exposes selectionBounds and safe layer metadata without internal surface references', () => {
  const layers = createInitialLayers();
  const snap = buildSafeDocumentSnapshot(INITIAL_DOC, layers, layers[0].id, {
    selectionBounds: { x: 10, y: 20, width: 100, height: 80 },
  });

  assert.equal(snap.width, INITIAL_DOC.width);
  assert.equal(snap.height, INITIAL_DOC.height);
  assert.deepEqual(snap.selectionBounds, { x: 10, y: 20, width: 100, height: 80 });
  assert.equal(snap.layers.length, layers.length);
  for (const l of snap.layers) {
    assert.equal('surfaceId' in l, false);
    assert.equal('imageDataUrl' in l, false);
  }
});

test('applyFilteredPixelsWithSelectionMask blends only selected pixels', () => {
  const prev = new Uint8ClampedArray([
    10, 20, 30, 255,
    10, 20, 30, 255,
  ]);
  const filtered = new Uint8ClampedArray([
    210, 220, 230, 255,
    210, 220, 230, 255,
  ]);
  const sel = new Uint8ClampedArray([
    0, 0, 0, 255,
    0, 0, 0, 0,
  ]);

  const out = applyFilteredPixelsWithSelectionMask(
    prev,
    filtered,
    2,
    1,
    { x: 0, y: 0, width: 2, height: 1 },
    { rgba: sel, width: 2, height: 1 }
  );

  assert.equal(out[0], 210);
  assert.equal(out[4], 10);
  assert.equal(out[5], 20);
});

test('applyPluginCommandMutationsToState applies raster, shape, text, metadata, delete-layer, and notification actions safely', () => {
  const baseLayers = createInitialLayers();
  const createdSurfaces: string[] = [];

  const res = applyPluginCommandMutationsToState({
    doc: INITIAL_DOC,
    layers: baseLayers,
    activeLayerId: baseLayers[0].id,
    mutations: [
      {
        type: 'create-raster-layer',
        name: 'Raster SDK',
        width: 10,
        height: 10,
        rgba: new Uint8ClampedArray(10 * 10 * 4),
      },
      {
        type: 'create-shape-layer',
        name: 'Muestra SDK',
        shapeType: 'circle',
        x: 30,
        y: 40,
        width: 50,
        height: 50,
        fill: '#90de4d',
      },
      {
        type: 'create-text-layer',
        name: 'Texto SDK',
        text: 'Hola Plugin',
        x: 20,
        y: 30,
        fontSize: 40,
      },
      {
        type: 'update-layer-meta',
        layerId: baseLayers[0].id,
        opacity: 0.5,
      },
      {
        type: 'notify',
        message: 'Hecho',
      },
    ],
    createSurface: surfaceId => {
      createdSurfaces.push(surfaceId);
      return {
        version: 1,
        thumbnailUrl: 'data:image/png;base64,AAA',
        contentBounds: null,
      };
    },
  });

  assert.equal(createdSurfaces.length, 1);
  assert.equal(res.nextLayers.length, baseLayers.length + 3);
  assert.equal(res.notices[0], 'Hecho');
  assert.equal(res.nextLayers[0].opacity, 0.5);
  assert.equal(res.nextLayers[res.nextLayers.length - 2].type, 'shape');
  assert.equal(res.nextLayers[res.nextLayers.length - 1].type, 'text');

  // Cannot delete the last remaining layer
  const singleLayer = [baseLayers[0]];
  const deleteGuard = applyPluginCommandMutationsToState({
    doc: INITIAL_DOC,
    layers: singleLayer,
    activeLayerId: singleLayer[0].id,
    mutations: [{ type: 'delete-layer', layerId: singleLayer[0].id }],
    createSurface: () => ({ version: 1, thumbnailUrl: '', contentBounds: null }),
  });
  assert.equal(deleteGuard.nextLayers.length, 1);
  assert.equal(deleteGuard.deletedLayerIds.length, 0);
});
