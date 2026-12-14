import test from 'node:test';
import assert from 'node:assert/strict';
import { Layer, VectorObject } from '../types/editor';
import { TiledSurface } from '../engine/TiledSurface';
import {
  findTopmostUnlockedLayerHit,
  findUnlockedLayerHitsAtPoint,
  getVisualLayersTopToBottom,
  isLayerOrParentHiddenDeep,
  isLayerOrParentLocked,
  isPointInsideSelectionBox,
} from './layerHitTest';

function makeVectorObj(overrides: Partial<VectorObject>): VectorObject {
  return {
    id: 'obj_1',
    type: 'shape',
    shapeType: 'rect',
    x: 100,
    y: 100,
    width: 200,
    height: 200,
    rotation: 0,
    fill: '#ff0000',
    stroke: '#000000',
    strokeWidth: 0,
    opacity: 1,
    ...overrides,
  };
}

function makeLayer(overrides: Partial<Layer>): Layer {
  return {
    id: 'layer_1',
    name: 'Capa',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    type: 'shape',
    x: 0,
    y: 0,
    width: 1000,
    height: 800,
    ...overrides,
  };
}

test('getVisualLayersTopToBottom preserves compositor Z-order including nested and collapsed groups', () => {
  const layers: Layer[] = [
    makeLayer({ id: 'bottom', name: 'Bottom' }),
    makeLayer({ id: 'grp', name: 'Group', type: 'group', collapsed: true }),
    makeLayer({ id: 'child_low', name: 'Child Low', parentId: 'grp' }),
    makeLayer({ id: 'child_high', name: 'Child High', parentId: 'grp' }),
    makeLayer({ id: 'top', name: 'Top' }),
  ];

  const orderedIds = getVisualLayersTopToBottom(layers).map(l => l.id);
  assert.deepEqual(orderedIds, ['top', 'child_high', 'child_low', 'grp', 'bottom']);
});

test('findTopmostUnlockedLayerHit always selects the topmost unlocked overlapping layer', () => {
  const layers: Layer[] = [
    makeLayer({ id: 'low', objects: [makeVectorObj({ id: 'v_low' })] }),
    makeLayer({ id: 'mid', objects: [makeVectorObj({ id: 'v_mid' })] }),
    makeLayer({ id: 'high', objects: [makeVectorObj({ id: 'v_high' })] }),
  ];

  const hit = findTopmostUnlockedLayerHit({
    layers,
    docX: 150,
    docY: 150,
    docWidth: 1000,
    docHeight: 800,
  });
  assert.ok(hit);
  assert.equal(hit.layer.id, 'high');
});

test('findTopmostUnlockedLayerHit skips locked top layers and layers inside locked parent groups', () => {
  const layers: Layer[] = [
    makeLayer({ id: 'unlocked_bottom', objects: [makeVectorObj({ id: 'v_bot' })] }),
    makeLayer({ id: 'locked_group', type: 'group', locked: true }),
    makeLayer({
      id: 'child_in_locked_group',
      parentId: 'locked_group',
      locked: false,
      objects: [makeVectorObj({ id: 'v_child' })],
    }),
    makeLayer({
      id: 'locked_top',
      locked: true,
      objects: [makeVectorObj({ id: 'v_top' })],
    }),
  ];

  assert.equal(isLayerOrParentLocked(layers, layers[2]), true);
  assert.equal(isLayerOrParentHiddenDeep(layers, layers[2]), false);

  const hit = findTopmostUnlockedLayerHit({
    layers,
    docX: 150,
    docY: 150,
    docWidth: 1000,
    docHeight: 800,
  });
  assert.ok(hit);
  assert.equal(hit.layer.id, 'unlocked_bottom');
});

