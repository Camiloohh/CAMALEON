import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentSettings, Layer } from '../types/editor';
import { SurfaceStore } from './SurfaceStore';
import {
  analyzeCompositorStackPlan,
  computeDocRectScissorBox,
  computeQualityBudgets,
  surfaceDirtyRectToDocRect,
} from './compositorCache';

function makeDoc(width = 3840, height = 2160): DocumentSettings {
  return {
    id: 'doc_test_4k',
    name: '4K Test',
    mode: 'hybrid',
    width,
    height,
    unit: 'px',
    dpi: 300,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };
}

function makeRasterLayer(id: string, overrides: Partial<Layer> = {}): Layer {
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
    width: 3840,
    height: 2160,
    rotation: 0,
    ...overrides,
  };
}

test('computeQualityBudgets adapts mask & FBO resolution between interactive, settled, and full modes', () => {
  const interactive = computeQualityBudgets({
    docWidth: 3840,
    docHeight: 2160,
    zoom: 0.4,
    dpr: 1,
    previewScale: 0.75,
    qualityMode: 'interactive',
    maxTextureSize: 4096,
  });
  assert.equal(interactive.mode, 'interactive');
  assert.equal(interactive.maxFboDim, 2048);
  assert.equal(interactive.maskFeatherCap, 1024);
  assert.equal(interactive.maskMorphologyCap, 768);
  assert.equal(interactive.effectivePreviewScale, 0.75);

  const settledDefault = computeQualityBudgets({
    docWidth: 3840,
    docHeight: 2160,
    zoom: 0.5,
    dpr: 1,
    qualityMode: 'settled',
    maxTextureSize: 4096,
  });
  assert.equal(settledDefault.mode, 'settled');
  assert.equal(settledDefault.maxFboDim, 4096);
  assert.equal(settledDefault.maskFeatherCap, 3840);
  assert.equal(settledDefault.maskMorphologyCap, 2048);

  const settledZoomedIn = computeQualityBudgets({
    docWidth: 3840,
    docHeight: 2160,
    zoom: 1.5,
    dpr: 1,
    qualityMode: 'settled',
    maxTextureSize: 4096,
  });
  assert.equal(settledZoomedIn.maskMorphologyCap, 3840);

  const full = computeQualityBudgets({
    docWidth: 3840,
    docHeight: 2160,
    zoom: 0.25,
    dpr: 1,
    qualityMode: 'full',
    maxTextureSize: 4096,
  });
  assert.equal(full.mode, 'full');
  assert.equal(full.maskFeatherCap, 3840);
  assert.equal(full.maskMorphologyCap, 3840);
});

test('analyzeCompositorStackPlan splits prefix, focus root (including groups), and associative suffix', () => {
  const doc = makeDoc();
  const store = new SurfaceStore();
  store.create('s1', 3840, 2160);
  store.create('s2', 3840, 2160);
  store.create('s3', 3840, 2160);
  store.create('s4', 3840, 2160);

  const group: Layer = {
    id: 'grp_1',
    name: 'Group',
    type: 'group',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 3840,
    height: 2160,
    rotation: 0,
  };
  const layers: Layer[] = [
    makeRasterLayer('bottom', { surfaceId: 's1' }),
    group,
    makeRasterLayer('child_paint', { parentId: 'grp_1', surfaceId: 's2' }),
    makeRasterLayer('child_top', { parentId: 'grp_1', surfaceId: 's3' }),
    makeRasterLayer('top_normal', { surfaceId: 's4', blendMode: 'normal' }),
  ];

  const plan = analyzeCompositorStackPlan(doc, layers, store, undefined, 'child_paint', 1024, 768);
  assert.equal(plan.focusRootIndex, 1);
  assert.equal(plan.focusRootId, 'grp_1');
  assert.equal(plan.canCacheSuffix, true);
  assert.equal(plan.hasVisibleSuffix, true);

  // Modifying a tile on child_paint keeps prefixSig and suffixSig identical!
  const surf2 = store.get('s2')!;
  surf2.writeRect(100, 100, 16, 16, new Uint8ClampedArray(16 * 16 * 4).fill(255));
  const planAfterPaint = analyzeCompositorStackPlan(doc, layers, store, undefined, 'child_paint', 1024, 768);
  assert.equal(planAfterPaint.prefixSig, plan.prefixSig);
  assert.equal(planAfterPaint.suffixSig, plan.suffixSig);
  assert.notEqual(planAfterPaint.fullSig, plan.fullSig);

  // Adding an adjustment layer above disables associative suffix caching
  const withUpperAdj: Layer[] = [
    ...layers,
    {
      id: 'adj_top',
      name: 'Invert',
      type: 'adjustment',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 3840,
      height: 2160,
      rotation: 0,
      adjustmentData: { type: 'invert' },
    },
  ];
  const planAdj = analyzeCompositorStackPlan(doc, withUpperAdj, store, undefined, 'child_paint', 1024, 768);
  assert.equal(planAdj.hasVisibleSuffix, true);
  assert.equal(planAdj.canCacheSuffix, false);
});

