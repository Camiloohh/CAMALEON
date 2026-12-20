/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTargetDimensions,
  describeMacroStep,
  loadSavedMacros,
  runMacroOnRgba,
  saveMacros,
  type ActionMacro,
  type StorageLike,
} from './actionMacroEngine';

test('computeTargetDimensions respects aspect ratio and avoids upscaling', () => {
  assert.deepEqual(computeTargetDimensions(2000, 1000, 1000, 1000, true), {
    width: 1000,
    height: 500,
  });
  assert.deepEqual(computeTargetDimensions(400, 300, 1000, 1000, true), {
    width: 400,
    height: 300,
  });
  assert.deepEqual(computeTargetDimensions(400, 300, 800, 200, false), {
    width: 800,
    height: 200,
  });
});

test('runMacroOnRgba executes resize, grayscale, invert, and opacity sequentially', () => {
  const input = {
    width: 4,
    height: 4,
    data: new Uint8ClampedArray(4 * 4 * 4).fill(0),
  };
  for (let i = 0; i < input.data.length; i += 4) {
    input.data[i] = 200;
    input.data[i + 1] = 100;
    input.data[i + 2] = 50;
    input.data[i + 3] = 255;
  }

  const out = runMacroOnRgba(input, [
    { id: '1', kind: 'resize', maxWidth: 2, maxHeight: 2, keepAspectRatio: true },
    { id: '2', kind: 'grayscale' },
    { id: '3', kind: 'invert' },
    { id: '4', kind: 'opacity', percent: 50 },
  ]);

  assert.equal(out.width, 2);
  assert.equal(out.height, 2);
  assert.equal(out.data[0], out.data[1]);
  assert.equal(out.data[1], out.data[2]);
  assert.ok(out.data[0] > 120 && out.data[0] < 150);
  assert.equal(out.data[3], 128);
});

test('saveMacros / loadSavedMacros round-trips macros in storage', () => {
  const map = new Map<string, string>();
  const storage: StorageLike = {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };

  const defaults = loadSavedMacros(storage);
  assert.ok(defaults.length >= 2);

  const custom: ActionMacro[] = [
    {
      id: 'm1',
      name: 'Mi macro',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      defaultExportFormat: 'avif',
      steps: [{ id: 's1', kind: 'brightness', amount: 12 }],
    },
  ];
  saveMacros(custom, storage);
  const loaded = loadSavedMacros(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, 'Mi macro');
  assert.match(describeMacroStep(loaded[0].steps[0]), /Brillo \+12/);
});