test('findTopmostUnlockedLayerHit falls through transparent pixels of upper raster layers to lower unlocked layers', () => {
  // Upper raster layer has opaque pixels only in (200..260, 200..260), transparent at (150, 150)
  // even though contentBounds encloses (100..260, 100..260) via an L-shape or two corners.
  const surf = new TiledSurface('surf_upper', 400, 400);
  const rgba = new Uint8ClampedArray(400 * 400 * 4);
  const setOpaque = (px: number, py: number) => {
    const off = (py * 400 + px) * 4;
    rgba[off] = 255;
    rgba[off + 3] = 255;
  };
  for (let y = 100; y < 120; y++) {
    for (let x = 100; x < 120; x++) setOpaque(x, y);
  }
  for (let y = 200; y < 240; y++) {
    for (let x = 200; x < 240; x++) setOpaque(x, y);
  }
  surf.loadFromFullRgba(rgba);

  const layers: Layer[] = [
    makeLayer({
      id: 'lower_shape',
      objects: [makeVectorObj({ id: 'v_low', x: 50, y: 50, width: 300, height: 300 })],
    }),
    makeLayer({
      id: 'upper_raster',
      type: 'raster',
      surfaceId: 'surf_upper',
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      contentBounds: surf.computeContentBounds(),
    }),
  ];

  // Transparent pixel at (150, 150) inside upper raster bbox -> falls through to lower_shape
  const hitTransparent = findTopmostUnlockedLayerHit({
    layers,
    docX: 150,
    docY: 150,
    docWidth: 1000,
    docHeight: 800,
    getSurface: l => (l.surfaceId === 'surf_upper' ? surf : null),
    getContentBounds: (l, s) => l.contentBounds ?? s?.computeContentBounds(),
  });
  assert.ok(hitTransparent);
  assert.equal(hitTransparent.layer.id, 'lower_shape');

  // Opaque pixel at (215, 215) -> selects upper_raster
  const hitOpaque = findTopmostUnlockedLayerHit({
    layers,
    docX: 215,
    docY: 215,
    docWidth: 1000,
    docHeight: 800,
    getSurface: l => (l.surfaceId === 'surf_upper' ? surf : null),
    getContentBounds: (l, s) => l.contentBounds ?? s?.computeContentBounds(),
  });
  assert.ok(hitOpaque);
  assert.equal(hitOpaque.layer.id, 'upper_raster');
});

test('findUnlockedLayerHitsAtPoint returns stacked unlocked layers top-to-bottom for Ctrl+Click cycling', () => {
  const layers: Layer[] = [
    makeLayer({ id: 'bottom_rect', objects: [makeVectorObj({ id: 'v_bot' })] }),
    makeLayer({ id: 'locked_mid', locked: true, objects: [makeVectorObj({ id: 'v_lock' })] }),
    makeLayer({ id: 'top_rect', objects: [makeVectorObj({ id: 'v_top' })] }),
  ];

  const hits = findUnlockedLayerHitsAtPoint({
    layers,
    docX: 150,
    docY: 150,
    docWidth: 1000,
    docHeight: 800,
  });
  assert.deepEqual(
    hits.map(h => h.layer.id),
    ['top_rect', 'bottom_rect']
  );
});

test('isPointInsideSelectionBox accounts for rotation around selection center', () => {
  // 200x40 box centered at (200, 200), rotated 90 degrees -> occupies vertical strip [180..220, 100..300]
  const box = { x: 100, y: 180, width: 200, height: 40, rotation: 90 };
  // (200, 120) is inside rotated box, outside unrotated box!
  assert.equal(isPointInsideSelectionBox(200, 120, box), true);
  // (120, 200) is inside unrotated box, outside 90deg rotated box!
  assert.equal(isPointInsideSelectionBox(120, 200, box), false);
});

test('findTopmostUnlockedLayerHit respects clipping base silhouette and visibility for clipped layers', () => {
  const layers: Layer[] = [
    makeLayer({
      id: 'bg',
      objects: [makeVectorObj({ id: 'v_bg', x: 0, y: 0, width: 900, height: 700 })],
    }),
    makeLayer({
      id: 'clip_base',
      locked: true,
      objects: [makeVectorObj({ id: 'v_base', x: 100, y: 100, width: 120, height: 120 })],
    }),
    makeLayer({
      id: 'clipped_top',
      clippingMask: true,
      objects: [makeVectorObj({ id: 'v_clip', x: 0, y: 0, width: 900, height: 700 })],
    }),
  ];

  // Inside base (150, 150) -> hits unlocked clipped_top even though clip_base is locked!
  const hitInside = findTopmostUnlockedLayerHit({
    layers,
    docX: 150,
    docY: 150,
    docWidth: 1000,
    docHeight: 800,
  });
  assert.equal(hitInside?.layer.id, 'clipped_top');

  // Outside base (400, 400) -> clipped_top is masked out there, so hit falls through to bg!
  const hitOutside = findTopmostUnlockedLayerHit({
    layers,
    docX: 400,
    docY: 400,
    docWidth: 1000,
    docHeight: 800,
  });
  assert.equal(hitOutside?.layer.id, 'bg');
});