test('computeDocRectScissorBox flips Y correctly for WebGL bottom-left scissor and surfaceDirtyRectToDocRect handles rotation', () => {
  const visDoc = { x: 0, y: 0, w: 1000, h: 1000 };
  // Top-left 100x100 in doc space -> top row in FBO -> GL bottom-left y = 1000 - (100 + pad)
  const box = computeDocRectScissorBox({ x: 0, y: 0, width: 100, height: 100 }, visDoc, 1000, 1000, 4);
  assert.deepEqual(box, {
    x: 0,
    y: 896,
    width: 104,
    height: 104,
  });

  // Off-screen dirty rect returns null
  assert.equal(
    computeDocRectScissorBox({ x: 1500, y: 1500, width: 50, height: 50 }, visDoc, 1000, 1000, 4),
    null
  );

  // Rotated 90 deg mapping preserves conservative AABB around center
  const rotatedDoc = surfaceDirtyRectToDocRect(
    { x: 10, y: 10, width: 20, height: 40 },
    { x: 100, y: 200, width: 100, height: 100, rotation: 90 },
    100,
    100
  );
  assert.ok(rotatedDoc.width >= 40 && rotatedDoc.height >= 20);
});

test('computeLeafLayerSignature and stack plan invalidate cleanly on gradientData changes and live overrides', async () => {
  const { createDefaultGradientData } = await import('../utils/gradientEngine');
  const doc = makeDoc(1920, 1080);
  const store = new SurfaceStore();
  const gradLayer: Layer = {
    id: 'grad_1',
    name: 'Degradado',
    type: 'gradient',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    gradientData: createDefaultGradientData(1920, 1080),
  };
  const topLayer = makeRasterLayer('top', { blendMode: 'normal' });

  const plan1 = analyzeCompositorStackPlan(doc, [gradLayer, topLayer], store, undefined, 'grad_1', 1024, 768);
  assert.equal(plan1.canCacheSuffix, true);

  const overrides = new Map([
    [
      'grad_1',
      {
        gradientData: {
          ...gradLayer.gradientData!,
          shape: 'heart' as const,
          endX: 1400,
        },
      },
    ],
  ]);
  const plan2 = analyzeCompositorStackPlan(doc, [gradLayer, topLayer], store, overrides, 'grad_1', 1024, 768);
  assert.equal(plan2.suffixSig, plan1.suffixSig);
  assert.notEqual(plan2.fullSig, plan1.fullSig);
});

test('computePaddedCacheVisDoc clamps to document bounds and doesCacheVisDocCover detects sub-rect containment', async () => {
  const { computePaddedCacheVisDoc, doesCacheVisDocCover } = await import('./compositorCache');

  const paddedCenter = computePaddedCacheVisDoc(
    { x: 1000, y: 500, w: 800, h: 400 },
    3840,
    2160,
    0.25
  );
  assert.deepEqual(paddedCenter, { x: 800, y: 400, w: 1200, h: 600 });
  assert.equal(doesCacheVisDocCover(paddedCenter, { x: 1000, y: 500, w: 800, h: 400 }), true);
  assert.equal(doesCacheVisDocCover(paddedCenter, { x: 850, y: 420, w: 800, h: 400 }), true);
  assert.equal(doesCacheVisDocCover(paddedCenter, { x: 700, y: 420, w: 800, h: 400 }), false);

  const paddedEdge = computePaddedCacheVisDoc(
    { x: 0, y: 0, w: 3840, h: 2160 },
    3840,
    2160,
    0.25
  );
  assert.deepEqual(paddedEdge, { x: 0, y: 0, w: 3840, h: 2160 });
});

test('VramLruTracker evicts oldest unpinned entries above budget while preserving pinned entries', async () => {
  const { VramLruTracker } = await import('./compositorCache');
  const lru = new VramLruTracker<string>();

  lru.touch('layer:a', 100);
  lru.touch('layer:b', 100);
  lru.touch('layer:c', 100);
  // Touch 'a' again so eviction order is: b, c, a
  lru.touch('layer:a', 120);
  assert.equal(lru.getTotalBytes(), 320);

  const pinned = new Set(['layer:b']);
  const evicted: string[] = [];
  lru.evictToBudget(200, pinned, key => evicted.push(key));

  // 'b' is pinned so 'c' gets evicted instead -> remaining b (100) + a (120) = 220 -> 'a' also unpinned gets evicted so total <= 200
  assert.deepEqual(evicted, ['layer:c', 'layer:a']);
  assert.equal(lru.getTotalBytes(), 100);
  assert.equal(lru.has('layer:b'), true);

  lru.delete('layer:b');
  assert.equal(lru.getTotalBytes(), 0);
});

test('fastSerializeRef memoizes object references cleanly', async () => {
  const { fastSerializeRef } = await import('./compositorCache');
  const payload = [{ id: 'obj1', type: 'rect', width: 200 }];
  const s1 = fastSerializeRef(payload);
  const s2 = fastSerializeRef(payload);
  assert.equal(s1, s2);
  assert.ok(s1.includes('obj1'));
});

test('premultiplyTileRgba premultiplies straight RGBA pixels accurately across 0, partial, and 255 alpha', async () => {
  const { premultiplyTileRgba } = await import('./compositorCache');
  const src = new Uint8ClampedArray([
    200, 100, 50, 255, // opaque
    200, 100, 50, 0,   // fully transparent
    255, 128, 0, 128,  // semi-transparent
  ]);
  const dst = new Uint8Array(64);
  premultiplyTileRgba(src, dst, src.byteLength);
  assert.deepEqual(Array.from(dst.subarray(0, 12)), [
    200, 100, 50, 255,
    0, 0, 0, 0,
    128, 64, 0, 128,
  ]);
});

