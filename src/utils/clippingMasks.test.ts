import test from 'node:test';
import assert from 'node:assert/strict';
import { Layer } from '../types/editor';
import {
  canLayerBeClipped,
  duplicateClippingSetLayers,
  duplicateLayersPreservingClipping,
  finalizeClippingAfterReorder,
  flattenAlphaToOpaqueInRgba,
  getClippingBaseLayer,
  getClippingDependents,
  getClippingGroupMembers,
  getClippingMenuActionState,
  getClippingRunRange,
  isClippingBaseLayer,
  releaseAbandonedClippingDependents,
  releaseClippingGroupForLayer,
  sanitizeOrphanClippingMasks,
  toggleClippingMasksForSelection,
  toggleLayerClippingMask,
} from './clippingMasks';

function makeLayer(id: string, overrides: Partial<Layer> = {}): Layer {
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
    parentId: null,
    ...overrides,
  };
}

test('clipping mask base/dependent lookup and multi-layer stacks work within parentId scope', () => {
  const layers: Layer[] = [
    makeLayer('bg'),
    makeLayer('base'),
    makeLayer('clip1', { clippingMask: true }),
    makeLayer('clip2', { clippingMask: true }),
    makeLayer('top'),
    makeLayer('grp', { type: 'group' }),
    makeLayer('inGrpBase', { parentId: 'grp' }),
    makeLayer('inGrpClip', { parentId: 'grp', clippingMask: true }),
  ];

  assert.equal(canLayerBeClipped(layers, 'bg'), false);
  assert.equal(canLayerBeClipped(layers, 'base'), true);
  assert.equal(canLayerBeClipped(layers, 'inGrpBase'), false);
  assert.equal(canLayerBeClipped(layers, 'inGrpClip'), true);

  assert.equal(getClippingBaseLayer(layers, 'clip1')?.id, 'base');
  assert.equal(getClippingBaseLayer(layers, 'clip2')?.id, 'base');
  assert.equal(getClippingBaseLayer(layers, 'inGrpClip')?.id, 'inGrpBase');
  assert.equal(getClippingBaseLayer(layers, 'top'), null);

  assert.equal(isClippingBaseLayer(layers, 'base'), true);
  assert.equal(isClippingBaseLayer(layers, 'bg'), false);
  assert.deepEqual(
    getClippingDependents(layers, 'base').map(l => l.id),
    ['clip1', 'clip2']
  );
  assert.deepEqual(
    getClippingGroupMembers(layers, 'clip2')?.all.map(l => l.id),
    ['base', 'clip1', 'clip2']
  );
  assert.deepEqual(
    getClippingGroupMembers(layers, 'base')?.all.map(l => l.id),
    ['base', 'clip1', 'clip2']
  );
  assert.equal(getClippingGroupMembers(layers, 'top'), null);
});

test('getClippingRunRange spans base layer through all contiguous clipped layers', () => {
  const nodes = [
    makeLayer('l0'),
    makeLayer('l1'),
    makeLayer('l2', { clippingMask: true }),
    makeLayer('l3', { clippingMask: true }),
    makeLayer('l4'),
  ];
  assert.deepEqual(getClippingRunRange(nodes, 0), [0, 0]);
  assert.deepEqual(getClippingRunRange(nodes, 1), [1, 3]);
  assert.deepEqual(getClippingRunRange(nodes, 2), [1, 3]);
  assert.deepEqual(getClippingRunRange(nodes, 3), [1, 3]);
  assert.deepEqual(getClippingRunRange(nodes, 4), [4, 4]);
});

test('sanitizeOrphanClippingMasks and toggleLayerClippingMask prevent orphan clipped layers', () => {
  const orphaned: Layer[] = [
    makeLayer('first', { clippingMask: true }),
    makeLayer('second', { clippingMask: true }),
    makeLayer('grp', { type: 'group' }),
    makeLayer('childFirst', { parentId: 'grp', clippingMask: true }),
  ];
  const cleaned = sanitizeOrphanClippingMasks(orphaned);
  assert.equal(cleaned[0].clippingMask, false);
  // After first became unclipped, second now validly clips to first!
  assert.equal(cleaned[1].clippingMask, true);
  assert.equal(cleaned[3].clippingMask, false);

  const toggledOff = toggleLayerClippingMask(cleaned, 'second');
  assert.equal(toggledOff.changed, true);
  assert.equal(toggledOff.clipped, false);

  const bottomFail = toggleLayerClippingMask(cleaned, 'first');
  assert.equal(bottomFail.changed, false);
});

