import test from 'node:test';
import assert from 'node:assert/strict';
import { materializeLayersForProjectSaveBinary } from '../engine/DocumentExporter';
import { TiledSurface } from '../engine/TiledSurface';
import type { DocumentSettings, Layer } from '../types/editor';
import { encodeTiledSurfaceBinarySync } from './camiTilesFormat';
import { exportCamaleonProject, prepareOpenCamaleonProject } from './projectFile';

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
