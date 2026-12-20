/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGridSlices,
  buildSpriteSheetAtlasJson,
  buildSpriteSheetLayout,
  renderSpriteSheetRgba,
} from './modernExport';

test('buildSpriteSheetLayout packs frames into grid with padding and builds JSON atlas', () => {
  const layout = buildSpriteSheetLayout(
    [
      { id: '1', name: 'idle', width: 16, height: 16 },
      { id: '2', name: 'run', width: 20, height: 16 },
      { id: '3', name: 'idle', width: 16, height: 24 },
    ],
    { columns: 2, padding: 2 }
  );

  assert.equal(layout.width, 2 + 16 + 2 + 20 + 2);
  assert.equal(layout.height, 2 + 16 + 2 + 24 + 2);
  assert.equal(layout.frames[0].x, 2);
  assert.equal(layout.frames[1].x, 20);
  assert.equal(layout.frames[2].y, 20);

  const atlas = buildSpriteSheetAtlasJson(layout, 'sheet.png');
  assert.equal(atlas.meta.image, 'sheet.png');
  assert.ok(atlas.frames.idle);
  assert.ok(atlas.frames.run);
  assert.ok(atlas.frames.idle_2);
});

test('renderSpriteSheetRgba composites pixel buffers accurately', () => {
  const red = new Uint8ClampedArray([255, 0, 0, 255]);
  const blue = new Uint8ClampedArray([0, 0, 255, 255]);
  const sheet = renderSpriteSheetRgba(
    [
      { id: 'r', name: 'red', width: 1, height: 1, rgba: red },
      { id: 'b', name: 'blue', width: 1, height: 1, rgba: blue },
    ],
    { columns: 2, padding: 0 }
  );

  assert.equal(sheet.width, 2);
  assert.equal(sheet.height, 1);
  assert.deepEqual(Array.from(sheet.rgba.slice(0, 4)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(sheet.rgba.slice(4, 8)), [0, 0, 255, 255]);
});

test('buildGridSlices partitions full document cleanly without gaps', () => {
  const slices = buildGridSlices(100, 50, 2, 2, 'ui');
  assert.equal(slices.length, 4);
  assert.deepEqual(slices[0], { name: 'ui_r1_c1', x: 0, y: 0, width: 50, height: 25 });
  assert.deepEqual(slices[3], { name: 'ui_r2_c2', x: 50, y: 25, width: 50, height: 25 });
});