test('toggleClippingMasksForSelection and releaseClippingGroupForLayer handle multi-select and menu state', () => {
  const layers: Layer[] = [makeLayer('bg'), makeLayer('l1'), makeLayer('l2')];

  const clipped = toggleClippingMasksForSelection(layers, ['l1', 'l2']);
  assert.equal(clipped.changed, true);
  assert.equal(clipped.clipped, true);
  assert.equal(clipped.layers[1].clippingMask, true);
  assert.equal(clipped.layers[2].clippingMask, true);

  const menuState = getClippingMenuActionState(clipped.layers, 'l2', ['l1', 'l2']);
  assert.equal(menuState.canToggle, true);
  assert.equal(menuState.isClipped, true);
  assert.equal(menuState.toggleLabel, 'Soltar máscara de recorte');
  assert.equal(menuState.canReleaseGroup, true);
  assert.equal(menuState.canMergeClippingGroup, true);

  const unclipped = toggleClippingMasksForSelection(clipped.layers, ['l1', 'l2']);
  assert.equal(unclipped.changed, true);
  assert.equal(unclipped.clipped, false);
  assert.equal(Boolean(unclipped.layers[1].clippingMask), false);
  assert.equal(Boolean(unclipped.layers[2].clippingMask), false);

  const released = releaseClippingGroupForLayer(clipped.layers, 'bg');
  assert.equal(released.changed, true);
  assert.equal(released.releasedCount, 2);
  assert.equal(Boolean(released.layers[1].clippingMask), false);
  assert.equal(Boolean(released.layers[2].clippingMask), false);
});

test('releaseAbandonedClippingDependents releases dependents instead of silently attaching to bg', () => {
  const prev: Layer[] = [
    makeLayer('bg'),
    makeLayer('base'),
    makeLayer('clip1', { clippingMask: true }),
    makeLayer('clip2', { clippingMask: true }),
  ];

  // Deleting 'base' leaves ['bg', 'clip1', 'clip2']; both clips must release rather than clipping to 'bg'
  const deletedBase = prev.filter(l => l.id !== 'base');
  const safe = releaseAbandonedClippingDependents(prev, deletedBase, new Set(['base']));
  assert.equal(Boolean(safe.find(l => l.id === 'clip1')?.clippingMask), false);
  assert.equal(Boolean(safe.find(l => l.id === 'clip2')?.clippingMask), false);
});

test('finalizeClippingAfterReorder prevents accidental clipping and preserves intentional runs', () => {
  const prev: Layer[] = [
    makeLayer('bg'),
    makeLayer('base'),
    makeLayer('clip1', { clippingMask: true }),
    makeLayer('clip2', { clippingMask: true }),
    makeLayer('other'),
  ];

  // 1. Reorder clip1 above clip2 (still above base): stays clipped
  const withinRun: Layer[] = [prev[0], prev[1], prev[3], prev[2], prev[4]];
  const resWithin = finalizeClippingAfterReorder(prev, withinRun, new Set(['clip1']));
  assert.equal(resWithin.find(l => l.id === 'clip1')?.clippingMask, true);
  assert.equal(resWithin.find(l => l.id === 'clip2')?.clippingMask, true);

  // 2. Drag clip1 above other (outside clipping run): unclips safely!
  const outsideRun: Layer[] = [prev[0], prev[1], prev[3], prev[4], prev[2]];
  const resOutside = finalizeClippingAfterReorder(prev, outsideRun, new Set(['clip1']));
  assert.equal(Boolean(resOutside.find(l => l.id === 'clip1')?.clippingMask), false);
  assert.equal(resOutside.find(l => l.id === 'clip2')?.clippingMask, true);

  // 3. Drag other strictly between base and clip1: clips 'other' cleanly into the run!
  const intoRun: Layer[] = [prev[0], prev[1], prev[4], prev[2], prev[3]];
  const resInto = finalizeClippingAfterReorder(prev, intoRun, new Set(['other']));
  assert.equal(resInto.find(l => l.id === 'other')?.clippingMask, true);

  // 4. Drag base alone above other: releases abandoned clip1 & clip2!
  const baseMovedAlone: Layer[] = [prev[0], prev[2], prev[3], prev[4], prev[1]];
  const resBaseMoved = finalizeClippingAfterReorder(prev, baseMovedAlone, new Set(['base']));
  assert.equal(Boolean(resBaseMoved.find(l => l.id === 'clip1')?.clippingMask), false);
  assert.equal(Boolean(resBaseMoved.find(l => l.id === 'clip2')?.clippingMask), false);

  // 5. Drag complete clipping set [base, clip1, clip2] above other: preserves all clipping flags!
  const setMoved: Layer[] = [prev[0], prev[4], prev[1], prev[2], prev[3]];
  const resSetMoved = finalizeClippingAfterReorder(
    prev,
    setMoved,
    new Set(['base', 'clip1', 'clip2'])
  );
  assert.equal(Boolean(resSetMoved.find(l => l.id === 'base')?.clippingMask), false);
  assert.equal(resSetMoved.find(l => l.id === 'clip1')?.clippingMask, true);
  assert.equal(resSetMoved.find(l => l.id === 'clip2')?.clippingMask, true);
});

