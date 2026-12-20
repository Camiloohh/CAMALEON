/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PBR_PREVIEW_PARAMS,
  PBR_LIGHTING_RIGS,
  clampPbrPreviewParams,
  resolvePbrLayerSlots,
} from './pbrPreviewConfig';

test('clampPbrPreviewParams constrains numeric ranges and rejects invalid enums', () => {
  const clamped = clampPbrPreviewParams({
    mesh: 'invalid-mesh' as never,
    lighting: 'unknown' as never,
    uvScale: 99,
    roughnessScale: -1,
    metalness: 2.5,
    displacementScale: NaN,
    normalScale: 10,
    normalConvention: 'directx',
    autoSync: false,
  });

  assert.equal(clamped.mesh, DEFAULT_PBR_PREVIEW_PARAMS.mesh);
  assert.equal(clamped.lighting, DEFAULT_PBR_PREVIEW_PARAMS.lighting);
  assert.equal(clamped.uvScale, 8);
  assert.equal(clamped.roughnessScale, 0.04);
  assert.equal(clamped.metalness, 1);
  assert.equal(clamped.displacementScale, DEFAULT_PBR_PREVIEW_PARAMS.displacementScale);
  assert.equal(clamped.normalScale, 3);
  assert.equal(clamped.normalConvention, 'directx');
  assert.equal(clamped.autoSync, false);
  assert.ok(PBR_LIGHTING_RIGS.studio.keyIntensity > 0);
});

test('resolvePbrLayerSlots prioritizes technicalMapMeta roles over name heuristics', () => {
  const slots = resolvePbrLayerSlots(
    [
      { id: 'bg', name: 'Albedo Base', type: 'raster', visible: true },
      {
        id: 'n1',
        name: 'Custom Map',
        type: 'raster',
        visible: true,
        technicalMapMeta: { role: 'normal', isNonColorData: true } as never,
      },
      {
        id: 'r1',
        name: 'Layer 2',
        type: 'raster',
        visible: true,
        technicalMapMeta: { role: 'roughness', isNonColorData: true } as never,
      },
      {
        id: 'h1',
        name: 'Relieve',
        type: 'raster',
        visible: true,
        technicalMapMeta: { role: 'height', isNonColorData: true } as never,
      },
      {
        id: 'ao1',
        name: 'Oclusión',
        type: 'raster',
        visible: true,
        technicalMapMeta: { role: 'ao', isNonColorData: true } as never,
      },
      { id: 'm1', name: 'Metallic Mask', type: 'raster', visible: true },
    ],
    'bg'
  );

  assert.deepEqual(slots, {
    albedo: 'bg',
    normal: 'n1',
    roughness: 'r1',
    ao: 'ao1',
    height: 'h1',
    metallic: 'm1',
  });
});

test('resolvePbrLayerSlots falls back to active visible non-technical layer for albedo', () => {
  const slots = resolvePbrLayerSlots(
    [
      { id: 'grp', name: 'Group', type: 'group', visible: true },
      { id: 'nrm', name: 'Brick_Normal', type: 'raster', visible: true },
      { id: 'paint', name: 'Pintura Principal', type: 'raster', visible: true },
    ],
    'paint'
  );

  assert.equal(slots.albedo, 'paint');
  assert.equal(slots.normal, 'nrm');
  assert.equal(slots.roughness, null);
});