test('duplicateLayersPreservingClipping and duplicateClippingSetLayers never split clipping runs', () => {
  const layers: Layer[] = [
    makeLayer('bg'),
    makeLayer('base'),
    makeLayer('clip1', { clippingMask: true }),
    makeLayer('clip2', { clippingMask: true }),
    makeLayer('top'),
  ];
  const cloner = (l: Layer, i: number): Layer => ({ ...l, id: `${l.id}_dup_${i}`, name: `${l.name} Copia` });

  // Duplicating [base, clip1] places bundle after clip2 so original run [base, clip1, clip2] stays contiguous
  const dupBoth = duplicateLayersPreservingClipping(layers, ['base', 'clip1'], cloner);
  assert.deepEqual(
    dupBoth.nextLayers.map(l => [l.id, Boolean(l.clippingMask)]),
    [
      ['bg', false],
      ['base', false],
      ['clip1', true],
      ['clip2', true],
      ['base_dup_0', false],
      ['clip1_dup_1', true],
      ['top', false],
    ]
  );

  // Duplicating whole clipping set anchored from clip2 duplicates [base, clip1, clip2] together
  const dupSet = duplicateClippingSetLayers(layers, 'clip2', cloner);
  assert.ok(dupSet);
  assert.deepEqual(
    dupSet.nextLayers.map(l => [l.id, Boolean(l.clippingMask)]),
    [
      ['bg', false],
      ['base', false],
      ['clip1', true],
      ['clip2', true],
      ['base_dup_0', false],
      ['clip1_dup_1', true],
      ['clip2_dup_2', true],
      ['top', false],
    ]
  );
});

test('flattenAlphaToOpaqueInRgba turns semi-transparent pixels opaque while keeping transparent pixels at 0', () => {
  const rgba = new Uint8ClampedArray([
    10, 20, 30, 0,
    120, 80, 40, 128,
    255, 255, 255, 255,
  ]);
  flattenAlphaToOpaqueInRgba(rgba);
  assert.deepEqual(Array.from(rgba), [
    10, 20, 30, 0,
    120, 80, 40, 255,
    255, 255, 255, 255,
  ]);
});



test('hidden clipping bases are scoped to siblings, even across interleaved children', async () => {
  const { hiddenByClippingBase } = await import('./clippingMasks');
  const layers = [
    makeLayer('root'),
    makeLayer('base', { parentId: 'folder', visible: false }),
    makeLayer('other', { clippingMask: true }),
    makeLayer('first', { parentId: 'folder', clippingMask: true }),
    makeLayer('second', { parentId: 'folder', clippingMask: true, visible: false }),
    makeLayer('new', { parentId: 'folder' }),
    makeLayer('third', { parentId: 'folder', clippingMask: true }),
  ];
  assert.deepEqual([...hiddenByClippingBase(layers)], ['first', 'second']);
  layers[1].visible = true;
  assert.equal(hiddenByClippingBase(layers).size, 0);
  assert.equal(layers[4].visible, false);
});
